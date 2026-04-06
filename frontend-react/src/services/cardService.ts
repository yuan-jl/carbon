/**
 * 卡片服务
 * 处理卡片相关的API调用
 */
import api from './api';

export interface Card {
  group_id: string;
  type: string;
  carbon: 'A' | 'B' | 'C' | 'D' | 'E';
  status: 'pending' | 'cleaned' | 'ignored';
  ignored_at: number | null;
  group_data: any; // 完整的组数据
}

export interface CardBatch {
  cards: Card[];
  batch_info: {
    run_id?: string;
    current_batch_start: number;
    batch_id?: string;
    batch_size?: number;
    has_more: boolean;
    total_pending: number;
    total_cards?: number;
    total_batches?: number;
    generated_cards_recommended_mb?: number;
  };
}

export interface CardStatus {
  total: number;
  total_cards?: number;
  total_batches?: number;
  pending: number;
  cleaned: number;
  ignored: number;
  has_more: boolean;
  current_batch_start: number;
}

/**
 * 获取当前批次的卡片
 * @param next 若为 true，请求 GET /api/analysis/cards?next=1，当前批全部处理完时推进到下一批并返回新一批
 */
export const getCurrentBatch = async (next?: boolean): Promise<CardBatch> => {
  const params = next ? { next: '1' } : undefined;
  const response = await api.get<CardBatch>('/api/analysis/cards', { params });
  return response.data;
};

export interface MarkCardCleanedResult {
  batch_index?: number;
  run_id?: string;
  batch_id?: string;
}

/**
 * 标记卡片为已清理
 * @param pathsToDelete 用户选中的要删除的文件路径；不传则后端按 label 决定
 * @returns 成功时包含 batch_index（当前批次下标，用于清理日志）
 */
export const markCardCleaned = async (
  groupId: string,
  pathsToDelete?: string[]
): Promise<MarkCardCleanedResult> => {
  const body = pathsToDelete?.length ? { paths_to_delete: pathsToDelete } : undefined;
  const response = await api.post<{ status: string; batch_index?: number }>(
    `/api/analysis/cards/${groupId}/clean`,
    body
  );
  return { batch_index: (response.data as any)?.batch_index, run_id: (response.data as any)?.run_id, batch_id: (response.data as any)?.batch_id };
};

/**
 * 标记卡片为已忽略
 */
export const markCardIgnored = async (groupId: string): Promise<void> => {
  await api.post(`/api/analysis/cards/${groupId}/ignore`);
};

/**
 * 获取卡片队列状态
 */
export const getCardQueueStatus = async (): Promise<CardStatus> => {
  const response = await api.get<CardStatus>('/api/analysis/cards/status');
  return response.data;
};
