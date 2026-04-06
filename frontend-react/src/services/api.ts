import axios from 'axios';

const DEV_BASE_URL = 'http://127.0.0.1:5000';

let baseUrlInitPromise: Promise<string> | null = null;
let resolvedBaseURL: string | null = null;

async function resolveBaseURL(): Promise<string> {
  if (import.meta.env.DEV) {
    resolvedBaseURL = DEV_BASE_URL;
    return DEV_BASE_URL;
  }
  if (resolvedBaseURL) return resolvedBaseURL;
  if (baseUrlInitPromise) return baseUrlInitPromise;

  baseUrlInitPromise = (async () => {
    try {
      const port = await window.electronAPI?.getBackendPort?.();
      const resolvedPort = typeof port === 'number' && Number.isFinite(port) ? port : 5000;
      resolvedBaseURL = `http://127.0.0.1:${resolvedPort}`;
      api.defaults.baseURL = resolvedBaseURL;
      return resolvedBaseURL;
    } catch {
      // 兜底：保持旧逻辑，避免应用直接崩溃；若 5000 被占用会导致请求失败
      resolvedBaseURL = DEV_BASE_URL;
      api.defaults.baseURL = DEV_BASE_URL;
      return DEV_BASE_URL;
    }
  })();

  return baseUrlInitPromise;
}

const api = axios.create({
  // 生产环境下由 Electron 传入动态端口，这里先留空，发请求前再初始化
  baseURL: import.meta.env.DEV ? DEV_BASE_URL : '',
  timeout: 30000,
  headers: {
    'Content-Type': 'application/json',
  },
});

// 在所有请求前确保 baseURL 已初始化（支持异步）
api.interceptors.request.use(async (config) => {
  const baseURL = await resolveBaseURL();
  // 关键：必须写回到“本次请求”的 config 上。
  // 否则首个请求会在合并 defaults 后仍使用空 baseURL，导致打到前端静态服务器并拿到 index.html。
  config.baseURL = baseURL;
  return config;
});

export default api;
