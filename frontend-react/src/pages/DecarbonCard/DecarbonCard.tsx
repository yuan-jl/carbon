/**
 * 脱碳卡片页面
 * 支持 A-E 五种等级样式，通过 theme 配置动态切换
 * 从API加载卡片批次，实现清理/忽略功能
 */
import { useState, useEffect, useMemo, useRef } from 'react';
import { useAppStore } from '../../stores/appStore';
import { trackCardFeedImpression, trackCardActionClick, trackCardDetailOpen, appendCleaningLog } from '@/services/analyticsService';
import Button from '@/components/DecarbonCard/Button';
import FilePreviewItem from '@/components/DecarbonCard/FilePreviewItem';
import { CardLevel, getCardTheme } from '@/components/DecarbonCard/cardThemes';
import { getAnalysisProgress } from '@/services/analysisService';
import { DELETE_REASON_MESSAGES } from '@/data/deleteReasonMessages';
import { getEquivalentById } from '@/data/equivalents';
import { getTierKeyByMb, TIERS } from '@/data/tiers';
import { publicPath } from '@/utils/publicPath';
import './BatchCompleteView.css';

const CARBON_FACTOR = 1.42;
const DECARBON_EXPLANATION_TEMPLATE = '脱碳贡献约{{carbon_g}}gCO2e，我能转化为{{carbon_g}}g生态养分给珊瑚。';
const SUMMARY_MESSAGES = [
  '本鱼饿了，求投喂！',
  '空间告急，派我去吃掉它们吧！',
  '冗余热量超标，我来负责消化！',
  '让我堂堂清道夫一条鱼帮你！',
  '冗余警报，小清申请立即出战！',
  '让我吃掉这些文件吧！',
  '本鱼申请给文件夹瘦身！',
  '存储撑了，急需小清我来消化！',
  '冗余消化不良，我来解决！',
  '文件堆成山，我来吃光光！',
  '清洁时间到，我要上场咯！',
  '垃圾过剩，启动极速清道夫！',
];

const DecarbonCard = () => {
  const {
    setCurrentPage,
    setCurrentCardLevel,
    setContributionContext,
    setCurrentDetailCardGroupId,
    currentCardIndex,
    setCurrentCardIndex,
    isAnalyzing,
    cardQueue,
    hasMoreCards,
    batchInfo,
    loadCardBatch,
    markCardCleaned,
    markCardIgnored,
    // 脱碳卡片交互缓存（用于跨页面返回保持勾选/等价物一致）
    cardSelectedPathsByGroupId,
    setCardSelectedPaths,
    toggleCardSelectedPath,
    equivalentIdByGroupId,
    setEquivalentIdForGroup
  } = useAppStore();

  const [isLoading, setIsLoading] = useState(false);
  const [checkingAnalysis, setCheckingAnalysis] = useState(true);
  const initializedGroups = useRef<Set<string>>(new Set());

  // label 为 "delete" 的文件默认勾选
  useEffect(() => {
    if (!cardQueue?.length) return;
    try {
      const selectionUpdates: [string, string[]][] = [];
      const equivalentUpdates: [string, number][] = [];
      cardQueue.forEach((card: any) => {
        const gid = String(card.group_id ?? '');
        if (!gid || initializedGroups.current.has(gid)) return;
        initializedGroups.current.add(gid);
        const filesMap = card.group_data?.files;
        if (!filesMap || typeof filesMap !== 'object') return;
        const files = Object.values(filesMap) as any[];
        const deletePaths = files
          .filter((f: any) => String(f?.label ?? '').toLowerCase() === 'delete')
          .map((f: any) => f.path)
          .filter(Boolean);
        const deleteMb = files
          .filter((f: any) => String(f?.label ?? '').toLowerCase() === 'delete')
          .reduce((sum: number, f: any) => sum + (Number(f?.size_mb) || 0), 0);
        const totalMb = files.reduce((sum: number, f: any) => sum + (Number(f?.size_mb) || 0), 0);
        const baseMb = deleteMb > 0 ? deleteMb : totalMb;

        // 初始化等价物：按默认选中（delete）大小命中 tier 并随机一次
        try {
          const tierKey = getTierKeyByMb(baseMb);
          const tier = TIERS[tierKey];
          const ids = tier.pick_from_ids;
          const id = ids[Math.floor(Math.random() * ids.length)];
          equivalentUpdates.push([gid, id]);
        } catch (e) {
          // ignore - 兜底在渲染侧处理
        }

        if (deletePaths.length > 0) {
          selectionUpdates.push([gid, deletePaths]);
        }
      });
      if (selectionUpdates.length > 0) {
        for (const [gid, paths] of selectionUpdates) {
          // 若已存在用户交互缓存（比如从详情页返回），不覆盖
          if ((cardSelectedPathsByGroupId?.[gid]?.length ?? 0) === 0) {
            setCardSelectedPaths(gid, paths);
          }
        }
      }
      if (equivalentUpdates.length > 0) {
        for (const [gid, id] of equivalentUpdates) {
          if (equivalentIdByGroupId?.[gid] == null) {
            setEquivalentIdForGroup(gid, id);
          }
        }
      }
    } catch (err) {
      console.error('DecarbonCard init delete selection:', err);
    }
  }, [cardQueue, cardSelectedPathsByGroupId, equivalentIdByGroupId, setCardSelectedPaths, setEquivalentIdForGroup]);

  // 检查分析状态
  useEffect(() => {
    const checkAnalysisStatus = async () => {
      try {
        const progress = await getAnalysisProgress();
        if (progress.running) {
          setCheckingAnalysis(false);
          return;
        }
      } catch (error) {
        console.error('检查分析状态失败:', error);
      }
      setCheckingAnalysis(false);
    };
    
    checkAnalysisStatus();
  }, []);

  // 本批中仅待处理的卡片（清理/忽略后从列表中消失）
  const pendingCards = useMemo(
    () => (cardQueue ?? []).filter((c: any) => c?.status === 'pending'),
    [cardQueue]
  );

  // cardQueue 更新后钳位 currentIndex，避免越界
  useEffect(() => {
    if (pendingCards.length === 0) return;
    const max = Math.max(0, pendingCards.length - 1);
    const next = Math.min(Math.max(0, currentCardIndex), max);
    if (next !== currentCardIndex) setCurrentCardIndex(next);
  }, [cardQueue, pendingCards.length, currentCardIndex, setCurrentCardIndex]);

  // 加载卡片批次
  useEffect(() => {
    // 只在分析完成且队列为空时加载，避免重复调用
    if (!checkingAnalysis && !isAnalyzing && (!cardQueue || cardQueue.length === 0)) {
      loadCardBatch();
    }
  }, [checkingAnalysis, isAnalyzing, loadCardBatch]);

  // 卡片批次曝光事件：仅新批次 +1，传入总批次数、总卡片数、当前批次下标
  useEffect(() => {
    if (cardQueue && cardQueue.length > 0) {
      const cardBatchId =
        batchInfo?.batch_id ||
        (batchInfo?.run_id && batchInfo?.current_batch_start != null
          ? `${batchInfo.run_id}_${batchInfo.current_batch_start}`
          : `batch_${Date.now()}`);
      const cardBatchSize = batchInfo?.batch_size || cardQueue.length;
      trackCardFeedImpression(
        cardBatchId,
        cardBatchSize,
        batchInfo?.total_batches,
        batchInfo?.total_cards,
        batchInfo?.generated_cards_recommended_mb
      );
    }
  }, [cardQueue, batchInfo?.batch_id, batchInfo?.run_id, batchInfo?.batch_size, batchInfo?.total_batches, batchInfo?.total_cards, batchInfo?.current_batch_start]);

  // 当前展示的索引（在待处理列表内钳位）
  const clampedIndex = pendingCards.length > 0 ? Math.min(currentCardIndex, pendingCards.length - 1) : 0;
  // 在任意 return 之前计算当前卡与脱碳等价物依赖，保证 useMemo 每次渲染都执行（遵守 Hooks 规则）
  const currentCard = pendingCards[clampedIndex];
  const groupData = currentCard?.group_data ?? {};
  const groupId = (currentCard?.group_id ?? '') as string;
  const filesMap = groupData.files ?? {};
  const filesList = Object.values(filesMap) as any[];
  const currentSelectedPaths = new Set<string>(cardSelectedPathsByGroupId?.[groupId] ?? []);

  let displayFiles: any[] = [];
  try {
    displayFiles = filesList.map((f: any) => {
      const path = f.path || '';
      const fileName = f.name || (path ? path.split(/[/\\]/).pop() : '未知文件');
      const isUserSelected = currentSelectedPaths.has(path);
      return {
        name: fileName,
        size: `${(f.size_mb || 0).toFixed(1)}MB`,
        date: f.last_touch_time_iso_utc ? new Date(f.last_touch_time_iso_utc).toLocaleDateString('zh-CN') : '未知日期',
        path: path,
        isDir: Boolean(f.is_dir),
        label: String(f.label ?? ''),
        checked: isUserSelected,
        size_mb: f.size_mb || 0
      };
    });
  } catch (error) {
    console.error('Error mapping displayFiles:', error);
  }

  const selectedFiles = displayFiles.filter((f: any) => f.checked);
  const currentCardSelectedSize = selectedFiles.reduce((sum: number, f: any) => sum + (f.size_mb || 0), 0);

  // 底部气泡：按当前卡片选中大小计算脱碳值 + 生态养分模板 + 随机求清理话术
  const speechBubbleText = useMemo(() => {
    const carbon_g_raw = currentCardSelectedSize * CARBON_FACTOR;
    const carbon_g_str = carbon_g_raw < 1 ? carbon_g_raw.toFixed(1) : String(Math.round(carbon_g_raw));
    const filled = DECARBON_EXPLANATION_TEMPLATE.replace(/\{\{carbon_g\}\}/g, carbon_g_str);
    const summary = SUMMARY_MESSAGES[Math.floor(Math.random() * SUMMARY_MESSAGES.length)];
    return `${filled} ${summary}`;
  }, [currentCardSelectedSize, groupId]);

  // 删除理由：按卡片类型随机一句（始终执行，无卡片时用默认 type）
  const deleteReasonSentence = useMemo(() => {
    const type = (groupData.type as string) || 'duplicate';
    const entry = DELETE_REASON_MESSAGES[type];
    const messages = entry?.messages ?? DELETE_REASON_MESSAGES.duplicate.messages;
    return messages[Math.floor(Math.random() * messages.length)];
  }, [groupId, groupData.type]);

  // 脱碳等价物：按当前卡选中 MB 命中 tier（始终执行，无卡片时用 0 MB）
  const carbonEquivalent = useMemo(() => {
    const lockedId = equivalentIdByGroupId?.[groupId];
    const equiv = lockedId != null ? getEquivalentById(lockedId) : undefined;
    if (!equiv) return { copy: '', icon: '' };

    // 避免出现 0：有选中时 qty 至少为 1；未选中则不展示等价物文案/图标
    if (currentCardSelectedSize <= 0) return { copy: '', icon: '' };
    const qty = Math.max(1, Math.ceil(currentCardSelectedSize * equiv.per_mb));
    const copy = equiv.copy.replace('{qty}', String(qty));
    return { copy, icon: equiv.icon };
  }, [groupId, currentCardSelectedSize, equivalentIdByGroupId]);

  const contributionDisplayText =
    carbonEquivalent.copy
      ? `${deleteReasonSentence} ${carbonEquivalent.copy}`
      : deleteReasonSentence;
  const equivalentIconPath = carbonEquivalent.icon
    ? publicPath(`equivalent_icon/${carbonEquivalent.icon}`)
    : publicPath('equivalent_icon/DESK_LAMP.png');

  // 本批 5 张全部处理完：显示「批次已完成」视图；有下一批时显示「下一批」按钮
  const batchFullyProcessed =
    cardQueue != null &&
    cardQueue.length > 0 &&
    cardQueue.every((c: any) => c?.status != null && c.status !== 'pending');
  const showBatchCompleteView = batchFullyProcessed;
  // #region agent log
  if (cardQueue != null && cardQueue.length > 0) {
    const statuses = cardQueue.map((c: any) => c?.status);
    const pendingCount = (cardQueue as any[]).filter((c: any) => c?.status === 'pending').length;
    fetch('http://127.0.0.1:7242/ingest/e5a1ce8b-994c-470e-9288-ebf6f5f71169', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ location: 'DecarbonCard.batchFullyProcessed', message: 'computed', data: { cardQueue_len: cardQueue.length, statuses, pendingCount, batchFullyProcessed }, timestamp: Date.now(), sessionId: 'debug-session', hypothesisId: 'H5' }) }).catch(() => {});
  }
  // #endregion agent log

  // 早期 return：分析中 / 批次完成视图 / 无卡片 / 无当前卡
  if (checkingAnalysis || isAnalyzing) {
    return (
      <div className="min-h-screen w-full flex items-center justify-center">
        <div className="content-stretch flex flex-col gap-[20px] items-center justify-center relative w-full max-w-[600px]" style={{ padding: '20px' }}>
          <div className="app-window-drag-region" aria-hidden="true" />
          <div className="flex flex-col gap-[16px] items-center">
            <div className="h-[60px] relative shrink-0 w-[60px]">
              <svg width="60" height="60" viewBox="0 0 60 60" fill="none" xmlns="http://www.w3.org/2000/svg">
                <circle cx="30" cy="30" r="28" stroke="#4299e1" strokeWidth="3" fill="none" strokeDasharray="175.93" strokeDashoffset="131.95">
                  <animate attributeName="stroke-dashoffset" values="175.93;0;175.93" dur="2s" repeatCount="indefinite" />
                </circle>
              </svg>
            </div>
            <p className="css-ew64yg font-['PingFang SC',sans-serif] font-semibold leading-[normal] not-italic relative shrink-0 text-[18px] text-[color:var(--Labels-Primary,rgba(0,0,0,0.85))]">
              正在分析中，无法访问
            </p>
            <p className="css-ew64yg font-['PingFang SC',sans-serif] font-normal leading-[normal] not-italic relative shrink-0 text-[14px] text-[color:var(--labels-vibrant-use-plus-lighter-darker-secondary,#808080)]">
              请等待分析完成后再查看脱碳卡片
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (showBatchCompleteView) {
    return (
      <div className="min-h-screen w-full flex items-center justify-center">
        <div className="batch-complete-root relative" data-node-id="5-2701">
          <div className="app-window-drag-region" aria-hidden="true" />
          <div className="batch-complete-card">
            <img
              src={publicPath('congratulation_logo/congratulation_logo.svg')}
              alt="congratulation logo"
              className="batch-complete-logo"
            />
            <p className="batch-complete-title">恭喜你!</p>
            <p className="batch-complete-subtitle">完成这组文件脱碳卡片清理</p>
          </div>
          {/* 底部角色提示（布局/对话框与主卡片保持一致） */}
          <div className="content-stretch flex items-center justify-center gap-[10px] relative shrink-0 w-[380px] mt-[10px]" data-node-id="5:2499">
            <div className="grid-cols-[max-content] grid-rows-[max-content] inline-grid items-[start] justify-items-[start] leading-[0] relative shrink-0" data-node-id="5:2500">
              <div className="col-1 flex h-[70px] items-center justify-center ml-0 mt-0 relative row-1 w-[92px] decarbon-agent-fish scale-[1.1]">
                <div className="h-[70px] relative w-[92px]">
                  <img
                    alt=""
                    className="h-full w-full object-contain scale-x-[-1]"
                    src={publicPath('IP/6.png')}
                  />
                </div>
              </div>
            </div>
            <div className="bg-[rgba(246,246,246,0.8)] backdrop-blur-[8px] content-stretch flex items-center px-[20px] py-[14px] relative rounded-[30px] shrink-0 speech-bubble w-[220px] box-border" data-node-id="5:2502">
              {/* 对话气泡左侧尾巴 - 指向角色 */}
              <div
                className="absolute left-[-6px] top-1/2 -translate-y-1/2 w-0 h-0"
                style={{
                  borderTop: '6px solid transparent',
                  borderBottom: '6px solid transparent',
                  borderRight: '6px solid rgba(246,246,246,0.8)',
                }}
              />
              <p className="css-4hzbpn font-['PingFang SC',sans-serif] font-normal leading-[1.8] not-italic relative shrink-0 text-[11px] text-[color:var(--labels-vibrant-use-plus-lighter-darker-primary,#4C4C4C)] w-[180px] text-center" data-node-id="5:2503">
                谢谢你处理完了本组5张卡片！可以休息一下咯～
              </p>
            </div>
          </div>
          {hasMoreCards && (
            <div className="batch-complete-actions">
              <button
                type="button"
                className="batch-complete-btn-next"
                onClick={async () => {
                  setIsLoading(true);
                  try {
                    await loadCardBatch(true);
                    setCurrentCardIndex(0);
                  } finally {
                    setIsLoading(false);
                  }
                }}
                disabled={isLoading}
              >
                {isLoading ? '加载中…' : '下一批'}
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  if (!cardQueue || cardQueue.length === 0) {
    return (
      <div className="min-h-screen w-full flex items-center justify-center">
        <div className="content-stretch flex flex-col gap-[20px] items-center justify-center relative w-full max-w-[600px]" style={{ padding: '20px' }}>
          <div className="app-window-drag-region" aria-hidden="true" />
          <p className="css-ew64yg font-['PingFang SC',sans-serif] font-normal leading-[normal] not-italic relative shrink-0 text-[16px] text-[color:var(--labels-vibrant-use-plus-lighter-darker-secondary,#808080)]">
            暂无待处理卡片
          </p>
        </div>
      </div>
    );
  }

  if (!currentCard) {
    return null;
  }

  // 以下仅在有当前卡片时使用
  const cardLevel: CardLevel = (currentCard.carbon || 'E') as CardLevel;
  const theme = getCardTheme(cardLevel);
  const currentCardSelectedCount = selectedFiles.length;
  const totalFiles = filesList.length;

  const handleToggleFile = (index: number) => {
    const file = displayFiles[index];
    if (!file || !file.path) return;

    // 勾选状态写入全局 store，确保跨页面返回保持一致
    toggleCardSelectedPath(groupId, file.path);
  };

  const redundantCategory = (groupData.type || 'duplicate') as 'duplicate' | 'process' | 'history' | 'similar';
  const handleClean = async () => {
    try {
      const batchIdForLog =
        batchInfo?.batch_id ||
        (batchInfo?.run_id && batchInfo?.current_batch_start != null ? `${batchInfo.run_id}_${batchInfo.current_batch_start}` : undefined);
      trackCardActionClick(
        'clean',
        groupId,
        currentCardSelectedSize,
        currentCardSelectedCount,
        redundantCategory,
        batchIdForLog,
        batchInfo?.batch_size ?? (cardQueue?.length ?? 5)
      );
      setIsLoading(true);
      const pathsToDelete = selectedFiles.map((f: any) => f.path).filter(Boolean);
      const result = await markCardCleaned(currentCard.group_id, pathsToDelete);
      const cleanedBatchId = (result as any)?.batch_id || batchIdForLog || (result?.batch_index != null ? String(result.batch_index) : undefined);
      if (cleanedBatchId) {
        appendCleaningLog({
          batch_id: cleanedBatchId,
          group_id: groupId,
          redundant_category: redundantCategory,
          files: selectedFiles.map((f: any) => ({
            path: f.path,
            name: f.name,
            size_mb: f.size_mb,
            recommend_label: String(f.label || '').toLowerCase() === 'keep' ? 'keep' : 'delete',
          })),
          timestamp: new Date().toISOString(),
        });
      }
      // 不在此处改 currentIndex：store 会刷新 cardQueue，pending 列表收缩，useEffect 会钳位索引
    } catch (error) {
      console.error('清理卡片失败:', error);
      alert('清理失败，请重试');
    } finally {
      setIsLoading(false);
    }
  };

  const handleIgnore = async () => {
    try {
      const batchIdForLog =
        batchInfo?.batch_id ||
        (batchInfo?.run_id && batchInfo?.current_batch_start != null ? `${batchInfo.run_id}_${batchInfo.current_batch_start}` : undefined);
      trackCardActionClick(
        'ignore',
        groupId,
        undefined,
        undefined,
        redundantCategory,
        batchIdForLog,
        batchInfo?.batch_size ?? (cardQueue?.length ?? 5)
      );
      setIsLoading(true);
      await markCardIgnored(currentCard.group_id);
      // 不在此处改 currentIndex：store 会刷新 cardQueue，pending 列表收缩，useEffect 会钳位索引
    } catch (error) {
      console.error('忽略卡片失败:', error);
      alert('忽略失败，请重试');
    } finally {
      setIsLoading(false);
    }
  };

  const handleViewDetails = () => {
    const batchIdForLog =
      batchInfo?.batch_id ||
      (batchInfo?.run_id && batchInfo?.current_batch_start != null ? `${batchInfo.run_id}_${batchInfo.current_batch_start}` : undefined);
    trackCardDetailOpen(
      redundantCategory,
      groupId,
      batchIdForLog,
      batchInfo?.batch_size ?? (cardQueue?.length ?? 5)
    );
    setCurrentCardLevel(cardLevel);
    setCurrentDetailCardGroupId(groupId);
    // 相似文件走专用对比页，其它类型复用通用详情页
    setCurrentPage(redundantCategory === 'similar' ? 'file-details-similar' : 'file-details');
  };

  const handleViewContribution = () => {
    const carbonG = currentCardSelectedSize * CARBON_FACTOR;
    setContributionContext({ selectedSizeMb: currentCardSelectedSize, carbonG, cardLevel: cardLevel });
    setCurrentPage('decarbon-contribution');
  };

  const handlePrev = () => {
    if (pendingCards.length === 0) return;
    const next = currentCardIndex > 0 ? currentCardIndex - 1 : pendingCards.length - 1;
    setCurrentCardIndex(next);
  };

  const handleNext = () => {
    if (pendingCards.length === 0) return;
    const next = currentCardIndex < pendingCards.length - 1 ? currentCardIndex + 1 : 0;
    setCurrentCardIndex(next);
  };
  
  return (
    <div className="min-h-screen w-full flex items-center justify-center">
      <div className="content-stretch flex flex-col gap-[16px] items-center justify-center relative w-full max-w-[600px]" style={{ padding: '20px' }} data-node-id="5:2424">
      {/* 页码指示器 */}
      <div className="bg-[rgba(255,255,255,0.6)] content-stretch flex font-['PingFang SC',sans-serif] font-semibold gap-[4px] items-center justify-center leading-[normal] not-italic px-[20px] py-[3px] relative rounded-[100px] shrink-0 text-[12px] text-[color:var(--Labels-Secondary,rgba(60,60,67,0.6))] self-center" data-node-id="5:2425">
        <p className="css-ew64yg relative shrink-0" data-node-id="5:2426">
          {clampedIndex + 1}
        </p>
        <p className="css-ew64yg relative shrink-0" data-node-id="5:2427">
          /
        </p>
        <p className="css-ew64yg relative shrink-0" data-node-id="5:2428">
          {pendingCards.length}
        </p>
      </div>

      {/* 主卡片区域 */}
      <div className="content-stretch flex gap-[30px] items-center justify-center relative shrink-0 w-full" data-node-id="5:2429">
        {/* 左箭头 */}
        <div 
          onClick={handlePrev}
          className="relative shrink-0 size-[43px] cursor-pointer"
          data-node-id="5:2430"
        >
          <div className="w-full h-full flex items-center justify-center bg-[rgba(255,255,255,0.95)] rounded-full hover:bg-[rgba(255,255,255,0.9)] transition-colors">
            <span className="text-gray-600 text-2xl">‹</span>
          </div>
        </div>

        {/* 主卡片 - 使用主题颜色 */}
        <div 
          className="backdrop-blur-[8.143px] content-stretch flex flex-col gap-[10px] items-center p-[10px] relative rounded-[8px] shrink-0 w-[380px]" 
          style={{ backgroundColor: theme.cardBg }}
          data-node-id="5:2432"
        >
          {/* 卡片标题 */}
          <div 
            className="content-stretch flex font-['PingFang SC',sans-serif] font-semibold gap-[4px] items-center justify-center leading-[normal] not-italic relative shrink-0 w-full app-window-drag-handle" 
            style={{ color: theme.titleColor }}
            data-node-id="5:2433"
          >
            <p className="css-ew64yg relative shrink-0 text-[16px] flex items-center leading-none" data-node-id="5:2434">
              <img
                src={publicPath(theme.emojiSrc)}
                alt={`${cardLevel}级`}
                className="block select-none"
                style={{ height: '1em', width: 'auto' }}
                draggable={false}
              />
            </p>
            <p className="css-ew64yg relative shrink-0 text-[14px]" data-node-id="5:2435">
              {theme.title}
            </p>
            <p className="css-ew64yg relative shrink-0 text-[14px]" data-node-id="5:2436">
              {theme.subtitle}
            </p>
          </div>

          {/* 卡片内容 */}
          <div 
            className="content-stretch flex flex-col gap-[20px] items-start px-[10px] py-[20px] relative rounded-[8px] shrink-0 w-full" 
            style={{ backgroundColor: theme.contentBg }}
            data-node-id="5:2437"
          >
            {/* 重复文件部分 */}
            <div className="content-stretch flex flex-col gap-[4px] items-start relative shrink-0 w-[340px]" data-node-id="5:2438">
              <p className="css-ew64yg font-['PingFang SC',sans-serif] font-semibold leading-[normal] not-italic relative shrink-0 text-[16px] text-[color:var(--Labels-Primary,rgba(0,0,0,0.85))]" data-node-id="5:2439">
                {groupData.type === 'duplicate' ? '重复文件' : 
                 groupData.type === 'process' ? '过程文件' :
                 groupData.type === 'history' ? '历史文件' :
                 groupData.type === 'similar' ? '相似文件' : '冗余文件'}
              </p>
              <div className="content-stretch flex items-center relative shrink-0 w-[336.571px]" data-node-id="5:2440">
                <div className="content-stretch flex font-['PingFang SC',sans-serif] font-normal gap-[14px] items-center leading-[normal] not-italic relative shrink-0 text-[12px] text-[color:var(--labels-vibrant-use-plus-lighter-darker-primary,#4c4c4c)]" data-node-id="5:2441">
                  <div className="content-stretch flex gap-px items-center relative shrink-0" data-node-id="38:1116">
                    <p className="css-ew64yg relative shrink-0" data-node-id="5:2442">
                      选中
                    </p>
                    <p className="css-ew64yg relative shrink-0" data-node-id="5:2443">
                      {currentCardSelectedSize.toFixed(1)}MB
                    </p>
                  </div>
                  <div className="content-stretch flex gap-[1.086px] items-center relative shrink-0" data-node-id="38:1112">
                    <p className="css-ew64yg relative shrink-0" data-node-id="38:1113">
                      {currentCardSelectedCount}/{totalFiles}
                    </p>
                    <p className="css-ew64yg relative shrink-0" data-node-id="38:1114">
                      个文件已选
                    </p>
                  </div>
                </div>
              </div>
            </div>

            {/* 文件预览部分 */}
            <div className="content-stretch flex flex-col gap-[8px] items-start relative shrink-0 w-[340px]" data-node-id="5:2444">
              <div className="content-stretch flex h-[18px] items-end justify-between relative shrink-0 w-full" data-node-id="5:2445">
                <p className="css-ew64yg font-['PingFang SC',sans-serif] font-semibold leading-[normal] not-italic relative shrink-0 text-[12px] text-[color:var(--labels-vibrant-use-plus-lighter-darker-primary,#4c4c4c)]" data-node-id="5:2446">
                  文件预览
                </p>
                <div 
                  className="content-stretch flex gap-[4.343px] items-center relative shrink-0 cursor-pointer hover:opacity-70 transition-opacity" 
                  onClick={handleViewDetails}
                  data-node-id="5:2447"
                >
                  <p className="css-ew64yg font-['PingFang SC',sans-serif] font-normal leading-[normal] not-italic relative shrink-0 text-[10px] text-[color:var(--Labels-Tertiary,rgba(0,0,0,0.25))] text-center" data-node-id="5:2448">
                    查看详情<span className="ml-[2px]">{'>'}</span>
                  </p>
                </div>
              </div>
              <div className="bg-[rgba(245,245,245,0.30)] border-[0.6px] border-[rgba(203,203,203,0.60)] border-solid flex flex-col gap-[6px] items-start overflow-visible pt-[8px] pr-[10px] pb-[8px] pl-[6px] relative rounded-[8px] shrink-0 w-full max-w-full file-preview-wrapper" data-node-id="5:2450">
                <div 
                  className="flex gap-[6px] items-center relative shrink-0 w-full overflow-x-auto overflow-y-hidden flex-nowrap file-preview-scroll"
                  data-node-id="5:2451"
                >
                  {displayFiles.map((file, index) => (
                    <FilePreviewItem
                      key={index}
                      name={file.name}
                      size={file.size}
                      date={file.date}
                      path={file.path}
                      isDir={file.isDir}
                      checked={file.checked}
                      onToggle={() => handleToggleFile(index)}
                      hasBackground={String(file.label || '').toLowerCase() === 'delete'}
                    />
                  ))}
                </div>
              </div>
            </div>

            {/* 脱碳贡献部分 */}
            <div className="content-stretch flex flex-col gap-[8px] items-start relative shrink-0 w-[340px]" data-node-id="5:2482">
              <div className="content-stretch flex h-[18px] items-end justify-between relative shrink-0 w-full" data-node-id="5:2483">
                <p className="css-ew64yg font-['PingFang SC',sans-serif] font-semibold leading-[normal] not-italic relative shrink-0 text-[12px] text-[color:var(--labels-vibrant-use-plus-lighter-darker-primary,#4c4c4c)]" data-node-id="5:2484">
                  脱碳贡献
                </p>
                <div 
                  className="content-stretch flex gap-[4.343px] items-center relative shrink-0 cursor-pointer hover:opacity-70 transition-opacity" 
                  onClick={handleViewContribution}
                  data-node-id="5:2485"
                >
                  <p className="css-ew64yg font-['PingFang SC',sans-serif] font-normal leading-[normal] not-italic relative shrink-0 text-[10px] text-[color:var(--Labels-Tertiary,rgba(0,0,0,0.25))] text-center" data-node-id="5:2486">
                    查看详情<span className="ml-[2px]">{'>'}</span>
                  </p>
                </div>
              </div>
              <div className="content-stretch flex flex-col gap-[2px] items-start relative shrink-0 w-full" data-node-id="5:2488">
                <div 
                  className="border-[0.6px] border-solid content-stretch flex flex-col items-start gap-[10px] p-[12px] relative rounded-[8px] shrink-0 w-full" 
                  style={{ 
                    backgroundColor: theme.contributionBg,
                    borderColor: theme.contributionBorder 
                  }}
                  data-node-id="5:2489"
                >
                  <div className="content-stretch flex gap-[10px] items-center relative shrink-0 w-full" data-node-id="5:2490">
                    <div className="relative shrink-0 size-[90px]" data-name="生成去背景图片 (1) 1" data-node-id="5:2491">
                      <img alt="" className="block w-full h-full object-contain" src={equivalentIconPath} />
                    </div>
                    <p className="css-4hzbpn flex-[1_0_0] font-['PingFang SC',sans-serif] font-light leading-[1.5] min-h-px min-w-px not-italic relative text-[11px] text-[color:var(--labels-vibrant-use-plus-lighter-darker-primary,#4C4C4C)]" data-node-id="5:2492">
                      {contributionDisplayText}
                    </p>
                  </div>
                </div>
                <p className="css-ew64yg font-['PingFang SC',sans-serif] font-normal leading-[1.8] not-italic relative shrink-0 text-[7px] text-[color:var(--Labels-Tertiary,rgba(0,0,0,0.25))]" data-node-id="5:2493">
                  *本次生成的数字碳排放数据为：按选择的冗余删除量上传至云端并存储1年估算得到，具体计算请查看详情
                </p>
              </div>
            </div>

            {/* 按钮区域 */}
            <div className="content-stretch flex items-start justify-between relative shrink-0 w-full" data-node-id="5:2494">
              <Button 
                className="border-[0.519px] border-solid content-stretch flex flex-col h-[30px] items-center justify-center px-[10px] py-[8px] relative rounded-[103.704px] shrink-0 w-[210px] disabled:opacity-50 disabled:cursor-not-allowed"
                textClassName="text-[12px]"
                style={{
                  background: `linear-gradient(to right, ${theme.buttonGradientFrom}, ${theme.buttonGradientTo})`,
                  borderColor: theme.buttonBorder,
                }}
                onClick={handleClean}
                disabled={isLoading}
              />
              <Button 
                className="bg-[rgba(255,255,255,0.2)] border-[0.519px] border-solid content-stretch flex flex-col h-[30px] items-center justify-center px-[10px] py-[8px] relative rounded-[103.704px] shrink-0 w-[120px] disabled:opacity-50 disabled:cursor-not-allowed"
                textClassName="text-[12px]"
                style={{ borderColor: theme.contributionBorder }}
                level="Button Secondary"
                onClick={handleIgnore}
                disabled={isLoading}
              />
            </div>
          </div>
        </div>

        {/* 右箭头 */}
        <div 
          onClick={handleNext}
          className="flex items-center justify-center relative shrink-0 cursor-pointer"
          data-node-id="5:2497"
        >
          <div className="relative size-[43px]">
            <div className="w-full h-full flex items-center justify-center bg-[rgba(255,255,255,0.95)] rounded-full hover:bg-[rgba(255,255,255,0.9)] transition-colors">
              <span className="text-gray-600 text-2xl">›</span>
            </div>
          </div>
        </div>
      </div>

      {/* 底部角色提示 */}
      <div className="content-stretch flex items-center justify-center gap-[10px] relative shrink-0 w-[380px]" data-node-id="5:2499">
        <div className="grid-cols-[max-content] grid-rows-[max-content] inline-grid items-[start] justify-items-[start] leading-[0] relative shrink-0" data-node-id="5:2500">
          <div className="col-1 flex h-[70px] items-center justify-center ml-0 mt-0 relative row-1 w-[92px] decarbon-agent-fish">
            <div className="h-[70px] relative w-[92px]" data-name="微信图片_20260118000918_28091_21 1" data-node-id="5:2501">
              <img alt="" className="absolute h-[154.29%] left-[-14.13%] max-w-none top-[-31.54%] w-[117.39%] scale-x-[-1]" src={publicPath('0d0f0518f99d2599e3139f06b3ea6f908b80086e.png')} />
            </div>
          </div>
        </div>
        <div className="bg-[rgba(246,246,246,0.8)] backdrop-blur-[8px] content-stretch flex items-center px-[20px] py-[14px] relative rounded-[30px] shrink-0 speech-bubble w-[270px] box-border" data-node-id="5:2502">
          {/* 对话气泡左侧尾巴 - 指向角色 */}
          <div 
            className="absolute left-[-6px] top-1/2 -translate-y-1/2 w-0 h-0"
            style={{
              borderTop: '6px solid transparent',
              borderBottom: '6px solid transparent',
              borderRight: '6px solid rgba(246,246,246,0.8)',
            }}
          />
          <p className="css-4hzbpn font-['PingFang SC',sans-serif] font-normal leading-[1.8] not-italic relative shrink-0 text-[11px] text-[color:var(--labels-vibrant-use-plus-lighter-darker-primary,#4C4C4C)] w-[230px] text-center" data-node-id="5:2503">
            {speechBubbleText}
          </p>
        </div>
      </div>
      </div>
    </div>
  );
};

export default DecarbonCard;
