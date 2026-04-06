/**
 * 个人成就页面
 * 严格参照 front\个人脱碳界面\src\imports\MacBookAir36.tsx 实现
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useAppStore } from '@/stores/appStore';
import { getTodayStats, getWeekStats, getTotalStats, TodayStats, WeekStats, TotalStats } from '@/services/cleaningService';
import { trackPersonalPageImpression, trackPersonalPageRefresh } from '@/services/analyticsService';
import { getTierKeyByMb, TIERS } from '@/data/tiers';
import { getEquivalentById } from '@/data/equivalents';
import { getLevelFromCarbon, getNextLevelProgress } from '@/data/levels';
import { getFolders, getFolderName } from '@/services/folderService';
import { CardStatus, getCardQueueStatus } from '@/services/cardService';
import { publicPath } from '@/utils/publicPath';

const CARBON_FACTOR = 1.42;
const DEFAULT_EQUIVALENT_ICON = publicPath('equivalent_icon/DESK_LAMP.png');

const PersonalAchievement = () => {
  const { setCurrentPage } = useAppStore();
  const [todayStats, setTodayStats] = useState<TodayStats | null>(null);
  const [weekStats, setWeekStats] = useState<WeekStats | null>(null);
  const [totalStats, setTotalStats] = useState<TotalStats | null>(null);
  const [currentFolderName, setCurrentFolderName] = useState<string>('桌面');
  const [cardQueueStatus, setCardQueueStatus] = useState<CardStatus | null>(null);
  const [, setLoading] = useState<boolean>(true);
  const [, setError] = useState<string | null>(null);
  const refreshRunIdRef = useRef(0);

  useEffect(() => {
    // 发送个人成就页曝光事件
    trackPersonalPageImpression();
  }, []);

  useEffect(() => {
    let cancelled = false;

    const fetchStats = async () => {
      const runId = ++refreshRunIdRef.current;
      try {
        setLoading(true);
        setError(null);

        const [today, week, total, folders, queueStatus] = await Promise.all([
          getTodayStats(),
          getWeekStats(),
          getTotalStats(),
          getFolders().catch(() => [] as string[]),
          getCardQueueStatus().catch(() => null),
        ]);

        if (cancelled) return;
        if (refreshRunIdRef.current !== runId) return;
        setTodayStats(today);
        setWeekStats(week);
        setTotalStats(total);
        setCardQueueStatus(queueStatus);
        const folderPath = (folders ?? []).filter(Boolean).slice(-1)[0] ?? '';
        setCurrentFolderName(folderPath ? getFolderName(folderPath) : '未选择');
        
        // 发送个人成就页数据刷新事件
        const rangeStart = new Date();
        rangeStart.setHours(0, 0, 0, 0);
        const rangeEnd = new Date();
        
        trackPersonalPageRefresh(
          rangeStart.toISOString(),
          rangeEnd.toISOString(),
          1, // 假设使用了1份metrics文件
          `metrics_${Date.now()}.json`, // 假设的文件名
          `hash_${Date.now()}` // 假设的快照哈希
        );
      } catch (e) {
        if (cancelled) return;
        console.error('获取清理统计数据失败:', e);
        setError('暂时无法获取最新成就数据');
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    fetchStats();

    // 清理完成后联动刷新（由 appStore 派发）
    const onStatsChanged = () => {
      fetchStats();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        fetchStats();
      }
    };
    try {
      window.addEventListener('cleaning-stats-changed', onStatsChanged as any);
      document.addEventListener('visibilitychange', onVisibility);
    } catch {}

    return () => {
      cancelled = true;
      try {
        window.removeEventListener('cleaning-stats-changed', onStatsChanged as any);
        document.removeEventListener('visibilitychange', onVisibility);
      } catch {}
    };
  }, []);

  const todayFileCount = todayStats?.file_count ?? 0;
  const todayTotalSizeMb = todayStats?.total_size_mb ?? 0;
  const todayCarbonSaved = todayStats?.carbon_saved ?? 0;
  const weekCarbonSaved = weekStats?.carbon_saved ?? 0;
  const totalCarbonSaved = totalStats?.carbon_saved ?? 0;

  // 本周累计等价物（与脱碳卡片逻辑一致：按本周碳足迹换算为等效 MB 后选 tier + 等价物）
  const weekEquivalent = useMemo(() => {
    const weekMb = weekCarbonSaved / CARBON_FACTOR;
    const tierKey = getTierKeyByMb(weekMb);
    const tier = TIERS[tierKey];
    if (!tier?.pick_from_ids?.length) return { copy: '', iconPath: DEFAULT_EQUIVALENT_ICON };
    const ids = tier.pick_from_ids;
    const id = ids[Math.floor(Math.random() * ids.length)];
    const equiv = getEquivalentById(id);
    if (!equiv) return { copy: '', iconPath: DEFAULT_EQUIVALENT_ICON };
    const qty = Math.round(weekMb * equiv.per_mb);
    const copy = equiv.copy.replace('{qty}', String(qty));
    const iconPath = equiv.icon ? publicPath(`equivalent_icon/${equiv.icon}`) : DEFAULT_EQUIVALENT_ICON;
    return { copy, iconPath };
  }, [weekCarbonSaved]);

  const currentLevel = useMemo(() => getLevelFromCarbon(totalCarbonSaved), [totalCarbonSaved]);
  const nextProgress = useMemo(() => getNextLevelProgress(totalCarbonSaved), [totalCarbonSaved]);

  // Frame20: 文件数量
  function Frame20() {
    return (
      <div className="content-stretch flex gap-[4px] items-end relative shrink-0">
        <p className="css-ew64yg leading-none relative shrink-0 text-[#4c4c4c] text-[32px]">{todayFileCount}</p>
        <p className="css-ew64yg leading-[normal] relative shrink-0 text-[#808080] text-[14px]">个</p>
      </div>
    );
  }

  // Frame21: 文件大小
  function Frame21() {
    return (
      <div className="content-stretch flex gap-[4px] items-end relative shrink-0">
        <p className="css-ew64yg leading-none relative shrink-0 text-[#4c4c4c] text-[32px]">{Math.round(todayTotalSizeMb)}</p>
        <p className="css-ew64yg leading-[normal] relative shrink-0 text-[#808080] text-[14px]">MB</p>
      </div>
    );
  }

  // Frame23: 文件数量和大小组合
  function Frame23() {
    return (
      <div className="content-stretch flex gap-[13px] items-center relative shrink-0">
        <Frame20 />
        <Frame21 />
      </div>
    );
  }

  // Frame24: 清理文件总计
  function Frame24() {
    return (
      <div className="content-stretch flex gap-[12px] items-end relative shrink-0">
        <p className="css-ew64yg leading-[normal] relative shrink-0 text-[#808080] text-[14px]">清理文件总计</p>
        <Frame23 />
      </div>
    );
  }

  // Frame22: 碳足迹数值
  function Frame22() {
    return (
      <div className="content-stretch flex gap-[4px] items-end relative shrink-0">
        <p className="css-ew64yg leading-none relative shrink-0 text-[#4c4c4c] text-[32px]">{Math.round(todayCarbonSaved)}</p>
        <p className="css-ew64yg leading-[0] relative shrink-0 text-[#808080] text-[0px] text-[14px]">
          <span className="leading-[normal]">g CO</span>
          <span className="leading-[normal]">2</span>
          <span className="leading-[normal]">e</span>
        </p>
      </div>
    );
  }

  // Frame25: 节省碳足迹约
  function Frame25() {
    return (
      <div className="content-stretch flex gap-[12px] items-end relative shrink-0">
        <p className="css-ew64yg leading-[normal] relative shrink-0 text-[#808080] text-[14px]">节省碳足迹约</p>
        <Frame22 />
      </div>
    );
  }

  // Frame40: 今日小节内容
  function Frame40() {
    return (
      <div className="content-stretch flex flex-col font-['PingFang SC',sans-serif] font-normal gap-[26px] items-start not-italic relative shrink-0 w-full">
        <Frame24 />
        <Frame25 />
      </div>
    );
  }

  // Frame33: 今日小节内容包装
  function Frame33() {
    return (
      <div className="content-stretch flex flex-col items-start relative shrink-0">
        <Frame40 />
      </div>
    );
  }

  // Frame34: 今日小节完整布局
  function Frame34() {
    return (
      <div className="content-stretch flex items-center justify-between relative shrink-0 w-full">
        <Frame33 />
        <div className="h-[96px] relative shrink-0 w-[87px]" data-name="jimeng-2026-01-19-1828 1">
          <div className="absolute inset-0 overflow-hidden pointer-events-none">
            <img alt="" className="absolute h-[118.09%] left-[-15.16%] max-w-none top-[-9.57%] w-[130.3%]" src={publicPath('9e3ed39867dfc7745342a42037c93a77686bb7bc.png')} />
          </div>
        </div>
      </div>
    );
  }

  // Frame35: 今日小节卡片
  function Frame35() {
    return (
      <div className="bg-[rgba(255,255,255,0.5)] content-stretch flex flex-col gap-[30px] h-[219px] items-start px-[20px] py-[30px] relative rounded-[16px] shrink-0 w-full min-w-0">
        <p className="css-4hzbpn font-['PingFang SC',sans-serif] font-semibold leading-[normal] not-italic relative shrink-0 text-[16px] text-black w-full">今日小节</p>
        <Frame34 />
      </div>
    );
  }

  // Frame26: 本周累计碳足迹数值
  function Frame26() {
    return (
      <div className="content-stretch flex gap-[4px] items-end relative shrink-0">
        <p className="css-ew64yg leading-none relative shrink-0 text-[#4c4c4c] text-[32px]">{Math.round(weekCarbonSaved)}</p>
        <p className="css-ew64yg leading-[0] relative shrink-0 text-[#808080] text-[0px] text-[14px]">
          <span className="leading-[normal]">g CO</span>
          <span className="leading-[normal]">2</span>
          <span className="leading-[normal]">e</span>
        </p>
      </div>
    );
  }

  // Frame27: 本周累计节省碳足迹
  function Frame27() {
    return (
      <div className="content-stretch flex gap-[14px] items-end relative shrink-0">
        <p className="css-ew64yg leading-[normal] relative shrink-0 text-[#808080] text-[14px]">节省碳足迹约</p>
        <Frame26 />
      </div>
    );
  }

  // Frame28: 相当于（本周累计等价物文案，限定在左侧区域，不与右侧图标重叠）
  function Frame28() {
    const copyText = weekEquivalent.copy?.trim() ? weekEquivalent.copy : '暂无等价换算';
    return (
      <div className="min-w-0 w-full overflow-hidden">
        <p className="min-w-0 w-full text-[#4c4c4c] text-[14px] font-['PingFang SC',sans-serif] font-normal leading-normal break-words">
          {copyText}
        </p>
      </div>
    );
  }

  // Frame41: 本周累计内容（文案在左，不占右侧图标空间）
  function Frame41() {
    return (
      <div className="flex flex-col font-['PingFang SC',sans-serif] font-normal gap-[26px] items-stretch min-w-0 w-full overflow-hidden">
        <Frame27 />
        <Frame28 />
      </div>
    );
  }

  // Frame36: 本周累计内容包装（仅占左侧区域，不侵入图标区）
  function Frame36() {
    return (
      <div className="flex flex-col items-stretch min-w-0 w-full overflow-hidden">
        <Frame41 />
      </div>
    );
  }

  // Frame4: 图标（本周累计等价物图标，固定占位不与文案重叠）
  function Frame4() {
    return (
      <img
        alt="等价脱碳"
        className="w-full h-full object-contain object-center"
        src={weekEquivalent.iconPath}
      />
    );
  }

  // Frame37: 本周累计完整布局（左侧文案区与右侧图标严格分割，不重叠）
  function Frame37() {
    return (
      <div className="flex flex-row gap-4 items-stretch w-full min-w-0">
        <div className="flex-1 min-w-0 overflow-hidden flex flex-col">
          <Frame36 />
        </div>
        <div className="shrink-0 w-[110px] h-[110px] flex items-center justify-center">
          <Frame4 />
        </div>
      </div>
    );
  }

  // Frame38: 本周累计卡片
  function Frame38() {
    return (
      <div className="bg-[rgba(255,255,255,0.5)] content-stretch flex flex-col gap-[30px] h-[219px] items-start px-[20px] py-[30px] relative rounded-[16px] shrink-0 w-full min-w-0">
        <p className="css-4hzbpn font-['PingFang SC',sans-serif] font-semibold leading-[normal] not-italic relative shrink-0 text-[16px] text-black w-[284.118px]">本周累计</p>
        <Frame37 />
      </div>
    );
  }

  // Frame31: 清理历史内容（使用静态图表图片）
  function Frame31() {
    return (
      <div className="content-stretch flex flex-col h-[392px] items-center justify-between relative shrink-0 w-full">
        <p className="css-4hzbpn font-['PingFang SC',sans-serif] font-semibold leading-[normal] min-w-full not-italic relative shrink-0 text-[16px] text-[rgba(0,0,0,0.85)] w-[min-content]">清理历史</p>
        <div className="content-stretch flex flex-1 items-center justify-center relative shrink-0 w-full min-h-0">
          <img
            src={publicPath('chart.png')}
            alt="清理历史"
            className="max-w-full max-h-full w-auto h-auto object-contain"
          />
        </div>
      </div>
    );
  }

  // Frame32: 清理历史卡片
  function Frame32() {
    return (
      <div className="bg-[rgba(255,255,255,0.5)] content-stretch flex flex-col h-[472px] items-start px-[20px] py-[40px] relative rounded-[16px] w-full min-w-0">
        <Frame31 />
      </div>
    );
  }

  // Group3: 清理历史包装（直接渲染卡片以参与网格布局）
  function Group3() {
    return <Frame32 />;
  }

  // Frame17: 正在关注文件夹
  function Frame17() {
    return (
      <div className="bg-[rgba(255,255,255,0.7)] relative rounded-[16px] shrink-0 w-full">
        <div className="flex flex-row items-center justify-center size-full">
          <div className="content-stretch flex gap-[4px] items-center justify-center px-[2px] py-[4px] relative w-full">
            <div className="relative shrink-0 size-[10px]">
              <svg className="block size-full" fill="none" preserveAspectRatio="none" viewBox="0 0 10 10">
                <circle cx="5" cy="5" fill="#07BFBF" r="5" />
              </svg>
            </div>
            <p className="css-ew64yg font-['PingFang SC',sans-serif] font-normal leading-[normal] not-italic relative shrink-0 text-[#999] text-[12px] text-center">正在关注文件夹：</p>
            <div className="relative shrink-0 size-[13px]">
              <img alt="" className="absolute inset-0 max-w-none object-cover pointer-events-none size-full" src={publicPath('39e2e1525d1994febe39a64e39423868935eb186.png')} />
            </div>
            <p className="css-ew64yg font-['PingFang SC',sans-serif] font-normal leading-[normal] not-italic relative shrink-0 text-[#999] text-[12px] text-center">{currentFolderName}</p>
          </div>
        </div>
      </div>
    );
  }

  // Frame45: 卡片任务顶部
  function Frame45() {
    return (
      <div className="content-stretch flex flex-col items-start relative shrink-0 w-full gap-[10px]">
        <div className="mt-[12px] relative shrink-0 w-full flex items-center justify-center" data-name="Group 2090051464 1">
          <div className="relative w-[240px] pointer-events-none">
            <img
              alt=""
              className="block w-[240px] h-auto object-contain object-center"
              src={publicPath('Personal_cards/Personal_cards.png')}
            />
          </div>
        </div>
        <Frame17 />
      </div>
    );
  }

  // Frame29: 已清理数量
  function Frame29() {
    const cleaned = cardQueueStatus?.cleaned ?? 0;
    return (
      <div className="content-stretch flex items-end relative shrink-0">
        <p className="css-ew64yg font-['PingFang SC',sans-serif] font-normal leading-[1.1] not-italic relative shrink-0 text-[#4c4c4c] text-[18px]">{cleaned}</p>
      </div>
    );
  }

  // Frame13: 已清理
  function Frame13() {
    return (
      <div className="content-stretch flex gap-[3px] items-end relative shrink-0">
        <p className="css-ew64yg font-['PingFang SC',sans-serif] font-normal leading-[normal] not-italic relative shrink-0 text-[#808080] text-[14px]">已清理</p>
        <Frame29 />
        <p className="css-ew64yg font-['PingFang SC',sans-serif] font-normal leading-[normal] not-italic relative shrink-0 text-[#808080] text-[14px]">个</p>
      </div>
    );
  }

  // Frame30: 待清理数量
  function Frame30() {
    const pending = cardQueueStatus?.pending ?? 0;
    return (
      <div className="content-stretch flex items-end relative shrink-0">
        <p className="css-ew64yg font-['PingFang SC',sans-serif] font-normal leading-[1.1] not-italic relative shrink-0 text-[#4c4c4c] text-[18px]">{pending}</p>
      </div>
    );
  }

  // Frame14: 待清理
  function Frame14() {
    return (
      <div className="content-stretch flex gap-[3px] items-end relative shrink-0">
        <p className="css-ew64yg font-['PingFang SC',sans-serif] font-normal leading-[normal] not-italic relative shrink-0 text-[#808080] text-[14px]">待清理</p>
        <Frame30 />
        <p className="css-ew64yg font-['PingFang SC',sans-serif] font-normal leading-[normal] not-italic relative shrink-0 text-[#808080] text-[14px]">个</p>
      </div>
    );
  }

  // Frame43: 清理统计
  function Frame43() {
    return (
      <div className="content-stretch flex flex-col gap-[6px] items-center relative shrink-0 w-[212px]">
        <Frame13 />
        <Frame14 />
      </div>
    );
  }

  // Frame18: 进度文本
  function Frame18() {
    const cleaned = cardQueueStatus?.cleaned ?? 0;
    const pending = cardQueueStatus?.pending ?? 0;
    const denom = cleaned + pending;
    const percent = denom > 0 ? Math.round((cleaned / denom) * 100) : 0;
    return (
      <div className="content-stretch flex flex-col font-['PingFang SC',sans-serif] font-normal gap-[5.549px] items-center not-italic relative shrink-0 text-center">
        <p className="css-4hzbpn leading-[normal] relative shrink-0 text-[#808080] text-[12.949px] w-full whitespace-nowrap">卡片清理进程</p>
        <p className="css-4hzbpn leading-none relative shrink-0 text-[#4c4c4c] text-[29.597px] w-full">{percent}%</p>
      </div>
    );
  }

  // Frame19: 进度圆和文本
  function Frame19() {
    return (
      <div className="content-stretch flex flex-col items-center justify-center relative shrink-0 w-[160px] h-[151px]">
        <Frame18 />
      </div>
    );
  }

  // Frame44: 卡片任务底部
  function Frame44() {
    return (
      <div className="content-stretch flex flex-col gap-[12px] items-center relative shrink-0 mt-[20px]">
        <Frame43 />
        <Frame19 />
      </div>
    );
  }

  // Frame15: 卡片任务内容
  function Frame15() {
    return (
      <div className="content-stretch flex flex-[1_0_0] flex-col h-full items-center min-h-px min-w-px relative">
        <p className="css-4hzbpn font-['PingFang SC',sans-serif] font-semibold leading-[normal] min-w-full not-italic relative shrink-0 text-[16px] text-black w-[min-content]">卡片任务</p>
        <Frame45 />
        <div className="mt-auto w-full flex justify-center">
          <Frame44 />
        </div>
      </div>
    );
  }

  // Frame16: 卡片任务卡片
  function Frame16() {
    return (
      <div className="bg-[rgba(255,255,255,0.5)] content-stretch flex h-[472px] items-start px-[20px] py-[40px] relative rounded-[16px] shrink-0 w-full min-w-0">
        <Frame15 />
      </div>
    );
  }

  // Frame46: 主要内容区域（右侧卡片网格，填满可用宽度）
  function Frame46() {
    return (
      <div className="grid grid-cols-2 grid-rows-[auto_auto] gap-5 min-w-0 flex-1 content-start">
        <div className="min-w-0 w-full">
          <Frame35 />
        </div>
        <div className="min-w-0 w-full">
          <Frame38 />
        </div>
        <div className="min-w-0 w-full">
          <Group3 />
        </div>
        <div className="min-w-0 w-full">
          <Frame16 />
        </div>
      </div>
    );
  }

  // Frame10: 已贡献（生态养分 = 总累计节省碳足迹）
  function Frame10() {
    return (
      <div className="content-stretch flex flex-col items-start relative shrink-0 w-[44px]">
        <p className="css-4hzbpn font-['PingFang SC',sans-serif] font-normal relative shrink-0 text-[#999] text-[14px] w-full">已贡献</p>
        <p className="css-4hzbpn font-['PingFang SC',sans-serif] font-semibold relative shrink-0 text-[#4c4c4c] text-[18px] w-full">{Math.round(totalCarbonSaved)}</p>
      </div>
    );
  }

  // Frame11: 还需要（距离下一等级还差多少生态养分）
  function Frame11() {
    const remaining = nextProgress?.remaining ?? 0;
    const isMaxLevel = nextProgress === null;
    return (
      <div className="content-stretch flex flex-col items-end relative shrink-0 text-[#3a7fff] text-right w-[42px]">
        <p className="css-4hzbpn font-['PingFang SC',sans-serif] font-normal relative shrink-0 text-[14px] w-full">还需要</p>
        <p className="css-4hzbpn font-['PingFang SC',sans-serif] font-semibold relative shrink-0 text-[18px] w-full">{isMaxLevel ? '已满级' : Math.round(remaining)}</p>
      </div>
    );
  }

  // Frame12: 生态养分标题
  function Frame12() {
    return (
      <div className="content-stretch flex items-center justify-between leading-[normal] not-italic relative shrink-0 w-full">
        <Frame10 />
        <p className="css-ew64yg font-['PingFang SC',sans-serif] font-semibold relative shrink-0 text-[#333] text-[16px]">生态养分</p>
        <Frame11 />
      </div>
    );
  }

  // ChartInfo: 图表信息（当前阶段与到下一阶段进度）
  function ChartInfo() {
    const progressPercent = nextProgress ? Math.round(nextProgress.progressPercent) : 100;
    const nextStageLabel = nextProgress ? `下一阶段 - ${nextProgress.nextLevel} ${nextProgress.nextStage}` : '已满级';
    const currentStageLabel = `当前阶段 - ${currentLevel.level} ${currentLevel.stage}`;
    return (
      <div className="font-['PingFang SC',sans-serif] font-normal flex flex-col items-center justify-center not-italic relative shrink-0 text-center w-full" data-name="Chart Info">
        <p className="css-ew64yg leading-[48.076px] relative shrink-0 text-[#4c4c4c] text-[32px] w-full text-center -mt-[10px]">{progressPercent}%</p>
        <p className="css-ew64yg leading-[normal] relative shrink-0 text-[#999] text-[12px] w-full text-center whitespace-nowrap">{currentStageLabel}</p>
        <p className="css-ew64yg leading-[normal] relative shrink-0 text-[#999] text-[12px] w-full text-center whitespace-nowrap mt-[6px]">{nextStageLabel}</p>
      </div>
    );
  }

  // Frame8: 进度圆和图表信息
  function Frame8() {
    return (
      <div className="content-stretch flex flex-col gap-[8.682px] h-[120px] items-center justify-center px-[40.806px] py-[4.341px] relative shrink-0 w-[231.811px]">
        <ChartInfo />
      </div>
    );
  }

  // Frame9: 进度圆包装
  function Frame9() {
    return (
      <div className="content-stretch flex flex-col items-start relative shrink-0">
        <Frame8 />
      </div>
    );
  }

  // Frame7: 生态养分卡片
  function Frame7() {
    return (
      <div className="bg-gradient-to-b content-stretch flex flex-col from-[rgba(255,255,255,0.5)] gap-[14px] h-[261px] items-center justify-center mb-[-32px] pb-[40px] pt-[20px] px-[24px] relative rounded-[16px] shrink-0 to-[rgba(255,255,255,0.05)] w-[342px]">
        <Frame12 />
        <Frame9 />
      </div>
    );
  }

  // Frame39: 按当前等级显示 personal_achive 对应图标（L1–L5 有图，L6 用 L5）
  function Frame39() {
    const levelKey = currentLevel.level === 'L6' ? 'L5' : currentLevel.level;
    const levelImageSrc = publicPath(`personal_achive/${levelKey}.png`);
    return (
      <div className="mb-[-32px] relative shrink-0 w-full">
        <div className="flex flex-row items-center size-full">
          <div className="content-stretch flex items-center p-[10px] relative w-full">
            <div className="h-[387px] pointer-events-none relative rounded-[16px] shadow-[-4px_-4px_10px_0px_white,4px_4px_10px_0px_white] shrink-0 w-[342px]">
              <div className="absolute inset-0 overflow-hidden rounded-[16px]">
                <img
                  alt={`当前阶段：${currentLevel.stage}`}
                  className="absolute inset-0 w-full h-full object-cover object-center"
                  src={levelImageSrc}
                />
              </div>
              <div className="absolute inset-0 rounded-[inherit] shadow-[inset_-4px_4px_12px_0px_rgba(0,0,0,0.06),inset_4px_-4px_12px_0px_rgba(0,0,0,0.06)]" />
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Frame48: 生态养分区域
  function Frame48() {
    return (
      <div className="content-stretch flex flex-col items-center mb-[-36px] pb-[32px] relative shrink-0 w-full">
        <Frame7 />
        <Frame39 />
      </div>
    );
  }

  // Frame: 对话气泡
  function Frame() {
    return (
      <div className="bg-[rgba(255,255,255,0.2)] content-stretch flex items-center px-[16px] py-[14px] relative rounded-[16px] shrink-0 w-[191px]">
        <p className="css-4hzbpn flex-[1_0_0] font-['PingFang SC',sans-serif] font-normal leading-[1.5] min-h-px min-w-px not-italic relative text-[#4c4c4c] text-[12px]">生态养分充足！小珊瑚茁壮成长中！我不生产养分，我只是一个文件清理届的吃货哈哈。</p>
      </div>
    );
  }

  // Frame47: 角色和对话气泡
  function Frame47() {
    return (
      <div className="content-stretch flex gap-[9px] items-center mb-[-36px] relative shrink-0">
        <div className="relative shrink-0 size-[142px]" data-name="7 6">
          <div className="absolute inset-0 overflow-hidden pointer-events-none">
            <img alt="" className="absolute left-[-11.27%] max-w-none size-[127.46%] top-[-11.27%]" src={publicPath('49d86ea9c64e29d122db63a1497366721733cd46.png')} />
          </div>
        </div>
        <Frame />
      </div>
    );
  }

  // Frame49: 左侧生态养分区域（不再使用 absolute，由父级 flex 控制）
  function Frame49() {
    return (
      <div className="content-stretch flex flex-col items-stretch shrink-0 w-[362px] gap-0 pb-[36px]">
        <Frame48 />
        <Frame47 />
      </div>
    );
  }

  // Frame6: 左侧导航栏
  function Frame6() {
    return (
      <div className="content-stretch flex flex-col h-[792px] items-center justify-between pb-[20px] pt-[40px] relative shrink-0 w-[60px]">
        <div className="content-stretch flex flex-col gap-[60px] items-center justify-center relative shrink-0 w-full">
          <div className="relative shrink-0 size-[34px]" data-name="7 1">
            <div className="absolute inset-0 overflow-hidden pointer-events-none">
              <img alt="" className="absolute left-[-13.98%] max-w-none size-[125%] top-[-8.07%]" src={publicPath('2c74699711131a91b9cb27213436cf827539dd3a.png')} />
            </div>
          </div>
          <div className="content-stretch flex flex-col gap-[28px] items-center justify-center relative shrink-0 w-full">
            <div className="relative shrink-0 size-[30px] cursor-pointer" onClick={() => setCurrentPage('personal-achievement')} role="button" aria-label="个人成就">
              <img alt="" className="block size-full object-contain" src={publicPath('lable_icon/achievement.svg')} />
            </div>
            <div className="overflow-clip relative rounded-[3.333px] shrink-0 size-[30px] cursor-pointer" onClick={() => setCurrentPage('community-incentive')} role="button" aria-label="社群">
              <img alt="" className="block size-full object-contain" src={publicPath('lable_icon/community.svg')} />
            </div>
          </div>
        </div>
        <div className="relative shrink-0 size-[34px] cursor-pointer" onClick={() => setCurrentPage('settings')} role="button" aria-label="设置">
          <img alt="" className="block size-full object-contain" src={publicPath('lable_icon/setting.svg')} />
        </div>
      </div>
    );
  }

  // Frame50: 左侧导航栏包装（不限制总宽，让主内容面板 right-0 填满右侧）
  function Frame50() {
    return (
      <div className="content-stretch flex flex-col items-start relative shrink-0">
        <Frame6 />
      </div>
    );
  }

  return (
    <div className="content-stretch flex flex-col gap-[10px] items-start overflow-clip relative rounded-[8px] size-full" data-name="MacBook Air - 36">
      <div className="absolute inset-0 max-w-none object-cover opacity-90 pointer-events-none rounded-[8px] size-full bg-gradient-to-br from-[#E0F7FA] to-[#E8F5E9]" />
      <Frame50 />
      {/* 主内容面板：从左侧 60px 延伸到右边缘，填满右侧不留白 */}
      <div className="absolute h-[792px] left-[60px] right-0 rounded-tl-[16px] top-[40px] overflow-hidden flex flex-col">
        <div className="absolute inset-0 rounded-tl-[16px] bg-white bg-opacity-50 pointer-events-none" aria-hidden />
        <div className="relative flex-1 flex flex-row gap-5 p-[21px] min-h-0 min-w-0 w-full">
          <Frame49 />
          <Frame46 />
        </div>
      </div>
    </div>
  );
};

export default PersonalAchievement;
