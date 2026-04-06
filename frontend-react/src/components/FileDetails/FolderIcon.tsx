/**
 * 文件夹图标组件（用于重复文件差异部分）
 * 完全按照Figma设计实现
 */
interface FolderIconProps {
  className?: string;
}

const FolderIcon = ({ className }: FolderIconProps) => {
  return (
    <div
      className={`relative shrink-0 h-[40px] w-[30px] flex items-center justify-center overflow-hidden ${className || ''}`}
      data-node-id="81:3287"
    >
      <img
        alt=""
        className="block w-full h-full object-contain"
        src="/39e2e1525d1994febe39a64e39423868935eb186.png"
      />
    </div>
  );
};

export default FolderIcon;
