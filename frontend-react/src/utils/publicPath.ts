/**
 * 将 public 目录下的资源路径拼接为可用 URL。
 *
 * 关键点：
 * - Electron 打包后通常用 file://.../dist/index.html 打开，此时 Vite build 推荐 base: './'
 * - 使用 import.meta.env.BASE_URL 可以同时兼容开发模式（'/'）与打包模式（'./'）
 */
export function publicPath(relativePath: string): string {
  const base = (import.meta as any)?.env?.BASE_URL ?? '/';
  const baseWithSlash = String(base).endsWith('/') ? String(base) : `${String(base)}/`;
  const clean = String(relativePath).replace(/^\/+/, '');
  return `${baseWithSlash}${clean}`;
}

