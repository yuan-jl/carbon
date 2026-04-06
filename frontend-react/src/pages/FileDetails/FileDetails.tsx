/**
 * 文件详情页面
 * 完全按照Figma设计实现，所有参数保持一致
 */
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { useAppStore } from '../../stores/appStore';
import BackButton from '../../components/FileDetails/BackButton';
import DuplicateFileItem from '../../components/FileDetails/DuplicateFileItem';
import { getCardTheme } from '../../components/DecarbonCard/cardThemes';
import Button from '../../components/DecarbonCard/Button';
import { getImageUrl } from '../../services/analysisService';
import { trackCardActionClick, appendCleaningLog, trackDetailBackClick, trackDetailSelectToggle } from '../../services/analyticsService';
import { publicPath } from '../../utils/publicPath';
import { getPlateBgByLevel } from '../../utils/plateColors';
import styles from './FileDetails.module.css';

interface FileItem {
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
}

const FileDetails = () => {
  const { 
    setCurrentPage, 
    currentCardLevel, 
    cardQueue,
    batchInfo,
    currentDetailCardGroupId,
    setCurrentDetailCardGroupId,
    loadCardBatch,
    markCardCleaned,
    markCardIgnored
  } = useAppStore();

  // 支持通过 URL 直达详情页：?page=file-details&groupId=xxx
  const groupIdFromUrl = useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('groupId');
  }, []);
  
  // 根据 group_id 从 cardQueue 中查找当前卡片
  const currentCard = useMemo(() => {
    if (!currentDetailCardGroupId || !cardQueue) return null;
    return cardQueue.find(card => card.group_id === currentDetailCardGroupId) || null;
  }, [currentDetailCardGroupId, cardQueue]);

  // 自动补齐详情页上下文：直达/刷新时也能看到完整页面（按钮/勾选/列表）
  const bootstrapTriedRef = useRef(false);
  useEffect(() => {
    // 1) URL 传了 groupId：优先使用
    if (groupIdFromUrl && groupIdFromUrl !== currentDetailCardGroupId) {
      setCurrentDetailCardGroupId(groupIdFromUrl);
      return;
    }

    // 2) 有 cardQueue 但没选中 groupId：默认选第一张
    if (!currentDetailCardGroupId && (cardQueue?.length ?? 0) > 0) {
      setCurrentDetailCardGroupId(cardQueue[0].group_id);
      return;
    }

    // 3) 没有 cardQueue：尝试加载一次
    if ((cardQueue?.length ?? 0) === 0 && !bootstrapTriedRef.current) {
      bootstrapTriedRef.current = true;
      loadCardBatch(false).catch((e) => {
        console.error('FileDetails 自动加载卡片失败:', e);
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
  
  // 格式化时间
  const formatTime = (timeStr: string) => {
    if (!timeStr) return '未知时间';
    try {
      const date = new Date(timeStr);
      return date.toLocaleString('zh-CN', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit'
      });
    } catch {
      return '未知时间';
    }
  };

  const dedupeConsecutiveLines = (text: string) => {
    const lines = String(text || '').split(/\r?\n/);
    const out: string[] = [];
    for (const raw of lines) {
      const ln = raw.trim();
      if (!ln) continue;
      if (out.length > 0 && out[out.length - 1] === ln) continue;
      out.push(ln);
    }
    return out.join('\n');
  };
  
  // 格式化文件列表数据
  const formattedFiles: FileItem[] = useMemo(() => {
    return filesList.map((file, index) => {
      const path = file.path || '';
      const name = file.name || (path ? path.split(/[/\\]/).pop() : '未知文件');
      const extension = name ? name.split('.').pop()?.toLowerCase() || '' : '';
      
      return {
        id: index + 1,
        name: name,
        size: `${(file.size_mb || 0).toFixed(1)}MB`,
        size_mb: file.size_mb || 0,
        modified: formatTime(file.mtime_utc || file.last_touch_time_iso_utc),
        created: formatTime(file.ctime_utc || file.last_touch_time_iso_utc),
        path: path,
        extension: extension,
        is_dir: file.is_dir || false,
        label: String(file.label ?? ''),
      };
    });
  }, [filesList]);
  
  // 获取第一个文件用于缩略图（后端对图片/PDF 返回缩略图，其他类型返回 404 时前端显示占位图）
  const firstFile = filesList.length > 0 ? filesList[0] : null;
  const thumbnailUrl = firstFile?.path 
    ? getImageUrl(firstFile.path) 
    : publicPath('file_icons/type=DEFAULT.svg'); // 默认占位图（public/file_icons）

  // 获取删除理由（兜底：相邻重复行去重，避免同一句重复显示）
  const deleteReasonRaw = groupData.delete_reason || '暂无删除理由';
  const deleteReason = useMemo(() => dedupeConsecutiveLines(deleteReasonRaw), [deleteReasonRaw]);
  
  // 获取文件类型显示名称
  const getFileTypeName = (type: string) => {
    const typeMap: Record<string, string> = {
      'duplicate': '重复文件',
      'process': '过程文件',
      'history': '历史文件',
      'similar': '相似文件',
    };
    return typeMap[type] || '未知类型';
  };
  
  const fileTypeName = getFileTypeName(groupData.type || currentCard?.type || 'duplicate');
  const redundantCategory = (groupData.type || currentCard?.type || 'duplicate') as
    | 'duplicate'
    | 'process'
    | 'history'
    | 'similar';
  
  // 获取第一个文件的扩展名
  const firstFileExtension = firstFile?.name 
    ? firstFile.name.split('.').pop()?.toLowerCase() || '' 
    : '';

  // 缩略图加载失败时：兜底展示文件类型 icon（或文件夹 icon）
  const [thumbnailFailed, setThumbnailFailed] = useState(false);
  const [previewIconFallbackSrc, setPreviewIconFallbackSrc] = useState<string | null>(null);
  useEffect(() => {
    setThumbnailFailed(false);
  }, [thumbnailUrl]);
  useEffect(() => {
    setPreviewIconFallbackSrc(null);
  }, [firstFileExtension, firstFile?.is_dir]);

  const previewIconSrc = useMemo(() => {
    if (firstFile?.is_dir) return publicPath('39e2e1525d1994febe39a64e39423868935eb186.png');
    const ext = (firstFileExtension || '').toUpperCase();
    const candidate = ext ? `file_icons/type=${ext}.svg` : 'file_icons/type=DEFAULT.svg';
    return previewIconFallbackSrc ?? publicPath(candidate);
  }, [firstFile?.is_dir, firstFileExtension, previewIconFallbackSrc]);
  
  const [selectedFiles, setSelectedFiles] = useState<number[]>([]);
  const [isActionLoading, setIsActionLoading] = useState(false);

  // 默认勾选 label=delete 的文件（按 group_id 仅初始化一次）
  const initializedGroupsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!currentDetailCardGroupId) return;
    if (initializedGroupsRef.current.has(currentDetailCardGroupId)) return;
    if (!formattedFiles || formattedFiles.length === 0) return;

    const deleteIds = formattedFiles
      .filter((f) => String(f.label || '').toLowerCase() === 'delete')
      .map((f) => f.id);

    if (deleteIds.length > 0) {
      setSelectedFiles(deleteIds);
    }
    initializedGroupsRef.current.add(currentDetailCardGroupId);
  }, [currentDetailCardGroupId, formattedFiles]);

  // 根据卡片等级获取对应的描述
  const getCarbonDescription = (level: string): string => {
    const descriptions: Record<string, string> = {
      'A': '低碳负担',
      'B': '轻度碳负担',
      'C': '中等碳负担',
      'D': '高碳负担',
      'E': '极高碳负担',
    };
    return descriptions[level] || '极高碳负担';
  };

  // 构建文件名称显示（第一个文件名 + "等"）
  const firstFileName = firstFile?.name || '未知文件';
  const displayFileName = filesList.length > 1 
    ? `${firstFileName} 等` 
    : firstFileName;

  // 左侧信息区已按设计仅显示文件名，这里不再单独计算大小/时间等字段

  const toggleFileSelection = (id: number) => {
    setSelectedFiles((prev) => {
      const willSelect = !prev.includes(id);
      const fp = formattedFiles.find((f) => f.id === id)?.path;
      trackDetailSelectToggle(
        'file-details',
        willSelect,
        redundantCategory,
        currentDetailCardGroupId ?? undefined,
        fp
      );
      return willSelect ? [...prev, id] : prev.filter((fileId) => fileId !== id);
    });
  };

  // Calculate total selected size
  const totalSelectedSize = selectedFiles.reduce((total, id) => {
    const file = formattedFiles.find(f => f.id === id);
    return file ? total + file.size_mb : total;
  }, 0);

  const cardLevel = ((currentCard?.carbon || currentCardLevel || 'E') as 'A' | 'B' | 'C' | 'D' | 'E');
  const theme = getCardTheme(cardLevel);
  const plateBg = getPlateBgByLevel(theme.level);

  const borderedPanelStyle: CSSProperties = {
    border: '1px solid transparent',
    borderRadius: '8px',
    background:
      'linear-gradient(rgba(255,255,255,0.5), rgba(255,255,255,0.5)) padding-box,' +
      'linear-gradient(135deg, hsla(0, 0%, 100%, 1), hsla(0, 0%, 100%, 0), hsla(0, 0%, 100%, 1)) border-box',
  };

  const previewFrameStyle: CSSProperties = {
    display: 'flex',
    height: '200px',
    justifyContent: 'center',
    alignItems: 'center',
    gap: '10px',
    alignSelf: 'stretch',
  };

  return (
    <div className={`${styles.page} relative`} data-node-id="81:3245">
      <div 
        className={`${styles.panel} flex flex-col gap-[16px] items-start p-[24px] relative w-full max-w-[1044px] overflow-auto border-[0.6px] border-solid`}
        style={{ 
          backgroundColor: plateBg,
          borderColor: theme.contributionBorder,
          borderRadius: '16px'
        }}
        data-node-id="81:3246"
      >
        <div className="app-window-drag-region app-window-drag-region--tall" aria-hidden="true" />
        {/* Header Section */}
        <div className="flex gap-[10px] items-center justify-start relative shrink-0 h-[32px]" data-node-id="81:3247">
          <BackButton
            onClick={() => {
              trackDetailBackClick('file-details', redundantCategory, currentDetailCardGroupId ?? undefined);
              setCurrentPage('decarbon-card');
            }}
          />
          <p className="css-ew64yg font-['PingFang SC',sans-serif] font-semibold leading-[normal] not-italic relative shrink-0 text-[20px] text-[color:var(--Labels-Primary,rgba(0,0,0,0.85))]" data-node-id="81:3248">
            文件详情
          </p>
        </div>

        <div className="flex gap-[16px] items-stretch relative flex-1 min-h-0 w-full overflow-x-hidden overflow-y-auto custom-scrollbar-y" data-node-id="81:3249">
          {/* Left Column - File Preview */}
          <div className="flex flex-col items-start relative shrink-0" data-node-id="81:3250">
            <div 
              className="flex flex-col items-center justify-center gap-[20px] px-[30px] py-[20px] relative shrink-0 w-[400px] h-full overflow-y-auto custom-scrollbar-y" 
              style={borderedPanelStyle}
              data-node-id="81:3251"
            >
              {/* Carbon Impact Header */}
              <div className="flex flex-col items-center gap-[4px] relative shrink-0" data-node-id="81:3252">
                <div 
                  className="flex gap-[4px] items-center relative shrink-0 font-['PingFang SC',sans-serif] font-semibold leading-[normal] not-italic text-[18px]" 
                  style={{ color: theme.titleColor }}
                  data-node-id="81:3253"
                >
                  <p className="css-ew64yg relative shrink-0 flex items-center leading-none" data-node-id="81:3254">
                    <img
                      src={publicPath(theme.emojiSrc)}
                      alt={`${cardLevel}级`}
                      className="block select-none"
                      style={{ height: '1em', width: 'auto' }}
                      draggable={false}
                    />
                  </p>
                  <p className="css-ew64yg relative shrink-0" data-node-id="81:3255">
                    {cardLevel}级
                  </p>
                  <p className="css-ew64yg relative shrink-0" data-node-id="81:3256">
                    {getCarbonDescription(cardLevel)}
                  </p>
                </div>
                <p className="css-ew64yg font-['PingFang SC',sans-serif] font-semibold leading-[normal] not-italic relative shrink-0 text-[16px] text-[color:var(--Labels-Primary,rgba(0,0,0,0.85))]" data-node-id="81:3257">
                  {fileTypeName}
                </p>
              </div>

              {/* File Preview Image */}
              <div className="relative shrink-0 w-full" style={previewFrameStyle} data-node-id="81:3258">
                {!thumbnailFailed ? (
                  <img
                    alt=""
                    className="max-w-[340px] max-h-[200px] w-auto h-auto object-contain"
                    src={thumbnailUrl}
                    onError={() => setThumbnailFailed(true)}
                  />
                ) : (
                  <img
                    alt=""
                    src={previewIconSrc}
                    className="block object-contain"
                    style={{
                      width: '52px',
                      height: '69.334px',
                      aspectRatio: '3 / 4',
                    }}
                    onError={() => {
                      if (!firstFile?.is_dir) {
                        setPreviewIconFallbackSrc(publicPath('file_icons/type=DEFAULT.svg'));
                      }
                    }}
                  />
                )}
              </div>

              {/* File Info：仅显示“第一个文件名(+等)”，左右居中 */}
              <div className="flex flex-col items-center justify-center relative shrink-0 w-full" data-node-id="81:3260">
                <div className="w-[274px] min-w-0">
                  <p
                    className="css-ew64yg font-['PingFang SC',sans-serif] font-semibold leading-[normal] not-italic relative text-[18px] text-[color:var(--Labels-Primary,rgba(0,0,0,0.85))] w-full min-w-0 text-center"
                    style={{
                      whiteSpace: 'normal',
                      wordBreak: 'break-all',
                    }}
                    data-node-id="81:3261"
                  >
                    {displayFileName}
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Right Column - Details */}
          <div className="flex flex-col gap-[16px] items-start relative flex-1 min-w-0 min-h-0 w-full" data-node-id="81:3272">
            {/* Delete Reason Section */}
            <div 
              className="flex flex-col items-start justify-center px-[30px] py-[20px] relative shrink-0 w-full h-[159px] overflow-hidden" 
              style={borderedPanelStyle}
              data-node-id="81:3273"
            >
              <div className="flex gap-[10px] items-center justify-start relative shrink-0 mb-[14px]" data-node-id="81:3274">
                <p className="css-ew64yg font-['PingFang SC',sans-serif] font-semibold leading-[normal] not-italic relative shrink-0 text-[18px] text-[color:var(--Labels-Primary,#000)]" data-node-id="81:3276">
                  删除理由
                </p>
              </div>
              <div className="h-[80px] flex items-center relative shrink-0 overflow-y-auto overflow-x-hidden w-full pr-2 box-border custom-scrollbar-y" data-node-id="81:3277">
                <p className="css-4hzbpn font-['PingFang SC',sans-serif] font-normal leading-[1.8] not-italic relative shrink-0 text-[14px] text-[color:var(--labels-vibrant-use-plus-lighter-darker-primary,#4c4c4c)] text-justify w-full whitespace-pre-line min-w-0" data-node-id="81:3278">
                  {deleteReason}
                </p>
              </div>
            </div>

            {/* Duplicate Files Section */}
            <div 
              className="flex flex-col gap-[14px] items-start px-[30px] pt-[20px] pb-[14px] relative w-full h-[342px] shrink-0 file-details-content-panel" 
              style={borderedPanelStyle}
              data-node-id="81:3279"
            >
              <div className="flex gap-[20px] items-center justify-between relative shrink-0 w-full" data-node-id="81:3280">
                <div className="flex gap-[10px] items-center relative shrink-0" data-node-id="81:3281">
                  <p className="css-ew64yg font-['PingFang SC',sans-serif] font-semibold leading-[normal] not-italic relative shrink-0 text-[18px] text-[color:var(--Labels-Primary,#000)]" data-node-id="81:3283">
                    文件内容
                  </p>
                </div>
                <div className="flex gap-[14px] items-center relative shrink-0 font-['PingFang SC',sans-serif] font-normal leading-[normal] not-italic text-[14px] text-[color:hsla(0,0%,50%,1)]" data-node-id="81:3284">
                  <p className="css-ew64yg relative shrink-0" data-node-id="81:3285">
                    选中 {totalSelectedSize.toFixed(1)}MB
                  </p>
                  <p className="css-ew64yg relative shrink-0" data-node-id="81:3286">
                    {selectedFiles.length}/{formattedFiles.length}个文件已选
                  </p>
                </div>
              </div>

              <div className="flex flex-1 items-start relative overflow-auto min-h-0 w-full file-details-content-scroll" data-node-id="81:3287">
                <div className="flex flex-col gap-[6px] items-start relative shrink-0 w-full" data-node-id="81:3288">
                  {formattedFiles.length === 0 ? (
                    <p className="text-gray-500 text-sm py-4">
                      {currentCard ? '暂无文件' : '加载中…（若直达/刷新详情页，将自动拉取一批卡片并选择第一张）'}
                    </p>
                  ) : (
                    formattedFiles.map((file) => (
                      <DuplicateFileItem
                        key={file.id}
                        index={file.id}
                        name={file.name}
                        size={file.size}
                        modified={file.modified}
                        created={file.created}
                        path={file.path}
                        extension={file.extension}
                        isDir={file.is_dir}
                        isDelete={String(file.label || '').toLowerCase() === 'delete'}
                        checked={selectedFiles.includes(file.id)}
                        onToggle={() => toggleFileSelection(file.id)}
                      />
                    ))
                  )}
                </div>
              </div>
            </div>

            {/* Action Buttons */}
            <div className="flex items-start justify-between relative shrink-0 w-full h-[38px]" data-node-id="81:3289">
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
                    const selectedFilesData = formattedFiles.filter(f => selectedFiles.includes(f.id));
                    const totalSizeMb = selectedFilesData.reduce((sum, f) => sum + f.size_mb, 0);
                    const category = (groupData.type || currentCard?.type || 'duplicate') as 'duplicate' | 'process' | 'history' | 'similar';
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
                    const pathsToDelete = selectedFilesData.map(f => f.path).filter(Boolean);
                    const result = await markCardCleaned(currentDetailCardGroupId, pathsToDelete);
                    const cleanedBatchId = (result as any)?.batch_id || batchIdForLog || (result?.batch_index != null ? String(result.batch_index) : undefined);
                    if (cleanedBatchId) {
                      appendCleaningLog({
                        batch_id: cleanedBatchId,
                        group_id: currentDetailCardGroupId,
                        redundant_category: category,
                        files: selectedFilesData.map(f => ({ path: f.path, name: f.name, size_mb: f.size_mb, recommend_label: String(f.label || '').toLowerCase() === 'keep' ? 'keep' : 'delete' })),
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
                    const category = (groupData.type || currentCard?.type || 'duplicate') as 'duplicate' | 'process' | 'history' | 'similar';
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

export default FileDetails;
