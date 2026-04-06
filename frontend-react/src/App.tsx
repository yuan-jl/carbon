import { useEffect, useRef } from 'react';
import { useAppStore, PageRoute } from './stores/appStore';
import { generateUserId } from './services/analyticsService';
import { useConfigStore } from './stores/configStore';
import { hasRouteAccess } from './utils/accessControl';

// 页面组件
import FolderSelection from './pages/FolderSelection/FolderSelection';
import DecarbonCard from './pages/DecarbonCard/DecarbonCard';
import FileDetails from './pages/FileDetails/FileDetails';
import FileDetailsSimilar from './pages/FileDetailsSimilar/FileDetailsSimilar';
import DecarbonContribution from './pages/DecarbonContribution/DecarbonContribution';
import PersonalAchievement from './pages/PersonalAchievement/PersonalAchievement';
import CommunityIncentive from './pages/CommunityIncentive/CommunityIncentive';
import Settings from './pages/Settings/Settings';
import FloatingBall from './components/FloatingBall/FloatingBall';

import './styles/app.css';

// 有效的页面路由列表
const validPages: PageRoute[] = [
  'folder-selection',
  'decarbon-card',
  'file-details',
  'file-details-similar',
  'decarbon-contribution',
  'personal-achievement',
  'community-incentive',
  'settings',
];

function App() {
  const { currentPage, setCurrentPage } = useAppStore();
  const { config } = useConfigStore();
  const experimentGroup = config?.experiment_group || 'A';
  const isInitialMount = useRef(true);
  const initializedFromUrl = useRef(false);
  const initialUrlPage = useRef<PageRoute | null>(null);
  
  // 检查是否是悬浮球模式
  const params = new URLSearchParams(window.location.search);
  const isFloatingBallMode = params.get('mode') === 'floating-ball';

  // 根据URL参数设置页面（只在初始化时执行一次）
  useEffect(() => {
    // 悬浮球模式下跳过页面路由逻辑
    if (isFloatingBallMode) return;
    if (initializedFromUrl.current) return;
    initializedFromUrl.current = true;
    
    // 初始化用户 ID，确保埋点服务使用固定的用户 ID
    generateUserId();
    
    const params = new URLSearchParams(window.location.search);
    const pageParam = params.get('page') as PageRoute | null;
    initialUrlPage.current = pageParam;
    
    if (pageParam && validPages.includes(pageParam)) {
      setCurrentPage(pageParam);
    } else if (pageParam && !validPages.includes(pageParam)) {
      setCurrentPage('folder-selection');
      window.history.replaceState({}, '', window.location.pathname);
    }
    
    setTimeout(() => {
      isInitialMount.current = false;
    }, 0);
  }, [setCurrentPage, isFloatingBallMode]);

  // 监听URL变化（用于浏览器前进后退）
  useEffect(() => {
    if (isFloatingBallMode) return;
    
    const handlePopState = () => {
      const params = new URLSearchParams(window.location.search);
      const pageParam = params.get('page') as PageRoute | null;
      if (pageParam && validPages.includes(pageParam)) {
        setCurrentPage(pageParam);
      } else if (!pageParam) {
        setCurrentPage('folder-selection');
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [setCurrentPage, isFloatingBallMode]);

  // 页面切换时更新URL
  useEffect(() => {
    if (isFloatingBallMode) return;
    if (isInitialMount.current) return;
    
    const params = new URLSearchParams(window.location.search);
    const urlPage = params.get('page') as PageRoute | null;
    
    if (initialUrlPage.current === currentPage && urlPage === currentPage) {
      return;
    }
    
    if (urlPage !== currentPage) {
      const newParams = new URLSearchParams();
      newParams.set('page', currentPage);
      const newUrl = `${window.location.pathname}?${newParams.toString()}`;
      window.history.replaceState({}, '', newUrl);
    }
  }, [currentPage, isFloatingBallMode]);

  // 实验组权限变更后，若当前页面无访问权限，自动回到设置页
  useEffect(() => {
    if (!hasRouteAccess(currentPage, experimentGroup)) {
      setCurrentPage('settings');
    }
  }, [currentPage, experimentGroup, setCurrentPage]);

  // 根据当前页面路由渲染对应组件
  const renderPage = () => {
    switch (currentPage) {
      case 'folder-selection':
        return <FolderSelection />;
      case 'decarbon-card':
        return <DecarbonCard />;
      case 'file-details':
        return <FileDetails />;
      case 'file-details-similar':
        return <FileDetailsSimilar />;
      case 'decarbon-contribution':
        return <DecarbonContribution />;
      case 'personal-achievement':
        return <PersonalAchievement />;
      case 'community-incentive':
        return <CommunityIncentive />;
      case 'settings':
        return <Settings />;
      default:
        return <FolderSelection />;
    }
  };

  // 悬浮球模式：只显示悬浮球
  if (isFloatingBallMode) {
    return (
      <div 
        id="floating-ball-container" 
        style={{
          width: '100vw', 
          height: '100vh', 
          overflow: 'visible',
          background: 'transparent',
          position: 'relative',
        }}
      >
        <FloatingBall />
      </div>
    );
  }

  // 正常模式：根容器铺满视口；选择文件夹、脱碳卡片在 Electron 中为居中无边框窗口，不提供拖拽
  // 使用 currentPage 而非 URL 判断：setCurrentPage 后 URL 在 useEffect 才更新，若用 params 会导致返回脱碳卡片时 urlPage 仍为 file-details，出现错误灰色背景
  // file-details 从脱碳卡片进入，共用无边框窗口，也应使用透明背景
  const isFramelessMode =
    currentPage === 'decarbon-card' ||
    currentPage === 'folder-selection' ||
    currentPage === 'file-details' ||
    currentPage === 'file-details-similar' ||
    currentPage === 'decarbon-contribution';
  const bgColor = isFloatingBallMode || isFramelessMode ? 'transparent' : '#f0f4f8';

  return (
    <div 
      id="app-container" 
      className="w-full h-screen min-h-screen overflow-auto custom-scrollbar-y custom-scrollbar-x" 
      style={{ 
        backgroundColor: bgColor,
        background: bgColor
      }}
    >
      {renderPage()}
    </div>
  );
}

export default App;
