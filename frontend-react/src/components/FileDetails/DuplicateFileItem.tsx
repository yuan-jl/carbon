/**
 * 重复文件列表项组件
 * 完全按照Figma设计实现
 */
import CheckmarkIcon from '@/components/FolderSelection/CheckmarkIcon';
import FileTypeIcon from './FileTypeIcon';

interface DuplicateFileItemProps {
  index: number;
  name: string;
  size?: string;
  modified?: string;
  created: string;
  path: string;
  extension?: string;
  isDir?: boolean;
  isDelete?: boolean;
  checked: boolean;
  onToggle?: () => void;
}

const DuplicateFileItem = ({ 
  index, 
  name, 
  size, 
  modified, 
  created, 
  path, 
  extension = '', 
  isDir = false, 
  isDelete = false,
  checked, 
  onToggle 
}: DuplicateFileItemProps) => {
  const baseNodeId = 3304 + (index - 1) * 17;
  // 需求：delete 且选中也要纯白底（不走灰色选中底）
  const containerBgClass = isDelete
    ? 'bg-[#FFFFFF]'
    : '';
  
  return (
    <div
      className={`content-stretch flex flex-col items-start p-[6px] relative rounded-[4px] shrink-0 min-w-full w-max ${containerBgClass}`}
      data-node-id={`81:${baseNodeId}`}
    >
      <div className="content-stretch flex gap-[16px] items-start relative shrink-0 min-w-full w-max" data-node-id={`81:${baseNodeId + 1}`}>
        <div className="content-stretch flex items-center relative shrink-0 size-[16px]" data-name="Checkboxes-notransparent" data-node-id={`81:${baseNodeId + 2}`}>
          <button
            type="button"
            onClick={onToggle}
            className="content-stretch flex flex-[1_0_0] h-full items-center justify-center min-h-px min-w-px overflow-clip px-[5px] py-[4px] relative rounded-[5.5px] cursor-pointer"
            aria-pressed={checked}
            data-name="Checkbox"
            data-node-id={`I81:${baseNodeId + 2};174:78`}
          >
            <div
              className={`pointer-events-none absolute inset-0 ${
                checked
                  ? 'bg-black'
                  : 'bg-transparent border-[0.6px] border-solid border-[rgba(203,203,203,0.6)]'
              }`}
              data-name="Tint"
              data-node-id={`I81:${baseNodeId + 2};174:79;702:4389`}
            />
            {checked && (
              <div className="h-[8.93px] relative shrink-0 w-[9.31px]" data-name="Checkmark" data-node-id={`I81:${baseNodeId + 2};174:80`}>
                <CheckmarkIcon />
              </div>
            )}
          </button>
        </div>
        <div className="content-stretch flex isolate items-start pl-0 pr-0 py-0 relative shrink-0" data-node-id={`81:${baseNodeId + 3}`}>
          <div className="bg-[rgba(255,255,255,0.96)] content-stretch flex flex-col items-center justify-center mr-[-6px] px-[12px] py-[6px] relative rounded-[5.5px] shrink-0 size-[16px] z-[2]" data-node-id={`81:${baseNodeId + 4}`}>
            <p className="css-ew64yg font-['PingFang SC',sans-serif] font-medium leading-[normal] not-italic relative shrink-0 text-[12px] text-[color:var(--labels-vibrant-use-plus-lighter-darker-secondary,#808080)] text-center" data-node-id={`81:${baseNodeId + 5}`}>
              {index}
            </p>
          </div>
          <FileTypeIcon extension={extension} isDir={isDir} name={name} />
        </div>
        <div className="content-stretch flex flex-[1_0_0] flex-col font-['PingFang SC',sans-serif] font-normal gap-[2px] items-start leading-[normal] min-h-px min-w-px not-italic relative text-[14px]" data-node-id={`81:${baseNodeId + 7}`}>
          <div className="content-stretch flex gap-[6px] items-center relative shrink-0 min-w-0 w-max" data-node-id={`81:${baseNodeId + 8}`}>
            <p className="css-ew64yg relative shrink-0 text-[color:var(--labels-vibrant-use-plus-lighter-darker-secondary,#808080)]" data-node-id={`81:${baseNodeId + 9}`}>
              文件名称：
            </p>
            <p
              className="css-ew64yg relative text-[color:var(--labels-vibrant-use-plus-lighter-darker-primary,#4c4c4c)] whitespace-nowrap"
              data-node-id={`81:${baseNodeId + 10}`}
            >
              {name}
            </p>
          </div>
          {size && (
            <div className="content-stretch flex gap-[6px] items-center relative shrink-0" data-node-id={`81:${baseNodeId + 11}`}>
              <p className="css-ew64yg relative shrink-0 text-[color:var(--labels-vibrant-use-plus-lighter-darker-secondary,#808080)]" data-node-id={`81:${baseNodeId + 12}`}>
                文件大小：
              </p>
              <p className="css-ew64yg relative shrink-0 text-[color:var(--labels-vibrant-use-plus-lighter-darker-primary,#4c4c4c)]" data-node-id={`81:${baseNodeId + 13}`}>
                {size}
              </p>
            </div>
          )}
          {modified && (
            <div className="content-stretch flex gap-[6px] items-center relative shrink-0" data-node-id={`81:${baseNodeId + 14}`}>
              <p className="css-ew64yg relative shrink-0 text-[color:var(--labels-vibrant-use-plus-lighter-darker-secondary,#808080)]" data-node-id={`81:${baseNodeId + 15}`}>
                修改时间：
              </p>
              <p className="css-ew64yg relative shrink-0 text-[color:var(--labels-vibrant-use-plus-lighter-darker-primary,#4c4c4c)]" data-node-id={`81:${baseNodeId + 16}`}>
                {modified}
              </p>
            </div>
          )}
          <div className="content-stretch flex gap-[6px] items-center relative shrink-0" data-node-id={`81:${baseNodeId + 17}`}>
            <p className="css-ew64yg relative shrink-0 text-[color:var(--labels-vibrant-use-plus-lighter-darker-secondary,#808080)]" data-node-id={`81:${baseNodeId + 18}`}>
              创建时间：
            </p>
            <p className="css-ew64yg relative shrink-0 text-[color:var(--labels-vibrant-use-plus-lighter-darker-primary,#4c4c4c)]" data-node-id={`81:${baseNodeId + 19}`}>
              {created}
            </p>
          </div>
          <div className="content-stretch flex gap-[6px] items-center relative shrink-0 min-w-0 w-max" data-node-id={`81:${baseNodeId + 20}`}>
            <p className="css-ew64yg relative shrink-0 text-[color:var(--labels-vibrant-use-plus-lighter-darker-secondary,#808080)]" data-node-id={`81:${baseNodeId + 21}`}>
              文件路径：
            </p>
            <p
              className="css-ew64yg relative text-[color:var(--labels-vibrant-use-plus-lighter-darker-primary,#4c4c4c)] whitespace-nowrap"
              data-node-id={`81:${baseNodeId + 22}`}
            >
              {path}
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};

export default DuplicateFileItem;
