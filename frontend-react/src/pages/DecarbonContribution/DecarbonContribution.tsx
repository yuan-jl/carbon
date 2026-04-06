/**
 * 脱碳贡献详情页面
 * 完全按照Figma设计实现（node-id=5:3324, 5:3329），所有参数与 Figma MCP 保持一致
 */
import type { CSSProperties } from 'react';
import { useAppStore } from '@/stores/appStore';
import BackButton from '@/components/FileDetails/BackButton';
import { getCardTheme } from '@/components/DecarbonCard/cardThemes';
import { getPlateBgByLevel } from '@/utils/plateColors';
import { publicPath } from '@/utils/publicPath';

const DecarbonContribution = () => {
  const { setCurrentPage, contributionContext } = useAppStore();

  const selectedSizeMb = contributionContext?.selectedSizeMb ?? 248;
  const carbonG = contributionContext?.carbonG ?? 18;
  const theme = getCardTheme(contributionContext?.cardLevel ?? 'E');
  const plateBg = getPlateBgByLevel(theme.level);

  const handleBack = () => {
    setCurrentPage('decarbon-card');
  };

  const cardBgLayerStyle: CSSProperties = {
    backgroundColor: plateBg,
  };

  const borderedPanelStyle: CSSProperties = {
    border: '1px solid transparent',
    borderRadius: '8px',
    background:
      'linear-gradient(rgba(255,255,255,0.5), rgba(255,255,255,0.5)) padding-box,' +
      'linear-gradient(135deg, hsla(0, 0%, 100%, 1), hsla(0, 0%, 100%, 0), hsla(0, 0%, 100%, 1)) border-box',
  };

  return (
    <div className="min-h-screen w-full flex items-center justify-center">
      <div 
        className="content-stretch flex flex-col gap-[16px] items-start p-[24px] relative rounded-[16px] w-[839px] h-[667px] overflow-hidden" 
        data-node-id="5:3324"
      >
        <div className="app-window-drag-region app-window-drag-region--tall" aria-hidden="true" />
        {/* 背景层：仅背景 90% 透明，不影响内容 */}
        <div className="absolute inset-0 pointer-events-none" style={cardBgLayerStyle} />
        <div className="content-stretch flex gap-[10px] items-center justify-start relative shrink-0 h-[32px] z-10" data-node-id="5:3325">
          <BackButton onClick={handleBack} />
          <p className="css-ew64yg font-['PingFang SC',sans-serif] font-semibold leading-[normal] not-italic relative shrink-0 text-[20px] text-[color:var(--Grays-Black,#000)]" data-node-id="5:3327">
            脱碳贡献详情
          </p>
        </div>
        <div className="content-stretch flex gap-[16px] items-start relative shrink-0 z-10" data-node-id="63:2520">
          {/* 数字碳足迹估算 - Figma node 5:3329，参数与设计稿一致 */}
          <div 
            className="content-stretch flex flex-col gap-[20px] h-[571px] items-stretch justify-center not-italic p-[26px] relative shrink-0 w-[401px] overflow-y-auto custom-scrollbar-y"
            style={borderedPanelStyle}
            data-node-id="5:3329"
          >
            <div className="content-stretch flex flex-col gap-[2px] items-start justify-center leading-[normal] relative shrink-0" data-node-id="5:3330">
              <p className="css-ew64yg font-['PingFang SC',sans-serif] font-semibold relative shrink-0 text-[14px] text-[color:var(--Labels-Primary,rgba(0,0,0,0.85))]" data-node-id="5:3331">
                数字碳足迹估算
              </p>
              <p className="css-ew64yg font-['PingFang SC',sans-serif] font-normal relative shrink-0 text-[12px] text-[color:var(--labels-vibrant-use-plus-lighter-darker-secondary,#808080)]" data-node-id="5:3332">
                本次清理的影响按照选中文件总量估算
              </p>
            </div>
            <div className="font-['PingFang SC',sans-serif] font-normal leading-[1.6] relative shrink-0 text-[12px] text-[#4c4c4c] w-full" data-node-id="5:3333">
              <p className="css-4hzbpn mb-0">
                <span className="font-['PingFang SC',sans-serif] font-semibold leading-[1.6] not-italic">【假设情境】</span>
              </p>
              <p className="css-4hzbpn mb-0">
                文件会被上传到云端，并在云端持续存储 1 年。本说明用于估算文件在云端被长期保留过程中所对应的年度数字碳排放。
              </p>
              <p className="css-4hzbpn leading-[1.6] mb-0">&nbsp;</p>
              <p className="css-4hzbpn mb-0">
                <span className="font-['PingFang SC',sans-serif] font-semibold leading-[1.6] not-italic">【估算依据】</span>
              </p>
              <p className="css-4hzbpn mb-0">基础参数：</p>
              <p className="css-4hzbpn mb-0">· 电网排放因子（中国，2023）：530.6 g-CO₂e/kWh</p>
              <p className="css-4hzbpn mb-0">· 云端维持能耗系数（Jackson, T. & Hodgkinson, R., 2023）：0.0075 kWh/GB·天</p>
              <p className="css-4hzbpn leading-[1.6] mb-0">&nbsp;</p>
              <p className="css-4hzbpn mb-0">
                <span className="font-['PingFang SC',sans-serif] font-semibold leading-[1.6] not-italic">【单位文件估算】</span>
              </p>
              <p className="css-4hzbpn leading-[1.6] mb-0">文件大小：1 MB（1/1024 GB）</p>
              <p className="css-4hzbpn mb-0">计算方式：年度碳排放 = 文件大小（GB）× 云端每日维持能耗系数 × 一年天数 × 电网排放因子</p>
              <p className="css-4hzbpn mb-0">1MB 耗能 = 1/1024 × 0.0075 × 365 × 530.6 ≈ 1.42 g CO₂e/年</p>
              <p className="css-4hzbpn leading-[1.6] mb-0">&nbsp;</p>
              <p className="css-4hzbpn mb-0">
                <span className="font-['PingFang SC',sans-serif] font-semibold leading-[1.6] not-italic">【代入本次文件】</span>
              </p>
              <p className="css-4hzbpn mb-0">当前文件总大小为 {selectedSizeMb.toFixed(1)} MB</p>
              <p className="css-4hzbpn mb-0">其对应的年度数字碳足迹约为 {Math.round(carbonG)} g CO₂e</p>
            </div>
          </div>
          <div className="content-stretch flex flex-col h-[572px] items-center justify-between relative shrink-0 w-[374px]" data-node-id="63:2645">
          <div 
            className="content-stretch flex h-[278px] items-center justify-between px-[40px] py-[20px] relative shrink-0 w-full"
            style={borderedPanelStyle}
            data-node-id="63:2646"
          >
            <div className="h-[154px] relative shrink-0 w-[134px]" data-name="jimeng-2026-01-21-5825-磨砂半透明质感轻拟态、3d小苗插图，白色背景 1" data-node-id="63:2647">
              <div className="absolute inset-0 overflow-hidden pointer-events-none">
                <img alt="" className="absolute h-[114.8%] left-[-17.06%] max-w-none top-[-7.4%] w-[132.35%]" src={publicPath('5fe3c7e023b21bac2f9098ca6bb3dfd0725b0637.png')} />
              </div>
            </div>
            <div className="content-stretch flex flex-col gap-[14px] h-full items-start justify-center not-italic relative shrink-0 w-[132px]" data-node-id="63:2648">
              <p className="css-ew64yg font-['PingFang SC',sans-serif] font-medium leading-[normal] relative shrink-0 text-[14px] text-black" data-node-id="63:2649">
                你可以节省碳足迹约
              </p>
              <div className="content-stretch flex gap-[4px] items-end justify-end relative shrink-0 text-[color:var(--Labels-Primary,rgba(0,0,0,0.85))]" data-node-id="63:2650">
                <p className="css-ew64yg font-['PingFang SC',sans-serif] font-light leading-none relative shrink-0 text-[50px]" data-node-id="63:2651">
                  {Math.round(carbonG)}
                </p>
                <p className="css-ew64yg font-['PingFang SC',sans-serif] font-semibold leading-[1.5] relative shrink-0 text-[22px]" data-node-id="63:2652">
                  g CO₂e
                </p>
              </div>
            </div>
          </div>
          <div 
            className="content-stretch flex h-[278px] items-center justify-between px-[30px] py-[20px] relative shrink-0 w-full"
            style={borderedPanelStyle}
            data-node-id="63:2653"
          >
            <div className="content-stretch flex flex-col gap-[14px] h-full items-start justify-center not-italic px-0 py-[6px] relative shrink-0" data-node-id="63:2654">
              <p className="css-ew64yg font-['PingFang SC',sans-serif] font-medium leading-[normal] relative shrink-0 text-[14px] text-black" data-node-id="63:2655">
                小清可以将其转化为
              </p>
              <div className="content-stretch flex gap-[4px] items-end justify-end relative shrink-0 text-[color:var(--Labels-Primary,rgba(0,0,0,0.85))]" data-node-id="63:2656">
                <p className="css-ew64yg font-['PingFang SC',sans-serif] font-light leading-none relative shrink-0 text-[50px]" data-node-id="63:2657">
                  {Math.round(carbonG)}
                </p>
                <p className="css-ew64yg font-['PingFang SC',sans-serif] font-semibold leading-[1.5] relative shrink-0 text-[22px]" data-node-id="63:2658">
                  生态养分
                </p>
              </div>
            </div>
            <div className="h-[178px] opacity-90 relative shrink-0 w-[154px]" data-name="jimeng-2026-01-21-5825-磨砂半透明质感轻拟态、3d小苗插图，白色背景 1" data-node-id="63:2659">
              <img alt="" className="absolute inset-0 max-w-none object-cover pointer-events-none size-full" src={publicPath('e2cabd0f5d9fe4e3bfd4ff1405c7bddaf6b38cd1.png')} />
            </div>
          </div>
          <div className="absolute left-[129px] size-[115px] top-[228px]" data-name="jimeng-2026-01-21-6908 1" data-node-id="63:2660">
            <img alt="" className="absolute inset-0 max-w-none object-cover pointer-events-none size-full" src={publicPath('05aee773d169311b55106085fe9bbf964ee6fa2f.png')} />
          </div>
        </div>
        </div>
      </div>
    </div>
  );
};

export default DecarbonContribution;
