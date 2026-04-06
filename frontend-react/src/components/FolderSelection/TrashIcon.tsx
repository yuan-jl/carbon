/**
 * 垃圾桶图标组件
 * 完全按照Figma设计实现（node-id=5:1360），所有参数保持一致
 */
const TrashIcon = ({ className }: { className?: string }) => {
  return (
    <div className={className} data-name="Trash Icon" data-node-id="5:1360">
      <svg 
        width="16" 
        height="16" 
        viewBox="0 0 16 16" 
        fill="none" 
        xmlns="http://www.w3.org/2000/svg"
        className="w-full h-full"
        style={{ display: 'block' }}
      >
        {/* 垃圾桶盖子把手部分 */}
        <path 
          d="M5.5 4.5V2.5C5.5 2.22386 5.72386 2 6 2H10C10.2761 2 10.5 2.22386 10.5 2.5V4.5" 
          stroke="#808080" 
          strokeWidth="1.2" 
          strokeLinecap="round" 
          strokeLinejoin="round"
        />
        {/* 垃圾桶盖子 - 顶部横线 */}
        <path 
          d="M3.5 4.5H12.5" 
          stroke="#808080" 
          strokeWidth="1.2" 
          strokeLinecap="round" 
          strokeLinejoin="round"
        />
        {/* 垃圾桶主体 - 上宽下窄的梯形 */}
        <path 
          d="M4.5 4.5V11.5C4.5 11.7761 4.72386 12 5 12H11C11.2761 12 11.5 11.7761 11.5 11.5V4.5" 
          stroke="#808080" 
          strokeWidth="1.2" 
          strokeLinecap="round" 
          strokeLinejoin="round"
        />
        {/* 内部左侧竖线 */}
        <path 
          d="M6.5 7V10" 
          stroke="#808080" 
          strokeWidth="1.2" 
          strokeLinecap="round" 
          strokeLinejoin="round"
        />
        {/* 内部右侧竖线 */}
        <path 
          d="M9.5 7V10" 
          stroke="#808080" 
          strokeWidth="1.2" 
          strokeLinecap="round" 
          strokeLinejoin="round"
        />
      </svg>
    </div>
  );
};

export default TrashIcon;
