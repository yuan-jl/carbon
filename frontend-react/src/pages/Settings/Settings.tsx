/**
 * 设置页面
 * 完全按照Figma设计实现（node-id=120:1469），所有参数保持一致
 */
import { useState, useEffect, useMemo, useCallback } from 'react';
import { useConfigStore } from '@/stores/configStore';
import { getAllConfig, saveConfig, ConfigData } from '@/services/configService';
import { downloadAllAnalysisHistory } from '@/services/analysisService';
import { exportAnalyticsData } from '@/services/analyticsService';

const Settings = () => {
  const { setConfig, checkCommunityAccess } = useConfigStore();
  
  // 设置状态
  const [nickname, setNickname] = useState('yjl');
  const [reminderTime, setReminderTime] = useState('22:00');
  const [historyFileMonths, setHistoryFileMonths] = useState(6);
  const [autoStart, setAutoStart] = useState(false);
  const [dashscopeApiKey, setDashscopeApiKey] = useState('');
  const [experimentGroup, setExperimentGroup] = useState('A');
  const [enableSimilarityAnalysis, setEnableSimilarityAnalysis] = useState(true);
  
  // 原始配置值，用于检测是否有更改
  const [originalConfig, setOriginalConfig] = useState<ConfigData | null>(null);
  
  // 加载状态与错误（打包后后端未就绪时可能加载失败，支持重试）
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [downloadingHistory, setDownloadingHistory] = useState(false);
  const [downloadingAnalytics, setDownloadingAnalytics] = useState(false);

  // 检测是否有更改
  const hasChanges = useMemo(() => {
    if (!originalConfig) return false;
    
    return (
      nickname !== originalConfig.nickname ||
      reminderTime !== originalConfig.reminder_time ||
      historyFileMonths !== originalConfig.history_file_months ||
      autoStart !== originalConfig.auto_start ||
      dashscopeApiKey !== originalConfig.dashscope_key ||
      experimentGroup !== originalConfig.experiment_group ||
      enableSimilarityAnalysis !== (originalConfig.enable_similarity_analysis ?? true)
    );
  }, [nickname, reminderTime, historyFileMonths, autoStart, dashscopeApiKey, experimentGroup, enableSimilarityAnalysis, originalConfig]);

  // 检测是否在 Electron 环境
  const isElectron = typeof window !== 'undefined' && window.electronAPI !== undefined;

  // 加载配置（可被 useEffect 和重试按钮调用）
  const loadConfig = useCallback(async () => {
    setLoadError(null);
    try {
      const config = await getAllConfig();
      setNickname(config.nickname || 'yjl');
      setReminderTime(config.reminder_time || '22:00');
      setHistoryFileMonths(config.history_file_months ?? 6);
      setDashscopeApiKey(config.dashscope_key || '');
      setExperimentGroup(config.experiment_group || 'A');
      setEnableSimilarityAnalysis(config.enable_similarity_analysis ?? true);
      if (isElectron && window.electronAPI?.getAutoLaunch) {
        const autoLaunchEnabled = await window.electronAPI.getAutoLaunch();
        setAutoStart(autoLaunchEnabled);
        (config as ConfigData & { auto_start?: boolean }).auto_start = autoLaunchEnabled;
      } else {
        setAutoStart(config.auto_start || false);
      }
      setOriginalConfig(config);
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : '加载配置失败';
      console.error('加载配置失败:', error);
      setLoadError(msg);
      // 用当前表单默认值作为 originalConfig，使后续修改能被识别并允许保存
      const fallback: ConfigData = {
        nickname: 'yjl',
        reminder_time: '22:00',
        history_file_months: 6,
        auto_start: false,
        dashscope_key: '',
        experiment_group: 'A',
        enable_similarity_analysis: true,
      };
      setOriginalConfig(fallback);
    }
  }, [isElectron]);

  useEffect(() => {
    loadConfig();
  }, [loadConfig]);

  const handleSave = async () => {
    if (!hasChanges || loading) return;
    
    setLoading(true);
    setSaveError(null);
    
    try {
      const configToSave: ConfigData = {
        nickname,
        reminder_time: reminderTime,
        history_file_months: historyFileMonths,
        auto_start: autoStart,
        dashscope_key: dashscopeApiKey,
        experiment_group: experimentGroup,
        enable_similarity_analysis: enableSimilarityAnalysis,
      };
      
      await saveConfig(configToSave);
      
      // 更新配置状态管理中的值，确保权限实时更新
      setConfig(configToSave);
      
      // 手动触发权限检查，确保权限状态立即更新
      checkCommunityAccess();
      
      // 更新原始配置值，使按钮重新变为禁用状态
      setOriginalConfig(configToSave);
    } catch (error) {
      console.error('保存配置失败:', error);
      const msg = error instanceof Error ? error.message : '保存配置失败';
      setSaveError(msg);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="content-stretch flex w-full h-full bg-gradient-to-br from-[#E0F7FA] to-[#E8F5E9]" data-node-id="120:1469">
      {/* 主内容区域 */}
      <div className="content-stretch flex flex-1 items-center justify-center relative shrink-0 overflow-auto">
        <div className="content-stretch bg-white flex flex-col gap-[32px] items-start p-[32px] relative rounded-[16px] shadow-lg shrink-0 w-[600px]" data-node-id="120:1470">
          {/* 标题 */}
          <h1 className="css-ew64yg font-['PingFang SC',sans-serif] font-semibold leading-[normal] not-italic relative shrink-0 text-[32px] text-black text-center w-full" data-node-id="120:1470">
            设置
          </h1>

          {/* 配置加载失败时提示与重试 */}
          {loadError && (
            <div className="flex items-center justify-between gap-3 w-full px-3 py-2 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-sm">
              <span>配置加载失败：{loadError}</span>
              <button
                type="button"
                onClick={() => loadConfig()}
                className="shrink-0 px-3 py-1.5 rounded-md bg-amber-200 hover:bg-amber-300 font-medium"
              >
                重试加载
              </button>
            </div>
          )}
          {saveError && (
            <div className="flex items-center justify-between gap-3 w-full px-3 py-2 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm">
              <span>保存失败：{saveError}</span>
            </div>
          )}

          {/* 设置表单 - 两列布局 */}
          <div className="content-stretch flex gap-[24px] items-start relative shrink-0 w-full">
            {/* 左列 */}
            <div className="content-stretch flex flex-col gap-[24px] items-start relative shrink-0 flex-1">
              {/* 实验编号 */}
              <div className="content-stretch flex flex-col gap-[8px] items-start relative shrink-0 w-full" data-node-id="120:1471">
                <label className="css-ew64yg font-['PingFang SC',sans-serif] font-semibold leading-[normal] not-italic relative shrink-0 text-[14px] text-[color:var(--Labels-Primary,rgba(0,0,0,0.85))]" data-node-id="120:1472">
                  实验编号
                </label>
                <input
                  type="text"
                  value={nickname}
                  onChange={(e) => setNickname(e.target.value)}
                  className="content-stretch bg-white border-[1px] border-[rgba(0,0,0,0.1)] border-solid flex items-center justify-center px-[12px] py-[8px] relative rounded-[8px] shrink-0 w-full text-[14px] font-['PingFang SC',sans-serif] font-normal text-[color:var(--Labels-Primary,rgba(0,0,0,0.85))] focus:outline-none focus:border-[#4299e1]"
                  data-node-id="120:1473"
                />
              </div>

              {/* 提醒时间 */}
              <div className="content-stretch flex flex-col gap-[8px] items-start relative shrink-0 w-full" data-node-id="120:1474">
                <label className="css-ew64yg font-['PingFang SC',sans-serif] font-semibold leading-[normal] not-italic relative shrink-0 text-[14px] text-[color:var(--Labels-Primary,rgba(0,0,0,0.85))]" data-node-id="120:1475">
                  提醒时间
                </label>
                <div className="content-stretch flex items-center gap-[8px] relative shrink-0">
                  <span className="css-ew64yg font-['PingFang SC',sans-serif] font-normal leading-[normal] not-italic relative shrink-0 text-[14px] text-[color:var(--labels-vibrant-use-plus-lighter-darker-secondary,#808080)]" data-node-id="120:1476">
                    每天
                  </span>
                  <input
                    type="time"
                    value={reminderTime}
                    onChange={(e) => setReminderTime(e.target.value)}
                    className="content-stretch bg-white border-[1px] border-[rgba(0,0,0,0.1)] border-solid flex items-center justify-center px-[12px] py-[8px] relative rounded-[8px] shrink-0 text-[14px] font-['PingFang SC',sans-serif] font-normal text-[color:var(--Labels-Primary,rgba(0,0,0,0.85))] focus:outline-none focus:border-[#4299e1]"
                    data-node-id="120:1477"
                  />
                </div>
              </div>

              {/* 历史文件时间定义 */}
              <div className="content-stretch flex flex-col gap-[8px] items-start relative shrink-0 w-full" data-node-id="120:1478">
                <label className="css-ew64yg font-['PingFang SC',sans-serif] font-semibold leading-[normal] not-italic relative shrink-0 text-[14px] text-[color:var(--Labels-Primary,rgba(0,0,0,0.85))]" data-node-id="120:1479">
                  历史文件时间定义
                </label>
                <div className="content-stretch flex items-center gap-[8px] relative shrink-0">
                  <span className="css-ew64yg font-['PingFang SC',sans-serif] font-normal leading-[normal] not-italic relative shrink-0 text-[14px] text-[color:var(--labels-vibrant-use-plus-lighter-darker-secondary,#808080)]">
                    选取的历史文件应该在
                  </span>
                  <input
                    type="number"
                    min="1"
                    value={historyFileMonths}
                    onChange={(e) => setHistoryFileMonths(parseInt(e.target.value) || 6)}
                    className="content-stretch bg-white border-[1px] border-[rgba(0,0,0,0.1)] border-solid flex items-center justify-center px-[12px] py-[8px] relative rounded-[8px] shrink-0 text-[14px] font-['PingFang SC',sans-serif] font-normal text-[color:var(--Labels-Primary,rgba(0,0,0,0.85))] focus:outline-none focus:border-[#4299e1] w-[60px]"
                  />
                  <span className="css-ew64yg font-['PingFang SC',sans-serif] font-normal leading-[normal] not-italic relative shrink-0 text-[14px] text-[color:var(--labels-vibrant-use-plus-lighter-darker-secondary,#808080)]">
                    个月前
                  </span>
                </div>
              </div>

              {/* 保存按钮 */}
              <button
                onClick={handleSave}
                disabled={!hasChanges || loading}
                className={`content-stretch flex items-center justify-center px-[16px] py-[10px] relative rounded-full shrink-0 w-full text-[18px] font-['PingFang SC',sans-serif] font-semibold transition-all ${
                  hasChanges && !loading
                    ? 'bg-[#4F46E5] text-white cursor-pointer hover:bg-[#4338CA]'
                    : 'bg-white border border-[rgba(0,0,0,0.1)] text-[#475569] cursor-not-allowed'
                }`}
                data-node-id="235:1469"
              >
                {loading ? '保存中...' : '保存'}
              </button>
            </div>

            {/* 右列 */}
            <div className="content-stretch flex flex-col gap-[24px] items-start relative shrink-0 flex-1">
              {/* 权限 */}
              <div className="content-stretch flex flex-col gap-[8px] items-start relative shrink-0 w-full" data-node-id="120:1480">
                <label className="css-ew64yg font-['PingFang SC',sans-serif] font-semibold leading-[normal] not-italic relative shrink-0 text-[14px] text-[color:var(--Labels-Primary,rgba(0,0,0,0.85))]" data-node-id="120:1481">
                  权限
                </label>
                <div className="content-stretch flex flex-col gap-[12px] items-start relative shrink-0 w-full">
                  {/* 开机自启动 */}
                  <div className="content-stretch flex items-center gap-[12px] relative shrink-0">
                    <span className="css-ew64yg font-['PingFang SC',sans-serif] font-normal leading-[normal] not-italic relative shrink-0 text-[14px] text-[color:var(--labels-vibrant-use-plus-lighter-darker-secondary,#808080)]" data-node-id="120:1482">
                      开机自启动
                    </span>
                    <button
                      onClick={async () => {
                        const newValue = !autoStart;
                        // 在 Electron 环境中调用系统 API 设置自启动
                        if (isElectron && window.electronAPI?.setAutoLaunch) {
                          try {
                            const result = await window.electronAPI.setAutoLaunch(newValue);
                            setAutoStart(result);
                          } catch (error) {
                            console.error('设置自启动失败:', error);
                            // 如果失败，恢复原状态
                          }
                        } else {
                          // 非 Electron 环境只更新状态
                          setAutoStart(newValue);
                        }
                      }}
                      className={`content-stretch relative flex items-center justify-center relative shrink-0 w-[44px] h-[24px] rounded-full transition-colors ${
                        autoStart ? 'bg-[#4299e1]' : 'bg-[#CBD5E1]'
                      }`}
                      data-node-id="120:1483"
                    >
                      <div
                        className={`absolute top-[2px] left-[2px] w-[20px] h-[20px] bg-white rounded-full transition-transform ${
                          autoStart ? 'translate-x-[20px]' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>
                  
                  {/* 相似度分析 */}
                  <div className="content-stretch flex items-center gap-[12px] relative shrink-0">
                    <span className="css-ew64yg font-['PingFang SC',sans-serif] font-normal leading-[normal] not-italic relative shrink-0 text-[14px] text-[color:var(--labels-vibrant-use-plus-lighter-darker-secondary,#808080)]">
                      相似度分析
                    </span>
                    <button
                      onClick={() => setEnableSimilarityAnalysis(!enableSimilarityAnalysis)}
                      className={`content-stretch relative flex items-center justify-center relative shrink-0 w-[44px] h-[24px] rounded-full transition-colors ${
                        enableSimilarityAnalysis ? 'bg-[#4299e1]' : 'bg-[#CBD5E1]'
                      }`}
                    >
                      <div
                        className={`absolute top-[2px] left-[2px] w-[20px] h-[20px] bg-white rounded-full transition-transform ${
                          enableSimilarityAnalysis ? 'translate-x-[20px]' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>
                </div>
              </div>

              {/* API */}
              <div className="content-stretch flex flex-col gap-[16px] items-start relative shrink-0 w-full" data-node-id="120:1484">
                <label className="css-ew64yg font-['PingFang SC',sans-serif] font-semibold leading-[normal] not-italic relative shrink-0 text-[14px] text-[color:var(--Labels-Primary,rgba(0,0,0,0.85))]" data-node-id="120:1485">
                  API
                </label>
                
                {/* DASHSCOPE_API_KEY */}
                <div className="content-stretch flex flex-col gap-[8px] items-start relative shrink-0 w-full" data-node-id="120:1489">
                  <label className="css-ew64yg font-['PingFang SC',sans-serif] font-normal leading-[normal] not-italic relative shrink-0 text-[12px] text-[color:var(--labels-vibrant-use-plus-lighter-darker-secondary,#808080)]" data-node-id="120:1490">
                    DASHSCOPE_API_KEY
                  </label>
                  <input
                    type="password"
                    value={dashscopeApiKey}
                    onChange={(e) => setDashscopeApiKey(e.target.value)}
                    className="content-stretch bg-white border-[1px] border-[rgba(0,0,0,0.1)] border-solid flex items-center justify-center px-[12px] py-[8px] relative rounded-[8px] shrink-0 w-full text-[14px] font-['PingFang SC',sans-serif] font-normal text-[color:var(--Labels-Primary,rgba(0,0,0,0.85))] focus:outline-none focus:border-[#4299e1] font-mono"
                    data-node-id="120:1491"
                  />
                </div>
              </div>

              {/* 实验组 */}
              <div className="content-stretch flex flex-col gap-[8px] items-start relative shrink-0 w-full" data-node-id="120:1492">
                <label className="css-ew64yg font-['PingFang SC',sans-serif] font-semibold leading-[normal] not-italic relative shrink-0 text-[14px] text-[color:var(--Labels-Primary,rgba(0,0,0,0.85))]" data-node-id="120:1493">
                  实验组
                </label>
                <select
                  value={experimentGroup}
                  onChange={(e) => setExperimentGroup(e.target.value)}
                  className="custom-select content-stretch bg-white border-[1px] border-[rgba(0,0,0,0.1)] border-solid flex items-center justify-center px-[12px] py-[8px] relative rounded-[8px] shrink-0 w-full text-[14px] font-['PingFang SC',sans-serif] font-normal text-[color:var(--Labels-Primary,rgba(0,0,0,0.85))] focus:outline-none focus:border-[#4299e1]"
                  data-node-id="120:1494"
                >
                  <option value="A">A</option>
                  <option value="B">B</option>
                  <option value="C">C</option>
                </select>
              </div>

              {/* 下载分析历史文件 */}
              <div className="content-stretch flex flex-col gap-[8px] items-start relative shrink-0 w-full">
                <label className="css-ew64yg font-['PingFang SC',sans-serif] font-semibold leading-[normal] not-italic relative shrink-0 text-[14px] text-[color:var(--Labels-Primary,rgba(0,0,0,0.85))]">
                  分析历史
                </label>
                <button
                  type="button"
                  onClick={async () => {
                    if (downloadingHistory) return;
                    setDownloadingHistory(true);
                    try {
                      const result = await downloadAllAnalysisHistory();
                      if (!result.success) {
                        alert(result.error || '下载失败');
                      } else {
                        alert('已开始下载：请到系统“下载”目录查看（或浏览器/系统的默认下载位置）。');
                      }
                    } catch (e) {
                      console.error('下载分析历史失败:', e);
                      alert('下载失败');
                    } finally {
                      setDownloadingHistory(false);
                    }
                  }}
                  disabled={downloadingHistory}
                  className="content-stretch flex items-center justify-center px-[16px] py-[10px] relative rounded-full shrink-0 w-full text-[14px] font-['PingFang SC',sans-serif] font-normal bg-white border border-[rgba(0,0,0,0.1)] text-[#475569] hover:bg-gray-50 hover:border-[#4299e1] hover:text-[#4299e1] disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                >
                  {downloadingHistory ? '打包中...' : '下载分析历史文件'}
                </button>
              </div>

              {/* 下载埋点数据 */}
              <div className="content-stretch flex flex-col gap-[8px] items-start relative shrink-0 w-full">
                <label className="css-ew64yg font-['PingFang SC',sans-serif] font-semibold leading-[normal] not-italic relative shrink-0 text-[14px] text-[color:var(--Labels-Primary,rgba(0,0,0,0.85))]">
                  埋点数据
                </label>
                <button
                  type="button"
                  onClick={async () => {
                    if (downloadingAnalytics) return;
                    setDownloadingAnalytics(true);
                    try {
                      const result = await exportAnalyticsData();
                      if (!result.success) {
                        alert(result.error || '下载失败');
                      }
                    } catch (e) {
                      console.error('下载埋点数据失败:', e);
                      alert('下载失败');
                    } finally {
                      setDownloadingAnalytics(false);
                    }
                  }}
                  disabled={downloadingAnalytics}
                  className="content-stretch flex items-center justify-center px-[16px] py-[10px] relative rounded-full shrink-0 w-full text-[14px] font-['PingFang SC',sans-serif] font-normal bg-white border border-[rgba(0,0,0,0.1)] text-[#475569] hover:bg-gray-50 hover:border-[#4299e1] hover:text-[#4299e1] disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                >
                  {downloadingAnalytics ? '打包中...' : '下载埋点数据'}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default Settings;
