/**
 * 文件夹管理服务
 */
import api from './api';

export interface FolderInfo {
  path: string;
  name: string;
  size: string;
  checked: boolean;
}

export interface DirectoryInfo {
  path: string;
  name: string;
  size: number;
  size_formatted: string;
}

// 获取文件夹列表
export const getFolders = async (): Promise<string[]> => {
  const response = await api.get<{ folders: string[] }>('/api/config/folders');
  return response.data.folders;
};

// 添加文件夹
export const addFolder = async (folderPath: string): Promise<string[]> => {
  const response = await api.post<{ status: string; folders: string[] }>('/api/config/folders', {
    folder: folderPath,
  });
  return response.data.folders;
};

// 删除文件夹
export const deleteFolder = async (folderPath: string): Promise<string[]> => {
  const response = await api.delete<{ status: string; folders: string[] }>('/api/config/folders', {
    data: { folder: folderPath },
  });
  return response.data.folders;
};

// 更新文件夹列表（批量）
export const updateFolders = async (folders: string[]): Promise<void> => {
  await api.put('/api/config/folders', {
    folders,
  });
};

// 获取文件夹大小
export const getFolderSize = async (folderPath: string): Promise<string> => {
  try {
    // 如果路径为空或无效，直接返回默认值
    if (!folderPath || folderPath.trim() === '') {
      return '0MB';
    }
    
    const response = await api.post<{ size: number; path: string; size_formatted?: string }>('/api/directory/size', {
      folder_path: folderPath,
    });
    // 使用后端返回的格式化大小，如果没有则自己格式化
    if (response.data.size_formatted) {
      return response.data.size_formatted;
    }
    
    // 将字节转换为可读格式（备用方案）
    const size = response.data.size;
    if (size < 1024) {
      return `${size}B`;
    } else if (size < 1024 * 1024) {
      return `${(size / 1024).toFixed(2)}KB`;
    } else if (size < 1024 * 1024 * 1024) {
      return `${(size / (1024 * 1024)).toFixed(2)}MB`;
    } else {
      return `${(size / (1024 * 1024 * 1024)).toFixed(2)}GB`;
    }
  } catch (error: any) {
    // 如果是 400 错误（路径无效），静默处理，返回默认值
    if (error.response?.status === 400) {
      console.warn(`文件夹路径无效或不存在: ${folderPath}`);
      return '无效路径';
    }
    console.error('获取文件夹大小失败:', error);
    return '0MB'; // 默认值
  }
};

// 获取目录列表和大小
export const getDirectoryList = async (path: string): Promise<DirectoryInfo[]> => {
  try {
    const response = await api.get<{ directories: DirectoryInfo[] }>('/api/directory/list', {
      params: { path },
    });
    return response.data.directories;
  } catch (error) {
    console.error('获取目录列表失败:', error);
    return [];
  }
};

// 从路径中提取文件夹名称
export const getFolderName = (path: string): string => {
  const parts = path.split(/[/\\]/).filter(p => p);
  return parts[parts.length - 1] || path;
};

// 选择文件夹（通过 Electron API）
export const selectFolder = async (): Promise<string | null> => {
  try {
    // 检查是否在 Electron 环境中
    if (typeof window !== 'undefined' && (window as any).electronAPI?.selectFolder) {
      const folderPath = await (window as any).electronAPI.selectFolder();
      return folderPath;
    }
    // 如果不是 Electron 环境，返回 null
    console.warn('Electron API 不可用，无法使用文件夹选择器');
    return null;
  } catch (error) {
    console.error('选择文件夹失败:', error);
    return null;
  }
};
