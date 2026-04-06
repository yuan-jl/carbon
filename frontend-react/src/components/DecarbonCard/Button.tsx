/**
 * Button组件
 * 支持主题样式动态配置
 */
import React from 'react';

type ButtonProps = {
  className?: string;
  textClassName?: string;
  level?: "Button" | "Button Secondary";
  state?: "Default" | "Pressed";
  index?: "A" | "E" | "D" | "B" | "C";
  onClick?: () => void;
  style?: React.CSSProperties;
  disabled?: boolean;
};

function Button({ className, textClassName, level = "Button", state = "Default", index = "A", onClick, style, disabled }: ButtonProps) {
  const handleClick = disabled ? undefined : onClick;
  const wrapperStyle = disabled ? { ...style, opacity: 0.5, pointerEvents: 'none' as const } : style;
  if (level === "Button Secondary") {
    return (
      <div 
        className={`${className} cursor-pointer hover:opacity-80 transition-opacity`}
        onClick={handleClick}
        style={wrapperStyle}
        data-name={`level=Button Secondary, state=${state}, index=${index}`}
        data-node-id="0:107"
      >
        <p className={`css-ew64yg font-['PingFang SC',sans-serif] font-normal leading-[normal] not-italic relative shrink-0 text-[10px] text-[color:var(--labels-vibrant-use-plus-lighter-darker-secondary,#808080)] ${textClassName || ''}`} data-node-id="0:108">
          忽略
        </p>
      </div>
    );
  }
  return (
    <div 
      className={`${className} cursor-pointer hover:opacity-90 transition-opacity`}
      onClick={handleClick}
      style={wrapperStyle}
      data-name={`level=Button, state=${state}, index=${index}`}
      data-node-id="0:87"
    >
      <p className={`css-ew64yg font-['PingFang SC',sans-serif] font-normal leading-[normal] not-italic relative shrink-0 text-[10px] text-white ${textClassName || ''}`} data-node-id="0:88">
        清理这组文件
      </p>
    </div>
  );
}

export default Button;
