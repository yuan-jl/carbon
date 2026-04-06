/**
 * 桌面悬浮球组件
 * 固定在屏幕右侧，点击展开菜单
 */
import React, { useState, useRef, useEffect } from 'react';
import { useAppStore, PageRoute } from '@/stores/appStore';
import { useConfigStore } from '@/stores/configStore';
import { trackFloatballOpen, trackFloatballNavClick } from '@/services/analyticsService';
import { hasRouteAccess } from '@/utils/accessControl';
import ReturnIcon from './ReturnIcon';
import floatingBallIcon from './2c74699711131a91b9cb27213436cf827539dd3a.png';
import floatingBallExpandedIcon from './f823e7885debcbdfb43f881dbb860bc9a7053227.png';
import settingIcon from './setting.svg';
import folderIcon from './folder.svg';
import cardIcon from './card.svg';
import achieveIcon from './achieve.svg';
import groupIcon from './group.svg';
import './FloatingBall.css';

// 菜单项配置
interface MenuItem {
  id: string;
  label: string;
  route: PageRoute;
  icon: string;
  labelPosition: 'top' | 'bottom' | 'left' | 'right';
}

const menuItems: MenuItem[] = [
  { id: 'settings', label: '设置', route: 'settings', icon: settingIcon, labelPosition: 'top' },
  { id: 'folder', label: '选择文件夹', route: 'folder-selection', icon: folderIcon, labelPosition: 'left' },
  { id: 'decarbon', label: '脱碳卡片', route: 'decarbon-card', icon: cardIcon, labelPosition: 'left' },
  { id: 'achievement', label: '成就', route: 'personal-achievement', icon: achieveIcon, labelPosition: 'left' },
  { id: 'community', label: '社群', route: 'community-incentive', icon: groupIcon, labelPosition: 'bottom' },
];

const REMINDER_MESSAGES = [
  { id: 'reminder_001', text: '给文件夹瘦瘦身，数字减碳更轻松～' },
  { id: 'reminder_002', text: '这些文件在偷懒，快送它们去回收！' },
  { id: 'reminder_003', text: '文件夹变重啦，一起为它减减负！' },
  { id: 'reminder_004', text: '更新冗余文件岛，需要小清帮清扫吗？' },
  { id: 'reminder_005', text: '数字减肥时间到！清理冗余更苗条。' },
  { id: 'reminder_006', text: '冗余文件在睡觉，轻轻叫醒删除它～' },
  { id: 'reminder_007', text: '冗余文件的小尾巴，捉到就清理掉吧！' },
  { id: 'reminder_008', text: '文件有点挤，清理一下更透气哦～' },
  { id: 'reminder_009', text: '数字小卡路里，清一清设备更轻盈。' },
  { id: 'reminder_010', text: '冗余是数字小噪音，来关掉它安静一下！' },
];

const FloatingBall = () => {
  const [isExpanded, setIsExpanded] = useState(false);
  const [showNoAccess, setShowNoAccess] = useState(false);
  const [showReminder, setShowReminder] = useState(false);
  const [reminderText, setReminderText] = useState('');
  /** Electron 下：从悬浮球打开主窗口后为 true，点击返回或主窗口被关闭后为 false */
  const [mainWindowOpen, setMainWindowOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const reminderTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hideReminderTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const { goBack, setCurrentPage } = useAppStore();
  // 从 configStore 读取实验组配置，确保实时更新
  const { config, loadConfig } = useConfigStore();
  const experimentGroup = config?.experiment_group || 'A';
  const reminderTime = config?.reminder_time || '22:00';

  // 实验组 C：隐藏被禁用功能入口（脱碳卡片/成就/社群）
  const visibleMenuItems = React.useMemo(() => {
    if (experimentGroup?.toString().toUpperCase() !== 'C') return menuItems;
    return menuItems.filter((it) => hasRouteAccess(it.route, experimentGroup));
  }, [experimentGroup]);
  
  const isElectron = typeof window !== 'undefined' && window.electronAPI !== undefined;
  const params = new URLSearchParams(window.location.search);
  const isFloatingBallMode = params.get('mode') === 'floating-ball';
  // 悬浮球模式下，从展开菜单打开五个界面之一后显示「返回」按钮
  const isReturnMode = isFloatingBallMode && mainWindowOpen;

  // 加载配置（如果还没有配置）
  useEffect(() => {
    if (!config) {
      loadConfig();
    }
  }, [config, loadConfig]);

  // Electron：主窗口被关闭（用户点 X 或点击返回）时，恢复悬浮球展开状态
  useEffect(() => {
    if (!isElectron || !window.electronAPI?.onMainWindowClosed) return;
    const unsubscribe = window.electronAPI.onMainWindowClosed(() => {
      setMainWindowOpen(false);
      setIsExpanded(true);
    });
    return unsubscribe;
  }, [isElectron]);

  // 定时提醒：严格在设置的时刻触发；显示时随机文案 + 15s 后自动消失
  useEffect(() => {
    if (!reminderTime) return;

    const HIDE_AFTER_MS = 15 * 1000;

    const showReminderNow = () => {
      const todayStr = new Date().toDateString();
      // 以「日期 + reminderTime」作为 key：用户当天调整提醒时间后，仍可在新时间点触发一次提醒
      const shownKey = `reminder_shown_${todayStr}_${reminderTime}`;
      if (localStorage.getItem(shownKey)) return;

      // 随机选择文案，但尽量避免与上一次相同，减少“总是同一句”的体感
      const lastMsgId = localStorage.getItem('reminder_last_message_id');
      let msg = REMINDER_MESSAGES[Math.floor(Math.random() * REMINDER_MESSAGES.length)];
      if (REMINDER_MESSAGES.length > 1 && lastMsgId) {
        let guard = 0;
        while (msg.id === lastMsgId && guard < 8) {
          msg = REMINDER_MESSAGES[Math.floor(Math.random() * REMINDER_MESSAGES.length)];
          guard += 1;
        }
      }

      // 记录：今天已提醒（保存本次文案 id，便于排查/统计）
      localStorage.setItem(shownKey, msg.id);
      localStorage.setItem('reminder_last_message_id', msg.id);

      setReminderText(msg.text);
      setShowReminder(true);
      if (hideReminderTimerRef.current) clearTimeout(hideReminderTimerRef.current);
      hideReminderTimerRef.current = setTimeout(() => {
        setShowReminder(false);
        hideReminderTimerRef.current = null;
      }, HIDE_AFTER_MS);
    };

    const [hours, minutes] = reminderTime.split(':').map(Number);
    if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return;

    const scheduleNext = () => {
      const now = new Date();
      const todayReminder = new Date(now);
      todayReminder.setHours(hours, minutes, 0, 0);

      let nextReminder: Date;
      if (now.getTime() < todayReminder.getTime()) {
        nextReminder = todayReminder;
      } else {
        nextReminder = new Date(todayReminder);
        nextReminder.setDate(nextReminder.getDate() + 1);
      }

      const msUntil = Math.max(0, nextReminder.getTime() - Date.now());
      reminderTimerRef.current = setTimeout(() => {
        showReminderNow();
        reminderTimerRef.current = null;
        scheduleNext();
      }, msUntil);
    }

    scheduleNext();

    return () => {
      if (reminderTimerRef.current) {
        clearTimeout(reminderTimerRef.current);
        reminderTimerRef.current = null;
      }
      if (hideReminderTimerRef.current) {
        clearTimeout(hideReminderTimerRef.current);
        hideReminderTimerRef.current = null;
      }
    };
  }, [reminderTime]);

  // 处理悬浮球点击
  const handleBallClick = () => {
    if (isReturnMode) {
      // 点击「返回」：关闭主窗口，恢复展开的悬浮球
      if (isElectron && window.electronAPI?.closeMainWindow) {
        window.electronAPI.closeMainWindow();
        setMainWindowOpen(false);
        setIsExpanded(true);
      } else {
        goBack();
      }
      return;
    }
    if (!isExpanded) {
      trackFloatballOpen();
    }
    setIsExpanded(!isExpanded);
  };

  // 处理菜单项点击
  const handleMenuItemClick = (route: PageRoute, e: React.MouseEvent) => {
    e.stopPropagation();
    
    // 映射路由到 nav_target
    const getNavTarget = (route: PageRoute) => {
      switch (route) {
        case 'folder-selection':
          return 'folder_select';
        case 'decarbon-card':
          return 'cards';
        case 'personal-achievement':
          return 'personal';
        case 'community-incentive':
          return 'community';
        case 'settings':
          return 'settings';
        default:
          return 'folder_select';
      }
    };
    
    const navTarget = getNavTarget(route);
    trackFloatballNavClick(navTarget);
    
    // 实验组 C 无法访问：脱碳卡片 / 个人成就 / 社群（以及脱碳贡献详情）
    if (!hasRouteAccess(route, experimentGroup)) {
      setShowNoAccess(true);
      setTimeout(() => setShowNoAccess(false), 2000);
      setIsExpanded(false);
      return;
    }

    // 实验组 A 无法访问社群页面
    if (route === 'community-incentive' && experimentGroup === 'A') {
      setShowNoAccess(true);
      setTimeout(() => setShowNoAccess(false), 2000);
      setIsExpanded(false);
      return;
    }
    
    if (isElectron && window.electronAPI?.openMainWindow) {
      try {
        window.electronAPI.openMainWindow(route);
        setMainWindowOpen(true);
      } catch (error) {
        console.error('Failed to open main window:', error);
      }
    } else {
      setCurrentPage(route);
    }
    
    setIsExpanded(false);
  };

  // 处理点击外部关闭菜单
  useEffect(() => {
    if (!isExpanded) return;
    
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsExpanded(false);
      }
    };
    
    const timer = setTimeout(() => {
      document.addEventListener('click', handleClickOutside);
    }, 100);
    
    return () => {
      clearTimeout(timer);
      document.removeEventListener('click', handleClickOutside);
    };
  }, [isExpanded]);

  // 计算菜单项的弧形位置 - 左边半包围（从上到下）
  const getMenuItemStyle = (index: number, total: number): React.CSSProperties => {
    const startAngle = 90;
    const totalArc = 180;
    const angleStep = totalArc / (total - 1);
    const angle = startAngle + index * angleStep;
    const radian = (angle * Math.PI) / 180;
    
    const radius = 90;
    const x = Math.cos(radian) * radius;
    const y = -Math.sin(radian) * radius;
    
    return {
      transform: isExpanded 
        ? `translate(${x}px, ${y}px) scale(1)` 
        : 'translate(0, 0) scale(0)',
      opacity: isExpanded ? 1 : 0,
      transitionDelay: isExpanded ? `${index * 50}ms` : `${(total - index - 1) * 30}ms`,
    };
  };

  // 阻止右键菜单和拖拽
  const preventDefaults = (e: React.MouseEvent | React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
  };

  // 点击穿透控制：鼠标进入可交互区域时禁用穿透，离开时启用穿透
  const handleMouseEnterInteractive = () => {
    if (isElectron && window.electronAPI?.setIgnoreMouseEvents) {
      window.electronAPI.setIgnoreMouseEvents(false, false);
    }
  };

  const handleMouseLeaveInteractive = () => {
    if (isElectron && window.electronAPI?.setIgnoreMouseEvents) {
      window.electronAPI.setIgnoreMouseEvents(true, true);
    }
  };

  // 渲染菜单项（包含图标和文字标签）
  const renderMenuItem = (item: MenuItem, index: number) => {
    const labelStyle: React.CSSProperties = {
      position: 'absolute',
      background: 'rgba(255, 255, 255, 0.7)',
      borderRadius: '8px',
      padding: '5px 8px',
      fontSize: '12px',
      fontFamily: 'PingFang SC, sans-serif',
      fontWeight: 500,
      color: '#4c4c4c',
      whiteSpace: 'nowrap',
      pointerEvents: 'none',
    };

    // 根据标签位置调整样式
    switch (item.labelPosition) {
      case 'top':
        Object.assign(labelStyle, { bottom: '100%', left: '50%', transform: 'translateX(-50%)', marginBottom: '8px' });
        break;
      case 'bottom':
        Object.assign(labelStyle, { top: '100%', left: '50%', transform: 'translateX(-50%)', marginTop: '8px' });
        break;
      case 'left':
        Object.assign(labelStyle, { right: '100%', top: '50%', transform: 'translateY(-50%)', marginRight: '8px' });
        break;
      case 'right':
        Object.assign(labelStyle, { left: '100%', top: '50%', transform: 'translateY(-50%)', marginLeft: '8px' });
        break;
    }

    return (
      <div
        key={item.id}
        className="floating-ball-menu-item"
        style={getMenuItemStyle(index, visibleMenuItems.length)}
        onClick={(e) => handleMenuItemClick(item.route, e)}
        onContextMenu={preventDefaults}
        onDragStart={preventDefaults}
        onMouseEnter={handleMouseEnterInteractive}
        onMouseLeave={handleMouseLeaveInteractive}
      >
        <img src={item.icon} alt={item.label} style={{ width: '22px', height: '22px' }} />
        {/* 文字标签：默认隐藏，hover 到 icon 时再显示（CSS 控制） */}
        <div className="floating-ball-menu-label" style={labelStyle}>
          {item.label}
        </div>
      </div>
    );
  };

  return (
    <div 
      ref={containerRef}
      id="floating-ball" 
      className={`floating-ball-container ${isReturnMode ? 'return-mode' : ''}`}
      style={{
        position: isElectron ? 'absolute' : 'fixed',
        left: isElectron ? 0 : 'auto',
        top: isElectron ? 0 : 'auto',
        right: isElectron ? 0 : '20px',
        bottom: isElectron ? 0 : '20px',
        width: isElectron ? '100%' : undefined,
        height: isElectron ? '100%' : undefined,
      }}
      onContextMenu={preventDefaults}
      onDragStart={preventDefaults}
      onDrag={preventDefaults}
      onDragEnd={preventDefaults}
    >
      {/* 提醒文本框 - 在悬浮球左边 */}
      {showReminder && !isReturnMode && (
        <div 
          className="content-stretch flex items-center px-[16px] py-[14px] relative rounded-[16px] shrink-0"
          style={{
            position: 'absolute',
            right: '70px',
            top: '50%',
            transform: 'translateY(-50%)',
            background: 'rgba(255, 255, 255, 0.9)', // #FFFFFF @ 90%
            border: 'none',
            borderRadius: '16px',
            padding: '14px 16px',
            fontSize: '12px',
            fontFamily: 'PingFang SC, sans-serif',
            fontWeight: 400,
            color: '#4c4c4c',
            whiteSpace: 'nowrap',
            zIndex: 100,
            pointerEvents: 'none',
            textAlign: 'center',
            minWidth: 'fit-content',
          }}
          data-node-id="5:1477"
        >
          <p className="css-4hzbpn flex-[1_0_0] font-['PingFang SC',sans-serif] font-normal leading-[1.5] min-h-px min-w-px not-italic relative text-[#4c4c4c] text-[12px]">
            {reminderText || '快来清理一下你的文件夹吧!'}
          </p>
        </div>
      )}

      {/* 无权限访问提示 */}
      {showNoAccess && (
        <div 
          style={{
            position: 'absolute',
            right: '70px',
            top: '50%',
            transform: 'translateY(-50%)',
            background: 'rgba(0, 0, 0, 0.8)',
            color: 'white',
            padding: '12px 20px',
            borderRadius: '8px',
            fontSize: '14px',
            fontFamily: 'PingFang SC, sans-serif',
            whiteSpace: 'nowrap',
            zIndex: 100,
            pointerEvents: 'none',
            animation: 'fadeInOut 2s ease-in-out',
          }}
        >
          无权限访问
        </div>
      )}
      {/* 展开状态的菜单项 */}
      {!isReturnMode && (
        <div className="floating-ball-menu">
          {visibleMenuItems.map((item, index) => renderMenuItem(item, index))}
        </div>
      )}

      {/* 悬浮球主体 */}
      <div 
        className={`floating-ball-main ${isExpanded ? 'expanded' : ''}`}
        onClick={handleBallClick}
        onContextMenu={preventDefaults}
        onDragStart={preventDefaults}
        onMouseEnter={handleMouseEnterInteractive}
        onMouseLeave={handleMouseLeaveInteractive}
      >
        {isReturnMode ? (
          <div className="floating-ball-return">
            <span className="floating-ball-return-label">返回</span>
            <ReturnIcon className="w-full h-full" />
          </div>
        ) : (
          <div className={`floating-ball-blob ${isExpanded ? 'expanded' : ''}`}>
            <img 
              src={isExpanded ? floatingBallExpandedIcon : floatingBallIcon} 
              alt=""
              className="w-full h-full object-contain"
              style={{ 
                width: '100%', 
                height: '100%',
                pointerEvents: 'none',
                userSelect: 'none',
                transition: 'opacity 0.2s ease',
              }}
              draggable={false}
              onDragStart={(e) => e.preventDefault()}
            />
          </div>
        )}
      </div>
    </div>
  );
};

export default FloatingBall;
