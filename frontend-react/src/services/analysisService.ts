import api from './api';
import type { AnalysisMode, AnalysisResult } from '@/stores/appStore';

export interface AnalyzeRequest {
  path: string;
  mode: AnalysisMode;
}

export interface AnalyzeResponse {
  status: string;
  message: string;
}

export interface DeleteRequest {
  root: string;
  paths: string[];
}

export interface DeleteResponse {
  deleted: string[];
  failed: Array<{ path: string; error: string }>;
}

export interface FolderSizeRequest {
  folder_path: string;
}

export interface FolderSizeResponse {
  size: number;
  path: string;
}

// 启动分析任务
export const startAnalysis = async (data: AnalyzeRequest): Promise<AnalyzeResponse> => {
  const response = await api.post<AnalyzeResponse>('/api/analyze', data);
  return response.data;
};

// 删除文件（移到回收站）
export const deleteFiles = async (data: DeleteRequest): Promise<DeleteResponse> => {
  const response = await api.post<DeleteResponse>('/api/delete', data);
  return response.data;
};

// 获取文件夹大小
export const getFolderSize = async (data: FolderSizeRequest): Promise<FolderSizeResponse> => {
  const response = await api.post<FolderSizeResponse>('/api/get_folder_size', data);
  return response.data;
};

// 获取图片URL（代理访问）
export const getImageUrl = (imagePath: string): string => {
  const url = `${api.defaults.baseURL}/api/image?path=${encodeURIComponent(imagePath)}`;
  // #region agent log
  fetch('http://127.0.0.1:7242/ingest/e5a1ce8b-994c-470e-9288-ebf6f5f71169',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'analysisService.ts:getImageUrl',message:'getImageUrl called',data:{baseURL:api.defaults.baseURL,imagePathLen:imagePath?.length,returnedUrlPrefix:url.slice(0,80)},timestamp:Date.now(),sessionId:'debug-session',hypothesisId:'H3'})}).catch(()=>{});
  // #endregion
  return url;
};

// SSE事件流类型
export interface StreamEvent {
  type: 'log' | 'estimate' | 'result' | 'error' | 'reset' | 'ping';
  message?: string;
  seconds?: number;
  total_files?: number;
  data?: AnalysisResult[];
  mode?: AnalysisMode;
}

// 创建SSE连接
export const createAnalysisStream = (
  onMessage: (event: StreamEvent) => void,
  onError?: (error: Event) => void
): EventSource => {
  const eventSource = new EventSource(`${api.defaults.baseURL}/api/stream`);
  
  eventSource.onmessage = (event) => {
    try {
      const data: StreamEvent = JSON.parse(event.data);
      onMessage(data);
    } catch (error) {
      console.error('解析SSE消息失败:', error);
    }
  };
  
  if (onError) {
    eventSource.onerror = onError;
  }
  
  return eventSource;
};

// ========== 新的分析API ==========

export interface StartAnalysisRequest {
  paths: string[];
  options?: {
    run_duplicate?: boolean;
    run_process?: boolean;
    run_history?: boolean;
    run_similar?: boolean;
    history_months?: number;
  };
}

export interface StartAnalysisResponse {
  status: string;
  message: string;
  run_id?: string;
  estimated_seconds: number;
  total_files: number;
  paths: string[];
}

export interface AnalysisProgress {
  running: boolean;
  run_id?: string;
  progress: number;
  stage: string;
  stage_progress: number;
  message: string;
  error?: string;
  started_at?: string;
  finished_at?: string;
  total_files: number;
  logs: string[];
}

/**
 * 启动分析任务（支持多文件夹）
 */
export const startAnalysisTask = async (data: StartAnalysisRequest): Promise<StartAnalysisResponse> => {
  const response = await api.post<StartAnalysisResponse>('/api/analysis/start', data);
  return response.data;
};

/**
 * 获取分析进度
 */
export const getAnalysisProgress = async (): Promise<AnalysisProgress> => {
  const response = await api.get<AnalysisProgress>('/api/analysis/progress');
  return response.data;
};

/**
 * 请求终止当前分析任务（后端协作式取消）
 */
export const cancelAnalysisTask = async (): Promise<{ status: string; message: string }> => {
  const response = await api.post<{ status: string; message: string }>('/api/analysis/cancel');
  return response.data;
};

/**
 * 下载所有分析历史文件（将 data/exports 下所有 zip 打包下载）
 * 返回 { success: true } 或 { success: false, error: string }
 */
export const downloadAllAnalysisHistory = async (): Promise<{ success: boolean; error?: string }> => {
  // Electron：走主进程“另存为”对话框
  if (window.electronAPI?.downloadAnalysisHistory) {
    try {
      const r = await window.electronAPI.downloadAnalysisHistory();
      if (r?.success) return { success: true };
      if (r?.cancelled) return { success: false, error: '已取消保存' };
      return { success: false, error: r?.error || '下载失败' };
    } catch (e: unknown) {
      const err = e as { message?: string };
      return { success: false, error: err?.message || '下载失败' };
    }
  }

  try {
    const response = await api.get('/api/analysis/export/download-all', {
      responseType: 'blob',
    });
    const blob = response.data as Blob;
    if (blob.type?.includes('application/json')) {
      const text = await blob.text();
      const err = JSON.parse(text) as { error?: string };
      return { success: false, error: err.error || '下载失败' };
    }
    const contentDisposition = response.headers['content-disposition'];
    let filename = `analysis_history_${new Date().toISOString().slice(0, 10)}.zip`;
    if (contentDisposition) {
      const match = contentDisposition.match(/filename[^;=\n]*=((['"]).*?\2|[^;\n]*)/);
      if (match && match[1]) {
        filename = match[1].replace(/['"]/g, '').trim();
      }
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    return { success: true };
  } catch (e: unknown) {
    const err = e as { response?: { data?: Blob }; message?: string };
    if (err.response?.data instanceof Blob) {
      try {
        const text = await (err.response.data as Blob).text();
        const parsed = JSON.parse(text) as { error?: string };
        return { success: false, error: parsed.error || '下载失败' };
      } catch {
        return { success: false, error: '下载失败' };
      }
    }
    return { success: false, error: err.message || '下载失败' };
  }
};
