/**
 * 文件夹列表项组件
 * 完全按照Figma设计实现
 */
import FolderIcon from './FolderIcon';
import CheckmarkIcon from './CheckmarkIcon';
import TrashIcon from './TrashIcon';

interface FolderItemProps {
  name: string;
  size: string;
  checked: boolean;
  onToggle: () => void;
  onDelete: () => void;
}

const FolderItem = ({ name, size, checked, onToggle, onDelete }: FolderItemProps) => {
  return (
    <div className="content-stretch flex flex-col items-start px-[6px] py-[8px] relative rounded-[8px] shrink-0 w-full" data-node-id="5:1283">
      <div className="content-stretch flex gap-[8px] items-center justify-center relative shrink-0 w-full" data-node-id="5:1284">
        <div className="content-stretch flex items-center relative shrink-0" data-name="Checkbox" data-node-id="5:1285">
          <div className="content-stretch flex items-start relative shrink-0" data-name="Checkbox" data-node-id="5:1286">
            <div
              onClick={onToggle}
              className="content-stretch flex items-start relative shrink-0 size-[14px] cursor-pointer"
              data-name="Checkboxes-notransparent"
              data-node-id="5:1287"
            >
              <div className="content-stretch flex flex-[1_0_0] h-full items-center justify-center min-h-px min-w-px overflow-clip px-[4.375px] py-[3.5px] relative rounded-[4.812px]" data-name="Checkbox" data-node-id="I5:1287;174:78">
                <div
                  className={`absolute inset-0 ${
                    checked ? 'bg-black' : 'bg-transparent border-[0.6px] border-[rgba(203,203,203,0.6)]'
                  }`}
                  data-name="Tint"
                  data-node-id="I5:1287;174:79;702:4389"
                />
                {checked && (
                  <div className="h-[7.814px] relative shrink-0 w-[8.146px]" data-name="Checkmark" data-node-id="I5:1287;174:80">
                    <CheckmarkIcon />
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
        <div className="content-stretch flex flex-[1_0_0] gap-[8px] items-center justify-center min-h-px min-w-px relative" data-node-id="5:1288">
          <div className="content-stretch flex items-center justify-center px-[4px] py-0 relative shrink-0 size-[30px]" data-node-id="5:1289">
            <FolderIcon className="relative shrink-0 size-[32px]" />
          </div>
          <div className="content-stretch flex flex-[1_0_0] items-center justify-between min-h-px min-w-px relative" data-node-id="5:1291">
            <p className="css-ew64yg font-['PingFang SC',sans-serif] font-semibold leading-[normal] not-italic relative shrink-0 text-[12px] text-[color:var(--Labels-Primary,rgba(0,0,0,0.85))]" data-node-id="5:1292">
              {name}
            </p>
            <div className="content-stretch flex items-center gap-[8px] justify-center relative shrink-0" data-node-id="5:1293">
              <p className="css-ew64yg font-['PingFang SC',sans-serif] font-normal leading-[normal] not-italic relative shrink-0 text-[10px] text-[color:var(--labels-vibrant-use-plus-lighter-darker-secondary,#808080)]" data-node-id="5:1294">
                {size}
              </p>
              {/* 删除按钮 - 垃圾桶图标 */}
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  onDelete();
                }}
                className="content-stretch flex items-center justify-center relative shrink-0 w-[16px] h-[16px] cursor-pointer hover:opacity-70 transition-opacity flex-shrink-0"
                data-name="Delete Button"
                data-node-id="5:1295"
                style={{ minWidth: '16px', minHeight: '16px' }}
              >
                <TrashIcon className="w-full h-full" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default FolderItem;
