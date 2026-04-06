import api from './api';

export interface TodayStats {
  date: string;
  file_count: number;
  total_size_mb: number;
  carbon_saved: number;
}

export interface WeekStats {
  carbon_saved: number;
  file_count: number;
  total_size_mb: number;
}

export interface TotalStats {
  file_count: number;
  total_size_mb: number;
  carbon_saved: number;
}

// 获取今日清理统计
export const getTodayStats = async (): Promise<TodayStats> => {
  const response = await api.get<TodayStats>('/api/cleaning/stats/today');
  return response.data;
};

// 获取本周（最近7天）清理统计
export const getWeekStats = async (): Promise<WeekStats> => {
  const response = await api.get<WeekStats>('/api/cleaning/stats/week');
  return response.data;
};

// 获取总累计清理统计（生态养分）
export const getTotalStats = async (): Promise<TotalStats> => {
  const response = await api.get<TotalStats>('/api/cleaning/stats/total');
  return response.data;
};