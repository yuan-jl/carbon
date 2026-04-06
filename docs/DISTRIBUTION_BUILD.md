# 完整打包分发指南（Win / Mac 用户免依赖安装）

本文档面向**打包/发布者**：如何将项目打成 Windows 与 macOS 安装包，使**最终用户安装后即可使用，无需再安装 Node、Python 或任何其他依赖**。

---

## 一、打包环境要求

| 环境 | 用途 |
|------|------|
| **Node.js 18+** | 构建前端、运行 electron-builder |
| **npm** | 安装构建依赖 |
| **Python 3.8+** | 仅用于执行 PyInstaller 打后端；打出的安装包内已含后端，用户无需 Python |
| **PyInstaller** | 将 Python 后端打成独立可执行文件（随 `backend/requirements.txt` 安装） |

- **Windows 安装包**：建议在 Windows 上打包；也可在 Mac 上交叉打 Windows 版（需额外配置）。
- **macOS 安装包**：建议在 macOS 上打包。

---

## 二、一键打包（推荐）

在**项目根目录**依次执行：

```bash
# 1. 安装 Node 依赖（若未安装）
npm run install:all

# 2. 安装 Python 依赖（含 PyInstaller）
cd backend && pip install -r requirements.txt && cd ..

# 3. 一键打包：后端可执行文件 + 前端构建 + Electron 安装包
npm run pack
```

执行成功后：

- **Windows**：默认打 **便携版**，产物为 `dist/Digital Carbon x.x.x.exe`（单文件，无需安装，直接运行）；免安装目录为 `dist/win-unpacked/`。
- **macOS**：推荐分发 **zip（非 dmg 安装盘）**，产物为 `dist/Digital Carbon-x.x.x-mac.zip`（名称以实际为准）；应用位于 `dist/mac/Digital Carbon.app`。

最终用户只需运行上述 exe 或安装包，**无需安装 Node、Python 或任何其他运行时**。

---

## 二点五、macOS「最稳妥」分发方式（推荐）

由于 dmg/安装盘方式在不同机器上容易出现“从只读卷运行导致写入失败/路径异常”等问题，macOS 推荐分发 **`.app + .zip`**：

```bash
# 产出 dist/mac-*/xxx.app，并用 ditto 生成 dist/*.zip（更适合直接分发）
npm run pack:mac
```

产物：

- `dist/mac-arm64/Digital Carbon.app`（或 `dist/mac-x64/...`）
- `dist/Digital Carbon-<version>-<arch>-mac.zip`

## 三、分步打包（可选）

若需分步执行或只打某一平台：

```bash
# 1. 将 Python 后端打成独立可执行文件（必须，否则用户需本机安装 Python）
npm run build:backend
# 输出：backend/dist/server/ 下为 server.exe（Windows）或 server（Mac）

# 2. 构建前端
npm run build

# 3. 打 Electron 安装包（会先清理 dist 再打包）
npm run build:electron
```

仅打指定平台：

```bash
npm run build:backend
npm run build
npx electron-builder --win    # 仅 Windows
npx electron-builder --mac    # 仅 macOS
npx electron-builder -w -m     # 当前系统支持的都打
```

---

## 四、打包产物说明

| 平台 | 主要产物 | 说明 |
|------|----------|------|
| **Windows** | `dist/Digital Carbon x.x.x.exe` | 便携版单文件，无需安装，直接运行（默认） |
| **Windows** | `dist/win-unpacked/` | 免安装目录，可直接运行其中的 exe |
| **Windows（NSIS）** | 需执行 `npm run pack:nsis` | 产出安装向导 exe，可选 |
| **macOS（推荐）** | `dist/*.zip` | **更稳妥的分发方式**：用户解压后得到 `.app`，拖入「应用程序」即可 |
| **macOS** | `dist/mac/Digital Carbon.app` | 应用程序包，可单独拷贝分发 |

安装包内已包含：

- Electron 运行时
- 前端静态资源（React 构建结果）
- 后端可执行文件（PyInstaller 打包的 server.exe / server），**无需用户安装 Python**

---

## 五、交付给最终用户

1. **Windows 用户**：分发 `Digital Carbon x.x.x.exe`（便携版），用户双击即可运行，无需安装；若使用 NSIS 安装包则分发 `Digital Carbon Setup x.x.x.exe`。
2. **Mac 用户**：分发 `dist/*.zip`，用户解压后得到 `.app`，再拖入「应用程序」即可（推荐不要用 dmg）。

无需要求用户安装 Node、Python、任何运行时或依赖；若杀软/系统提示未知发布者，用户选择「仍要运行」或「打开」即可（如需减少提示可后续做代码签名）。

---

## 六、常见问题

### 1. 打包时报错 `failed creating mmap of ... nsis.7z` 或 NSIS 报错

- **原因**：NSIS 在打安装包时无法内存映射 7z 文件（杀毒占用、编码问题等）。当前默认已改为 **便携版（portable）**，不再使用 NSIS，可避免该错误。
- 若需要 **NSIS 安装向导**：执行 `npm run pack:nsis`；若仍报 mmap 错误，可暂时关闭杀毒、删除 `dist` 后重试，或继续使用便携版 `Digital Carbon x.x.x.exe` 分发。

### 2. 打包时报错 `remove ... d3dcompiler_47.dll: Access is denied`

- **原因**：上次打包生成的程序仍在运行，或文件被占用。
- **处理**：关闭所有「数字脱碳管家」窗口，手动删除项目根目录下的 `dist` 文件夹，再重新执行 `npm run pack` 或 `npm run build:electron`。

### 3. `npm run build:backend` 报错或找不到 PyInstaller

- 执行：`cd backend && pip install -r requirements.txt`，确保 PyInstaller 已安装。
- 若出现 `ModuleNotFoundError`，在 `backend/server.spec` 的 `hiddenimports` 中补充对应模块名后重新执行 `npm run build:backend`。

### 4. 用户安装后无法启动或一直转圈

- 确认打包时执行了 `npm run build:backend`，且 `backend/dist/server/` 下存在 `server.exe`（Windows）或 `server`（Mac）。
- 确认用户本机 5000 端口未被占用（后端默认监听 5000）。

### 5. 仅想打「需用户本机 Python」的安装包

- 不执行 `build:backend`，只执行 `npm run build` 与 `npm run build:electron`。
- 此时安装包内无后端可执行文件，启动时会调用用户本机的 `python`/`python3` 运行后端，需用户自行安装 Python 3.8+。

---

按本文完成打包后，即可将 **Windows / Mac 安装包**完整交付给用户，**用户无需下载或安装任何额外依赖**。
