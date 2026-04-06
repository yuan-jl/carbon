const { contextBridge, ipcRenderer } = require('electron');

// 暴露安全的API给渲染进程
contextBridge.exposeInMainWorld('electronAPI', {
  selectFolder: () => ipcRenderer.invoke('select-folder'),
  platform: process.platform,
  // 后端端口（打包后为动态端口，避免 5000 被系统占用）
  getBackendPort: () => ipcRenderer.invoke('get-backend-port'),
  // 下载分析历史（弹出“另存为”对话框）
  downloadAnalysisHistory: () => ipcRenderer.invoke('download-analysis-history'),
  // 悬浮球窗口控制
  dragWindow: (relativeX, relativeY) => {
    // 确保参数是数字类型
    const x = Number(relativeX);
    const y = Number(relativeY);
    if (!isNaN(x) && !isNaN(y)) {
      ipcRenderer.send('floating-ball-drag', x, y);
    }
  },
  dragEnd: () => ipcRenderer.send('floating-ball-drag-end'),
  resizeWindow: (width, height) => {
    const w = Number(width);
    const h = Number(height);
    if (!isNaN(w) && !isNaN(h) && w > 0 && h > 0) {
      ipcRenderer.send('floating-ball-resize', w, h);
    }
  },
  getWindowPosition: () => ipcRenderer.invoke('floating-ball-get-position'),
  setWindowPosition: (x, y) => {
    const posX = Number(x);
    const posY = Number(y);
    if (!isNaN(posX) && !isNaN(posY)) {
      ipcRenderer.invoke('floating-ball-set-position', posX, posY);
    }
  },
  openMainWindow: (page) => ipcRenderer.send('open-main-window', page),
  closeMainWindow: () => ipcRenderer.send('close-main-window'),
  onMainWindowClosed: (callback) => {
    const handler = () => callback();
    ipcRenderer.on('main-window-closed', handler);
    return () => ipcRenderer.removeListener('main-window-closed', handler);
  },
  // 主窗口拖拽控制
  mainWindowDrag: (relativeX, relativeY) => {
    // 确保参数是数字类型
    const x = Number(relativeX);
    const y = Number(relativeY);
    if (!isNaN(x) && !isNaN(y)) {
      ipcRenderer.send('main-window-drag', x, y);
    }
  },
  mainWindowDragEnd: () => ipcRenderer.send('main-window-drag-end'),
  // 获取屏幕光标位置
  getScreenCursorPosition: () => ipcRenderer.invoke('get-screen-cursor-position'),
  // 控制点击穿透
  setIgnoreMouseEvents: (ignore, forward) => ipcRenderer.send('set-ignore-mouse-events', ignore, forward),
  // 开机自启动
  setAutoLaunch: (enable) => ipcRenderer.invoke('set-auto-launch', enable),
  getAutoLaunch: () => ipcRenderer.invoke('get-auto-launch'),
});
