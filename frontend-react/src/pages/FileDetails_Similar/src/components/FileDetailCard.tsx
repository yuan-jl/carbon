import { Check } from "lucide-react";

interface FileDetailCardProps {
  imageSrc: string;
  fileName: string;
  fileSize: string;
  modifiedDate: string;
  createdDate: string;
  filePath: string;
  difference: string;
  isChecked?: boolean;
}

export function FileDetailCard({
  imageSrc,
  fileName,
  fileSize,
  modifiedDate,
  createdDate,
  filePath,
  difference,
  isChecked = true,
}: FileDetailCardProps) {
  return (
    <div className="bg-[rgba(255,255,255,0.4)] rounded-[8px] h-[511px] w-[370px] py-[20px] flex flex-col gap-[20px] shrink-0">
      {/* Image Preview */}
      <div className="h-[250px] w-full px-[10px] pr-[30px] flex gap-[4px] items-start shrink-0">
        <div className="shrink-0 w-[16px] h-[16px] mt-[4px]">
          {isChecked && (
            <div className="w-[16px] h-[16px] bg-[#0d6fff] rounded-[5.5px] flex items-center justify-center">
              <Check className="w-[10px] h-[10px] text-white" strokeWidth={3} />
            </div>
          )}
        </div>
        <div className="flex-[1_0_0] min-h-px min-w-px h-full flex items-center justify-center">
          <img src={imageSrc} alt={fileName} className="max-w-full max-h-full object-contain" />
        </div>
      </div>

      {/* File Difference */}
      <div className="w-full px-[30px] flex flex-col gap-[10px] shrink-0">
        <div className="flex gap-[10px] items-center">
          <DifferenceIcon />
          <p className="font-['PingFang_SC:Semibold',sans-serif] text-[18px] text-[rgba(0,0,0,0.85)]">
            相似文件差异
          </p>
        </div>
        <p className="font-['PingFang_SC:Regular',sans-serif] text-[14px] text-[#4c4c4c] whitespace-pre-wrap">
          {difference}
        </p>
      </div>

      {/* File Details */}
      <div className="h-[108px] overflow-clip pl-[30px] shrink-0">
        <div className="flex gap-[22px] items-start">
          <div className="flex flex-col gap-[2px] text-[14px] font-['PingFang_SC:Semibold',sans-serif] w-[310px] shrink-0">
            <FileDetailRow label="文件名称：" value={fileName} />
            <FileDetailRow label="文件大小：" value={fileSize} />
            <FileDetailRow label="修改时间：" value={modifiedDate} />
            <FileDetailRow label="创建时间：" value={createdDate} />
            <FileDetailRow label="文件路径：" value={filePath} />
          </div>
        </div>
      </div>
    </div>
  );
}

function FileDetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex gap-[6px] items-center">
      <p className="text-[#808080] shrink-0">{label}</p>
      <p className="text-[#4c4c4c]">{value}</p>
    </div>
  );
}

function DifferenceIcon() {
  return (
    <div className="w-[24px] h-[24px] relative overflow-hidden">
      <svg
        className="absolute left-[3px] top-[2.4px] w-[18.999px] h-[20.074px]"
        fill="none"
        viewBox="0 0 20.3011 21.3739"
      >
        <path
          d="M4.23503 18.5712H2.65C1.54543 18.5712 0.65 17.6758 0.65 16.5712V2.65C0.65 1.54531 1.54561 0.649839 2.65029 0.65L9.14422 0.650946C9.70393 0.651027 10.238 0.88565 10.6167 1.29782L10.6881 1.37553"
          stroke="black"
          strokeOpacity="0.85"
          strokeWidth="1.3"
          strokeLinecap="round"
          strokeDasharray="2 2"
        />
        <g>
          <path
            d="M13.4857 2.80361L7.66979 2.80269C6.5651 2.80251 5.66947 3.69799 5.66947 4.80268V18.7239C5.66947 19.8285 6.5649 20.7239 7.66947 20.7239H17.6511C18.7557 20.7239 19.6511 19.8285 19.6511 18.7239V8.68979C19.6511 8.13526 19.4209 7.60562 19.0154 7.22735L14.8497 3.34118C14.4794 2.9958 13.992 2.80369 13.4857 2.80361Z"
            stroke="black"
            strokeOpacity="0.85"
            strokeWidth="1.3"
            strokeLinecap="round"
          />
          <path
            d="M14.2747 3.16119V6.17922C14.2747 7.28379 15.1701 8.17922 16.2747 8.17922H19.2937"
            stroke="black"
            strokeOpacity="0.85"
            strokeWidth="1.3"
            strokeLinecap="round"
          />
        </g>
      </svg>
    </div>
  );
}