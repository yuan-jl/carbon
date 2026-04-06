/**
 * 社群激励界面
 * 完全参照 front/社群 目录的 Figma 实现重构
 */
import { useState, useEffect } from 'react';
import { useAppStore } from '@/stores/appStore';
import { useConfigStore } from '@/stores/configStore';
import { trackCommunityPageImpression } from '@/services/analyticsService';
import { publicPath } from '@/utils/publicPath';

const CommunityIncentive = () => {
  const { setCurrentPage } = useAppStore();
  const { hasCommunityAccess, loadConfig, isLoading, checkCommunityAccess, config, error } = useConfigStore();
  const [hasLoadedConfig, setHasLoadedConfig] = useState(false);

  // 加载配置，检查权限
  useEffect(() => {
    if (!hasLoadedConfig) {
      loadConfig().then(() => {
        setHasLoadedConfig(true);
      }).catch(() => {
        setHasLoadedConfig(true);
      });
    }
  }, []);

  useEffect(() => {
    if (config) {
      checkCommunityAccess();
    }
  }, [config, checkCommunityAccess]);

  // 发送社群页曝光事件
  useEffect(() => {
    trackCommunityPageImpression();
  }, []);

  // #region agent log
  useEffect(() => {
    const logElementDimensions = () => {
      // 查找所有关键元素
      const frame29 = document.querySelector('.content-stretch.flex.flex-col.gap-\\[10px\\].items-center');
      const group9 = frame29?.querySelector('.grid-cols-\\[max-content\\]');
      const group7 = group9?.querySelector('.col-1.grid-cols-\\[max-content\\]');
      const group6 = group7?.querySelector('.col-1.ml-\\[31\\.83px\\]');
      const amounts = group7?.querySelector(".col-1.font-\\[\\'PingFang_SC\\:Regular\\");
      const bars = group7?.querySelector('.col-1.ml-\\[33\\.84px\\]');
      const group4 = group7?.querySelector('.col-1.ml-\\[6\\.18px\\]');
      const group5 = group7?.querySelector('.col-1.ml-\\[44\\.18px\\]');
      const group8 = group9?.querySelector('.col-1.ml-\\[185px\\]');
      const frame27 = frame29?.querySelector('.content-stretch.flex.gap-\\[27px\\]');
      
      // 检查Frame29
      if (frame29) {
        const rect = frame29.getBoundingClientRect();
        const computedStyle = window.getComputedStyle(frame29);
        fetch('http://127.0.0.1:7242/ingest/e5a1ce8b-994c-470e-9288-ebf6f5f71169',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'CommunityIncentive.tsx:useEffect',message:'Frame29 container visibility check',data:{width:rect.width,height:rect.height,display:computedStyle.display,visibility:computedStyle.visibility,opacity:computedStyle.opacity,className:frame29.className,childrenCount:frame29.children.length},timestamp:Date.now(),sessionId:'debug-session',runId:'run2',hypothesisId:'F'})}).catch(()=>{});
      } else {
        fetch('http://127.0.0.1:7242/ingest/e5a1ce8b-994c-470e-9288-ebf6f5f71169',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'CommunityIncentive.tsx:useEffect',message:'Frame29 NOT FOUND',data:{},timestamp:Date.now(),sessionId:'debug-session',runId:'run2',hypothesisId:'F'})}).catch(()=>{});
      }
      
      // 检查Group9
      if (group9) {
        const rect = group9.getBoundingClientRect();
        const computedStyle = window.getComputedStyle(group9);
        fetch('http://127.0.0.1:7242/ingest/e5a1ce8b-994c-470e-9288-ebf6f5f71169',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'CommunityIncentive.tsx:useEffect',message:'Group9 visibility check',data:{width:rect.width,height:rect.height,display:computedStyle.display,visibility:computedStyle.visibility,opacity:computedStyle.opacity,childrenCount:group9.children.length},timestamp:Date.now(),sessionId:'debug-session',runId:'run2',hypothesisId:'F'})}).catch(()=>{});
      } else {
        fetch('http://127.0.0.1:7242/ingest/e5a1ce8b-994c-470e-9288-ebf6f5f71169',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'CommunityIncentive.tsx:useEffect',message:'Group9 NOT FOUND',data:{},timestamp:Date.now(),sessionId:'debug-session',runId:'run2',hypothesisId:'F'})}).catch(()=>{});
      }
      
      // 检查Group7
      if (group7) {
        const rect = group7.getBoundingClientRect();
        const computedStyle = window.getComputedStyle(group7);
        fetch('http://127.0.0.1:7242/ingest/e5a1ce8b-994c-470e-9288-ebf6f5f71169',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'CommunityIncentive.tsx:useEffect',message:'Group7 visibility check',data:{width:rect.width,height:rect.height,display:computedStyle.display,visibility:computedStyle.visibility,opacity:computedStyle.opacity,childrenCount:group7.children.length},timestamp:Date.now(),sessionId:'debug-session',runId:'run2',hypothesisId:'F'})}).catch(()=>{});
      } else {
        fetch('http://127.0.0.1:7242/ingest/e5a1ce8b-994c-470e-9288-ebf6f5f71169',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'CommunityIncentive.tsx:useEffect',message:'Group7 NOT FOUND',data:{},timestamp:Date.now(),sessionId:'debug-session',runId:'run2',hypothesisId:'F'})}).catch(()=>{});
      }
      
      // 检查各个子元素
      const elements = [
        {name:'Group6',el:group6},
        {name:'Amounts',el:amounts},
        {name:'Bars',el:bars},
        {name:'Group4',el:group4},
        {name:'Group5',el:group5},
        {name:'Group8',el:group8},
        {name:'Frame27',el:frame27}
      ];
      
      elements.forEach(({name,el}) => {
        if (el) {
          const rect = el.getBoundingClientRect();
          const computedStyle = window.getComputedStyle(el);
          fetch('http://127.0.0.1:7242/ingest/e5a1ce8b-994c-470e-9288-ebf6f5f71169',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'CommunityIncentive.tsx:useEffect',message:`${name} visibility check`,data:{width:rect.width,height:rect.height,display:computedStyle.display,visibility:computedStyle.visibility,opacity:computedStyle.opacity,left:rect.left,top:rect.top},timestamp:Date.now(),sessionId:'debug-session',runId:'run2',hypothesisId:'F'})}).catch(()=>{});
        } else {
          fetch('http://127.0.0.1:7242/ingest/e5a1ce8b-994c-470e-9288-ebf6f5f71169',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({location:'CommunityIncentive.tsx:useEffect',message:`${name} NOT FOUND`,data:{},timestamp:Date.now(),sessionId:'debug-session',runId:'run2',hypothesisId:'F'})}).catch(()=>{});
        }
      });
    };
    
    const timeoutId = setTimeout(logElementDimensions, 500);
    return () => clearTimeout(timeoutId);
  }, [hasLoadedConfig]);
  // #endregion

  useEffect(() => {
    checkCommunityAccess();
  }, [checkCommunityAccess, hasCommunityAccess]);

  // 按星期几选择 community_days 图片（周二=DAY1，周三=DAY2，…，周一=DAY7，周日=DAY6）
  const dayOfWeek = new Date().getDay(); // 0=周日, 1=周一, …, 6=周六
  const dayIndex = ((dayOfWeek + 6) % 7) || 7;
  const dayImageSrc = publicPath(`community_days/DAY${dayIndex}.png`);

  // 图表数据、用户活动数据预留（需要时从版本历史恢复）

  // 加载中状态
  if (isLoading || !hasLoadedConfig || (!config && !error)) {
    return (
      <div className="flex w-full h-full items-center justify-center bg-gradient-to-br from-[#E0F7FA] via-[#E8F5E9] to-[#F0E8F5]">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-blue-500 mx-auto mb-4"></div>
          <p className="text-gray-600">加载中...</p>
        </div>
      </div>
    );
  }

  // 无权限状态
  if (config && !hasCommunityAccess) {
    return (
      <div className="flex w-full h-full bg-gradient-to-br from-[#E0F7FA] via-[#E8F5E9] to-[#F0E8F5]">
        {/* 左侧导航栏 */}
        <div className="content-stretch flex flex-col h-[792px] items-center justify-between pb-[20px] pt-[40px] relative shrink-0 w-[60px]">
          <div className="content-stretch flex flex-col gap-[60px] items-center justify-center relative shrink-0 w-full">
            <div className="relative shrink-0 size-[34px]">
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

        {/* 无权限提示 */}
        <div className="flex-1 flex items-center justify-center p-8">
          <div className="bg-white rounded-[16px] p-8 shadow-lg max-w-md text-center">
            <div className="w-20 h-20 rounded-full bg-gray-100 flex items-center justify-center mx-auto mb-6">
              <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="#6B7280" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="10" />
                <line x1="12" y1="8" x2="12" y2="12" />
                <line x1="12" y1="16" x2="12.01" y2="16" />
              </svg>
            </div>
            <h2 className="font-['PingFang SC',sans-serif] font-semibold text-[24px] text-black mb-4">
              无访问权限
            </h2>
            <p className="font-['PingFang SC',sans-serif] font-normal text-[16px] text-gray-600 mb-6">
              您当前的实验组设置不包含社群功能访问权限
            </p>
            <button
              onClick={() => setCurrentPage('settings')}
              className="bg-[#4F46E5] text-white px-6 py-3 rounded-full font-['PingFang SC',sans-serif] font-semibold hover:bg-[#4338CA] transition-colors"
            >
              前往设置
            </button>
          </div>
        </div>
      </div>
    );
  }

  // 有权限状态 - 完全参照参考实现
  return (
    <div className="content-stretch flex flex-col gap-[10px] items-start overflow-clip relative rounded-[8px] size-full">
      {/* 背景图片 */}
      <img 
        alt="" 
        className="absolute inset-0 max-w-none object-cover opacity-90 pointer-events-none rounded-[8px] size-full" 
        src={publicPath('d9de7d07d50fcd14727456bd8ccd43135e33b599.png')} 
      />

      {/* 左侧导航栏 */}
      <div className="content-stretch flex flex-col items-start relative shrink-0 w-[1280px]">
        {/* TitleBar - 占位 */}
        <div className="content-stretch flex items-center justify-between relative shrink-0 w-full h-[40px]" />

        {/* 左侧导航 */}
        <div className="content-stretch flex flex-col h-[792px] items-center justify-between pb-[20px] pt-[40px] relative shrink-0 w-[60px]">
          <div className="content-stretch flex flex-col gap-[60px] items-center justify-center relative shrink-0 w-full">
            <div className="relative shrink-0 size-[34px]">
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
      </div>

      {/* 主内容区域：按星期几显示 community_days 图片，支持左右上下滑动，6px hover 可见滚动条 */}
      <div className="absolute content-stretch flex flex-col h-[792px] items-start left-[60px] p-[21px] rounded-tl-[16px] top-[40px] w-[1220px] scrollbar-community">
        <div className="min-w-full min-h-full flex flex-col items-start relative shrink-0">
          <img
            alt=""
            className="w-full h-full min-w-full min-h-full object-contain object-bottom pointer-events-none rounded-tl-[16px]"
            src={dayImageSrc}
          />
        </div>
      </div>
    </div>
  );
};

export default CommunityIncentive;
