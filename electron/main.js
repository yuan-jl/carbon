const { app, BrowserWindow, ipcMain, dialog, screen, globalShortcut } = require('electron');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const http = require('http');
const net = require('net');

let mainWindow;
let floatingBallWindow = null;
/** 打包后启动的 Python 后端进程，退出时需关闭 */
let backendProcess = null;
/** 打包后后端实际监听端口（避免 5000 被系统占用） */
let backendPort = 5000;
/** 打包后用于加载前端的本地静态服务器（避免 file:// 资源路径/权限坑） */
let frontendStaticServer = null;
let frontendStaticServerUrl = null;
let frontendStaticServerReadyPromise = null;
/** 当前主窗口是否为无边框（选择文件夹/脱碳卡片）。用于 open-main-window 模式切换判断。 */
let mainWindowIsFrameless = false;

// 处理窗口加载错误和重试
let retryCount = 0;
const MAX_RETRIES = 10;
const RETRY_DELAY = 3000; // 3秒
// 悬浮球加载重试（开发模式下 Vite 可能尚未就绪）
let floatingBallRetryCount = 0;
const FLOATING_BALL_MAX_RETRIES = 15; // 约 15*2=30 秒内重试
const FLOATING_BALL_RETRY_DELAY = 2000; // 每 2 秒重试

function getMimeType(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  switch (ext) {
    case '.html': return 'text/html; charset=utf-8';
    case '.js': return 'text/javascript; charset=utf-8';
    case '.css': return 'text/css; charset=utf-8';
    case '.json': return 'application/json; charset=utf-8';
    case '.svg': return 'image/svg+xml';
    case '.png': return 'image/png';
    case '.jpg':
    case '.jpeg': return 'image/jpeg';
    case '.gif': return 'image/gif';
    case '.webp': return 'image/webp';
    case '.woff2': return 'font/woff2';
    case '.woff': return 'font/woff';
    case '.ttf': return 'font/ttf';
    case '.otf': return 'font/otf';
    case '.map': return 'application/json; charset=utf-8';
    default: return 'application/octet-stream';
  }
}

function getFrontendDistDir() {
  // 打包后 app.getAppPath() -> .../Resources/app.asar
  // 这里 dist 被打进 asar 内，读取/流式发送都可用（体积不敏感，优先稳定）
  if (app.isPackaged) {
    return path.join(app.getAppPath(), 'frontend-react', 'dist');
  }
  return path.join(__dirname, '../frontend-react/dist');
}

function startFrontendStaticServerIfPackaged() {
  if (!app.isPackaged) return Promise.resolve(null);
  if (frontendStaticServerUrl) return Promise.resolve(frontendStaticServerUrl);
  if (frontendStaticServerReadyPromise) return frontendStaticServerReadyPromise;

  const distDir = getFrontendDistDir();
  const distDirResolved = path.resolve(distDir);
  if (!fs.existsSync(distDirResolved)) {
    console.warn('[Electron] 未找到前端 dist 目录，回退到 loadFile:', distDirResolved);
    return Promise.resolve(null);
  }

  frontendStaticServerReadyPromise = new Promise((resolve) => {
  let resolved = false;
  const resolveOnce = (v) => {
    if (resolved) return;
    resolved = true;
    resolve(v);
  };
  frontendStaticServer = http.createServer((req, res) => {
    try {
      const host = frontendStaticServerUrl || 'http://127.0.0.1';
      const u = new URL(req.url || '/', host);
      let pathname = decodeURIComponent(u.pathname || '/');
      if (pathname === '/') pathname = '/index.html';

      // 防路径穿越：只允许 distDir 下的文件
      const rel = pathname.replace(/^\/+/, '');
      const resolved = path.resolve(distDirResolved, rel);
      if (!resolved.startsWith(distDirResolved + path.sep) && resolved !== distDirResolved) {
        res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Forbidden');
        return;
      }

      let targetPath = resolved;
      let stat = null;
      try {
        stat = fs.statSync(targetPath);
      } catch {
        stat = null;
      }

      // 处理目录：补 index.html
      if (stat && stat.isDirectory()) {
        targetPath = path.join(targetPath, 'index.html');
        try {
          stat = fs.statSync(targetPath);
        } catch {
          stat = null;
        }
      }

      // 不存在：SPA 路由（无扩展名）回退到 index.html；静态资源（有扩展名）返回 404
      if (!stat || !stat.isFile()) {
        const hasExt = Boolean(path.extname(pathname));
        if (!hasExt) {
          const indexPath = path.join(distDirResolved, 'index.html');
          if (fs.existsSync(indexPath)) {
            const html = fs.readFileSync(indexPath);
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end(html);
            return;
          }
        }
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not Found');
        return;
      }

      const type = getMimeType(targetPath);
      res.writeHead(200, { 'Content-Type': type });
      fs.createReadStream(targetPath).pipe(res);
    } catch (e) {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Internal Server Error');
      console.error('[Electron] 静态资源服务异常:', e && e.message ? e.message : e);
    }
  });

  frontendStaticServer.listen(0, '127.0.0.1', () => {
    const addr = frontendStaticServer.address();
    const port = addr && typeof addr === 'object' ? addr.port : null;
    if (!port) {
      console.warn('[Electron] 静态服务器未拿到端口，回退到 loadFile');
      resolveOnce(null);
      return;
    }
    frontendStaticServerUrl = `http://127.0.0.1:${port}`;
    console.log('[Electron] 前端静态服务器已启动:', frontendStaticServerUrl);
    resolveOnce(frontendStaticServerUrl);
  });
  frontendStaticServer.on('error', (err) => {
    console.warn('[Electron] 前端静态服务器启动失败，回退到 loadFile:', err && err.message ? err.message : err);
    resolveOnce(null);
  });
  });

  return frontendStaticServerReadyPromise;
}

function registerDevToolsShortcut() {
  // 允许在任何时候用快捷键手动开关 DevTools（默认不再自动弹出）
  try {
    const accelerator = 'CommandOrControl+Shift+I';
    const ok = globalShortcut.register(accelerator, () => {
      const win = BrowserWindow.getFocusedWindow() || mainWindow || floatingBallWindow;
      if (!win || win.isDestroyed()) return;
      if (win.webContents.isDevToolsOpened()) {
        win.webContents.closeDevTools();
      } else {
        // detach 避免把 DevTools 嵌入窗口导致布局/交互受影响
        win.webContents.openDevTools({ mode: 'detach' });
      }
    });
    if (ok) {
      console.log('[Electron] 已注册 DevTools 快捷键: Cmd/Ctrl+Shift+I');
    } else {
      console.warn('[Electron] 注册 DevTools 快捷键失败（可能被系统占用）');
    }
  } catch (e) {
    console.warn('[Electron] 注册 DevTools 快捷键异常:', e && e.message);
  }
}

function createWindow(page = null) {
  console.log('[Electron] 正在创建窗口...');
  retryCount = 0; // 重置重试计数
  
  // 确定是否使用无边框模式
  // 无边框模式：选择文件夹、脱碳卡片
  // 有边框模式：设置、成就、社群等
  const useFrameless = page === 'folder-selection' || page === 'decarbon-card';
  mainWindowIsFrameless = useFrameless;

  let windowWidth, windowHeight, windowX, windowY;
  /** 有边框窗口时的最大宽高，在创建 winOptions 后再挂到 winOptions 上 */
  let framedMaxSizeValue = null;

  if (useFrameless) {
    // 无边框窗口：固定尺寸，在整个屏幕上居中显示
    // 尺寸需容纳文件详情页(996x629)，避免需要手动拉伸
    const primaryDisplay = screen.getPrimaryDisplay();
    const { width: fullScreenWidth, height: fullScreenHeight } = primaryDisplay.size;
    const { width: workAreaWidth, height: workAreaHeight } = primaryDisplay.workAreaSize;
    windowWidth = 1050;  // 文件详情内容宽 996px，留边距
    windowHeight = 820;  // 容纳脱碳卡片与文件详情
    windowX = Math.floor((fullScreenWidth - windowWidth) / 2);
    windowY = Math.floor((fullScreenHeight - windowHeight) / 2);
  } else {
    // 有边框窗口：使用设计比例尺寸，避免界面过度拉伸（设计宽 1280，内容区 1220+60）
    // 注意：设计稿的 832px 是“网页内容区”（40 titlebar 占位 + 792 内容），
    // 但 Electron 的 frame 会额外占用一段高度（macOS 标题栏等），导致内容区变小，出现“底部缺一点”。
    // 因此这里会在窗口创建后动态计算 frame 的额外高度，并把 content size 精确调整到设计尺寸。
    const DESIGN_CONTENT_WIDTH = 1280;
    const DESIGN_CONTENT_HEIGHT = 832; // 40 + 792（网页内容区）
    const MAX_WIDTH = 1440;
    const MAX_HEIGHT = 900;
    const primaryDisplay = screen.getPrimaryDisplay();
    const { x: workAreaX, y: workAreaY, width: workAreaWidth, height: workAreaHeight } = primaryDisplay.workArea;
    // 先用一个“近似值”创建窗口；随后会根据实际 frame 尺寸再精确调整 content size
    windowWidth = Math.min(DESIGN_CONTENT_WIDTH, workAreaWidth);
    windowHeight = Math.min(DESIGN_CONTENT_HEIGHT, workAreaHeight);
    windowX = Math.max(workAreaX, Math.floor(workAreaX + (workAreaWidth - windowWidth) / 2));
    windowY = Math.max(workAreaY, Math.floor(workAreaY + (workAreaHeight - windowHeight) / 2));
    framedMaxSizeValue = [MAX_WIDTH, MAX_HEIGHT];
  }

  const winOptions = {
    width: windowWidth,
    height: windowHeight,
    x: windowX,
    y: windowY,
    frame: !useFrameless,
    transparent: useFrameless,
    alwaysOnTop: false, // 不置顶，便于点击屏幕其他区域使用其他应用
    skipTaskbar: false, // 显示在任务栏，便于切换
    show: false,
    focusable: true, // 允许窗口获得焦点
    modal: false, // 不是模态窗口，允许点击其他窗口
    // 打包后首击必须可用：避免“看得见但点不动/要点两次”的体验
    acceptFirstMouse: true,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js'),
    },
  };
  if (useFrameless) {
    // 无边框窗口：透明背景色，让界面直接显示在屏幕上
    winOptions.backgroundColor = '#00000000';
    winOptions.hasShadow = false; // 无阴影，更干净
  } else {
    // 有边框窗口：与前端一致的默认背景色，避免边缘露白
    winOptions.backgroundColor = '#f0f4f8';
  }
  if (framedMaxSizeValue) {
    winOptions._framedMaxSize = framedMaxSizeValue;
  }
  const framedMaxSize = winOptions._framedMaxSize;
  if (framedMaxSize) delete winOptions._framedMaxSize;
  mainWindow = new BrowserWindow(winOptions);

  // 有边框窗口：将“内容区”调整为设计稿尺寸（或在屏幕可用区内尽量接近），避免底部被标题栏挤掉
  if (!useFrameless) {
    try {
      const primaryDisplay = screen.getPrimaryDisplay();
      const { x: workAreaX, y: workAreaY, width: workAreaWidth, height: workAreaHeight } = primaryDisplay.workArea;

      const [outerW, outerH] = mainWindow.getSize();
      const [contentW, contentH] = mainWindow.getContentSize();
      const chromeW = Math.max(0, outerW - contentW);
      const chromeH = Math.max(0, outerH - contentH);

      const desiredContentW = Math.min(1280, Math.max(320, workAreaWidth - chromeW));
      const desiredContentH = Math.min(832, Math.max(320, workAreaHeight - chromeH));

      mainWindow.setContentSize(desiredContentW, desiredContentH);

      const newOuterW = desiredContentW + chromeW;
      const newOuterH = desiredContentH + chromeH;
      const newX = Math.max(workAreaX, Math.floor(workAreaX + (workAreaWidth - newOuterW) / 2));
      const newY = Math.max(workAreaY, Math.floor(workAreaY + (workAreaHeight - newOuterH) / 2));
      mainWindow.setBounds({ x: newX, y: newY, width: newOuterW, height: newOuterH });

      console.log(
        `[Electron] 有边框窗口 contentSize 调整为 ${desiredContentW}x${desiredContentH}（chrome ${chromeW}x${chromeH}）`
      );
    } catch (e) {
      console.warn('[Electron] 有边框窗口 contentSize 调整失败:', e && e.message);
    }
  }

  // 有边框窗口：限制最大宽高，保持正常比例、避免过度拉伸
  if (!useFrameless && Array.isArray(framedMaxSize)) {
    mainWindow.setMaximumSize(framedMaxSize[0], framedMaxSize[1]);
  }

  console.log(`[Electron] ${useFrameless ? '无边框' : '有边框'}窗口 尺寸 ${windowWidth}x${windowHeight} 位置 (${windowX},${windowY})`);

  // 在开发模式下加载 React 开发服务器
  const isDev = process.env.NODE_ENV === 'development' || !app.isPackaged;
  
  // 构建 URL，如果有页面参数则添加
  const pageQuery = page ? `?page=${page}` : '';
  
  if (isDev) {
    // 开发模式：加载 React 开发服务器
    const devUrl = `http://localhost:5173${pageQuery}`;
    console.log(`[Electron] 开发模式：加载 ${devUrl}`);
    mainWindow.loadURL(devUrl);
    // DevTools 策略：
    // - 默认不自动弹出（避免打开个人成就/社群等页面时干扰）
    // - 需要时用快捷键 Cmd/Ctrl+Shift+I 手动切换
    // - 若希望启动时自动打开，可设置 ENABLE_DEVTOOLS=true
    // - 无边框窗口若要自动打开，仍需单独设置 ENABLE_FRAMELESS_DEVTOOLS=true
    const enableDevTools = process.env.ENABLE_DEVTOOLS === 'true';
    const enableFramelessDevTools = process.env.ENABLE_FRAMELESS_DEVTOOLS === 'true';
    if (useFrameless) {
      if (enableFramelessDevTools) {
        // 如果明确启用，使用分离模式打开 DevTools
        mainWindow.webContents.openDevTools({ mode: 'detach' });
        console.log('[Electron] 无边框窗口模式下，DevTools 以分离模式打开（可能影响点击穿透）');
      } else {
        // 默认禁用 DevTools，避免影响点击穿透
        console.log('[Electron] 无边框窗口模式下，DevTools 已禁用以避免影响点击穿透');
        console.log('[Electron] 提示：如需调试，可设置环境变量 ENABLE_FRAMELESS_DEVTOOLS=true');
      }
    } else {
      // 有边框窗口：默认不自动打开（避免个人成就/社群等页面自动弹出）
      if (enableDevTools) {
        mainWindow.webContents.openDevTools({ mode: 'detach' });
        console.log('[Electron] 有边框窗口：ENABLE_DEVTOOLS=true，DevTools 以分离模式打开');
      } else {
        console.log('[Electron] 有边框窗口：DevTools 默认不自动打开（可用 Cmd/Ctrl+Shift+I 切换）');
      }
    }
  } else {
    // 生产模式：优先用本地静态服务器加载（避免 file:// 下资源路径/权限/跨域导致图片丢失）
    const pageQuery2 = page ? `?page=${encodeURIComponent(page)}` : '';
    if (frontendStaticServerUrl) {
      const url = `${frontendStaticServerUrl}/index.html${pageQuery2}`;
      console.log(`[Electron] 生产模式：加载 ${url}`);
      mainWindow.loadURL(url);
    } else {
      // 回退：加载打包后的静态文件
      const indexPath = path.join(__dirname, '../frontend-react/dist/index.html');
      console.log(`[Electron] 生产模式（回退 loadFile）：加载 ${indexPath}`);
      if (page) {
        mainWindow.loadFile(indexPath, { query: { page } });
      } else {
        mainWindow.loadFile(indexPath);
      }
    }
  }

  // 窗口加载完成后显示
  mainWindow.once('ready-to-show', () => {
    // 无边框主窗口：必须“永远可交互”。之前的点击穿透策略会导致用户感知为“点不动”，此处彻底禁用。
    if (useFrameless) {
      mainWindow.setAlwaysOnTop(false);
      mainWindow.setSkipTaskbar(false);
      mainWindow.setIgnoreMouseEvents(false);
      mainWindow.show();
      mainWindow.focus();
      console.log('[Electron] 无边框主窗口已显示（点击穿透已禁用，确保可交互）');
    } else {
      mainWindow.show();
    }
    
    // 无边框窗口：不再在显示后调整位置，避免位移闪现
    // 窗口位置已在创建时正确设置
    
    // 聚焦窗口（仅在开发模式下，且不是无边框窗口）
    if (isDev && !useFrameless) {
      mainWindow.focus();
    }
  });

  mainWindow.on('closed', () => {
    console.log('[Electron] 窗口已关闭');
    mainWindow = null;
    // 通知悬浮球窗口：主窗口已关闭，恢复展开状态
    if (floatingBallWindow && !floatingBallWindow.isDestroyed()) {
      floatingBallWindow.webContents.send('main-window-closed');
    }
  });
}

function createFloatingBallWindow() {
  if (floatingBallWindow && !floatingBallWindow.isDestroyed()) {
    console.log('[Electron] 悬浮球窗口已存在，跳过创建');
    return; // 如果窗口已存在，不重复创建
  }

  const { width, height } = screen.getPrimaryDisplay().workAreaSize;
  
  console.log('[Electron] 正在创建悬浮球窗口...');
  
  // 固定窗口大小为 300x300，避免 resize 带来的位移问题
  // 悬浮球在窗口右侧中央，通过 CSS pointer-events 实现点击穿透
  const windowSize = 300;
  
  floatingBallWindow = new BrowserWindow({
    width: windowSize,
    height: windowSize,
    frame: false, // 无边框
    transparent: true, // 透明背景
    alwaysOnTop: true, // 置顶
    skipTaskbar: true, // 不在任务栏显示
    resizable: false, // 固定大小
    movable: false, // 固定位置，不允许拖动
    hasShadow: false, // 无阴影
    backgroundColor: '#00000000', // 透明背景色
    show: false, // 先不显示，等加载完成后再显示
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js'),
      backgroundThrottling: false, // 防止后台节流
    },
  });

  // 固定位置：悬浮球在屏幕右侧、高度 2/3 处
  // 悬浮球在窗口右侧中央（right: 0, top: 50%），窗口右边缘对齐屏幕右边缘
  const initialX = width - windowSize;
  const initialY = Math.floor(height * 2 / 3) - windowSize / 2;
  floatingBallWindow.setPosition(initialX, initialY);
  console.log(`[Electron] 悬浮球窗口初始位置: (${initialX}, ${initialY})`);

  // 在开发模式下加载 React 开发服务器
  const isDev = process.env.NODE_ENV === 'development' || !app.isPackaged;
  const devUrl = 'http://localhost:5173?mode=floating-ball';

  const loadFloatingBallUrl = () => {
    if (isDev) {
      console.log(`[Electron] 悬浮球窗口：加载 ${devUrl} (尝试 ${floatingBallRetryCount + 1}/${FLOATING_BALL_MAX_RETRIES + 1})`);
      floatingBallWindow.loadURL(devUrl).catch((err) => {
        console.error('[Electron] 悬浮球窗口 loadURL 失败:', err.message || err);
      });
    } else {
      if (frontendStaticServerUrl) {
        const url = `${frontendStaticServerUrl}/index.html?mode=floating-ball`;
        console.log(`[Electron] 悬浮球窗口：加载 ${url}`);
        floatingBallWindow.loadURL(url).catch((err) => {
          console.error('[Electron] 悬浮球窗口加载失败:', err);
        });
      } else {
        const indexPath = path.join(__dirname, '../frontend-react/dist/index.html');
        console.log(`[Electron] 悬浮球窗口：加载 ${indexPath}`);
        floatingBallWindow.loadFile(indexPath, { query: { mode: 'floating-ball' } }).catch((err) => {
          console.error('[Electron] 悬浮球窗口加载失败:', err);
        });
      }
    }
  };

  if (isDev) floatingBallRetryCount = 0;
  loadFloatingBallUrl();

  floatingBallWindow.on('closed', () => {
    console.log('[Electron] 悬浮球窗口已关闭');
    floatingBallWindow = null;
  });

  // 窗口加载完成后显示
  floatingBallWindow.once('ready-to-show', () => {
    console.log('[Electron] 悬浮球窗口准备就绪，显示窗口');
    floatingBallWindow.show();
    floatingBallWindow.setAlwaysOnTop(true, 'screen-saver'); // 确保置顶
    
    // 启用点击穿透：透明区域的鼠标事件穿透到下层窗口
    // forward: true 让鼠标移动事件仍然能被检测到，用于动态切换
    floatingBallWindow.setIgnoreMouseEvents(true, { forward: true });
    
    console.log('[Electron] 悬浮球窗口已显示，点击穿透已启用');
  });

  // 监听加载错误：开发模式下连接被拒时重试（Vite 可能尚未启动）
  floatingBallWindow.webContents.on('did-fail-load', (event, errorCode, errorDescription, validatedURL) => {
    // -102 = ERR_CONNECTION_REFUSED
    if (isDev && errorCode === -102 && validatedURL && validatedURL.startsWith('http://localhost:5173')) {
      if (floatingBallRetryCount < FLOATING_BALL_MAX_RETRIES) {
        floatingBallRetryCount++;
        console.log(`[Electron] 悬浮球加载被拒 (Vite 可能未就绪)，${FLOATING_BALL_RETRY_DELAY / 1000} 秒后重试 (${floatingBallRetryCount}/${FLOATING_BALL_MAX_RETRIES})`);
        setTimeout(() => {
          if (floatingBallWindow && !floatingBallWindow.isDestroyed()) {
            loadFloatingBallUrl();
          }
        }, FLOATING_BALL_RETRY_DELAY);
        return;
      }
    }
    console.error(`[Electron] 悬浮球窗口加载失败:`);
    console.error(`  错误代码: ${errorCode}`);
    console.error(`  错误描述: ${errorDescription}`);
    console.error(`  URL: ${validatedURL}`);
  });

  // 监听页面加载完成
  floatingBallWindow.webContents.on('did-finish-load', () => {
    console.log('[Electron] 悬浮球窗口页面加载完成');
    
    // 注入 CSS 禁用所有拖拽行为和滚动条
    floatingBallWindow.webContents.insertCSS(`
      * {
        -webkit-user-drag: none !important;
        user-drag: none !important;
        -webkit-user-select: none !important;
        user-select: none !important;
      }
      img {
        -webkit-user-drag: none !important;
        pointer-events: none !important;
      }
      /* 隐藏滚动条 */
      html, body {
        overflow: hidden !important;
        scrollbar-width: none !important;
        -ms-overflow-style: none !important;
      }
      html::-webkit-scrollbar, body::-webkit-scrollbar {
        display: none !important;
        width: 0 !important;
        height: 0 !important;
      }
      *::-webkit-scrollbar {
        display: none !important;
        width: 0 !important;
        height: 0 !important;
      }
    `);
    
    // 注入 JS 禁用拖拽事件
    floatingBallWindow.webContents.executeJavaScript(`
      document.addEventListener('dragstart', (e) => { e.preventDefault(); return false; }, true);
      document.addEventListener('drag', (e) => { e.preventDefault(); return false; }, true);
      document.addEventListener('drop', (e) => { e.preventDefault(); return false; }, true);
    `);
  });

  // 禁用悬浮球窗口的右键菜单
  floatingBallWindow.webContents.on('context-menu', (e) => {
    e.preventDefault();
  });
}

/**
 * 等待后端端口就绪（打包后避免前端先于后端启动导致 API/图片/配置/分析/下载历史失败）。
 * 最多等待 15 秒，每 500ms 尝试一次。
 */
function waitForBackendReady() {
  return new Promise((resolve) => {
    const host = '127.0.0.1';
    const port = backendPort;
    const maxAttempts = 30;
    const intervalMs = 500;
    let attempts = 0;

    function tryConnect() {
      attempts++;
      if (attempts > maxAttempts) {
        console.warn('[Electron] 后端端口未就绪（port=%s），继续启动（部分功能可能不可用）', port);
        resolve();
        return;
      }
      const socket = new net.Socket();
      socket.setTimeout(intervalMs);
      socket.on('connect', () => {
        socket.destroy();
        console.log('[Electron] 后端端口已就绪 (port=%s)', port);
        resolve();
      });
      socket.on('error', () => {
        socket.destroy();
        setTimeout(tryConnect, intervalMs);
      });
      socket.on('timeout', () => {
        socket.destroy();
        setTimeout(tryConnect, intervalMs);
      });
      socket.connect(port, host);
    }

    tryConnect();
  });
}

/**
 * macOS：从 zip 下载/解压出来的 .app 往往带 quarantine，
 * 子进程（PyInstaller 的 server）可能会被 Gatekeeper 拦截，导致前端所有 API 失败。
 * 这里在启动后端前尽力移除 server 目录的 quarantine 属性。
 */
function tryRemoveQuarantine(targetPath) {
  if (!targetPath) return;
  try {
    if (!fs.existsSync(targetPath)) return;
    const xattrBin = '/usr/bin/xattr';
    if (!fs.existsSync(xattrBin)) return;
    spawnSync(xattrBin, ['-dr', 'com.apple.quarantine', targetPath], { stdio: 'ignore' });
  } catch {
    // best-effort
  }
}

function attachBackendLogs(userDataPath) {
  try {
    if (!backendProcess) return;
    const logPath = path.join(userDataPath, 'backend.log');
    const stream = fs.createWriteStream(logPath, { flags: 'a' });
    stream.write(`\n=== backend start ${new Date().toISOString()} port=${backendPort} ===\n`);
    if (backendProcess.stdout) backendProcess.stdout.pipe(stream);
    if (backendProcess.stderr) backendProcess.stderr.pipe(stream);
    backendProcess.on('exit', (code, signal) => {
      try {
        stream.write(`\n=== backend exit ${new Date().toISOString()} code=${code} signal=${signal} ===\n`);
        stream.end();
      } catch {}
    });
  } catch {
    // ignore
  }
}

function safeCopyDir(srcDir, destDir) {
  try {
    if (!srcDir || !destDir) return false;
    if (!fs.existsSync(srcDir)) return false;
    // Node 16+ 支持 cpSync；Electron 当前版本一般满足
    fs.rmSync(destDir, { recursive: true, force: true });
    fs.mkdirSync(path.dirname(destDir), { recursive: true });
    fs.cpSync(srcDir, destDir, { recursive: true });
    return true;
  } catch (e) {
    console.warn('[Electron] 复制后端目录失败:', e && e.message ? e.message : e);
    return false;
  }
}

/**
 * 获取一个可用端口：优先使用 preferred，若被占用则分配随机空闲端口。
 */
function pickAvailablePort(preferred = 5000) {
  return new Promise((resolve) => {
    const tryListen = (p, onFail) => {
      const srv = net.createServer();
      srv.unref();
      srv.on('error', () => {
        try { srv.close(); } catch {}
        onFail && onFail();
      });
      srv.listen(p, '127.0.0.1', () => {
        const addr = srv.address();
        const chosen = addr && typeof addr === 'object' ? addr.port : p;
        srv.close(() => resolve(chosen));
      });
    };

    // 先试 preferred
    tryListen(preferred, () => {
      // 再用系统分配
      tryListen(0, () => resolve(preferred));
    });
  });
}

/**
 * 打包后自动启动后端：优先使用 PyInstaller 打包的 server.exe（用户无需安装 Python），
 * 若不存在则回退到 python server.py（需本机已安装 Python）。
 * 开发模式下由 npm run start:backend 单独启动，此处不启动。
 */
async function startBackendIfPackaged() {
  if (process.env.NODE_ENV === 'development' || !app.isPackaged) {
    return;
  }
  const userDataPath = app.getPath('userData');
  if (!fs.existsSync(userDataPath)) {
    fs.mkdirSync(userDataPath, { recursive: true });
  }
  const configPath = path.join(userDataPath, 'config.json');
  if (!fs.existsSync(configPath)) {
    try {
      fs.writeFileSync(configPath, JSON.stringify({
        EMBED_MODEL: 'text-embedding-3',
        CHAT_MODEL: 'deepseek-chat',
        SIMILARITY_THRESHOLD: 0.6,
        ESTIMATE_PER_FILE_DUPLICATE: 0.15,
        ESTIMATE_PER_FILE_SIMILAR: 6.0,
        ESTIMATE_PER_FILE_IMAGE: 5.0,
        ESTIMATE_PER_SIMILAR_PAIR_LLM: 3.5,
        ESTIMATE_BASE_SECONDS: 15
      }, null, 4));
    } catch (e) {
      console.warn('[Electron] 创建默认 config.json 失败:', e && e.message);
    }
  }
  const appPath = app.getAppPath();
  const resourcesDir = path.dirname(appPath);
  const unpackedRoot = path.join(resourcesDir, 'app.asar.unpacked');
  // 优先：PyInstaller onedir 输出 backend/dist/server/server[.exe]
  const serverDir = path.join(unpackedRoot, 'backend', 'dist', 'server');
  const serverExeWin = path.join(serverDir, 'server.exe');
  const serverExeMac = path.join(serverDir, 'server');
  const useBundledExe = process.platform === 'win32'
    ? fs.existsSync(serverExeWin)
    : fs.existsSync(serverExeMac);
  let backendExe = process.platform === 'win32' ? serverExeWin : serverExeMac;

  if (useBundledExe && fs.existsSync(backendExe)) {
    // macOS：优先把 PyInstaller 产物复制到 userData 再执行（更稳、可写、也更少被拦）
    // 只影响打包环境，不改变开发模式逻辑。
    let runtimeServerDir = serverDir;
    if (process.platform === 'darwin') {
      const dest = path.join(userDataPath, 'runtime', 'backend', 'dist', 'server');
      const ok = safeCopyDir(serverDir, dest);
      if (ok && fs.existsSync(path.join(dest, 'server'))) {
        runtimeServerDir = dest;
        backendExe = path.join(dest, 'server');
      }
    }

    // 尽力移除 quarantine，避免子进程被 Gatekeeper 拦截
    if (process.platform === 'darwin') {
      tryRemoveQuarantine(runtimeServerDir);
      tryRemoveQuarantine(backendExe);
    }
    // 关键：macOS 上 5000 可能被系统服务（ControlCenter 等）监听，甚至允许端口复用，导致请求随机命中错误进程（403 / CORS）。
    // 打包环境下直接使用系统分配的空闲端口，彻底避开 5000。
    backendPort = await pickAvailablePort(0);
    backendProcess = spawn(backendExe, [], {
      env: { ...process.env, CONFIG_DIR: userDataPath, PORT: String(backendPort) },
      // 关键：允许“直接从 dmg 点开运行”
      // dmg 上的 .app 往往处于只读卷，若 cwd 指向 app 包内目录，部分运行时写入会失败。
      // userData 可写，用作 cwd 更稳（PyInstaller onedir 的资源查找不依赖 cwd）。
      cwd: userDataPath,
      stdio: 'pipe'
    });
    backendProcess.on('error', (err) => {
      console.error('[Electron] 启动打包后端失败:', err && err.message);
    });
    backendProcess.on('exit', (code, signal) => {
      if (code != null && code !== 0) {
        console.log('[Electron] 打包后端退出 code=%s signal=%s', code, signal);
      }
      backendProcess = null;
    });
    attachBackendLogs(userDataPath);
    console.log('[Electron] 已启动打包后端 (CONFIG_DIR=%s PORT=%s)', userDataPath, backendPort);
    return;
  }

  // 回退：使用本机 Python 运行 server.py（需用户已安装 Python）
  const unpackedBackend = path.join(unpackedRoot, 'backend');
  const serverPy = path.join(unpackedBackend, 'server.py');
  if (!fs.existsSync(serverPy)) {
    console.warn('[Electron] 未找到打包后端可执行文件或 backend/server.py，跳过启动后端。');
    return;
  }
  const pythonCmd = process.platform === 'win32' ? 'python' : 'python3';
  // 同上：打包环境避免 5000
  backendPort = await pickAvailablePort(0);
  backendProcess = spawn(pythonCmd, [serverPy], {
    env: { ...process.env, CONFIG_DIR: userDataPath, PORT: String(backendPort) },
    cwd: unpackedBackend,
    stdio: 'pipe'
  });
  backendProcess.on('error', (err) => {
    console.error('[Electron] 启动 Python 后端失败:', err && err.message);
  });
  backendProcess.on('exit', (code, signal) => {
    if (code != null && code !== 0) {
      console.log('[Electron] Python 后端退出 code=%s signal=%s', code, signal);
    }
    backendProcess = null;
  });
  attachBackendLogs(userDataPath);
  console.log('[Electron] 已启动 Python 后端 (CONFIG_DIR=%s PORT=%s)', userDataPath, backendPort);
}

app.on('ready', async () => {
  console.log('[Electron] 应用已就绪');
  await startFrontendStaticServerIfPackaged();
  if (app.isPackaged) {
    await startBackendIfPackaged();
    await waitForBackendReady();
  }
  registerDevToolsShortcut();
  // 启动时只显示悬浮球，不显示主窗口
  createFloatingBallWindow();
});

app.on('before-quit', () => {
  try {
    globalShortcut.unregisterAll();
  } catch {}
  if (frontendStaticServer) {
    try {
      frontendStaticServer.close();
    } catch {}
    frontendStaticServer = null;
    frontendStaticServerUrl = null;
  }
  if (backendProcess) {
    backendProcess.kill();
    backendProcess = null;
  }
});

app.on('window-all-closed', () => {
  // 如果主窗口关闭但悬浮球窗口还在，不退出应用
  if (floatingBallWindow && !floatingBallWindow.isDestroyed()) {
    return;
  }
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('activate', () => {
  if (mainWindow === null) {
    createWindow();
  }
});

// IPC Handlers
ipcMain.handle('select-folder', async () => {
  // 注意：应用启动时可能只有悬浮球窗口，mainWindow 可能为空或已销毁。
  // 使用当前聚焦窗口作为 parent，确保对话框一定能弹出。
  const win = BrowserWindow.getFocusedWindow() || mainWindow || floatingBallWindow || undefined;
  const result = await dialog.showOpenDialog(win, {
    properties: ['openDirectory'],
    title: '选择文件夹'
  });
  
  if (result.canceled) {
    return null;
  }
  
  return result.filePaths[0] || null;
});

/**
 * 下载“所有分析历史文件”（将 data/exports 下所有 zip 打包）并让用户选择保存路径。
 * 渲染进程无法可靠弹出“另存为”，因此在主进程完成：
 * - dialog.showSaveDialog 选择路径
 * - 从后端下载 zip
 * - 写入文件
 */
ipcMain.handle('download-analysis-history', async () => {
  const win = BrowserWindow.getFocusedWindow() || mainWindow;
  const ts = new Date().toISOString().replace(/[-:]/g, '').replace('T', '_').slice(0, 15);
  const defaultName = `analysis_history_${ts}.zip`;
  const defaultPath = path.join(app.getPath('downloads'), defaultName);

  try {
    const save = await dialog.showSaveDialog(win, {
      title: '保存分析历史文件',
      defaultPath,
      filters: [{ name: 'Zip 压缩包', extensions: ['zip'] }],
    });
    if (save.canceled || !save.filePath) {
      return { success: false, cancelled: true };
    }

    const url = `http://127.0.0.1:${backendPort}/api/analysis/export/download-all`;
    const fetchFn = global.fetch;
    if (typeof fetchFn !== 'function') {
      return { success: false, cancelled: false, error: '当前运行环境不支持 fetch，无法下载文件' };
    }

    const res = await fetchFn(url);
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (!res.ok) {
      let msg = `下载失败（HTTP ${res.status}）`;
      try {
        const text = await res.text();
        msg = text || msg;
      } catch {}
      return { success: false, cancelled: false, error: msg };
    }

    // 后端可能返回 JSON 错误信息
    if (contentType.includes('application/json')) {
      try {
        const obj = await res.json();
        return { success: false, cancelled: false, error: obj?.error || '下载失败' };
      } catch {}
      return { success: false, cancelled: false, error: '下载失败' };
    }

    const ab = await res.arrayBuffer();
    fs.writeFileSync(save.filePath, Buffer.from(ab));
    return { success: true, cancelled: false, filePath: save.filePath };
  } catch (e) {
    const msg = e && e.message ? e.message : String(e);
    return { success: false, cancelled: false, error: msg };
  }
});

// 渲染进程获取后端端口（用于动态设置 API baseURL）
ipcMain.handle('get-backend-port', async () => {
  return backendPort;
});

// 开机自启动 IPC Handlers
ipcMain.handle('set-auto-launch', (event, enable) => {
  try {
    app.setLoginItemSettings({
      openAtLogin: enable,
      openAsHidden: true, // Mac: 启动时隐藏窗口
      path: app.getPath('exe'), // Windows: 可执行文件路径
      args: [] // Windows: 启动参数
    });
    console.log(`[Electron] 开机自启动已${enable ? '启用' : '禁用'}`);
    return app.getLoginItemSettings().openAtLogin;
  } catch (error) {
    console.error('[Electron] 设置开机自启动失败:', error);
    return false;
  }
});

ipcMain.handle('get-auto-launch', () => {
  try {
    const settings = app.getLoginItemSettings();
    console.log('[Electron] 获取开机自启动状态:', settings.openAtLogin);
    return settings.openAtLogin;
  } catch (error) {
    console.error('[Electron] 获取开机自启动状态失败:', error);
    return false;
  }
});

// 悬浮球窗口控制 IPC Handlers
let dragState = {
  isDragging: false,
  startMousePos: { x: 0, y: 0 },
  startWindowPos: { x: 0, y: 0 }
};

// 拖拽节流优化
let lastDragTime = 0;
const DRAG_THROTTLE_MS = 8; // 约 120fps

ipcMain.on('floating-ball-drag', (event, relativeX, relativeY) => {
  if (!floatingBallWindow || floatingBallWindow.isDestroyed()) return;
  
  // 确保参数是数字类型
  const relX = Number(relativeX);
  const relY = Number(relativeY);
  
  if (isNaN(relX) || isNaN(relY)) {
    console.error('[Electron] 拖拽参数无效:', relativeX, relativeY);
    return;
  }
  
  if (!dragState.isDragging) {
    // 开始拖拽：记录初始位置
    dragState.isDragging = true;
    const [x, y] = floatingBallWindow.getPosition();
    dragState.startWindowPos = { x, y };
    // 记录鼠标相对于窗口的偏移
    dragState.startMousePos = { x: relX, y: relY };
    
    // 禁用点击穿透，允许拖拽
    floatingBallWindow.setIgnoreMouseEvents(false, { forward: true });
  } else {
    // 拖拽中：使用节流优化性能
    const now = Date.now();
    if (now - lastDragTime < DRAG_THROTTLE_MS) {
      return; // 跳过这次更新
    }
    lastDragTime = now;
    
    // 直接执行拖拽更新（在主进程中直接执行，不需要 requestAnimationFrame）
    // 获取当前鼠标的屏幕坐标
    const screenPoint = screen.getCursorScreenPoint();
    
    // 计算新位置
    const newX = Math.round(screenPoint.x - dragState.startMousePos.x);
    const newY = Math.round(screenPoint.y - dragState.startMousePos.y);
    
    // 限制在屏幕范围内
    const { width, height } = screen.getPrimaryDisplay().workAreaSize;
    const [winWidth, winHeight] = floatingBallWindow.getSize();
    const maxX = width - winWidth;
    const maxY = height - winHeight;
    
    floatingBallWindow.setPosition(
      Math.max(0, Math.min(newX, maxX)),
      Math.max(0, Math.min(newY, maxY))
    );
  }
});

// 获取屏幕光标位置
ipcMain.handle('get-screen-cursor-position', () => {
  const point = screen.getCursorScreenPoint();
  return { x: point.x, y: point.y };
});

// 控制点击穿透
ipcMain.on('set-ignore-mouse-events', (event, ignore, forward) => {
  if (floatingBallWindow && !floatingBallWindow.isDestroyed()) {
    floatingBallWindow.setIgnoreMouseEvents(ignore, { forward: forward !== false });
  }
});

// 监听鼠标释放事件来结束拖拽
ipcMain.on('floating-ball-drag-end', () => {
  dragState.isDragging = false;
  lastDragTime = 0;
  
  // 拖拽结束后，由前端通过鼠标离开事件控制点击穿透
});

// 主窗口拖拽控制 IPC Handlers
let mainWindowDragState = {
  isDragging: false,
  startMousePos: { x: 0, y: 0 }
};

// 主窗口拖拽节流优化
let mainWindowLastDragTime = 0;
const MAIN_WINDOW_DRAG_THROTTLE_MS = 8; // 约 120fps

ipcMain.on('main-window-drag', (event, relativeX, relativeY) => {
  if (!mainWindow || mainWindow.isDestroyed() || !mainWindowIsFrameless) return;
  
  // 确保参数是数字类型
  const relX = Number(relativeX);
  const relY = Number(relativeY);
  
  if (isNaN(relX) || isNaN(relY)) {
    console.error('[Electron] 主窗口拖拽参数无效:', relativeX, relativeY);
    return;
  }
  
  if (!mainWindowDragState.isDragging) {
    // 开始拖拽：记录偏移，并立即根据当前光标位置移动一次窗口，避免“按下不移动”时无反应
    mainWindowDragState.isDragging = true;
    mainWindowDragState.startMousePos = { x: relX, y: relY };
    const screenPoint = screen.getCursorScreenPoint();
    const newX = Math.round(screenPoint.x - relX);
    const newY = Math.round(screenPoint.y - relY);
    const { width, height } = screen.getPrimaryDisplay().workAreaSize;
    const [winWidth, winHeight] = mainWindow.getSize();
    const maxX = width - winWidth;
    const maxY = height - winHeight;
    mainWindow.setPosition(
      Math.max(0, Math.min(newX, maxX)),
      Math.max(0, Math.min(newY, maxY))
    );
  } else {
    // 拖拽中：使用节流优化性能
    const now = Date.now();
    if (now - mainWindowLastDragTime < MAIN_WINDOW_DRAG_THROTTLE_MS) {
      return; // 跳过这次更新
    }
    mainWindowLastDragTime = now;
    
    // 获取当前鼠标的屏幕坐标
    const screenPoint = screen.getCursorScreenPoint();
    
    // 计算新位置
    const newX = Math.round(screenPoint.x - mainWindowDragState.startMousePos.x);
    const newY = Math.round(screenPoint.y - mainWindowDragState.startMousePos.y);
    
    // 限制在屏幕范围内
    const { width, height } = screen.getPrimaryDisplay().workAreaSize;
    const [winWidth, winHeight] = mainWindow.getSize();
    const maxX = width - winWidth;
    const maxY = height - winHeight;
    
    mainWindow.setPosition(
      Math.max(0, Math.min(newX, maxX)),
      Math.max(0, Math.min(newY, maxY))
    );
  }
});

// 监听主窗口拖拽结束
ipcMain.on('main-window-drag-end', () => {
  mainWindowDragState.isDragging = false;
  mainWindowLastDragTime = 0;
});

ipcMain.on('floating-ball-resize', (event, width, height) => {
  if (!floatingBallWindow || floatingBallWindow.isDestroyed()) return;
  
  // 确保参数是数字类型
  const w = Number(width);
  const h = Number(height);
  if (isNaN(w) || isNaN(h) || w <= 0 || h <= 0) {
    console.error('[Electron] 窗口大小参数无效:', width, height);
    return;
  }
  
  const [currentX, currentY] = floatingBallWindow.getPosition();
  const [currentWidth, currentHeight] = floatingBallWindow.getSize();
  const { width: screenWidth, height: screenHeight } = screen.getPrimaryDisplay().workAreaSize;
  
  // 悬浮球固定在右侧，展开时只向左扩展，保持悬浮球位置不变
  // 窗口右边缘位置不变：currentX + currentWidth = newX + w
  const rightEdge = currentX + currentWidth;
  const newX = rightEdge - w;
  
  // 垂直方向居中扩展，保持悬浮球中心位置不变
  const centerY = currentY + currentHeight / 2;
  const newY = centerY - h / 2;
  
  // 确保不超出屏幕
  const finalX = Math.max(0, Math.min(newX, screenWidth - w));
  const finalY = Math.max(0, Math.min(newY, screenHeight - h));
  
  floatingBallWindow.setBounds({
    x: Math.round(finalX),
    y: Math.round(finalY),
    width: Math.round(w),
    height: Math.round(h)
  });
});

ipcMain.handle('floating-ball-get-position', () => {
  if (!floatingBallWindow || floatingBallWindow.isDestroyed()) {
    return { x: 0, y: 0 };
  }
  const [x, y] = floatingBallWindow.getPosition();
  return { x, y };
});

ipcMain.handle('floating-ball-set-position', (event, x, y) => {
  if (!floatingBallWindow || floatingBallWindow.isDestroyed()) return;
  
  // 确保参数是数字类型
  const posX = Number(x);
  const posY = Number(y);
  if (isNaN(posX) || isNaN(posY)) {
    console.error('[Electron] 窗口位置参数无效:', x, y);
    return;
  }
  
  floatingBallWindow.setPosition(Math.round(posX), Math.round(posY));
});

// 悬浮球点击「返回」：隐藏主窗口并通知悬浮球恢复展开
ipcMain.on('close-main-window', () => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.hide();
    if (floatingBallWindow && !floatingBallWindow.isDestroyed()) {
      floatingBallWindow.webContents.send('main-window-closed');
    }
  }
});

ipcMain.on('open-main-window', (event, page) => {
  const useFrameless = page === 'folder-selection' || page === 'decarbon-card';
  const enableDevTools = process.env.ENABLE_DEVTOOLS === 'true';

  if (!mainWindow || mainWindow.isDestroyed()) {
    createWindow(page);
  } else {
    if (mainWindowIsFrameless !== useFrameless) {
      mainWindow.destroy();
      createWindow(page);
    } else {
      // 如果模式相同，直接显示并加载页面
      // 对于无边框窗口，确保禁用点击穿透并显示窗口
      if (useFrameless) {
        mainWindow.setIgnoreMouseEvents(false);
        // 无边框窗口：使用 show() 显示窗口，确保窗口可见
        // 不使用 showInactive()，因为它可能导致窗口不可见
        mainWindow.show();
        // 强制聚焦窗口，确保窗口可见且可交互
        mainWindow.focus();
      } else {
        mainWindow.show();
        mainWindow.focus();
      }

      // 有边框窗口（设置/成就/社群等）：默认强制关闭 DevTools，避免“之前开过就一直跟着”的情况
      // 若确实想保留/自动打开，请设置 ENABLE_DEVTOOLS=true
      if (!useFrameless && !enableDevTools) {
        try {
          if (mainWindow.webContents && mainWindow.webContents.isDevToolsOpened()) {
            mainWindow.webContents.closeDevTools();
            console.log('[Electron] 有边框窗口：已关闭 DevTools（可用 Cmd/Ctrl+Shift+I 手动切换）');
          }
        } catch {}
      }
      
      // 如果指定了页面，通过 URL 参数传递
      if (page) {
        const isDev = process.env.NODE_ENV === 'development' || !app.isPackaged;
        if (isDev) {
          mainWindow.loadURL(`http://localhost:5173?page=${page}`);
        } else {
          if (frontendStaticServerUrl) {
            const url = `${frontendStaticServerUrl}/index.html?page=${encodeURIComponent(page)}`;
            mainWindow.loadURL(url);
          } else {
            const indexPath = path.join(__dirname, '../frontend-react/dist/index.html');
            mainWindow.loadFile(indexPath, { query: { page } });
          }
        }
      }
    }
  }
});

// 监听鼠标释放事件（全局）
app.on('browser-window-created', (event, window) => {
  if (window === floatingBallWindow) {
    window.webContents.on('did-finish-load', () => {
      // 监听全局鼠标事件来结束拖拽
      const handleMouseUp = () => {
        isDragging = false;
      };
      // 注意：这里需要在渲染进程中处理鼠标释放事件
    });
  }
});

// Cleanup
app.on('before-quit', () => {
  console.log('[Electron] 应用即将退出');
});

app.on('web-contents-created', (event, contents) => {
  contents.on('did-fail-load', (event, errorCode, errorDescription, validatedURL) => {
    console.error(`[Electron ERROR] 加载失败:`);
    console.error(`  错误代码: ${errorCode}`);
    console.error(`  错误描述: ${errorDescription}`);
    console.error(`  URL: ${validatedURL}`);
    
    if (errorCode === -106 || errorCode === -105 || errorCode === -118) {
      // ERR_INVALID_URL, ERR_NAME_NOT_RESOLVED, 或 ERR_CONNECTION_REFUSED
      if (retryCount < MAX_RETRIES) {
        retryCount++;
        console.log(`[Electron] 正在重试连接 React 服务器... (${retryCount}/${MAX_RETRIES})`);
        setTimeout(() => {
          if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.loadURL('http://localhost:5173').catch(() => {
              // 忽略错误，让事件处理器处理
            });
          }
        }, RETRY_DELAY);
      } else {
        console.error(`[Electron ERROR] 已达到最大重试次数 (${MAX_RETRIES})`);
        console.error(`[Electron ERROR] 请确保 React 开发服务器正在运行 (http://localhost:5173)`);
        console.error(`[Electron ERROR] 可以尝试手动访问 http://localhost:5173 检查服务器是否正常运行`);
      }
    }
  });
  
  contents.on('did-finish-load', () => {
    console.log('[Electron] 页面加载完成');
    retryCount = 0; // 重置重试计数
  });
});
