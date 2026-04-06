interface FileSummaryCardProps {
  carbonLevel: string;
  carbonEmoji: string;
  carbonDescription: string;
  fileNames: string;
  selectedSize: string;
  selectedCount: string;
}

export function FileSummaryCard({
  carbonLevel,
  carbonEmoji,
  carbonDescription,
  fileNames,
  selectedSize,
  selectedCount,
}: FileSummaryCardProps) {
  return (
    <div className="bg-[rgba(255,255,255,0.4)] rounded-[8px] w-[300px] h-[200px] px-[30px] py-[20px] flex flex-col gap-[10px] shrink-0">
      {/* Carbon Level */}
      <div className="flex flex-col gap-[4px] shrink-0">
        <div className="flex gap-[4px] items-center font-['PingFang_SC:Semibold',sans-serif] text-[#5f0606]">
          <p className="text-[18px]">{carbonEmoji}</p>
          <p className="text-[16px]">{carbonLevel}</p>
          <p className="text-[16px]">{carbonDescription}</p>
        </div>
        <p className="font-['PingFang_SC:Semibold',sans-serif] text-[16px] text-[rgba(0,0,0,0.85)]">
          相似文件
        </p>
      </div>

      {/* File Names */}
      <div className="flex-1 flex flex-col w-full min-h-px">
        <p className="font-['PingFang_SC:Semibold',sans-serif] text-[18px] text-[rgba(0,0,0,0.85)] w-full whitespace-pre-wrap">
          {fileNames}
        </p>
      </div>

      {/* Selection Info */}
      <div className="flex gap-[14px] items-center font-['PingFang_SC:Regular',sans-serif] text-[14px] text-[#4c4c4c] shrink-0">
        <div className="flex gap-px items-center">
          <p>选中</p>
          <p>{selectedSize}</p>
        </div>
        <div className="flex gap-[1.086px] items-center">
          <p>{selectedCount}</p>
          <p>个文件已选</p>
        </div>
      </div>
    </div>
  );
}