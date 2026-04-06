import { create } from 'zustand';
import { CardLevel } from '../components/DecarbonCard/cardThemes';
import type { Card } from '../services/cardService';
import { useConfigStore } from './configStore';
import { hasRouteAccess } from '../utils/accessControl';

export type AnalysisMode = 'similar' | 'duplicate' | 'process' | 'history' | 'image';

export type PageRoute = 
  | 'folder-selection'    // 选择文件夹
  | 'decarbon-card'        // 脱碳卡片
  | 'file-details'         // 文件详情
  | 'file-details-similar' // 相似文件详情（对比视图）
  | 'decarbon-contribution' // 脱碳贡献详情
  | 'personal-achievement'  // 个人脱碳成果
  | 'community-incentive'   // 社群激励界面
  | 'settings';             // 设置

export interface AnalysisResult {
  files: string[];
  reason?: string;
  suggestion?: string;
  [key: string]: any;
}

interface AppState {
  // UI状态
  isExpanded: boolean;
  currentStep: number;
  selectedMode: AnalysisMode;
  currentPage: PageRoute; // 当前页面路由
  previousPage: PageRoute | null; // 上一个页面路由
  
  // 分析状态
  isAnalyzing: boolean;
  analysisResults: AnalysisResult[];
  currentCardIndex: number;
  currentCardLevel: CardLevel; // 当前卡片的等级
  lastAnalyzedPath: string;
  
  // 进度状态
  estimatedDuration: number;
  progressStartTime: number | null;
  
  // 卡片队列状态
  cardQueue: Card[];
  currentBatchIndex: number;
  hasMoreCards: boolean;
  /** 当次分析总量与当前批次 ID，用于埋点与清理日志 */
  batchInfo: {
    total_cards?: number;
    total_batches?: number;
    current_batch_start?: number;
    run_id?: string;
    batch_id?: string;
    batch_size?: number;
    generated_cards_recommended_mb?: number;
  } | null;

  // 脱碳贡献详情上下文（从脱碳卡片跳转时传入）
  contributionContext: { selectedSizeMb: number; carbonG: number; cardLevel?: CardLevel } | null;
  
  // 当前查看详情的卡片 group_id
  currentDetailCardGroupId: string | null;

  /**
   * 脱碳卡片页的本地交互缓存（用于跨页面返回时保持一致）
   * - key 为 group_id
   * - 由于页面切换会卸载组件，这里放在全局 store 里避免丢失
   */
  cardSelectedPathsByGroupId: Record<string, string[]>;
  equivalentIdByGroupId: Record<string, number>;
  
  // Actions
  toggleExpand: () => void;
  setCurrentStep: (step: number) => void;
  setSelectedMode: (mode: AnalysisMode) => void;
  setCurrentPage: (page: PageRoute) => void;
  goBack: () => void; // 返回到上一个页面
  setAnalyzing: (analyzing: boolean) => void;
  setAnalysisResults: (results: AnalysisResult[]) => void;
  setCurrentCardIndex: (index: number) => void;
  setCurrentCardLevel: (level: CardLevel) => void; // 设置当前卡片等级
  setLastAnalyzedPath: (path: string) => void;
  setEstimatedDuration: (duration: number) => void;
  setProgressStartTime: (time: number | null) => void;
  resetAnalysis: () => void;
  
  // 卡片队列 Actions
  setCardQueue: (cards: Card[]) => void;
  setCurrentBatchIndex: (index: number) => void;
  setHasMoreCards: (hasMore: boolean) => void;
  setBatchInfo: (info: AppState['batchInfo']) => void;
  setContributionContext: (ctx: { selectedSizeMb: number; carbonG: number; cardLevel?: CardLevel } | null) => void;
  setCurrentDetailCardGroupId: (groupId: string | null) => void;
  setCardSelectedPaths: (groupId: string, paths: string[]) => void;
  toggleCardSelectedPath: (groupId: string, path: string) => void;
  removeCardLocalCache: (groupId: string) => void;
  setEquivalentIdForGroup: (groupId: string, equivalentId: number) => void;
  loadCardBatch: (next?: boolean) => Promise<void>;
  /** 返回 { batch_index } 供清理日志使用；pathsToDelete 为用户选中的要删除的文件路径 */
  markCardCleaned: (groupId: string, pathsToDelete?: string[]) => Promise<{ batch_index?: number } | void>;
  markCardIgnored: (groupId: string) => Promise<void>;
}

export const useAppStore = create<AppState>((set) => ({
  // 初始状态
  isExpanded: false,
  currentStep: 1,
  selectedMode: 'similar',
  currentPage: 'folder-selection',
  previousPage: null,
  isAnalyzing: false,
  analysisResults: [],
  currentCardIndex: 0,
  currentCardLevel: 'E', // 默认 E 级
  lastAnalyzedPath: '',
  estimatedDuration: 0,
  progressStartTime: null,
  
  // 卡片队列初始状态
  cardQueue: [],
  currentBatchIndex: 0,
  hasMoreCards: false,
  batchInfo: null,
  contributionContext: null,
  currentDetailCardGroupId: null,
  cardSelectedPathsByGroupId: {},
  equivalentIdByGroupId: {},

  // Actions
  toggleExpand: () => set((state) => ({ isExpanded: !state.isExpanded })),
  setCurrentStep: (step) => set({ currentStep: step }),
  setSelectedMode: (mode) => set({ selectedMode: mode }),
  setCurrentPage: (page) => set((state) => {
    // 权限守卫：实验组 C 禁用部分页面（脱碳卡片/个人成就/社群等）
    const experimentGroup = useConfigStore.getState().config?.experiment_group || 'A';
    const nextPage: PageRoute = (hasRouteAccess(page, experimentGroup) ? page : 'settings') as PageRoute;

    // 如果切换的页面与当前页面不同，记录当前页面为 previousPage
    if (state.currentPage !== nextPage) {
      return {
        currentPage: nextPage,
        previousPage: state.currentPage,
      };
    }
    return { currentPage: nextPage };
  }),
  goBack: () => set((state) => {
    // 如果有 previousPage，返回到 previousPage，否则返回到默认页面
    const targetPage = state.previousPage || 'folder-selection';
    return {
      currentPage: targetPage,
      previousPage: null, // 返回后清空 previousPage
    };
  }),
  setAnalyzing: (analyzing) => set({ isAnalyzing: analyzing }),
  setAnalysisResults: (results) => set({ analysisResults: results }),
  setCurrentCardIndex: (index) => set({ currentCardIndex: index }),
  setCurrentCardLevel: (level) => set({ currentCardLevel: level }),
  setLastAnalyzedPath: (path) => set({ lastAnalyzedPath: path }),
  setEstimatedDuration: (duration) => set({ estimatedDuration: duration }),
  setProgressStartTime: (time) => set({ progressStartTime: time }),
  resetAnalysis: () => set({
    isAnalyzing: false,
    analysisResults: [],
    currentCardIndex: 0,
    currentCardLevel: 'E',
    estimatedDuration: 0,
    progressStartTime: null,
  }),
  
  // 卡片队列 Actions
  setCardQueue: (cards) => set({ cardQueue: cards }),
  setCurrentBatchIndex: (index) => set({ currentBatchIndex: index }),
  setHasMoreCards: (hasMore) => set({ hasMoreCards: hasMore }),
  setBatchInfo: (info) => set({ batchInfo: info }),
  setContributionContext: (ctx) => set({ contributionContext: ctx }),
  setCurrentDetailCardGroupId: (groupId) => set({ currentDetailCardGroupId: groupId }),
  setCardSelectedPaths: (groupId, paths) =>
    set((state) => ({
      cardSelectedPathsByGroupId: {
        ...state.cardSelectedPathsByGroupId,
        [groupId]: Array.from(new Set(paths.filter(Boolean))),
      },
    })),
  toggleCardSelectedPath: (groupId, path) =>
    set((state) => {
      if (!groupId || !path) return {};
      const current = state.cardSelectedPathsByGroupId[groupId] ?? [];
      const setPaths = new Set(current);
      if (setPaths.has(path)) setPaths.delete(path);
      else setPaths.add(path);
      return {
        cardSelectedPathsByGroupId: {
          ...state.cardSelectedPathsByGroupId,
          [groupId]: Array.from(setPaths),
        },
      };
    }),
  removeCardLocalCache: (groupId) =>
    set((state) => {
      if (!groupId) return {};
      const { [groupId]: _a, ...restSel } = state.cardSelectedPathsByGroupId;
      const { [groupId]: _b, ...restEq } = state.equivalentIdByGroupId;
      return { cardSelectedPathsByGroupId: restSel, equivalentIdByGroupId: restEq };
    }),
  setEquivalentIdForGroup: (groupId, equivalentId) =>
    set((state) => ({
      equivalentIdByGroupId: {
        ...state.equivalentIdByGroupId,
        [groupId]: equivalentId,
      },
    })),
  loadCardBatch: async (next?: boolean) => {
    try {
      const { getCurrentBatch } = await import('../services/cardService');
      const batch = await getCurrentBatch(next);
      const bi = batch.batch_info;
      // 记录本批“展示给用户”的卡片元信息（用于埋点 summary 计算）
      try {
        const { recordGeneratedCardsFromBatch } = await import('../services/analyticsService');
        recordGeneratedCardsFromBatch(batch.cards as any[], { batch_id: (bi as any).batch_id, batch_size: (bi as any).batch_size });
      } catch {
        // ignore
      }
      const statuses = (batch.cards ?? []).map((c: { status?: string }) => c?.status);
      // #region agent log
      fetch('http://127.0.0.1:7242/ingest/e5a1ce8b-994c-470e-9288-ebf6f5f71169', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ location: 'appStore.loadCardBatch', message: 'batch loaded', data: { next, batch_len: batch.cards?.length ?? 0, has_more: bi.has_more, current_batch_start: bi.current_batch_start, statuses }, timestamp: Date.now(), sessionId: 'debug-session', hypothesisId: 'H3,H4' }) }).catch(() => {});
      // #endregion agent log
      set({ 
        cardQueue: batch.cards,
        hasMoreCards: bi.has_more,
        currentBatchIndex: 0,
        batchInfo: (bi.total_cards != null || bi.total_batches != null || bi.current_batch_start != null || (bi as any).batch_id != null || (bi as any).run_id != null)
          ? {
              total_cards: bi.total_cards,
              total_batches: bi.total_batches,
              current_batch_start: bi.current_batch_start,
              run_id: (bi as any).run_id,
              batch_id: (bi as any).batch_id,
              batch_size: (bi as any).batch_size,
              generated_cards_recommended_mb: (bi as any).generated_cards_recommended_mb,
            }
          : null,
      });
    } catch (error) {
      console.error('加载卡片批次失败:', error);
    }
  },
  markCardCleaned: async (groupId, pathsToDelete) => {
    try {
      const cardService = await import('../services/cardService');
      const result = await cardService.markCardCleaned(groupId, pathsToDelete);
      // 仅刷新当前批（不推进），用于更新本批 5 张的状态
      const batch = await cardService.getCurrentBatch();
      const statuses = (batch.cards ?? []).map((c: { status?: string }) => c?.status);
      const bi = batch.batch_info;
      try {
        const { recordGeneratedCardsFromBatch } = await import('../services/analyticsService');
        recordGeneratedCardsFromBatch(batch.cards as any[], { batch_id: (bi as any).batch_id, batch_size: (bi as any).batch_size });
      } catch {
        // ignore
      }
      // #region agent log
      fetch('http://127.0.0.1:7242/ingest/e5a1ce8b-994c-470e-9288-ebf6f5f71169', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ location: 'appStore.markCardCleaned', message: 'after refresh', data: { groupId, batch_len: batch.cards?.length ?? 0, statuses }, timestamp: Date.now(), sessionId: 'debug-session', hypothesisId: 'H2,H4' }) }).catch(() => {});
      // #endregion agent log
      set({ 
        cardQueue: batch.cards,
        hasMoreCards: bi.has_more,
        batchInfo: (bi.total_cards != null || bi.total_batches != null || bi.current_batch_start != null || (bi as any).batch_id != null || (bi as any).run_id != null)
          ? {
              total_cards: bi.total_cards,
              total_batches: bi.total_batches,
              current_batch_start: bi.current_batch_start,
              run_id: (bi as any).run_id,
              batch_id: (bi as any).batch_id,
              batch_size: (bi as any).batch_size,
              generated_cards_recommended_mb: (bi as any).generated_cards_recommended_mb,
            }
          : null,
      });
      // 通知“个人成就”等页面刷新统计数据（联动清理行为）
      try {
        if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
          window.dispatchEvent(new Event('cleaning-stats-changed'));
        }
      } catch {}
      return result;
    } catch (error) {
      console.error('标记卡片为已清理失败:', error);
      throw error;
    }
  },
  markCardIgnored: async (groupId) => {
    try {
      const { markCardIgnored } = await import('../services/cardService');
      await markCardIgnored(groupId);
      // 重新加载批次
      const { getCurrentBatch } = await import('../services/cardService');
      const batch = await getCurrentBatch();
      const statuses = (batch.cards ?? []).map((c: { status?: string }) => c?.status);
      const bi = batch.batch_info;
      try {
        const { recordGeneratedCardsFromBatch } = await import('../services/analyticsService');
        recordGeneratedCardsFromBatch(batch.cards as any[], { batch_id: (bi as any).batch_id, batch_size: (bi as any).batch_size });
      } catch {
        // ignore
      }
      // #region agent log
      fetch('http://127.0.0.1:7242/ingest/e5a1ce8b-994c-470e-9288-ebf6f5f71169', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ location: 'appStore.markCardIgnored', message: 'after refresh', data: { groupId, batch_len: batch.cards?.length ?? 0, statuses }, timestamp: Date.now(), sessionId: 'debug-session', hypothesisId: 'H2,H4' }) }).catch(() => {});
      // #endregion agent log
      set({ 
        cardQueue: batch.cards,
        hasMoreCards: bi.has_more,
        batchInfo: (bi.total_cards != null || bi.total_batches != null || bi.current_batch_start != null || (bi as any).batch_id != null || (bi as any).run_id != null)
          ? {
              total_cards: bi.total_cards,
              total_batches: bi.total_batches,
              current_batch_start: bi.current_batch_start,
              run_id: (bi as any).run_id,
              batch_id: (bi as any).batch_id,
              batch_size: (bi as any).batch_size,
              generated_cards_recommended_mb: (bi as any).generated_cards_recommended_mb,
            }
          : null,
      });
    } catch (error) {
      console.error('标记卡片为已忽略失败:', error);
      throw error;
    }
  },
}));
