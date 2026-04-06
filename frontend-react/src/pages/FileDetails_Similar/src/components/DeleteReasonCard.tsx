import { Trash2 } from "lucide-react";

interface DeleteReasonCardProps {
  reason: string;
}

export function DeleteReasonCard({ reason }: DeleteReasonCardProps) {
  return (
    <div className="bg-[rgba(255,255,255,0.4)] rounded-[8px] w-[300px] flex-[1_0_0] min-h-px px-[30px] py-[24px] flex flex-col gap-[14px]">
      {/* Header */}
      <div className="flex gap-[10px] items-center w-full shrink-0">
        <Trash2 className="w-[24px] h-[24px]" strokeOpacity={0.85} />
        <p className="font-['PingFang_SC:Semibold',sans-serif] text-[18px] text-black">
          删除理由
        </p>
      </div>

      {/* Reason Text */}
      <div className="flex-[1_0_0] flex gap-[24px] items-start overflow-clip min-h-px min-w-px">
        <p className="flex-[1_0_0] font-['PingFang_SC:Regular',sans-serif] text-[14px] text-[#4c4c4c] text-justify whitespace-pre-wrap min-h-px min-w-px">
          {reason}
        </p>
      </div>
    </div>
  );
}