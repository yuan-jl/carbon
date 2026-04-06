/**
 * 相似文件详情页面（FileDetailsSimilar）
 * 目标：复用 FileDetails 的布局/主题/动作逻辑，并补齐“每个相似文件都有缩略图”的展示。
 */
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useAppStore } from '@/stores/appStore';
import BackButton from '@/components/FileDetails/BackButton';
import { getCardTheme } from '@/components/DecarbonCard/cardThemes';
import Button from '@/components/DecarbonCard/Button';
import { getImageUrl } from '@/services/analysisService';
import { trackCardActionClick, appendCleaningLog, trackDetailBackClick, trackDetailSelectToggle } from '@/services/analyticsService';
import { publicPath } from '@/utils/publicPath';
import { getPlateBgByLevel } from '@/utils/plateColors';

// 复用 FileDetails 的容器样式（页背景/面板最大高度等）
import styles from '../FileDetails/FileDetails.module.css';
import CheckmarkIcon from '@/components/FolderSelection/CheckmarkIcon';

interface SimilarFileItem {
  id: number;
  name: string;
  size: string;
  size_mb: number;
  modified: string;
  created: string;
  path: string;
  extension: string;
  is_dir: boolean;
  label: string;
  /** 后端在“文本相似对”场景会写入每个文件的差异说明（A差异/B差异） */
  detail?: string;
}

const FileDetailsSimilar = () => {
  const {
    setCurrentPage,
    currentCardLevel,
    cardQueue,
    batchInfo,
    currentDetailCardGroupId,
    setCurrentDetailCardGroupId,
    loadCardBatch,
    markCardCleaned,
    markCardIgnored,
  } = useAppStore();

  // 支持通过 URL 直达详情页：?page=file-details-similar&groupId=xxx
  const groupIdFromUrl = useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('groupId');
  }, []);

  const currentCard = useMemo(() => {
    if (!currentDetailCardGroupId || !cardQueue) return null;
    return cardQueue.find((card) => card.group_id === currentDetailCardGroupId) || null;
  }, [currentDetailCardGroupId, cardQueue]);

  // 直达/刷新时自动补齐上下文
  const bootstrapTriedRef = useRef(false);
  useEffect(() => {
    if (groupIdFromUrl && groupIdFromUrl !== currentDetailCardGroupId) {
      setCurrentDetailCardGroupId(groupIdFromUrl);
      return;
    }

    if (!currentDetailCardGroupId && (cardQueue?.length ?? 0) > 0) {
      setCurrentDetailCardGroupId(cardQueue[0].group_id);
      return;
    }

    if ((cardQueue?.length ?? 0) === 0 && !bootstrapTriedRef.current) {
      bootstrapTriedRef.current = true;
      loadCardBatch(false).catch((e) => {
        console.error('FileDetailsSimilar 自动加载卡片失败:', e);
      });
    }
  }, [
    groupIdFromUrl,
    currentDetailCardGroupId,
    setCurrentDetailCardGroupId,
    cardQueue,
    loadCardBatch,
  ]);

  const groupData = currentCard?.group_data || {};
  const filesMap = groupData.files || {};
  const filesList = Object.values(filesMap) as any[];

  const formatTime = (timeStr: string) => {
    if (!timeStr) return '未知时间';
    try {
      const date = new Date(timeStr);
      return date.toLocaleString('zh-CN', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return '未知时间';
    }
  };

  const formattedFiles: SimilarFileItem[] = useMemo(() => {
    return filesList.map((file, index) => {
      const path = file.path || '';
      const name = file.name || (path ? path.split(/[/\\]/).pop() : '未知文件');
      const extension = name ? name.split('.').pop()?.toLowerCase() || '' : '';
      return {
        id: index + 1,
        name,
        size: `${(file.size_mb || 0).toFixed(1)}MB`,
        size_mb: file.size_mb || 0,
        modified: formatTime(file.mtime_utc || file.last_touch_time_iso_utc),
        created: formatTime(file.ctime_utc || file.last_touch_time_iso_utc),
        path,
        extension,
        is_dir: file.is_dir || false,
        label: String(file.label ?? ''),
        detail: typeof file.detail === 'string' ? file.detail : undefined,
      };
    });
  }, [filesList]);

  // 默认勾选 label=delete 的文件（按 group_id 仅初始化一次）
  const [selectedFileIds, setSelectedFileIds] = useState<number[]>([]);
  const initializedGroupsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!currentDetailCardGroupId) return;
    if (initializedGroupsRef.current.has(currentDetailCardGroupId)) return;
    if (!formattedFiles || formattedFiles.length === 0) return;

    const deleteIds = formattedFiles
      .filter((f) => String(f.label || '').toLowerCase() === 'delete')
      .map((f) => f.id);

    // 无论是否有 delete，都需要重置一次，避免残留上一个 group 的勾选状态
    setSelectedFileIds(deleteIds);
    initializedGroupsRef.current.add(currentDetailCardGroupId);
  }, [currentDetailCardGroupId, formattedFiles]);

  const toggleFileSelection = (id: number) => {
    setSelectedFileIds((prev) => {
      const willSelect = !prev.includes(id);
      const fp = formattedFiles.find((f) => f.id === id)?.path;
      trackDetailSelectToggle(
        'file-details-similar',
        willSelect,
        redundantCategory,
        currentDetailCardGroupId ?? undefined,
        fp
      );
      return willSelect ? [...prev, id] : prev.filter((x) => x !== id);
    });
  };

  const totalSelectedSize = useMemo(() => {
    return selectedFileIds.reduce((total, id) => {
      const f = formattedFiles.find((x) => x.id === id);
      return f ? total + f.size_mb : total;
    }, 0);
  }, [selectedFileIds, formattedFiles]);

  const getCarbonDescription = (level: string): string => {
    const descriptions: Record<string, string> = {
      A: '低碳负担',
      B: '轻度碳负担',
      C: '中等碳负担',
      D: '高碳负担',
      E: '极高碳负担',
    };
    return descriptions[level] || '极高碳负担';
  };

  const getFileTypeName = (type: string) => {
    const typeMap: Record<string, string> = {
      duplicate: '重复文件',
      process: '过程文件',
      history: '历史文件',
      similar: '相似文件',
    };
    return typeMap[type] || '未知类型';
  };

  const cardLevel = ((currentCard?.carbon || currentCardLevel || 'E') as 'A' | 'B' | 'C' | 'D' | 'E');
  const theme = getCardTheme(cardLevel);
  const plateBg = getPlateBgByLevel(theme.level);

  const fileTypeName = getFileTypeName(groupData.type || currentCard?.type || 'similar');
  const redundantCategory = (groupData.type || currentCard?.type || 'similar') as
    | 'duplicate'
    | 'process'
    | 'history'
    | 'similar';
  // “priority 对相似文件的描述”字段定位：
  // - 目前先尝试 group_data.delete_reason / group_data.analysis
  // - 你后续指给我具体 key 后，我只需要在这里改一行
  const prioritySimilarDescriptionRaw = String(groupData?.delete_reason ?? groupData?.analysis ?? '').trim();

  // 左侧只显示第一个文件名（+等），与 FileDetails 保持一致
  const firstFileName = formattedFiles[0]?.name || '未知文件';
  const displayFileName = formattedFiles.length > 1 ? `${firstFileName} 等` : firstFileName;

  const borderedPanelStyle: CSSProperties = {
    border: '1px solid transparent',
    borderRadius: '8px',
    background:
      'linear-gradient(rgba(255,255,255,0.5), rgba(255,255,255,0.5)) padding-box,' +
      'linear-gradient(135deg, hsla(0, 0%, 100%, 1), hsla(0, 0%, 100%, 0), hsla(0, 0%, 100%, 1)) border-box',
  };

  const [isActionLoading, setIsActionLoading] = useState(false);

  return (
    <div className={`${styles.page} relative`}>
      <div
        className={`${styles.panel} flex flex-col gap-[16px] items-start p-[24px] relative w-full max-w-[1044px] overflow-auto border-[0.6px] border-solid`}
        style={{
          backgroundColor: plateBg,
          borderColor: theme.contributionBorder,
          borderRadius: '16px',
        }}
      >
        <div className="app-window-drag-region app-window-drag-region--tall" aria-hidden="true" />

        {/* Header */}
        <div className="flex gap-[10px] items-center justify-start relative shrink-0 h-[32px]">
          <BackButton
            onClick={() => {
              trackDetailBackClick('file-details-similar', redundantCategory, currentDetailCardGroupId ?? undefined);
              setCurrentPage('decarbon-card');
            }}
          />
          <p className="css-ew64yg font-['PingFang SC',sans-serif] font-semibold leading-[normal] not-italic relative shrink-0 text-[20px] text-[color:var(--Labels-Primary,rgba(0,0,0,0.85))]">
            文件详情
          </p>
        </div>

        <div className="flex gap-[16px] items-stretch relative flex-1 min-h-0 w-full overflow-x-hidden overflow-y-auto custom-scrollbar-y">
          {/* Left Column（复用 FileDetails 的信息结构：等级 + 类型） */}
          <div className="flex flex-col items-start relative shrink-0">
            <div
              className="flex flex-col items-center justify-center gap-[20px] px-[30px] py-[20px] relative shrink-0 w-[400px] h-full overflow-y-auto custom-scrollbar-y"
              style={borderedPanelStyle}
            >
              <div className="flex flex-col items-center gap-[4px] relative shrink-0">
                <div
                  className="flex gap-[4px] items-center relative shrink-0 font-['PingFang SC',sans-serif] font-semibold leading-[normal] not-italic text-[18px]"
                  style={{ color: theme.titleColor }}
                >
                  <p className="css-ew64yg relative shrink-0">
                    <img
                      src={publicPath(theme.emojiSrc)}
                      alt={`${cardLevel}级`}
                      className="inline-block align-middle select-none"
                      style={{ height: '1em', width: 'auto', verticalAlign: 'middle' }}
                      draggable={false}
                    />
                  </p>
                  <p className="css-ew64yg relative shrink-0">{cardLevel}级</p>
                  <p className="css-ew64yg relative shrink-0">{getCarbonDescription(cardLevel)}</p>
                </div>
                <p className="css-ew64yg font-['PingFang SC',sans-serif] font-semibold leading-[normal] not-italic relative shrink-0 text-[16px] text-[color:var(--Labels-Primary,rgba(0,0,0,0.85))]">
                  {fileTypeName}
                </p>
              </div>

              {/* 左侧预览：用第一项兜底展示，右侧每个文件卡片都会有自己的缩略图 */}
              <div className="relative shrink-0 w-full flex items-center justify-center" style={{ height: '200px' }}>
                <FirstFilePreview file={formattedFiles[0]} />
              </div>

              {/* 左侧信息：仅显示“第一个文件名(+等)”，与 FileDetails 保持一致 */}
              <div className="flex flex-col items-center justify-center relative shrink-0 w-full">
                <div className="w-[274px] min-w-0">
                  <p
                    className="css-ew64yg font-['PingFang SC',sans-serif] font-semibold leading-[normal] not-italic text-[18px] text-[color:var(--Labels-Primary,rgba(0,0,0,0.85))] w-full min-w-0 text-center"
                    style={{
                      whiteSpace: 'normal',
                      wordBreak: 'break-all',
                    }}
                  >
                    {displayFileName}
                  </p>
                </div>
              </div>

            </div>
          </div>

          {/* Right Column */}
          <div className="flex flex-col gap-[16px] items-start relative flex-1 min-w-0 min-h-0 w-full">
            {/* Similar File Cards */}
            <div
              className="flex flex-col gap-[14px] items-start px-[30px] pt-[20px] pb-0 relative w-full flex-1 min-h-0 file-details-content-panel"
              style={borderedPanelStyle}
            >
              <div className="flex gap-[20px] items-center justify-between relative shrink-0 w-full">
                <div className="flex gap-[10px] items-center relative shrink-0">
                  <p className="css-ew64yg font-['PingFang SC',sans-serif] font-semibold leading-[normal] not-italic relative shrink-0 text-[18px] text-[color:var(--Labels-Primary,#000)]">
                    相似文件对比
                  </p>
                </div>
                <div className="flex gap-[14px] items-center relative shrink-0 font-['PingFang SC',sans-serif] font-normal leading-[normal] not-italic text-[14px] text-[color:hsla(0,0%,50%,1)]">
                  <p className="css-ew64yg relative shrink-0">选中 {totalSelectedSize.toFixed(1)}MB</p>
                  <p className="css-ew64yg relative shrink-0">
                    {selectedFileIds.length}/{formattedFiles.length}个文件已选
                  </p>
                </div>
              </div>

              {/* 横向滚动：hover 才显示滚动条，6px 高，贴近边缘 */}
              <div className="flex flex-1 items-start relative overflow-y-hidden overflow-x-auto min-h-0 w-full file-details-content-scroll scrollbar-hover-x">
                {formattedFiles.length === 0 ? (
                  <p className="text-gray-500 text-sm py-4">
                    {currentCard ? '暂无文件' : '加载中…（若直达/刷新详情页，将自动拉取一批卡片并选择第一张）'}
                  </p>
                ) : (
                  <div className="flex gap-[16px] items-stretch pb-[14px]">
                    {formattedFiles.map((file) => (
                      <SimilarFileCard
                        key={file.id}
                        file={file}
                        prioritySimilarDescription={prioritySimilarDescriptionRaw}
                        checked={selectedFileIds.includes(file.id)}
                        onToggle={() => toggleFileSelection(file.id)}
                      />
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Action Buttons */}
            <div className="flex items-start justify-between relative shrink-0 w-full h-[38px]">
              <Button
                className="border-[0.519px] border-solid flex flex-col h-[30px] items-center justify-center px-[10px] py-[8px] relative rounded-[103.704px] shrink-0 flex-[1_0_0] max-w-[340px] disabled:opacity-50 disabled:cursor-not-allowed"
                textClassName="text-[12px]"
                style={{
                  background: `linear-gradient(to right, ${theme.buttonGradientFrom}, ${theme.buttonGradientTo})`,
                  borderColor: theme.buttonBorder,
                }}
                onClick={async () => {
                  if (!currentDetailCardGroupId) return;
                  if (isActionLoading) return;
                  try {
                    setIsActionLoading(true);
                    const selectedFilesData = formattedFiles.filter((f) => selectedFileIds.includes(f.id));
                    const totalSizeMb = selectedFilesData.reduce((sum, f) => sum + f.size_mb, 0);
                    const category = (groupData.type || currentCard?.type || 'similar') as
                      | 'duplicate'
                      | 'process'
                      | 'history'
                      | 'similar';
                    const batchIdForLog =
                      batchInfo?.batch_id ||
                      (batchInfo?.run_id && batchInfo?.current_batch_start != null ? `${batchInfo.run_id}_${batchInfo.current_batch_start}` : undefined);
                    trackCardActionClick(
                      'clean',
                      currentDetailCardGroupId,
                      totalSizeMb,
                      selectedFilesData.length,
                      category,
                      batchIdForLog,
                      batchInfo?.batch_size ?? (cardQueue?.length ?? 5)
                    );
                    const pathsToDelete = selectedFilesData.map((f) => f.path).filter(Boolean);
                    const result = await markCardCleaned(currentDetailCardGroupId, pathsToDelete);
                    const cleanedBatchId = (result as any)?.batch_id || batchIdForLog || (result?.batch_index != null ? String(result.batch_index) : undefined);
                    if (cleanedBatchId) {
                      appendCleaningLog({
                        batch_id: cleanedBatchId,
                        group_id: currentDetailCardGroupId,
                        redundant_category: category,
                        files: selectedFilesData.map((f) => ({ path: f.path, name: f.name, size_mb: f.size_mb, recommend_label: String(f.label || '').toLowerCase() === 'keep' ? 'keep' : 'delete' })),
                        timestamp: new Date().toISOString(),
                      });
                    }
                    setCurrentPage('decarbon-card');
                  } catch (error) {
                    console.error('清理卡片失败:', error);
                    alert('清理失败，请重试');
                  } finally {
                    setIsActionLoading(false);
                  }
                }}
                disabled={isActionLoading || !currentDetailCardGroupId}
              />

              <Button
                className="bg-[rgba(255,255,255,0.2)] border-[0.519px] border-solid flex flex-col h-[30px] items-center justify-center px-[10px] py-[8px] relative rounded-[103.704px] shrink-0 w-[220px] ml-[16px] disabled:opacity-50 disabled:cursor-not-allowed"
                textClassName="text-[12px]"
                style={{ borderColor: theme.contributionBorder }}
                level="Button Secondary"
                onClick={async () => {
                  if (!currentDetailCardGroupId) return;
                  if (isActionLoading) return;
                  try {
                    setIsActionLoading(true);
                    const category = (groupData.type || currentCard?.type || 'similar') as
                      | 'duplicate'
                      | 'process'
                      | 'history'
                      | 'similar';
                    const batchIdForLog =
                      batchInfo?.batch_id ||
                      (batchInfo?.run_id && batchInfo?.current_batch_start != null ? `${batchInfo.run_id}_${batchInfo.current_batch_start}` : undefined);
                    trackCardActionClick(
                      'ignore',
                      currentDetailCardGroupId,
                      undefined,
                      undefined,
                      category,
                      batchIdForLog,
                      batchInfo?.batch_size ?? (cardQueue?.length ?? 5)
                    );
                    await markCardIgnored(currentDetailCardGroupId);
                    setCurrentPage('decarbon-card');
                  } catch (error) {
                    console.error('忽略卡片失败:', error);
                    alert('忽略失败，请重试');
                  } finally {
                    setIsActionLoading(false);
                  }
                }}
                disabled={isActionLoading || !currentDetailCardGroupId}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default FileDetailsSimilar;

/**
 * 相似文件“差异说明”取值策略（你后续把 priority 的 key 指给我，我就在这里改一行）。
 *
 * 当前策略：
 * - 优先用后端写入的 file.detail（每个文件自己的 <=60字差异说明）
 * - 其次用 priority 的相似文件描述（组级兜底）
 * - 兜底“暂无差异说明”
 */
function getSimilarDifferenceText({
  prioritySimilarDescription,
  fileDetail,
}: {
  prioritySimilarDescription: string;
  fileDetail?: string;
}) {
  const d = String(fileDetail || '').trim();
  if (d) return d;
  const p = String(prioritySimilarDescription || '').trim();
  if (p) return p;
  return '暂无差异说明';
}

function SimilarFileCard({
  file,
  prioritySimilarDescription,
  checked,
  onToggle,
}: {
  file: SimilarFileItem;
  /** 来自 priority 的“相似文件描述”（字段定位见 getSimilarDifferenceText 上方注释） */
  prioritySimilarDescription: string;
  checked: boolean;
  onToggle: () => void;
}) {
  const { previewNode, isUsingThumbnail } = usePerFilePreview(file);
  const differenceText = getSimilarDifferenceText({
    prioritySimilarDescription,
    fileDetail: file.detail,
  });

  return (
    <div
      className="bg-[rgba(255,255,255,0.4)] rounded-[8px] h-[511px] w-[370px] py-[20px] flex flex-col gap-[20px] shrink-0"
      style={{ backdropFilter: 'blur(8px)' }}
    >
      {/* Image Preview + Checkbox */}
      <div
        className={`${isUsingThumbnail ? 'h-[250px]' : 'h-[220px]'} w-full px-[10px] pr-[30px] flex gap-[8px] items-start shrink-0`}
      >
        <button
          type="button"
          onClick={onToggle}
          className="content-stretch flex items-center justify-center overflow-clip px-[5px] py-[4px] relative rounded-[5.5px] cursor-pointer mt-[4px] size-[16px]"
          aria-pressed={checked}
          aria-label={checked ? '取消选择' : '选择'}
        >
          <div
            className={`pointer-events-none absolute inset-0 ${
              checked ? 'bg-black' : 'bg-transparent border-[0.6px] border-solid border-[rgba(203,203,203,0.6)]'
            }`}
          />
          {checked && (
            <div className="h-[8.93px] relative shrink-0 w-[9.31px] pointer-events-none">
              <CheckmarkIcon />
            </div>
          )}
        </button>
        <div className="flex-[1_0_0] min-h-px min-w-px h-full flex items-center justify-center">{previewNode}</div>
      </div>

      {/* Difference */}
      <div className="w-full px-[30px] flex flex-col gap-[10px] shrink-0">
        <p className="font-['PingFang SC',sans-serif] font-medium text-[14px] text-[#4c4c4c] whitespace-pre-wrap">
          {differenceText}
        </p>
      </div>

      {/* File Details */}
      {/* 让滚动条出现在“文件名称~文件路径”这块 */}
      <div className="h-[108px] overflow-x-hidden pl-[30px] pr-[10px] pb-[10px] shrink-0 scrollbar-hover-y">
        <div className="flex gap-[22px] items-start">
          <div className="flex flex-col gap-[2px] text-[14px] font-['PingFang SC',sans-serif] w-[310px] shrink-0">
            <FileDetailRow
              label="文件名称："
              value={
                <FileNameWithExtDisplay
                  name={file.name}
                  maxWidth={220}
                  align="left"
                  textClassName="text-[#4c4c4c]"
                  tooltipMaxWidth={620}
                />
              }
            />
            <FileDetailRow label="文件大小：" value={file.size} />
            <FileDetailRow label="修改时间：" value={file.modified} />
            <FileDetailRow label="创建时间：" value={file.created} />
            <FileDetailRow label="文件路径：" value={<TruncatedText text={file.path} maxWidth={220} />} />
          </div>
        </div>
      </div>
    </div>
  );
}

function FileDetailRow({
  label,
  value,
}: {
  label: string;
  value: string | ReactNode;
}) {
  return (
    <div className="flex gap-[6px] items-center min-w-0">
      <p className="text-[#808080] shrink-0">{label}</p>
      {typeof value === 'string' ? <p className="text-[#4c4c4c] truncate">{value}</p> : value}
    </div>
  );
}

function TruncatedText({ text, maxWidth }: { text: string; maxWidth: number }) {
  return (
    <div className="relative min-w-0 group" style={{ maxWidth }}>
      <p className="text-[#4c4c4c] truncate">{text}</p>
      <div className="absolute left-0 bottom-full mb-[6px] z-[60] max-w-[620px] px-[8px] py-[6px] rounded-[6px] bg-[rgba(0,0,0,0.8)] text-white text-[12px] leading-[1.4] opacity-0 pointer-events-none transition-opacity duration-150 group-hover:opacity-100">
        {text}
      </div>
    </div>
  );
}

function FirstFilePreview({ file }: { file?: SimilarFileItem }) {
  const { previewNode } = usePerFilePreview(file);
  return previewNode;
}

function usePerFilePreview(file?: SimilarFileItem) {
  const [failed, setFailed] = useState(false);
  const [fallbackSrc, setFallbackSrc] = useState<string | null>(null);

  const extensionUpper = (file?.extension || '').toUpperCase();
  const previewUrl = file?.path ? getImageUrl(file.path) : null;
  const isUsingThumbnail = Boolean(file && !failed && previewUrl);

  useEffect(() => {
    setFailed(false);
  }, [previewUrl]);

  useEffect(() => {
    setFallbackSrc(null);
  }, [extensionUpper, file?.is_dir]);

  const iconSrc = useMemo(() => {
    if (file?.is_dir) return publicPath('39e2e1525d1994febe39a64e39423868935eb186.png');
    const candidate = extensionUpper ? `file_icons/type=${extensionUpper}.svg` : 'file_icons/type=DEFAULT.svg';
    return fallbackSrc ?? publicPath(candidate);
  }, [file?.is_dir, extensionUpper, fallbackSrc]);

  const previewNode = !file ? (
    <img
      alt=""
      src={publicPath('file_icons/type=DEFAULT.svg')}
      className="h-[200px] w-auto max-w-[340px] object-contain"
    />
  ) : !failed && previewUrl ? (
    <img
      alt=""
      className="h-[240px] w-auto max-w-[340px] object-contain"
      src={previewUrl}
      // 兜底：即使后端没处理 EXIF，这里也允许浏览器按 EXIF 方向显示
      style={{ imageOrientation: 'from-image' }}
      onError={() => setFailed(true)}
    />
  ) : (
    <img
      alt=""
      src={iconSrc}
      className="block object-contain"
      style={{ width: '52px', height: '69.334px', aspectRatio: '3 / 4' }}
      onError={() => {
        if (!file?.is_dir) setFallbackSrc(publicPath('file_icons/type=DEFAULT.svg'));
      }}
    />
  );

  return { previewNode, isUsingThumbnail };
}

function splitFileName(name: string): { base: string; ext: string } {
  const n = String(name || '');
  const lastDot = n.lastIndexOf('.');
  // lastDot===0: .env 这类隐藏文件，不做“保留扩展名”拆分
  if (lastDot > 0 && lastDot < n.length - 1) {
    return { base: n.slice(0, lastDot), ext: n.slice(lastDot) };
  }
  return { base: n, ext: '' };
}

function FileNameWithExtDisplay({
  name,
  maxWidth,
  align,
  textClassName,
  tooltipMaxWidth = 620,
  tooltipText,
  suffix = '',
}: {
  name: string;
  maxWidth: number;
  align: 'left' | 'center';
  textClassName?: string;
  tooltipMaxWidth?: number;
  tooltipText?: string;
  /** 例如“ 等” */
  suffix?: string;
}) {
  const { base, ext } = splitFileName(name);
  const full = (tooltipText ?? name) + (suffix && !(tooltipText ?? name).endsWith(suffix) ? suffix : '');
  const anchorRef = useRef<HTMLDivElement | null>(null);
  const textRowRef = useRef<HTMLDivElement | null>(null);
  const [tipOpen, setTipOpen] = useState(false);
  const [tipPos, setTipPos] = useState<{ left: number; top: number; placement: 'top' | 'bottom' }>({
    left: 0,
    top: 0,
    placement: 'top',
  });

  const updateTipPos = () => {
    const el = textRowRef.current ?? anchorRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const padding = 8;
    // 目标：tooltip 出现在“文件名正上方/正下方”，优先上方，不够空间则下方
    const spaceAbove = r.top;
    const preferTop = spaceAbove >= 56; // 约 1-2 行 tooltip 的最小安全高度
    const placement: 'top' | 'bottom' = preferTop ? 'top' : 'bottom';
    const top = placement === 'top' ? r.top - 6 : r.bottom + 6;

    // 水平：尽量居中对齐文件名；若接近边缘则钳位
    const desiredLeft = r.left + r.width / 2;
    const half = Math.min(tooltipMaxWidth, window.innerWidth - padding * 2) / 2;
    const left = Math.min(Math.max(desiredLeft, padding + half), window.innerWidth - padding - half);
    setTipPos({ left, top, placement });
  };

  // tooltip 打开时，跟随任何滚动/窗口变化重算位置，避免出现“错位”
  useEffect(() => {
    if (!tipOpen) return;
    const onAnyScroll = () => updateTipPos();
    const onResize = () => updateTipPos();
    // scroll 事件不冒泡：用 capture=true 捕获子元素滚动
    window.addEventListener('scroll', onAnyScroll, true);
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('scroll', onAnyScroll, true);
      window.removeEventListener('resize', onResize);
    };
  }, [tipOpen]);

  return (
    <div
      ref={anchorRef}
      className={`relative min-w-0 ${align === 'center' ? 'mx-auto' : ''}`}
      style={{ maxWidth }}
      onMouseEnter={() => {
        updateTipPos();
        setTipOpen(true);
      }}
      onMouseLeave={() => setTipOpen(false)}
      onFocus={() => {
        updateTipPos();
        setTipOpen(true);
      }}
      onBlur={() => setTipOpen(false)}
      tabIndex={0}
    >
      <div
        ref={textRowRef}
        className={`flex min-w-0 ${align === 'center' ? 'justify-center' : ''}`}
      >
        {ext ? (
          <>
            <span className={`truncate ${textClassName ?? ''}`}>{base}</span>
            <span className={`shrink-0 ${textClassName ?? ''}`}>{ext}</span>
          </>
        ) : (
          <span className={`truncate ${textClassName ?? ''}`}>{base}</span>
        )}
        {suffix ? <span className={`shrink-0 ${textClassName ?? ''}`}>{suffix}</span> : null}
      </div>
      {tipOpen && typeof document !== 'undefined'
        ? createPortal(
            <div
              className="fixed z-[9999] px-[8px] py-[6px] rounded-[6px] bg-[rgba(0,0,0,0.8)] text-white text-[12px] leading-[1.4] pointer-events-none"
              style={{
                left: `${tipPos.left}px`,
                top: `${tipPos.top}px`,
                transform: tipPos.placement === 'top' ? 'translate(-50%, -100%)' : 'translate(-50%, 0)',
                maxWidth: `${tooltipMaxWidth}px`,
              }}
            >
              {full}
            </div>,
            document.body
          )
        : null}
    </div>
  );
}

