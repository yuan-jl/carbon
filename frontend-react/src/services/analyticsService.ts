/**
 * 埋点服务
 * 实现埋点事件发送功能
 */

import { useConfigStore } from '@/stores/configStore';

// 事件对象类型（部分字段，sendEvent 会自动补充）
interface PartialAnalyticsEvent {
  event_name: string;
  user_id?: string;
  ts?: string;
  experiment_group?: 'A' | 'B' | 'C';
  [key: string]: any;
}

// 统计数据结构
interface AnalyticsStatistics {
  user_id: string;
  experiment_group: 'A' | 'B' | 'C';
  last_updated: string;
  events: {
    ui_floatball_open: number;
    ui_floatball_nav_click: {
      folder_select: number;
      cards: number;
      personal: number;
      community: number;
      settings: number;
    };
    ui_card_feed_impression: {
      count: number;
      total_batches: number;
      total_cards: number;
      /** 系统生成的全部卡片建议清理总大小（MB），按 group_id 去重聚合 label=delete */
      generated_cards_recommended_mb?: number;
    };
    ui_card_action_click: {
      clean: number;
      ignore: number;
      click_clean_by_category?: { duplicate: number; process: number; history: number; similar: number };
      click_ignore_by_category?: { duplicate: number; process: number; history: number; similar: number };
    };
    ui_card_detail_open: {
      duplicate: number;
      process: number;
      history: number;
      similar: number;
    };
    ui_personal_page_impression: number;
    ui_personal_page_refresh: {
      count: number;
      total_metrics_files: number;
    };
    ui_community_page_impression: number;
    exp_daily_scan_run: {
      count: number;
      total_duration_ms: number;
      avg_duration_ms: number;
    };
    /**
     * 详情页交互（FileDetails / FileDetailsSimilar 统一统计）
     * 说明：
     * - 这两类交互不写入 card_interaction_log，避免影响 interacted_cards_n 等统计口径
     */
    ui_detail_back_click: {
      count: number;
      by_page: { file_details: number; file_details_similar: number };
    };
    ui_detail_select_toggle: {
      count: number;
      select_n: number;
      unselect_n: number;
      by_page: { file_details: number; file_details_similar: number };
    };
  };
}

// 生成/获取用户 ID：优先使用设置中的实验编号，与分析导出中的 user_id 一致
export const generateUserId = (): string => {
  const config = useConfigStore.getState().config;
  const nickname = (config?.nickname ?? '').toString().trim();
  if (nickname) {
    localStorage.setItem('analytics_user_id', nickname);
    return nickname;
  }
  const storedId = localStorage.getItem('analytics_user_id');
  if (storedId) {
    return storedId;
  }
  const newId = `user_${Math.random().toString(36).substr(2, 9)}`;
  localStorage.setItem('analytics_user_id', newId);
  return newId;
};

// 获取实验信息
const getExperimentInfo = () => {
  const configStore = useConfigStore.getState();
  return {
    experiment_group: (configStore.config?.experiment_group || 'A') as 'A' | 'B' | 'C'
  };
};

// 创建初始统计数据结构
const createInitialStatistics = (userId: string, experimentGroup: 'A' | 'B' | 'C'): AnalyticsStatistics => {
  return {
    user_id: userId,
    experiment_group: experimentGroup,
    last_updated: new Date().toISOString(),
    events: {
      ui_floatball_open: 0,
      ui_floatball_nav_click: {
        folder_select: 0,
        cards: 0,
        personal: 0,
        community: 0,
        settings: 0,
      },
      ui_card_feed_impression: {
        count: 0,
        total_batches: 0,
        total_cards: 0,
        generated_cards_recommended_mb: 0,
      },
      ui_card_action_click: {
        clean: 0,
        ignore: 0,
        click_clean_by_category: { duplicate: 0, process: 0, history: 0, similar: 0 },
        click_ignore_by_category: { duplicate: 0, process: 0, history: 0, similar: 0 },
      },
      ui_card_detail_open: {
        duplicate: 0,
        process: 0,
        history: 0,
        similar: 0,
      },
      ui_personal_page_impression: 0,
      ui_personal_page_refresh: {
        count: 0,
        total_metrics_files: 0,
      },
      ui_community_page_impression: 0,
      exp_daily_scan_run: {
        count: 0,
        total_duration_ms: 0,
        avg_duration_ms: 0,
      },
      ui_detail_back_click: {
        count: 0,
        by_page: { file_details: 0, file_details_similar: 0 },
      },
      ui_detail_select_toggle: {
        count: 0,
        select_n: 0,
        unselect_n: 0,
        by_page: { file_details: 0, file_details_similar: 0 },
      },
    },
  };
};

// 发送埋点事件（统计式存储）
const sendEvent = (event: PartialAnalyticsEvent): void => {
  try {
    const userId = event.user_id || generateUserId();
    const experimentGroup = event.experiment_group || getExperimentInfo().experiment_group;
    
    // 读取现有统计数据
    const statsStr = localStorage.getItem('analytics_statistics');
    let stats: AnalyticsStatistics = statsStr 
      ? JSON.parse(statsStr)
      : createInitialStatistics(userId, experimentGroup);
    
    stats.user_id = userId;
    stats.experiment_group = experimentGroup;
    stats.last_updated = new Date().toISOString();
    ensureByCategory(stats);
    ensureDetailStats(stats);

    // 根据事件类型更新统计
    const eventName = event.event_name;
    
    switch (eventName) {
      case 'ui_floatball_open':
        stats.events.ui_floatball_open++;
        break;
        
      case 'ui_floatball_nav_click':
        const navTarget = (event as any).nav_target as keyof typeof stats.events.ui_floatball_nav_click;
        if (navTarget && navTarget in stats.events.ui_floatball_nav_click) {
          stats.events.ui_floatball_nav_click[navTarget]++;
        }
        break;
        
      case 'ui_card_feed_impression': {
        const ev = event as any;
        const batchId = String(ev.batch_id || '');
        const lastKey = 'analytics_last_impression_batch_id';
        if (batchId) {
          try {
            const last = localStorage.getItem(lastKey) || '';
            if (batchId !== last) {
              stats.events.ui_card_feed_impression.count++;
              localStorage.setItem(lastKey, batchId);
            }
          } catch {
            stats.events.ui_card_feed_impression.count++;
          }
        } else {
          // 兜底：缺少 batch_id 仍计数
          stats.events.ui_card_feed_impression.count++;
        }
        if (ev.total_batches != null) {
          stats.events.ui_card_feed_impression.total_batches = ev.total_batches;
        }
        if (ev.total_cards != null) {
          stats.events.ui_card_feed_impression.total_cards = ev.total_cards;
        }
        if (ev.generated_cards_recommended_mb != null) {
          (stats.events.ui_card_feed_impression as any).generated_cards_recommended_mb = ev.generated_cards_recommended_mb;
        }
        break;
      }
        
      case 'ui_card_action_click': {
        const ev = event as any;
        const action = ev.action;
        const cat = ev.redundant_category as keyof { duplicate: number; process: number; history: number; similar: number } | undefined;
        if (action === 'clean') {
          stats.events.ui_card_action_click.clean++;
          if (cat && stats.events.ui_card_action_click.click_clean_by_category && cat in stats.events.ui_card_action_click.click_clean_by_category) {
            stats.events.ui_card_action_click.click_clean_by_category[cat]++;
          }
        } else if (action === 'ignore') {
          stats.events.ui_card_action_click.ignore++;
          if (cat && stats.events.ui_card_action_click.click_ignore_by_category && cat in stats.events.ui_card_action_click.click_ignore_by_category) {
            stats.events.ui_card_action_click.click_ignore_by_category[cat]++;
          }
        }
        appendCardInteractionLogFromEvent(userId, experimentGroup, ev, action);
        break;
      }
        
      case 'ui_card_detail_open': {
        const ev = event as any;
        const category = ev.redundant_category as keyof typeof stats.events.ui_card_detail_open;
        if (category && category in stats.events.ui_card_detail_open) {
          stats.events.ui_card_detail_open[category]++;
        }
        appendCardInteractionLogFromEvent(userId, experimentGroup, ev, 'detail_open');
        break;
      }
        
      case 'ui_personal_page_impression':
        stats.events.ui_personal_page_impression++;
        break;
        
      case 'ui_personal_page_refresh':
        stats.events.ui_personal_page_refresh.count++;
        const metricsFiles = (event as any).metrics_files_used_n || 0;
        stats.events.ui_personal_page_refresh.total_metrics_files += metricsFiles;
        break;
        
      case 'ui_community_page_impression':
        stats.events.ui_community_page_impression++;
        break;
        
      case 'exp_daily_scan_run':
        stats.events.exp_daily_scan_run.count++;
        const duration = (event as any).scan_duration_ms || 0;
        stats.events.exp_daily_scan_run.total_duration_ms += duration;
        stats.events.exp_daily_scan_run.avg_duration_ms = 
          stats.events.exp_daily_scan_run.total_duration_ms / stats.events.exp_daily_scan_run.count;
        break;

      case 'ui_detail_back_click': {
        stats.events.ui_detail_back_click.count++;
        const page = String((event as any).page || '');
        if (page === 'file-details') stats.events.ui_detail_back_click.by_page.file_details++;
        else if (page === 'file-details-similar') stats.events.ui_detail_back_click.by_page.file_details_similar++;
        break;
      }

      case 'ui_detail_select_toggle': {
        stats.events.ui_detail_select_toggle.count++;
        const page = String((event as any).page || '');
        if (page === 'file-details') stats.events.ui_detail_select_toggle.by_page.file_details++;
        else if (page === 'file-details-similar') stats.events.ui_detail_select_toggle.by_page.file_details_similar++;
        const checkedAfter = Boolean((event as any).checked_after);
        if (checkedAfter) stats.events.ui_detail_select_toggle.select_n++;
        else stats.events.ui_detail_select_toggle.unselect_n++;
        break;
      }
    }

    // 追加 UI 明细事件（用于按天聚合 ui_summary；避免只靠累计计数）
    try {
      const name = String(eventName || '');
      const shouldLog =
        name === 'ui_floatball_open' ||
        name === 'ui_floatball_nav_click' ||
        name === 'ui_personal_page_impression' ||
        name === 'ui_community_page_impression' ||
        name === 'ui_personal_page_refresh' ||
        name === 'exp_daily_scan_run' ||
        name === 'ui_detail_back_click' ||
        name === 'ui_detail_select_toggle' ||
        name === 'ui_card_feed_impression';
      if (shouldLog) {
        const eventId = typeof crypto !== 'undefined' && crypto.randomUUID
          ? crypto.randomUUID()
          : `u_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
        const entry: UiEventLogEntry = {
          user_id: userId,
          event_id: eventId,
          event_time: new Date().toISOString(),
          event_name: name,
          experiment_group: experimentGroup,
          ...(event as any),
        };
        const raw = localStorage.getItem(UI_EVENT_LOG_KEY);
        const list: UiEventLogEntry[] = raw ? JSON.parse(raw) : [];
        list.push(entry);
        localStorage.setItem(UI_EVENT_LOG_KEY, JSON.stringify(list));
      }
    } catch {
      // ignore
    }
    
    // 保存统计数据
    localStorage.setItem('analytics_statistics', JSON.stringify(stats));
    
    // 控制台输出（调试用）
    console.log('Analytics Statistics Updated:', stats);
    
  } catch (error) {
    console.error('Failed to update analytics statistics:', error);
  }
};

// 悬浮球打开事件
export const trackFloatballOpen = (): void => {
  sendEvent({
    event_name: 'ui_floatball_open'
  });
};

// 悬浮球导航点击事件
export const trackFloatballNavClick = (navTarget: 'folder_select' | 'cards' | 'personal' | 'community' | 'settings'): void => {
  sendEvent({
    event_name: 'ui_floatball_nav_click',
    nav_target: navTarget
  });
};

// 卡片批次曝光事件
// 仅当 batch_id 与上一批不同时曝光次数 +1；totalBatches/totalCards 来自接口，覆盖不累加
export const trackCardFeedImpression = (
  batchId: string,
  batchSize: number,
  totalBatches?: number,
  totalCards?: number,
  generatedCardsRecommendedMb?: number
): void => {
  sendEvent({
    event_name: 'ui_card_feed_impression',
    batch_id: batchId,
    batch_size: batchSize,
    total_batches: totalBatches,
    total_cards: totalCards,
    generated_cards_recommended_mb: generatedCardsRecommendedMb,
  });
};

// 卡片操作点击事件（group_id 即当前卡片 ID；可选 batch_id/batch_size/redundant_category 用于 card_interaction_log 与 by_category）
export const trackCardActionClick = (
  action: 'clean' | 'ignore',
  groupId: string,
  expectedEffectMb?: number,
  expectedFilesN?: number,
  redundantCategory?: 'duplicate' | 'process' | 'history' | 'similar',
  batchId?: string,
  batchSize?: number
): void => {
  sendEvent({
    event_name: 'ui_card_action_click',
    action,
    group_id: groupId,
    expected_effect_mb: expectedEffectMb,
    expected_files_n: expectedFilesN,
    redundant_category: redundantCategory,
    batch_id: batchId,
    batch_size: batchSize ?? 5,
  });
};

// 卡片详情打开事件（用于 card_interaction_log）
export const trackCardDetailOpen = (
  redundantCategory: 'duplicate' | 'process' | 'history' | 'similar',
  groupId: string,
  batchId?: string,
  batchSize?: number
): void => {
  sendEvent({
    event_name: 'ui_card_detail_open',
    redundant_category: redundantCategory,
    group_id: groupId,
    batch_id: batchId,
    batch_size: batchSize ?? 5,
  });
};

// 个人成就页曝光事件
export const trackPersonalPageImpression = (): void => {
  sendEvent({
    event_name: 'ui_personal_page_impression'
  });
};

// 个人成就页数据刷新事件
export const trackPersonalPageRefresh = (
  rangeStart: string,
  rangeEnd: string,
  metricsFilesUsedN: number,
  latestMetricsFilename: string,
  snapshotHash: string
): void => {
  sendEvent({
    event_name: 'ui_personal_page_refresh',
    range_type: 'today_and_week',
    range_start: rangeStart,
    range_end: rangeEnd,
    metrics_files_used_n: metricsFilesUsedN,
    latest_metrics_filename: latestMetricsFilename,
    snapshot_hash: snapshotHash
  });
};

// 社群页曝光事件
export const trackCommunityPageImpression = (): void => {
  sendEvent({
    event_name: 'ui_community_page_impression'
  });
};

// 扫描事件
export const trackScanRun = (scanDurationMs: number, outputFilename: string): void => {
  sendEvent({
    event_name: 'exp_daily_scan_run',
    scan_duration_ms: scanDurationMs,
    output_filename: outputFilename
  });
};

/**
 * 详情页返回按钮点击（FileDetails / FileDetailsSimilar 统一）
 * page 用于合并统计时区分来源，但总数可直接合并。
 */
export const trackDetailBackClick = (
  page: 'file-details' | 'file-details-similar',
  redundantCategory?: 'duplicate' | 'process' | 'history' | 'similar',
  groupId?: string
): void => {
  sendEvent({
    event_name: 'ui_detail_back_click',
    page,
    redundant_category: redundantCategory,
    group_id: groupId,
  });
};

/**
 * 详情页文件勾选切换（checkbox/button）点击
 * - checked_after：点击后是否为选中状态
 * - file_path 可选，用于排查/定位（目前仅统计不落详细日志）
 */
export const trackDetailSelectToggle = (
  page: 'file-details' | 'file-details-similar',
  checkedAfter: boolean,
  redundantCategory?: 'duplicate' | 'process' | 'history' | 'similar',
  groupId?: string,
  filePath?: string
): void => {
  sendEvent({
    event_name: 'ui_detail_select_toggle',
    page,
    checked_after: checkedAfter,
    redundant_category: redundantCategory,
    group_id: groupId,
    file_path: filePath,
  });
};

const CLEANED_FILES_LOG_KEY = 'analytics_cleaned_files_log';
const CLEANING_LOG_KEY = 'analytics_cleaning_log';
const CARD_INTERACTION_LOG_KEY = 'analytics_card_interaction_log';
const FILE_CLEANUP_LOG_KEY = 'analytics_file_cleanup_log';
const GENERATED_CARD_INDEX_KEY = 'analytics_generated_card_index';
const UI_EVENT_LOG_KEY = 'analytics_ui_event_log';
const UI_DAILY_SUMMARY_CACHE_KEY = 'analytics_ui_daily_summary_cache';

/** UI 明细事件（用于按天聚合 ui_summary） */
export interface UiEventLogEntry {
  user_id: string;
  event_id: string;
  event_time: string;
  event_name: string;
  experiment_group: string;
  [key: string]: any;
}

type RedundantCategory = 'duplicate' | 'process' | 'history' | 'similar';

export interface GeneratedCardIndexEntry {
  group_id: string;
  redundant_category: RedundantCategory;
  batch_id: string;
  batch_size: number;
  /** Σ（本 group 内 label=delete 的 size_mb） */
  recommended_delete_mb: number;
}

function computeRecommendedDeleteMbFromCard(card: any): number {
  try {
    const filesMap = card?.group_data?.files;
    if (!filesMap || typeof filesMap !== 'object') return 0;
    const files = Object.values(filesMap) as any[];
    let sum = 0;
    for (const f of files) {
      const label = String(f?.label ?? '').toLowerCase();
      if (label === 'delete' || label === '删除') sum += Number(f?.size_mb) || 0;
    }
    return Math.round(sum * 10000) / 10000;
  } catch {
    return 0;
  }
}

/**
 * 记录“系统生成/实际展示”的卡片元信息（用于 UI summary 的 recommended_mb 等计算）
 * - 以 group_id 去重覆盖写入
 */
export const recordGeneratedCardsFromBatch = (
  cards: any[],
  batchInfo?: { batch_id?: string; batch_size?: number }
): void => {
  try {
    if (!Array.isArray(cards) || cards.length === 0) return;
    const batchId = String(batchInfo?.batch_id || '');
    if (!batchId) return;
    const batchSize = Number(batchInfo?.batch_size || cards.length || 5) || 5;

    const raw = localStorage.getItem(GENERATED_CARD_INDEX_KEY);
    const index: Record<string, GeneratedCardIndexEntry> = raw ? JSON.parse(raw) : {};
    for (const c of cards) {
      const gid = String(c?.group_id ?? '');
      if (!gid) continue;
      const cat = String(c?.group_data?.type || c?.type || 'duplicate') as RedundantCategory;
      index[gid] = {
        group_id: gid,
        redundant_category: cat,
        batch_id: batchId,
        batch_size: batchSize,
        recommended_delete_mb: computeRecommendedDeleteMbFromCard(c),
      };
    }
    localStorage.setItem(GENERATED_CARD_INDEX_KEY, JSON.stringify(index));
  } catch (e) {
    console.error('recordGeneratedCardsFromBatch failed:', e);
  }
};

/** 卡片交互单条（update/1.md card_interaction_log） */
export interface CardInteractionLogEntry {
  user_id: string;
  event_id: string;
  event_time: string;
  batch_id: number | string;
  batch_size: number;
  group_id: string;
  action: 'clean' | 'ignore' | 'detail_open';
  redundant_category: string;
  experiment_group: string;
}

/** 文件清理单条（update/1.md file_cleanup_log） */
export interface FileCleanupLogEntry {
  user_id: string;
  event_id: string;
  event_time: string;
  file_id: string;
  folder_id: string;
  file_name: string;
  file_size_mb: number;
  redundant_category: string;
  group_id: string;
  batch_id: number | string;
  recommend_label: 'keep' | 'delete';
  experiment_group: string;
  /** 说明：非文件内容 hash，仅用于去重/排查 */
  hash: string;
}

function ensureByCategory(stats: AnalyticsStatistics): void {
  const ac = stats.events.ui_card_action_click;
  if (!ac.click_clean_by_category) {
    ac.click_clean_by_category = { duplicate: 0, process: 0, history: 0, similar: 0 };
  }
  if (!ac.click_ignore_by_category) {
    ac.click_ignore_by_category = { duplicate: 0, process: 0, history: 0, similar: 0 };
  }
}

function ensureDetailStats(stats: AnalyticsStatistics): void {
  // 兼容旧 localStorage：补齐新增的详情页统计结构
  if (!stats.events.ui_detail_back_click) {
    (stats.events as any).ui_detail_back_click = {
      count: 0,
      by_page: { file_details: 0, file_details_similar: 0 },
    };
  } else {
    const bc = stats.events.ui_detail_back_click as any;
    if (typeof bc.count !== 'number') bc.count = 0;
    if (!bc.by_page) bc.by_page = { file_details: 0, file_details_similar: 0 };
    if (typeof bc.by_page.file_details !== 'number') bc.by_page.file_details = 0;
    if (typeof bc.by_page.file_details_similar !== 'number') bc.by_page.file_details_similar = 0;
  }

  if (!stats.events.ui_detail_select_toggle) {
    (stats.events as any).ui_detail_select_toggle = {
      count: 0,
      select_n: 0,
      unselect_n: 0,
      by_page: { file_details: 0, file_details_similar: 0 },
    };
  } else {
    const st = stats.events.ui_detail_select_toggle as any;
    if (typeof st.count !== 'number') st.count = 0;
    if (typeof st.select_n !== 'number') st.select_n = 0;
    if (typeof st.unselect_n !== 'number') st.unselect_n = 0;
    if (!st.by_page) st.by_page = { file_details: 0, file_details_similar: 0 };
    if (typeof st.by_page.file_details !== 'number') st.by_page.file_details = 0;
    if (typeof st.by_page.file_details_similar !== 'number') st.by_page.file_details_similar = 0;
  }
}

function appendCardInteractionLogFromEvent(
  userId: string,
  experimentGroup: string,
  ev: Record<string, unknown>,
  action: 'clean' | 'ignore' | 'detail_open'
): void {
  try {
    const groupId = (ev.group_id as string | undefined) || undefined;
    if (!groupId) return;
    const batchId: number | string =
      typeof ev.batch_id === 'number' || typeof ev.batch_id === 'string' ? ev.batch_id : 0;
    const batchSize = typeof ev.batch_size === 'number' ? ev.batch_size : 5;
    const category = (ev.redundant_category as string) || 'duplicate';
    const eventId = typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : `e_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
    const entry: CardInteractionLogEntry = {
      user_id: userId,
      event_id: eventId,
      event_time: new Date().toISOString(),
      batch_id: batchId,
      batch_size: batchSize,
      group_id: groupId,
      action,
      redundant_category: category,
      experiment_group: experimentGroup,
    };
    const raw = localStorage.getItem(CARD_INTERACTION_LOG_KEY);
    const list: CardInteractionLogEntry[] = raw ? JSON.parse(raw) : [];
    list.push(entry);
    localStorage.setItem(CARD_INTERACTION_LOG_KEY, JSON.stringify(list));
  } catch (e) {
    console.error('appendCardInteractionLogFromEvent failed:', e);
  }
}

export interface CleanedFileEntry {
  path: string;
  name?: string;
  size_mb?: number;
  type?: string;
}

export interface CleanedFilesLogEntry {
  group_id: string;
  batch_index?: number;
  files: CleanedFileEntry[];
  cleaned_at: string;
}

/** 清理日志条目（计划约定：batch_id, group_id, files, timestamp；redundant_category 用于 file_cleanup_log） */
export interface CleaningLogEntry {
  batch_id: number | string;
  group_id: string;
  redundant_category?: string;
  files: { path: string; name?: string; size_mb?: number; type?: string; recommend_label?: 'keep' | 'delete' }[];
  timestamp: string;
}

/**
 * 将当次清理记录追加到本地日志（供埋点 zip 导出），并展开写入 file_cleanup_log（update/1.md）
 */
export const appendCleaningLog = (entry: CleaningLogEntry): void => {
  try {
    const raw = localStorage.getItem(CLEANING_LOG_KEY);
    const list: CleaningLogEntry[] = raw ? JSON.parse(raw) : [];
    list.push(entry);
    localStorage.setItem(CLEANING_LOG_KEY, JSON.stringify(list));

    const userId = generateUserId();
    const experimentGroup = getExperimentInfo().experiment_group;
    const category = entry.redundant_category || 'duplicate';
    const eventTime = entry.timestamp;
    const eventIdBase = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `f_${Date.now()}`;
    const fileCleanupRaw = localStorage.getItem(FILE_CLEANUP_LOG_KEY);
    const fileCleanupList: FileCleanupLogEntry[] = fileCleanupRaw ? JSON.parse(fileCleanupRaw) : [];
    for (let i = 0; i < entry.files.length; i++) {
      const f = entry.files[i];
      const path = f.path || '';
      const folderId = path ? path.replace(/[/\\][^/\\]*$/, '') || '' : '';
      const fileName = String(f.name || (path ? path.split(/[/\\]/).pop() : '') || '');
      const recommendLabel = (f.recommend_label === 'keep' ? 'keep' : 'delete') as 'keep' | 'delete';
      const hashInput = `${path}|${fileName}|${String(f.size_mb ?? 0)}|${entry.timestamp}|${String(entry.group_id)}|${String(entry.batch_id)}`;
      fileCleanupList.push({
        user_id: userId,
        event_id: `${eventIdBase}_${i}`,
        event_time: eventTime,
        file_id: path,
        folder_id: folderId,
        file_name: fileName,
        file_size_mb: typeof f.size_mb === 'number' ? f.size_mb : 0,
        redundant_category: category,
        group_id: entry.group_id,
        batch_id: entry.batch_id,
        recommend_label: recommendLabel,
        experiment_group: experimentGroup,
        hash: simpleHash(hashInput),
      });
    }
    localStorage.setItem(FILE_CLEANUP_LOG_KEY, JSON.stringify(fileCleanupList));
  } catch (e) {
    console.error('appendCleaningLog failed:', e);
  }
};

/** 简单稳定 hash（非文件内容 hash；用于去重/排查） */
function simpleHash(input: string): string {
  // FNV-1a 32-bit
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (`00000000${(h >>> 0).toString(16)}`).slice(-8);
}

/**
 * 将当次清理记录追加到本地日志（供埋点 zip 导出）- 兼容旧字段名
 */
export const appendCleanedFilesLog = (entry: CleanedFilesLogEntry): void => {
  try {
    const raw = localStorage.getItem(CLEANED_FILES_LOG_KEY);
    const list: CleanedFilesLogEntry[] = raw ? JSON.parse(raw) : [];
    list.push(entry);
    localStorage.setItem(CLEANED_FILES_LOG_KEY, JSON.stringify(list));
  } catch (e) {
    console.error('appendCleanedFilesLog failed:', e);
  }
};

/**
 * 导出埋点统计数据为zip文件
 * 从localStorage读取统计数据，打包成zip下载
 */
export const exportAnalyticsData = async (): Promise<{ success: boolean; error?: string }> => {
  try {
    const statsStr = localStorage.getItem('analytics_statistics');
    if (!statsStr) {
      return { success: false, error: '暂无埋点统计数据' };
    }
    
    const stats = JSON.parse(statsStr);
    if (!stats.events) {
      return { success: false, error: '暂无埋点统计数据' };
    }
    // 兼容旧版本：导出时也补齐新增字段，确保 zip 内容结构稳定
    try {
      ensureByCategory(stats as AnalyticsStatistics);
      ensureDetailStats(stats as AnalyticsStatistics);
    } catch {
      // ignore
    }

    const JSZip = (await import('jszip')).default;
    const zip = new JSZip();
    
    const now = new Date();
    const timestamp = now.toISOString().replace(/[:.]/g, '-').slice(0, -5);
    const ts = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}_${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}${String(now.getSeconds()).padStart(2, '0')}`;
    const safeUserId = (stats.user_id || 'user').replace(/[^a-zA-Z0-9-]/g, '_');
    const filePrefix = `${safeUserId}_${ts}_`;

    // 仅导出三张表：ui_summary / card_interaction / file_cleanup

    // 用本地时区计算日期键，避免 UTC 跨天导致“第一天数据跑到前一天/后一天”
    const dayFromIso = (iso: string): string => {
      try {
        const d = new Date(String(iso || ''));
        if (Number.isNaN(d.getTime())) return '';
        const y = d.getFullYear();
        const m = String(d.getMonth() + 1).padStart(2, '0');
        const dd = String(d.getDate()).padStart(2, '0');
        return `${y}-${m}-${dd}`;
      } catch {
        return '';
      }
    };
    const extractRunIdFromBatchId = (batchId: string): string => {
      const s = String(batchId || '');
      const m = s.match(/^(.*)_\d+$/);
      return m?.[1] || s;
    };

    let cardInteractionLog: CardInteractionLogEntry[] = [];
    try {
      const raw = localStorage.getItem(CARD_INTERACTION_LOG_KEY);
      cardInteractionLog = raw ? JSON.parse(raw) : [];
    } catch {
      // ignore
    }
    let fileCleanupLog: FileCleanupLogEntry[] = [];
    try {
      const raw = localStorage.getItem(FILE_CLEANUP_LOG_KEY);
      fileCleanupLog = raw ? JSON.parse(raw) : [];
    } catch {
      // ignore
    }

    // 读取 UI 明细事件（按天汇总 floatball/nav/page/scan/详情页等）
    let uiEventLog: UiEventLogEntry[] = [];
    try {
      const raw = localStorage.getItem(UI_EVENT_LOG_KEY);
      uiEventLog = raw ? JSON.parse(raw) : [];
    } catch {
      // ignore
    }

    // generated_card_index：用于 recommended_mb 的兜底与 interacted_cards_recommended_mb 计算
    let generatedIndex: Record<string, GeneratedCardIndexEntry> = {};
    try {
      const raw = localStorage.getItem(GENERATED_CARD_INDEX_KEY);
      generatedIndex = raw ? JSON.parse(raw) : {};
    } catch {
      // ignore
    }

    // 收集所有日期（YYYY-MM-DD）
    const daySet = new Set<string>();
    for (const e of uiEventLog) {
      const d = dayFromIso(String((e as any).event_time || ''));
      if (d) daySet.add(d);
    }
    for (const e of cardInteractionLog) {
      const d = dayFromIso(String((e as any).event_time || ''));
      if (d) daySet.add(d);
    }
    for (const e of fileCleanupLog) {
      const d = dayFromIso(String((e as any).event_time || ''));
      if (d) daySet.add(d);
    }
    const days = Array.from(daySet).sort();

    const emptyByCat = () => ({ duplicate: 0, process: 0, history: 0, similar: 0 });

    const exportGeneratedAt = now.toISOString().replace(/\.\d{3}Z$/, 'Z');

    const dailySummariesNow = days.map((day) => {
      const summaryGeneratedAt = exportGeneratedAt;

      // UI events (当天)
      const uiToday = uiEventLog.filter((e) => dayFromIso(String(e.event_time)) === day);
      const floatballOpenN = uiToday.filter((e) => e.event_name === 'ui_floatball_open').length;
      const navClicks = uiToday.filter((e) => e.event_name === 'ui_floatball_nav_click');
      const nav_click_cards_n = navClicks.filter((e) => e.nav_target === 'cards').length;
      const nav_click_personal_n = navClicks.filter((e) => e.nav_target === 'personal').length;
      const nav_click_community_n = navClicks.filter((e) => e.nav_target === 'community').length;
      const nav_click_settings_n = navClicks.filter((e) => e.nav_target === 'settings').length;
      const nav_click_folder_select_n = navClicks.filter((e) => e.nav_target === 'folder_select').length;
      const personalPageImpressionN = uiToday.filter((e) => e.event_name === 'ui_personal_page_impression').length;
      const communityPageImpressionN = uiToday.filter((e) => e.event_name === 'ui_community_page_impression').length;

      // 旧口径里比较有价值的补充项（按天）
      const scanRuns = uiToday.filter((e) => e.event_name === 'exp_daily_scan_run');
      const scan_run_n = scanRuns.length;
      const scan_avg_duration_ms =
        scanRuns.length > 0
          ? Math.round(scanRuns.reduce((s, e) => s + (Number((e as any).scan_duration_ms) || 0), 0) / scanRuns.length)
          : 0;
      const personalRefresh = uiToday.filter((e) => e.event_name === 'ui_personal_page_refresh');
      const personal_page_refresh_n = personalRefresh.length;
      const personal_page_refresh_total_metrics_files = personalRefresh.reduce(
        (s, e) => s + (Number((e as any).metrics_files_used_n) || 0),
        0
      );
      const detailBack = uiToday.filter((e) => e.event_name === 'ui_detail_back_click').length;
      const detailToggle = uiToday.filter((e) => e.event_name === 'ui_detail_select_toggle');
      const detail_select_toggle_n = detailToggle.length;
      const detail_select_select_n = detailToggle.filter((e) => Boolean((e as any).checked_after)).length;
      const detail_select_unselect_n = detailToggle.filter((e) => !Boolean((e as any).checked_after)).length;

      // card feed impression（当天；按 run_id 聚合，支持一天多次扫描）
      const feed = uiToday.filter((e) => e.event_name === 'ui_card_feed_impression');
      const runAgg: Record<string, { total_cards: number; total_batches: number; recommended_mb: number }> = {};
      for (const ev of feed) {
        const bid = String((ev as any).batch_id || '');
        if (!bid) continue;
        const rid = extractRunIdFromBatchId(bid);
        const tc = Number((ev as any).total_cards) || 0;
        const tb = Number((ev as any).total_batches) || 0;
        const rm = Number((ev as any).generated_cards_recommended_mb) || 0;
        const cur = runAgg[rid] || { total_cards: 0, total_batches: 0, recommended_mb: 0 };
        cur.total_cards = Math.max(cur.total_cards, tc);
        cur.total_batches = Math.max(cur.total_batches, tb);
        cur.recommended_mb = Math.max(cur.recommended_mb, rm);
        runAgg[rid] = cur;
      }
      const generated_cards_n = Object.values(runAgg).reduce((s, e) => s + e.total_cards, 0);
      const generated_card_batches = Object.values(runAgg).reduce((s, e) => s + e.total_batches, 0);
      let generated_cards_recommended_mb = Object.values(runAgg).reduce((s, e) => s + e.recommended_mb, 0);
      if (!generated_cards_recommended_mb && generatedIndex && typeof generatedIndex === 'object') {
        // 兜底：按 run_id（YYYYMMDD_HHMMSS）前缀过滤同一天产生的 batch_id
        const dayPrefix = day.replace(/-/g, '');
        for (const v of Object.values(generatedIndex)) {
          const b = String((v as any).batch_id || '');
          if (b.startsWith(dayPrefix)) generated_cards_recommended_mb += Number((v as any).recommended_delete_mb) || 0;
        }
      }
      generated_cards_recommended_mb = Math.round(generated_cards_recommended_mb * 100) / 100;

      // card_interaction（当天）
      const ciToday = cardInteractionLog.filter((e) => dayFromIso(String((e as any).event_time || '')) === day);
      const interactedBatchIds = new Set(ciToday.map((e) => String((e as any).batch_id || '')).filter(Boolean));
      const interactedGroupIds = new Set(ciToday.map((e) => String(e.group_id || '')).filter(Boolean));

      const clickCleanTotal = ciToday.filter((e) => e.action === 'clean').length;
      const clickIgnoreTotal = ciToday.filter((e) => e.action === 'ignore').length;
      const detailOpenTotal = ciToday.filter((e) => e.action === 'detail_open').length;

      const cleanByCat = emptyByCat();
      const ignoreByCat = emptyByCat();
      const detailByCat = emptyByCat();
      for (const e of ciToday) {
        const cat = String((e as any).redundant_category || 'duplicate') as keyof ReturnType<typeof emptyByCat>;
        if (e.action === 'clean' && cat in cleanByCat) (cleanByCat as any)[cat]++;
        if (e.action === 'ignore' && cat in ignoreByCat) (ignoreByCat as any)[cat]++;
        if (e.action === 'detail_open' && cat in detailByCat) (detailByCat as any)[cat]++;
      }

      // interacted_cards_recommended_mb：按 interacted group_id 求和（若缺失则为 0）
      let interacted_cards_recommended_mb = 0;
      for (const gid of interactedGroupIds) {
        const v = (generatedIndex as any)?.[gid];
        if (v) interacted_cards_recommended_mb += Number(v.recommended_delete_mb) || 0;
      }
      interacted_cards_recommended_mb = Math.round(interacted_cards_recommended_mb * 100) / 100;

      // file_cleanup（当天）
      const fcToday = fileCleanupLog.filter((e) => dayFromIso(String((e as any).event_time || '')) === day);
      const cleaned_redundant_files_n = fcToday.length;
      const cleaned_redundant_mb = Math.round(fcToday.reduce((s, e) => s + (Number((e as any).file_size_mb) || 0), 0) * 100) / 100;
      const active_clean_days = cleaned_redundant_files_n > 0 ? 1 : 0;

      return {
        // 额外字段：统计日期（本地日历日），用于一份 ui_summary.json 输出多天时定位
        stat_date: day,
        // A 基本信息
        user_id: stats.user_id || '',
        experiment_group: stats.experiment_group || 'A',
        summary_generated_at: summaryGeneratedAt,

        // B 内容暴露
        generated_card_batches,
        generated_cards_n,
        generated_cards_recommended_mb,
        interacted_card_batches: interactedBatchIds.size,
        interacted_cards_n: interactedGroupIds.size,
        interacted_cards_recommended_mb,

        // C 卡片交互
        click_clean_total: clickCleanTotal,
        click_clean_by_category: cleanByCat,
        click_ignore_total: clickIgnoreTotal,
        click_ignore_by_category: ignoreByCat,
        detail_open_total: detailOpenTotal,
        detail_open_by_category: detailByCat,

        // D 页面使用情况
        floatball_open_n: floatballOpenN,
        nav_click_cards_n,
        nav_click_personal_n,
        nav_click_community_n,
        nav_click_settings_n,
        nav_click_folder_select_n,
        personal_page_impression_n: personalPageImpressionN,
        community_page_impression_n: communityPageImpressionN,

        // E 实际清理行为结果（这里按天汇总；跨天/跨周可再二次聚合）
        cleaned_redundant_files_n,
        cleaned_redundant_mb,
        active_clean_days,

        // 旧口径里“比较有用但新表没写”的补充字段（可忽略）
        scan_run_n,
        scan_avg_duration_ms,
        personal_page_refresh_n,
        personal_page_refresh_total_metrics_files,
        detail_back_click_n: detailBack,
        detail_select_toggle_n,
        detail_select_select_n,
        detail_select_unselect_n,
      };
    });

    // 将“按天汇总”写入本地缓存：保证第二天导出也能带上第一天（即使用户忘记第一天导出）
    let mergedByDay: Record<string, any> = {};
    try {
      const raw = localStorage.getItem(UI_DAILY_SUMMARY_CACHE_KEY);
      const cached = raw ? JSON.parse(raw) : null;
      if (Array.isArray(cached)) {
        for (const r of cached) {
          const k = String((r as any).stat_date || '');
          if (k) mergedByDay[k] = r;
        }
      } else if (cached && typeof cached === 'object') {
        mergedByDay = { ...(cached as Record<string, any>) };
      }
    } catch {
      // ignore
    }
    for (const r of dailySummariesNow) {
      const k = String((r as any).stat_date || '');
      if (k) mergedByDay[k] = r; // 以最新计算覆盖旧值
    }
    const mergedDailySummaries = Object.keys(mergedByDay)
      .sort()
      .map((k) => mergedByDay[k]);
    try {
      localStorage.setItem(UI_DAILY_SUMMARY_CACHE_KEY, JSON.stringify(mergedDailySummaries));
    } catch {
      // ignore
    }

    // 目标三张表：ui_summary（多行=每天一行，包含历史所有天）
    zip.file(`${filePrefix}ui_summary.json`, JSON.stringify(mergedDailySummaries, null, 2));

    zip.file(`${filePrefix}card_interaction.json`, JSON.stringify(cardInteractionLog, null, 2));

    // file_cleanup.xlsx（按字段导出）
    try {
      const xlsxMod: any = await import('xlsx');
      const XLSX: any = xlsxMod?.utils ? xlsxMod : xlsxMod?.default;
      if (!XLSX?.utils) throw new Error('xlsx module has no utils');
      try {
        const rows = fileCleanupLog.map((e) => ({
          user_id: e.user_id,
          event_id: e.event_id,
          event_time: e.event_time,
          file_id: e.file_id,
          folder_id: e.folder_id,
          file_name: (e as any).file_name ?? '',
          file_size_mb: e.file_size_mb,
          redundant_category: e.redundant_category,
          group_id: e.group_id,
          batch_id: e.batch_id,
          recommend_label: e.recommend_label,
          experiment_group: e.experiment_group,
          hash: (e as any).hash ?? '',
        }));
        const ws = XLSX.utils.json_to_sheet(rows, {
          header: [
            'user_id',
            'event_id',
            'event_time',
            'file_id',
            'folder_id',
            'file_name',
            'file_size_mb',
            'redundant_category',
            'group_id',
            'batch_id',
            'recommend_label',
            'experiment_group',
            'hash',
          ],
        });
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, 'file_cleanup_log');
        const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
        zip.file(`${filePrefix}file_cleanup.xlsx`, out);
      } catch (e) {
        console.error('生成 file_cleanup.xlsx 失败:', e);
      }
    } catch (e) {
      console.error('生成 xlsx 失败（缺少 xlsx 依赖或写入失败）:', e);
      // 保底：只导出 json
    }

    const blob = await zip.generateAsync({ type: 'blob' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${safeUserId}_analytics_${timestamp}.zip`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    
    return { success: true };
  } catch (error) {
    console.error('导出埋点统计数据失败:', error);
    return { success: false, error: error instanceof Error ? error.message : '导出失败' };
  }
};

export default {
  sendEvent,
  trackFloatballOpen,
  trackFloatballNavClick,
  trackCardFeedImpression,
  trackCardActionClick,
  trackCardDetailOpen,
  trackPersonalPageImpression,
  trackPersonalPageRefresh,
  trackCommunityPageImpression,
  trackScanRun,
  trackDetailBackClick,
  trackDetailSelectToggle,
  appendCleaningLog,
  exportAnalyticsData
};