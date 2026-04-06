/**
 * 滚动条组件
 * 完全按照Figma设计实现（node-id=5:1334），所有参数保持一致
 */
import { useEffect, useState } from 'react';

interface ScrollbarProps {
  containerRef: React.RefObject<HTMLDivElement>;
  className?: string;
  dataNodeId?: string;
}

const Scrollbar = ({ containerRef, className = '', dataNodeId = '5:1334' }: ScrollbarProps) => {
  const [showScrollbar, setShowScrollbar] = useState(false);
  const [thumbHeight, setThumbHeight] = useState(0);
  const [thumbTop, setThumbTop] = useState(0);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const updateScrollbar = () => {
      // 使用requestAnimationFrame确保DOM已更新
      requestAnimationFrame(() => {
        const { scrollHeight, clientHeight, scrollTop } = container;
        
        // 判断是否需要显示滚动条（添加小的容差，避免浮点数误差）
        const needsScrollbar = scrollHeight > clientHeight + 1;
        setShowScrollbar(needsScrollbar);

        if (needsScrollbar) {
          // 计算滚动条thumb的高度和位置
          // 轨道高度 = 容器高度 - 上下padding（1.5px * 2 = 3px）
          const trackHeight = clientHeight - 3;
          const thumbHeightRatio = clientHeight / scrollHeight;
          const thumbHeight = Math.max(20, trackHeight * thumbHeightRatio); // 最小高度20px
          const maxThumbTop = trackHeight - thumbHeight;
          const scrollableHeight = scrollHeight - clientHeight;
          const thumbTop = scrollableHeight > 0 
            ? (scrollTop / scrollableHeight) * maxThumbTop 
            : 0;

          setThumbHeight(thumbHeight);
          setThumbTop(thumbTop);
        } else {
          // 重置值
          setThumbHeight(0);
          setThumbTop(0);
        }
      });
    };

    // 初始更新
    updateScrollbar();

    // 监听滚动事件
    container.addEventListener('scroll', updateScrollbar);
    
    // 监听resize事件（如果容器大小改变）
    const resizeObserver = new ResizeObserver(updateScrollbar);
    resizeObserver.observe(container);

    // 监听内容变化
    const mutationObserver = new MutationObserver(updateScrollbar);
    mutationObserver.observe(container, {
      childList: true,
      subtree: true,
      attributes: true,
    });

    return () => {
      container.removeEventListener('scroll', updateScrollbar);
      resizeObserver.disconnect();
      mutationObserver.disconnect();
    };
  }, [containerRef]);

  if (!showScrollbar) {
    return null;
  }

  return (
    <div 
      className={`h-full overflow-clip relative shrink-0 w-[6px] ${className}`}
      data-name="Scrollbar - Vertical" 
      data-node-id={dataNodeId}
    >
      {/* 轨道 - 非常淡的浅灰色，略带透明，宽度3px */}
      <div 
        className="absolute bottom-[1.5px] left-1/2 top-[1.5px] translate-x-[-50%] w-[3px] bg-[rgba(0,0,0,0.05)] rounded-[1000px]"
        data-name="Track" 
        data-node-id="I5:1334;264:597"
      >
        {/* 滑块 - 颜色比轨道略深，半透明，圆角，宽度3px */}
        <div 
          className="absolute bg-[rgba(0,0,0,0.15)] rounded-[1000px] w-[3px] left-1/2 translate-x-[-50%]"
          style={{
            height: `${thumbHeight}px`,
            top: `${thumbTop}px`,
          }}
          data-name="Thumb" 
          data-node-id="I5:1334;264:598"
        />
      </div>
    </div>
  );
};

export default Scrollbar;
