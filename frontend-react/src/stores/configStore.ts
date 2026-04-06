/**
 * 配置状态管理
 * 用于实时跟踪和管理应用配置，包括实验组设置
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { ConfigData, getAllConfig } from '@/services/configService';

interface ConfigState {
  // 配置数据
  config: ConfigData | null;
  isLoading: boolean;
  error: string | null;
  
  // 权限状态
  hasCommunityAccess: boolean;
  
  // Actions
  loadConfig: () => Promise<void>;
  updateConfig: (newConfig: Partial<ConfigData>) => void;
  setConfig: (config: ConfigData) => void;
  resetConfig: () => void;
  checkCommunityAccess: () => boolean;
}

export const useConfigStore = create<ConfigState>()(
  persist(
    (set, get) => {
      return {
        // 初始状态
        config: null,
        isLoading: false,
        error: null,
        hasCommunityAccess: false,
  
        // 加载配置
        loadConfig: async () => {
    // 如果已有配置，先保留权限状态，避免在加载过程中重置
    const existingConfig = get().config;
    const existingHasAccess = get().hasCommunityAccess;
    
    // 设置 isLoading，但保留现有的 config 和 hasCommunityAccess
    set({ isLoading: true, error: null });
    try {
      const config = await getAllConfig();
      const hasAccess = config.experiment_group === 'A' || config.experiment_group === 'B';
      set({ 
        config, 
        isLoading: false, 
        hasCommunityAccess: hasAccess 
      });
    } catch (error) {
      console.error('加载配置失败:', error);
      // 如果加载失败，恢复之前的配置和权限状态
      set({ 
        error: '加载配置失败', 
        isLoading: false,
        config: existingConfig,
        hasCommunityAccess: existingHasAccess
      });
    }
  },
  
        // 更新配置（部分更新）
        updateConfig: (newConfig) => {
    const currentConfig = get().config;
    if (currentConfig) {
      const updatedConfig = { ...currentConfig, ...newConfig };
      const hasAccess = updatedConfig.experiment_group === 'A' || updatedConfig.experiment_group === 'B';
      set({ 
        config: updatedConfig, 
        hasCommunityAccess: hasAccess 
      });
    }
  },
  
        // 设置完整配置
        setConfig: (config) => {
    const hasAccess = config.experiment_group === 'A' || config.experiment_group === 'B';
    set({ 
      config, 
      hasCommunityAccess: hasAccess 
    });
  },
  
        // 重置配置
        resetConfig: () => {
    set({ 
      config: null, 
      hasCommunityAccess: false 
    });
  },
  
        // 检查社群访问权限
        checkCommunityAccess: () => {
    const config = get().config;
    if (!config) return false;
    const hasAccess = config.experiment_group === 'A' || config.experiment_group === 'B';
    set({ hasCommunityAccess: hasAccess });
    return hasAccess;
        },
      };
    },
    {
      name: 'config-store', // localStorage 键名
      // 只持久化 config 和 hasCommunityAccess，不持久化 isLoading 和 error
      partialize: (state) => ({
        config: state.config,
        hasCommunityAccess: state.hasCommunityAccess,
      }),
    }
  )
);

/**
 * Electron 下主窗口与悬浮球是不同 renderer：
 * zustand 的内存态不会自动跨窗口同步。
 * 这里监听 localStorage 的 storage 事件，把持久化的 config 同步到当前窗口的 store，
 * 让悬浮球能实时感知 Settings 中的更新（如 reminder_time）。
 */
const CONFIG_STORE_STORAGE_KEY = 'config-store';
function syncConfigFromPersistedValue(value: string | null) {
  if (!value) return;
  try {
    const parsed = JSON.parse(value);
    const nextConfig = (parsed?.state?.config ?? null) as ConfigData | null;
    const nextHasCommunityAccess = Boolean(parsed?.state?.hasCommunityAccess);
    // 仅同步持久化字段，避免覆盖 isLoading / error
    useConfigStore.setState({
      config: nextConfig,
      hasCommunityAccess: nextHasCommunityAccess,
    });
  } catch {
    // ignore invalid persisted payload
  }
}

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('storage', (e: StorageEvent) => {
    if (e.key !== CONFIG_STORE_STORAGE_KEY) return;
    syncConfigFromPersistedValue(e.newValue);
  });
}
