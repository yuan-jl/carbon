# 开发者本地运行指南

本文档面向**开发者**：如何安装依赖并在本地运行「数字脱碳管家」项目。

---

## 一、环境要求

| 环境 | 版本要求 | 说明 |
|------|----------|------|
| **Node.js** | 18+（建议 LTS） | 运行前端与 Electron |
| **npm** | 随 Node 安装 | 或使用 yarn / pnpm |
| **Python** | 3.8+（建议 3.11） | 运行后端 Flask 服务 |
| **Git** | 任意 | 克隆仓库 |

---

## 二、克隆项目

```bash
git clone <仓库地址>
cd digital-carbon-ai-agent
```

---

## 三、安装依赖

### 1. 安装 Node 依赖（前端 + Electron）

在**项目根目录**执行：

```bash
npm run install:all
```

或分步执行：

```bash
npm install
cd frontend-react && npm install && cd ..
cd electron && npm install && cd ..
```

### 2. 安装 Python 依赖（后端）

在**项目根目录**执行：

```bash
cd backend
pip install -r requirements.txt
cd ..
```

- Windows 建议使用：`python -m pip install -r requirements.txt`
- 若使用虚拟环境，先激活再执行上述命令。

---

## 四、启动本地开发环境

在项目根目录执行：

```bash
npm run dev
```

该命令会**同时**启动：

1. **前端**：Vite 开发服务器（默认 http://localhost:5173）
2. **Electron**：桌面窗口，加载上述前端
3. **后端**：Flask API（默认 http://127.0.0.1:5000）

首次启动后会出现悬浮球窗口，点击即可进入各功能页。

### 单独启动（可选）

若需分别启动或调试：

```bash
# 终端 1：前端
npm run dev:react

# 终端 2：后端
npm run start:backend

# 终端 3：Electron
npm run dev:electron
```

注意：必须先有前端与后端在运行，再启动 Electron。

---

## 五、常用命令速查

| 目的 | 命令 |
|------|------|
| 安装全部 Node 依赖 | `npm run install:all` |
| 安装后端 Python 依赖 | `cd backend && pip install -r requirements.txt` |
| 一键启动开发环境 | `npm run dev` |
| 仅启动前端 | `npm run dev:react` |
| 仅启动后端 | `npm run start:backend` |
| 仅启动 Electron | `npm run dev:electron` |
| 仅构建前端 | `npm run build` |

---

## 六、配置说明（可选）

- **后端配置**：可通过环境变量 `CONFIG_DIR` 指定配置目录，或在该目录下放置 `config.json`（API Key、模型等）。开发时未设置则使用后端目录或当前工作目录。
- **前端代理**：开发模式下前端会请求后端 `http://127.0.0.1:5000`，请确保 5000 端口未被占用。

---

## 七、常见问题

- **端口被占用**：修改后端 `server.py` 中的端口或关闭占用 5000 端口的程序。
- **前端无法访问后端**：确认 `npm run start:backend` 已启动且无报错。
- **Electron 白屏**：确认 `npm run dev:react` 已启动，且浏览器可访问 http://localhost:5173 。
- **Python 依赖安装失败**：建议使用 Python 3.11 虚拟环境：`python -m venv venv`，再在 venv 中执行 `pip install -r backend/requirements.txt`。

完成以上步骤后，即可在本地进行开发和调试。
