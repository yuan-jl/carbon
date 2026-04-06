/**
 * 返回图标组件
 * 圆形背景 + 箭头图标与 Group 2090051416.svg 一致
 */
const ReturnIcon = ({ className }: { className?: string }) => {
  return (
    <div className={className} data-name="Return Icon" data-node-id="5:1250">
      <svg
        width="80"
        height="80"
        viewBox="0 0 80 80"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="w-full h-full"
      >
        <defs>
          <radialGradient id="returnGradient" cx="50%" cy="50%">
            <stop offset="0%" stopColor="rgba(221, 255, 219, 0.85)" />
            <stop offset="100%" stopColor="rgba(255, 255, 255, 0.85)" />
          </radialGradient>
        </defs>
        <circle
          cx="40"
          cy="40"
          r="38"
          fill="url(#returnGradient)"
          stroke="rgba(255, 255, 255, 0.85)"
          strokeWidth="1.5"
        />
        <circle cx="32" cy="28" r="12" fill="rgba(255, 255, 255, 0.4)" opacity="0.6" />
        {/* 箭头图标 - Group 2090051416.svg，居中缩放至圆形内 */}
        <g transform="translate(28, 28.6) scale(1.2)">
          <path d="M1.08301 17.75H12.083C15.949 17.75 19.083 14.616 19.083 10.75C19.083 6.88401 15.949 3.75 12.083 3.75H1.08301" stroke="rgba(0, 0, 0, 0.85)" strokeWidth="1.5" strokeLinecap="round" fill="none" />
          <path d="M4.08301 0.75L1.14967 2.95C0.616341 3.35 0.616341 4.15 1.14967 4.55L4.08301 6.75" stroke="rgba(0, 0, 0, 0.85)" strokeWidth="1.5" strokeLinecap="round" fill="none" />
        </g>
      </svg>
    </div>
  );
};

export default ReturnIcon;
