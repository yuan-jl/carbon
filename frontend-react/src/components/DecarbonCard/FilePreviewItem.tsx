/**
 * 文件预览项组件
 * 完全按照Figma设计实现
 */
import { useEffect, useMemo, useState } from 'react';
import CheckmarkIcon from '@/components/FolderSelection/CheckmarkIcon';
import { publicPath } from '@/utils/publicPath';

interface FilePreviewItemProps {
  name: string;
  size: string;
  date: string;
  path: string;
  isDir?: boolean;
  checked: boolean;
  onToggle?: () => void;
  hasBackground?: boolean;
}

const FilePreviewItem = ({ name, size, date, path, isDir = false, checked, onToggle, hasBackground = false }: FilePreviewItemProps) => {
  const splitFileName = (n: string): { base: string; ext: string } => {
    const s = String(n || '');
    const lastDot = s.lastIndexOf('.');
    // lastDot===0: .env 这类隐藏文件，不做“保留扩展名”拆分
    if (lastDot > 0 && lastDot < s.length - 1) {
      return { base: s.slice(0, lastDot), ext: s.slice(lastDot) };
    }
    return { base: s, ext: '' };
  };

  // 文件名展示：
  // - 未超宽时：正常显示完整文件名
  // - 超宽时：中间省略，但保留扩展名（例如：xxx… .PDF）
  const { base: displayBase, ext: displayExt } = useMemo(() => splitFileName(name), [name]);

  // 从文件名推导扩展名，并加载 public/file_icons/type=XXX.svg（失败则回退 DEFAULT）
  const extension = useMemo(() => {
    const lastDot = name.lastIndexOf('.');
    if (lastDot === -1) return '';
    return name.slice(lastDot + 1).trim().toLowerCase();
  }, [name]);

  const defaultIconSrc = useMemo(() => publicPath('file_icons/type=DEFAULT.svg'), []);
  const folderIconSrc = useMemo(() => publicPath('39e2e1525d1994febe39a64e39423868935eb186.png'), []);
  const computedIconSrc = useMemo(() => {
    if (isDir) return folderIconSrc;
    if (!extension) return defaultIconSrc;
    return publicPath(`file_icons/type=${extension.toUpperCase()}.svg`);
  }, [extension, defaultIconSrc, folderIconSrc, isDir]);

  const [iconSrc, setIconSrc] = useState<string>(computedIconSrc);
  useEffect(() => {
    setIconSrc(computedIconSrc);
  }, [computedIconSrc]);

  return (
    <div className={`${hasBackground ? 'bg-[rgba(255,255,255,0.5)]' : ''} flex flex-col items-start pt-[8px] pr-[10px] pb-[8px] pl-[6px] relative rounded-[8px] shrink-0 w-[175px] h-[120px]`} data-node-id={hasBackground ? "5:2466" : "5:2452"}>
      {/* 勾选框 - 绝对定位在左上角 */}
      <div 
        onClick={onToggle}
        className="absolute top-[8px] left-[6px] z-10 flex items-center justify-center size-[14px] cursor-pointer"
        data-name="Checkboxes-notransparent"
        data-node-id="5:2470"
      >
        <div className="flex flex-[1_0_0] h-full items-center justify-center min-h-px min-w-px overflow-clip px-[4.375px] py-[3.5px] relative rounded-[4.812px]" data-name="Checkbox" data-node-id="I5:2470;174:78">
          <div className={`absolute inset-0 ${checked ? 'bg-black' : 'bg-white border-[0.6px] border-black'}`} data-name="Tint" data-node-id="I5:2470;174:79;702:4389" />
          {checked && (
            <div className="h-[7.814px] relative shrink-0 w-[8.146px]" data-name="Checkmark" data-node-id="I5:2470;174:80">
              <CheckmarkIcon />
            </div>
          )}
        </div>
      </div>
      {/* 文件内容区域 - 为勾选框留出空间 */}
      <div className="flex items-start relative shrink-0 w-[159px] pl-[20px]" data-node-id="5:2467">
        <div className="flex flex-col gap-[8px] items-center relative shrink-0 w-full" data-node-id="5:2471">
          <div className="flex items-center justify-center px-[4px] py-0 relative shrink-0 size-[48px]" data-node-id="5:2472">
            <img
              alt=""
              className="block max-w-none max-h-full w-full h-full object-contain"
              src={iconSrc}
              onError={() => setIconSrc(defaultIconSrc)}
            />
          </div>
          <div className="flex flex-col gap-[2px] items-center justify-center relative shrink-0 w-full" data-node-id="5:2474">
            <div className="relative w-full min-w-0 group" data-name="Name tooltip">
              <p className="css-ew64yg font-['PingFang SC',sans-serif] font-semibold leading-[normal] not-italic relative text-[12px] text-[color:var(--Labels-Primary,rgba(0,0,0,0.85))] w-full min-w-0 text-center" data-node-id="5:2475">
                <span className="inline-flex min-w-0 max-w-full justify-center">
                  {isDir || !displayExt ? (
                    <span className="truncate">{name}</span>
                  ) : (
                    <>
                      <span className="truncate">{displayBase}</span>
                      {/* 给扩展名留一个空格，更像“xxx… .PDF” */}
                      <span className="shrink-0">{` ${displayExt}`}</span>
                    </>
                  )}
                </span>
              </p>
              <div className="absolute left-1/2 -translate-x-1/2 bottom-full mb-[6px] z-[60] max-w-[520px] min-w-[120px] px-[8px] py-[6px] rounded-[6px] bg-[rgba(0,0,0,0.8)] text-white text-[10px] leading-[1.4] opacity-0 pointer-events-none transition-opacity duration-150 group-hover:opacity-100 break-all text-center">
                {name}
              </div>
            </div>
            <div className="flex gap-[4px] items-center justify-center relative shrink-0 w-full" data-node-id="5:2476">
              <p className="css-ew64yg font-['PingFang SC',sans-serif] font-normal leading-[normal] not-italic relative shrink-0 text-[10px] text-[color:var(--labels-vibrant-use-plus-lighter-darker-secondary,#808080)]" data-node-id="5:2477">
                {size}
              </p>
              <div className="h-[7px] relative shrink-0 w-0" data-node-id="5:2478">
                <span className="text-[10px] text-[color:var(--labels-vibrant-use-plus-lighter-darker-secondary,#808080)]">·</span>
              </div>
              <p className="css-ew64yg font-['PingFang SC',sans-serif] font-normal leading-[normal] not-italic relative shrink-0 text-[10px] text-[color:var(--labels-vibrant-use-plus-lighter-darker-secondary,#808080)]" data-node-id="5:2479">
                {date}
              </p>
            </div>
            <div className="relative w-full min-w-0 group" data-name="Path tooltip">
              <p
                className="css-ew64yg font-['PingFang SC',sans-serif] font-normal leading-[normal] not-italic relative text-[9px] text-[color:var(--labels-vibrant-use-plus-lighter-darker-secondary,#808080)] w-full min-w-0 text-left truncate"
                data-node-id="5:2480"
              >
                {path}
              </p>
              <div className="absolute left-0 bottom-full mb-[6px] z-[60] max-w-[520px] px-[8px] py-[6px] rounded-[6px] bg-[rgba(0,0,0,0.8)] text-white text-[10px] leading-[1.4] opacity-0 pointer-events-none transition-opacity duration-150 group-hover:opacity-100 break-all">
                {path}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default FilePreviewItem;
