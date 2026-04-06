/**
 * 选择文件夹页面
 * 完全按照Figma设计实现（node-id=5:1231 空状态，node-id=5:1269 有文件夹列表），所有参数保持一致
 */
import { useState, useEffect, useRef } from 'react';
import FolderItem from '@/components/FolderSelection/FolderItem';
import Scrollbar from '@/components/Scrollbar/Scrollbar';
import { addFolder, getFolders, getFolderSize, getFolderName, updateFolders, deleteFolder, selectFolder } from '@/services/folderService';
import { startAnalysisTask, getAnalysisProgress, cancelAnalysisTask } from '@/services/analysisService';
import { getAllConfig } from '@/services/configService';
import { trackScanRun } from '@/services/analyticsService';
import { useAppStore } from '@/stores/appStore';
import { publicPath } from '@/utils/publicPath';

interface FolderInfo {
  path: string;
  name: string;
  size: string;
  checked: boolean;
}

const FolderSelection = () => {
  const [inputPath, setInputPath] = useState('');
  const [folders, setFolders] = useState<FolderInfo[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [folderListError, setFolderListError] = useState<string | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysisProgress, setAnalysisProgress] = useState(0);
  const [analysisCompleted, setAnalysisCompleted] = useState(false);
  const [analysisTerminated, setAnalysisTerminated] = useState(false);
  const [analysisLogs, setAnalysisLogs] = useState<string[]>([]);
  const [isCancelling, setIsCancelling] = useState(false);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const analysisLogContainerRef = useRef<HTMLDivElement>(null);
  const analysisLogAutoScrollRef = useRef(true);
  const progressIntervalRef = useRef<NodeJS.Timeout | null>(null);
  const completionTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  // 防止异步回填 size 时写入过期 state（切页/重载时）
  const loadFoldersRunIdRef = useRef(0);
  
  const { setAnalyzing } = useAppStore();

  const stopProgressPolling = () => {
    if (progressIntervalRef.current) {
      clearInterval(progressIntervalRef.current);
      progressIntervalRef.current = null;
    }
  };

  const stopCompletionTimer = () => {
    if (completionTimeoutRef.current) {
      clearTimeout(completionTimeoutRef.current);
      completionTimeoutRef.current = null;
    }
  };

  const isTerminatedProgress = (p: { message?: string; logs?: string[] } | null | undefined) => {
    if (!p) return false;
    const msg = String(p.message || '');
    if (msg.includes('终止')) return true;
    const logs = Array.isArray(p.logs) ? p.logs : [];
    return logs.some((l) => String(l).includes('分析已终止'));
  };

  // 加载已保存的文件夹列表
  useEffect(() => {
    loadFolders();
  }, []);

  // 清理进度轮询
  useEffect(() => {
    return () => {
      stopProgressPolling();
      stopCompletionTimer();
    };
  }, []);

  // 日志：默认自动滚到底部；用户手动回溯时暂停自动滚动
  useEffect(() => {
    const el = analysisLogContainerRef.current;
    if (!el) return;
    if (!analysisLogAutoScrollRef.current) return;
    el.scrollTop = el.scrollHeight;
  }, [analysisLogs]);

  const handleAnalysisLogScroll = () => {
    const el = analysisLogContainerRef.current;
    if (!el) return;
    const distanceToBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    analysisLogAutoScrollRef.current = distanceToBottom < 16;
  };

  /**
   * 进入/返回选择文件夹页时：如果后端仍在分析，自动恢复进度展示与轮询
   * 说明：分析任务在后端运行，切页不会自动取消；此处保证 UI 可“续上”
   */
  useEffect(() => {
    let cancelled = false;

    const syncOnce = async () => {
      try {
        const p = await getAnalysisProgress();
        if (cancelled) return;

        setAnalysisProgress(typeof p.progress === 'number' ? p.progress : 0);
        if (Array.isArray(p.logs) && p.logs.length > 0) {
          setAnalysisLogs(p.logs.slice(-50));
        } else {
          const hint = p.message || p.stage || '';
          if (hint) setAnalysisLogs((prev) => [...prev, hint].slice(-50));
        }

        if (p.running) {
          setIsAnalyzing(true);
          setAnalyzing(true);
          setAnalysisCompleted(false);
          setAnalysisTerminated(false);
          stopCompletionTimer();

          if (progressIntervalRef.current) return; // already polling
          progressIntervalRef.current = setInterval(async () => {
            try {
              const progress = await getAnalysisProgress();
              setAnalysisProgress(progress.progress);
              if (Array.isArray(progress.logs) && progress.logs.length > 0) {
                setAnalysisLogs(progress.logs.slice(-50));
              } else {
                const hint2 = progress.message || progress.stage || '';
                if (hint2) {
                  setAnalysisLogs((prev) => {
                    const last = prev[prev.length - 1];
                    if (last === hint2) return prev;
                    return [...prev, hint2].slice(-50);
                  });
                }
              }

              if (!progress.running) {
                setIsAnalyzing(false);
                setAnalyzing(false);
                const terminated = isTerminatedProgress(progress) || isCancelling;
                setIsCancelling(false);
                if (terminated) {
                  setAnalysisTerminated(true);
                  setAnalysisCompleted(false);
                  setAnalysisLogs((prev) => [...prev, '🛑 分析已终止'].slice(-50));
                } else {
                  setAnalysisProgress(100);
                  setAnalysisCompleted(true);
                  setAnalysisTerminated(false);
                  setAnalysisLogs((prev) => [...prev, '分析完成'].slice(-50));
                }
                stopProgressPolling();
                stopCompletionTimer();
                completionTimeoutRef.current = setTimeout(() => {
                  setAnalysisCompleted(false);
                  setAnalysisTerminated(false);
                  completionTimeoutRef.current = null;
                }, 5000);
              }
            } catch (err) {
              console.error('获取分析进度失败:', err);
              setAnalysisLogs((prev) => [...prev, '获取分析进度失败，请稍后重试'].slice(-50));
            }
          }, 2000);
        }
      } catch {
        // 后端未启动/离线时忽略，不影响选择文件夹基本功能
      }
    };

    syncOnce();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 从后端加载文件夹列表
  const loadFolders = async () => {
    const runId = ++loadFoldersRunIdRef.current;
    try {
      setIsLoading(true);
      const folderPaths = await getFolders();
      // 先渲染列表（避免大目录算 size 时页面长期空白/不可勾选）
      const initialInfos: FolderInfo[] = folderPaths.map((path: string) => ({
        path,
        name: getFolderName(path),
        size: '计算中…',
        checked: true,
      }));
      setFolders(initialInfos);

      // 再异步回填 size（逐个更新，不阻塞 UI）
      await Promise.allSettled(
        folderPaths.map(async (path: string, idx: number) => {
          const size = await getFolderSize(path);
          if (loadFoldersRunIdRef.current !== runId) return;
          setFolders((prev) => {
            const next = [...prev];
            // 保护：列表可能已被用户操作/删除
            const cur = next[idx];
            if (!cur || cur.path !== path) {
              // 兜底：按 path 查找
              const j = next.findIndex((f) => f.path === path);
              if (j >= 0) next[j] = { ...next[j], size };
              return next;
            }
            next[idx] = { ...cur, size };
            return next;
          });
        })
      );
      setFolderListError(null); // 成功时清空错误
    } catch (err) {
      console.error('加载文件夹列表失败:', err);
      const anyErr: any = err as any;
      const status = anyErr?.response?.status;
      const msg =
        anyErr?.response?.data?.error ||
        anyErr?.message ||
        '未知错误';
      // 给用户一个可定位的提示（常见：后端未启动/被系统拦截/端口冲突）
      setFolderListError(status ? `加载文件夹列表失败（HTTP ${status}）：${msg}` : `加载文件夹列表失败：${msg}`);
    } finally {
      setIsLoading(false);
    }
  };

  // 处理输入框回车确认
  const handleKeyDown = async (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && inputPath.trim()) {
      await addFolderByPath(inputPath.trim());
    }
  };

  // 通过路径添加文件夹
  const addFolderByPath = async (folderPath: string) => {
    try {
      setIsLoading(true);
      setError(null);
      
      // 调用后端API添加文件夹
      await addFolder(folderPath);

      // 先把条目加进列表（避免算 size 很慢导致“点了没反应”）
      const newFolder: FolderInfo = {
        path: folderPath,
        name: getFolderName(folderPath),
        size: '计算中…',
        checked: true,
      };
      setFolders((prev) => [...prev, newFolder]);
      setInputPath(''); // 清空输入框

      // 再异步计算 size 回填
      try {
        const size = await getFolderSize(folderPath);
        setFolders((prev) => prev.map((f) => (f.path === folderPath ? { ...f, size } : f)));
      } catch {
        // ignore
      }
    } catch (err: any) {
      console.error('添加文件夹失败:', err);
      setError(err.response?.data?.error || err.message || '添加文件夹失败');
    } finally {
      setIsLoading(false);
    }
  };

  // 处理文件夹选择按钮点击
  const handleSelectFolder = async () => {
    try {
      setIsLoading(true);
      setError(null);
      
      // 调用 Electron API 选择文件夹
      const folderPath = await selectFolder();
      
      if (folderPath) {
        // 如果选择了文件夹，调用后端API添加
        await addFolderByPath(folderPath);
      }
    } catch (err: any) {
      console.error('选择文件夹失败:', err);
      setError(err.message || '选择文件夹失败');
    } finally {
      setIsLoading(false);
    }
  };

  // 切换文件夹选中状态
  const handleToggleFolder = (index: number) => {
    const newFolders = [...folders];
    newFolders[index].checked = !newFolders[index].checked;
    setFolders(newFolders);
  };

  // 删除文件夹
  const handleDeleteFolder = async (index: number) => {
    const folderToDelete = folders[index];
    try {
      setIsLoading(true);
      setError(null);
      
      // 调用后端API删除文件夹
      await deleteFolder(folderToDelete.path);
      
      // 从本地状态中移除
      const newFolders = folders.filter((_, i) => i !== index);
      setFolders(newFolders);
    } catch (err: any) {
      console.error('删除文件夹失败:', err);
      setError(err.response?.data?.error || err.message || '删除文件夹失败');
    } finally {
      setIsLoading(false);
    }
  };

  // 确认按钮
  const handleConfirm = async () => {
    if (isAnalyzing) return;
    const selectedFolders = folders.filter(f => f.checked);
    try {
      setIsLoading(true);
      setError(null);
      
      // 更新后端文件夹列表（只保留选中的）
      const selectedPaths = selectedFolders.map(f => f.path);
      await updateFolders(selectedPaths);
      
      // 更新本地状态，移除未选中的文件夹
      setFolders(selectedFolders);
      
      // 启动分析任务
      if (selectedPaths.length > 0) {
        setIsAnalyzing(true);
        setAnalyzing(true);
        setAnalysisProgress(0);
        setAnalysisCompleted(false);
        setAnalysisTerminated(false);
        setAnalysisLogs([`开始分析：${selectedPaths.length} 个文件夹`]);
        setIsCancelling(false);
        stopProgressPolling();
        stopCompletionTimer();
        
        try {
          // 记录扫描开始时间
          const scanStartTime = Date.now();
          
          // 读取配置，获取相似度分析开关状态
          const config = await getAllConfig();
          const enableSimilarityAnalysis = config.enable_similarity_analysis ?? true;
          
          await startAnalysisTask({
            paths: selectedPaths,
            options: {
              run_duplicate: true,
              run_process: true,
              run_history: true,
              run_similar: enableSimilarityAnalysis,  // 使用配置中的值
              history_months: 12
            }
          });
          setAnalysisLogs((prev) => {
            const next = [...prev, '已提交分析任务，正在扫描…'];
            return next.slice(-50);
          });
          
          // 开始轮询进度
          progressIntervalRef.current = setInterval(async () => {
            try {
              const progress = await getAnalysisProgress();
              setAnalysisProgress(progress.progress);
              // 优先使用后端日志；否则退化为 stage/message
              if (Array.isArray(progress.logs) && progress.logs.length > 0) {
                setAnalysisLogs(progress.logs.slice(-50));
              } else {
                const hint = progress.message || progress.stage || '';
                if (hint) {
                  setAnalysisLogs((prev) => {
                    const last = prev[prev.length - 1];
                    if (last === hint) return prev;
                    const next = [...prev, hint];
                    return next.slice(-50);
                  });
                }
              }
              
              if (!progress.running) {
                // 分析完成 / 终止
                setIsAnalyzing(false);
                setAnalyzing(false);
                const terminated = isTerminatedProgress(progress) || isCancelling;
                setIsCancelling(false);
                if (terminated) {
                  setAnalysisTerminated(true);
                  setAnalysisCompleted(false);
                  setAnalysisLogs((prev) => [...prev, '🛑 分析已终止'].slice(-50));
                } else {
                  setAnalysisProgress(100);
                  setAnalysisCompleted(true);
                  setAnalysisTerminated(false);
                  setAnalysisLogs((prev) => [...prev, '分析完成'].slice(-50));
                }
                if (progressIntervalRef.current) {
                  clearInterval(progressIntervalRef.current);
                  progressIntervalRef.current = null;
                }
                if (completionTimeoutRef.current) {
                  clearTimeout(completionTimeoutRef.current);
                }
                completionTimeoutRef.current = setTimeout(() => {
                  setAnalysisCompleted(false);
                  setAnalysisTerminated(false);
                  completionTimeoutRef.current = null;
                }, 5000);
                
                if (!terminated) {
                  // 计算扫描持续时间
                  const scanDurationMs = Date.now() - scanStartTime;
                  
                  // 生成输出文件名
                  const outputFilename = `metrics_${Date.now()}.json`;
                  
                  // 发送扫描事件
                  trackScanRun(scanDurationMs, outputFilename);
                }
              }
            } catch (err) {
              console.error('获取分析进度失败:', err);
              setAnalysisLogs((prev) => {
                const next = [...prev, '获取分析进度失败，请稍后重试'];
                return next.slice(-50);
              });
            }
          }, 2000); // 每2秒轮询一次
        } catch (err: any) {
          console.error('启动分析失败:', err);
          setError(err.response?.data?.error || err.message || '启动分析失败');
          setIsAnalyzing(false);
          setAnalyzing(false);
          setIsCancelling(false);
          setAnalysisTerminated(false);
          setAnalysisLogs((prev) => {
            const next = [...prev, `启动分析失败：${err?.message || '未知错误'}`];
            return next.slice(-50);
          });
        }
      }
      
      console.log('已确认选中的文件夹:', selectedFolders);
    } catch (err: any) {
      console.error('更新文件夹列表失败:', err);
      setError(err.response?.data?.error || err.message || '更新文件夹列表失败');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen w-full flex items-center justify-center">
      <div 
        className="bg-[#F5F5F5] flex flex-col gap-[20px] items-start justify-center p-[20px] relative rounded-[8px] w-[340px]" 
        data-node-id="5:1231"
      >
        <div className="app-window-drag-region" aria-hidden="true" />
        {/* 标题 */}
        <p 
          className="css-ew64yg font-['PingFang SC',sans-serif] font-semibold leading-[normal] not-italic relative shrink-0 text-[16px] text-[color:var(--Labels-Primary,rgba(0,0,0,0.85))]" 
          data-node-id="5:1232"
        >
          选择文件夹
        </p>

        {/* 输入区域卡片 */}
        <div 
          className="bg-white shadow-sm flex flex-col gap-[10px] items-center justify-center px-[16px] py-[30px] relative rounded-[8px] shrink-0 w-full" 
          data-node-id="5:1233"
        >
          {/* 文件夹图标 - 可点击选择文件夹；分析中一并禁用避免误操作 */}
          <button
            onClick={handleSelectFolder}
            disabled={isLoading || isAnalyzing}
            className="h-[29px] relative shrink-0 w-[42px] cursor-pointer hover:opacity-80 transition-opacity disabled:opacity-50 disabled:cursor-not-allowed"
            data-node-id="5:1234"
          >
            <div className="absolute inset-0 overflow-hidden pointer-events-none">
              <img 
                alt="" 
                className="absolute h-[107.55%] left-0 max-w-none top-[-1.21%] w-full" 
                src={publicPath('5942afc6557719b9c24d9561e85d62ca9a5fb876.png')} 
              />
            </div>
          </button>

        {/* 提示文字 */}
        <div 
          className="flex flex-col gap-[2px] items-center leading-[normal] not-italic relative shrink-0 text-center" 
          data-node-id="5:1338"
        >
          <p 
            className="font-['PingFang SC',sans-serif] font-semibold relative shrink-0 text-[14px] text-[#4c4c4c]" 
            data-node-id="5:1236"
          >
            请选择文件夹路径
          </p>
          <p 
            className="font-['PingFang SC',sans-serif] font-normal relative shrink-0 text-[12px] text-[#808080]" 
            data-node-id="5:1340"
          >
            上方点击按钮 或 下方输入路径后按回车确认
          </p>
        </div>

        {/* 输入框；分析中一并禁用避免误操作 */}
        <input
          type="text"
          value={inputPath}
          onChange={(e) => setInputPath(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="请输入文件夹完整路径"
          disabled={isLoading || isAnalyzing}
          className="bg-[#F5F5F5] border-[0.6px] border-[rgba(203,203,203,0.6)] border-solid flex items-center justify-center px-[12px] py-[8px] relative rounded-[4px] shrink-0 w-full text-[12px] font-['PingFang SC',sans-serif] font-normal text-[color:var(--labels-vibrant-use-plus-lighter-darker-secondary,#808080)] placeholder:text-[color:var(--labels-vibrant-use-plus-lighter-darker-secondary,#808080)] focus:outline-none focus:border-[#4c4c4c] disabled:opacity-50 disabled:cursor-not-allowed" 
          data-node-id="5:1238"
        />
        
        {/* 错误提示 */}
        {error && (
          <p className="text-[12px] text-red-500 mt-2">{error}</p>
        )}
      </div>

      {/* 已导入文件夹区域 */}
      <div 
        className="flex flex-col gap-[10px] items-start relative shrink-0 w-full" 
        data-node-id="5:1239"
      >
        <p 
          className="css-ew64yg font-['PingFang SC',sans-serif] font-semibold leading-[normal] not-italic relative shrink-0 text-[12px] text-[color:var(--labels-vibrant-use-plus-lighter-darker-primary,#4c4c4c)]" 
          data-node-id="5:1240"
        >
          已导入文件夹
        </p>

        {/* 文件夹列表卡片或空状态 */}
        {folderListError ? (
          /* 错误状态 */
          <div 
            className="bg-white shadow-sm flex flex-col items-center justify-center py-[40px] relative rounded-[8px] shrink-0 w-full min-h-[158px]" 
            data-node-id="5:1241"
          >
            <p className="text-[12px] text-red-500 text-center px-3">{folderListError}</p>
            <button
              type="button"
              onClick={() => loadFolders()}
              disabled={isLoading || isAnalyzing}
              className="mt-3 px-3 py-1.5 rounded-md bg-[#4299e1] text-white text-[12px] font-semibold disabled:opacity-60 disabled:cursor-not-allowed hover:bg-[#3182ce]"
            >
              重试加载
            </button>
            <p className="mt-2 text-[11px] text-[#808080] px-3 text-center">
              若一直失败，请在「设置」页确认配置可加载；mac 上也可能是后端子进程被系统拦截（可让用户把 App 拖入“应用程序”后右键打开一次）。
            </p>
          </div>
        ) : folders.length === 0 ? (
          /* 空状态卡片 */
          <div 
            className="bg-white shadow-sm flex flex-col items-center justify-center py-[40px] relative rounded-[8px] shrink-0 w-full min-h-[158px]" 
            data-node-id="5:1241"
          >
            {/* 空文件夹图标 */}
            <div className="h-[48px] relative shrink-0 w-[48px] mb-[12px]" data-node-id="5:1242">
              <svg width="48" height="48" viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg">
                <path d="M8 12C8 10.8954 8.89543 10 10 10H18C19.1046 10 20 10.8954 20 12V16H38C39.1046 16 40 16.8954 40 18V38C40 39.1046 39.1046 40 38 40H10C8.89543 40 8 39.1046 8 38V12Z" fill="#B8E6FF" stroke="#A8D8FF" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                <path d="M8 16H20V12C20 10.8954 19.1046 10 18 10H10C8.89543 10 8 10.8954 8 12V16Z" fill="#B8E6FF" stroke="#A8D8FF" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
              </svg>
            </div>
            
            {/* 提示文本 */}
            <p 
              className="css-ew64yg font-['PingFang SC',sans-serif] font-normal leading-[normal] not-italic relative shrink-0 text-[14px] text-[color:var(--labels-vibrant-use-plus-lighter-darker-secondary,#808080)]" 
              data-node-id="5:1243"
            >
              这里暂时还没有文件夹
            </p>
          </div>
        ) : (
          /* 文件夹列表卡片 - 按照Figma设计（node-id=5:1269） */
          <div 
            className="bg-white shadow-sm border-[0.6px] border-[rgba(203,203,203,0.6)] border-solid flex flex-col h-[158px] items-start overflow-hidden pl-[10px] pr-0 py-[10px] relative rounded-[8px] shrink-0 w-full" 
            data-node-id="5:1280"
          >
            <div 
              ref={scrollContainerRef}
              className="flex items-start relative shrink-0 w-full h-full overflow-y-auto [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden" 
              data-node-id="5:1281"
            >
              <div className="flex flex-[1_0_0] flex-col items-start min-h-px min-w-px pl-0 pr-[4px] py-0 relative" data-node-id="5:1282">
                {folders.map((folder, index) => (
                  <FolderItem
                    key={index}
                    name={folder.name}
                    size={folder.size}
                    checked={folder.checked}
                    onToggle={() => handleToggleFolder(index)}
                    onDelete={() => handleDeleteFolder(index)}
                  />
                ))}
              </div>
              {/* 滚动条组件 - 在右侧 */}
              <Scrollbar containerRef={scrollContainerRef} />
            </div>
          </div>
        )}
      </div>

      {/* 按钮区域 */}
      <div 
        className="flex items-start justify-center relative shrink-0 w-full" 
        data-node-id="5:1244"
      >
        <button
          onClick={handleConfirm}
          disabled={isAnalyzing}
          className={`flex items-center justify-center h-[30px] px-[10px] relative rounded-[15px] shrink-0 w-full transition-colors ${
            isAnalyzing
              ? 'bg-[#A0A0A0] cursor-not-allowed opacity-70'
              : 'bg-[#4299e1] cursor-pointer hover:bg-[#3182ce]'
          }`}
          data-node-id="5:1245"
        >
          <p 
            className="css-ew64yg font-['PingFang SC',sans-serif] font-semibold leading-[normal] not-italic relative shrink-0 text-[12px] text-[color:var(--Labels-White,#ffffff)]" 
            data-node-id="5:1246"
          >
            开始分析
          </p>
        </button>
      </div>

      {/* 分析进度条 */}
      {(isAnalyzing || analysisCompleted || analysisTerminated) && (
        <div className="flex flex-col gap-[8px] items-start relative shrink-0 w-full mt-4" data-node-id="analysis-progress">
          <div className="flex items-center gap-[8px] relative shrink-0 w-full">
            {isAnalyzing ? (
              <>
                <div className="h-[20px] relative shrink-0 w-[20px]">
                  <svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg">
                    <circle cx="10" cy="10" r="9" stroke="#4299e1" strokeWidth="2" fill="none" strokeDasharray="56.55" strokeDashoffset="42.41">
                      <animate attributeName="stroke-dashoffset" values="56.55;0;56.55" dur="1.5s" repeatCount="indefinite" />
                    </circle>
                  </svg>
                </div>
                <p className="css-ew64yg font-['PingFang SC',sans-serif] font-normal leading-[normal] not-italic relative shrink-0 text-[14px] text-[color:var(--Labels-Primary,rgba(0,0,0,0.85))]">
                  正在分析......
                </p>
              </>
            ) : analysisTerminated ? (
              <p className="css-ew64yg font-['PingFang SC',sans-serif] font-semibold leading-[normal] not-italic relative shrink-0 text-[14px] text-[#dc2626]">
                分析已终止
              </p>
            ) : (
              <p className="css-ew64yg font-['PingFang SC',sans-serif] font-semibold leading-[normal] not-italic relative shrink-0 text-[14px] text-[#16a34a]">
                分析完成
              </p>
            )}
          </div>
          <div className="bg-[#E5E5E5] h-[4px] relative rounded-[2px] shrink-0 w-full overflow-hidden">
            <div 
              className="bg-gradient-to-r from-blue-200 to-green-300 h-full transition-all duration-300 rounded-[2px]"
              style={{ width: `${analysisProgress}%` }}
            />
          </div>
          {/* 终止分析按钮：停止后台分析任务（协作式取消） */}
          {isAnalyzing && (
            <button
              type="button"
              disabled={isCancelling}
              onClick={async () => {
                if (isCancelling) return;
                try {
                  setIsCancelling(true);
                  setAnalysisLogs((prev) => [...prev, '🛑 已请求终止分析…'].slice(-50));
                  await cancelAnalysisTask();
                  // 保持轮询，等待后端确认 running=false
                } catch (e: any) {
                  setIsCancelling(false);
                  setAnalysisLogs((prev) => [...prev, `终止分析失败：${e?.message || '未知错误'}`].slice(-50));
                }
              }}
              className={`text-[12px] font-['PingFang SC',sans-serif] font-semibold px-[10px] py-[6px] rounded-[8px] border w-full ${
                isCancelling
                  ? 'text-[#808080] border-[rgba(203,203,203,0.6)] bg-white/60 cursor-not-allowed'
                  : 'text-[#dc2626] border-[rgba(220,38,38,0.35)] bg-white/80 hover:bg-white'
              }`}
            >
              {isCancelling ? '正在终止分析…' : '终止分析'}
            </button>
          )}
          {/* 可滚动日志窗口（展示分析过程，便于回溯） */}
          <div className="bg-white/70 border border-[rgba(203,203,203,0.6)] rounded-[6px] px-[8px] py-[6px] w-full">
            <div
              ref={analysisLogContainerRef}
              onScroll={handleAnalysisLogScroll}
              className="text-[11px] leading-[16px] text-[#4c4c4c] font-mono h-[96px] overflow-y-auto overflow-x-hidden custom-scrollbar-y"
            >
              {analysisLogs.length === 0 ? (
                <p className="w-full">—</p>
              ) : (
                analysisLogs.map((line, idx) => (
                  <p
                    key={`${idx}-${line}`}
                    className="w-full whitespace-pre-wrap break-words"
                    title={line}
                  >
                    {line}
                  </p>
                ))
              )}
            </div>
          </div>
        </div>
      )}
      </div>
    </div>
  );
};

export default FolderSelection;
