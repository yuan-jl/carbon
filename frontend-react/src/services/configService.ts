/**
 * 配置服务
 * 处理配置相关的API调用
 */
import api from './api';

export interface ConfigData {
  nickname: string;
  reminder_time: string;
  auto_start: boolean;
  experiment_group: string;
  dashscope_key: string;
  history_file_months: number;
  report_generation_time?: string;
  enable_similarity_analysis?: boolean;  // 是否启用相似度分析，默认 true
}

function assertNotHtmlPayload(data: unknown, endpoint: string) {
  if (typeof data !== 'string') return;
  const s = data.trim().toLowerCase();
  if (s.startsWith('<!doctype html') || s.startsWith('<html')) {
    throw new Error(
      `后端未连通：请求 ${endpoint} 返回了 HTML（通常是 API 误打到前端静态服务器）。请重启 App 或查看 backend.log。`
    );
  }
}

/**
 * 获取所有配置
 */
export const getAllConfig = async (): Promise<ConfigData> => {
  const response = await api.get<ConfigData>('/api/config/all');
  assertNotHtmlPayload(response.data as unknown, '/api/config/all');
  return response.data;
};

/**
 * 保存配置
 */
export const saveConfig = async (config: ConfigData): Promise<void> => {
  const res = await api.post('/api/config/save', config);
  assertNotHtmlPayload(res.data as unknown, '/api/config/save');
};
