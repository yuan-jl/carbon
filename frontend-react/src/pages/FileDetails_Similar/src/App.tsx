import { ChevronLeft } from "lucide-react";
import { FileSummaryCard } from "./components/FileSummaryCard";
import { DeleteReasonCard } from "./components/DeleteReasonCard";
import { FileDetailCard } from "./components/FileDetailCard";
import img1 from "figma:asset/683b6c5f4bbdd433f5399499b8d493de2129d113.png";
import img2 from "figma:asset/3c6594eaea0aa8ec7f6108a2f1effa27f31091bb.png";

export default function App() {
  const handleCleanup = () => {
    console.log("清理这组文件");
  };

  const handleIgnore = () => {
    console.log("忽略");
  };

  return (
    <div className="bg-[#fff7f7] rounded-[16px] p-[24px] size-full flex flex-col gap-[20px]">
      {/* Header */}
      <div className="flex gap-[10px] items-center shrink-0">
        <div className="w-[32px] h-[32px] flex items-center justify-center">
          <ChevronLeft className="w-[24px] h-[24px] text-[#4c4c4c]" />
        </div>
        <p className="font-['PingFang_SC:Semibold',sans-serif] text-[20px] text-black">
          文件详情
        </p>
      </div>

      {/* Main Content */}
      <div className="flex-[1_0_0] flex gap-[18px] items-center min-h-px min-w-px w-full">
        {/* Left Column */}
        <div className="flex flex-col gap-[16px] h-full shrink-0">
          <FileSummaryCard
            carbonEmoji="🤯"
            carbonLevel="E级"
            carbonDescription="极高碳负担 "
            fileNames="一个名称文件管理大会.jpg 等"
            selectedSize="640MB"
            selectedCount="2/2"
          />
          <DeleteReasonCard
            reason="暖风拂过窗台，卷起帘角轻晃。窗外的玉兰绽了满树，白瓣如雪，偶有几瓣飘落，坠在青石板上。檐下的风铃叮当作响，和着院里的鸟鸣，织成一段温柔的旋律。案头的清茶还冒着热气，翻开书页，墨香混着花香漫进鼻尖。忽而想起昨日踏春。案头的清茶还冒着热气，翻开书页，墨香混着花香漫进鼻尖。忽而想起昨日踏春。忽而想起昨日踏春。"
          />
        </div>

        {/* Right Column - File Cards */}
        <div className="flex gap-[23px] items-center shrink-0">
          <FileDetailCard
            imageSrc={img1}
            fileName="一个名称文件交互管理大会"
            fileSize="480MB"
            modifiedDate="2025年11月4日"
            createdDate="2025年11月4日"
            filePath="/Users/jialinyuan/Downloads/宠物"
            difference="暖风拂过窗台，卷起帘角轻晃。窗外的玉兰绽了满树，白瓣如雪，偶有几瓣飘落，坠在青石板上。"
            isChecked={true}
          />
          <FileDetailCard
            imageSrc={img2}
            fileName="一个名称文件交互管理大会"
            fileSize="480MB"
            modifiedDate="2025年11月4日"
            createdDate="2025年11月4日"
            filePath="/Users/jialinyuan/Downloads/宠物"
            difference="暖风拂过窗台，卷起帘角轻晃。窗外的玉兰绽了满树，白瓣如雪，偶有几瓣飘落，坠在青石板上。"
            isChecked={true}
          />
        </div>
      </div>

      {/* Footer Buttons */}
      <div className="flex items-start justify-between w-[580px] shrink-0">
        <button
          onClick={handleCleanup}
          className="bg-gradient-to-r from-[#ff838c] to-[#ffb780] rounded-[132.07px] h-[38px] w-[340px] flex items-center justify-center border-[0.66px] border-[rgba(255,198,198,0.6)]"
        >
          <p className="font-['PingFang_SC:Semibold',sans-serif] text-[15.282px] text-white">
            清理这组文件
          </p>
        </button>
        <button
          onClick={handleIgnore}
          className="bg-[rgba(255,255,255,0.2)] rounded-[132.07px] h-[38px] w-[220px] flex items-center justify-center border-[0.66px] border-[rgba(255,198,198,0.6)]"
        >
          <p className="font-['PingFang_SC:Medium',sans-serif] text-[15.282px] text-[#808080]">
            忽略
          </p>
        </button>
      </div>
    </div>
  );
}