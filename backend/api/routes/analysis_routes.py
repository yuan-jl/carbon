"""
文件分析 API 路由
整合 5 个 AI 分析模块：重复文件、过程文件、历史文件、相似文件
"""
from flask import Blueprint, request, jsonify, send_file
from core.config.config_loader import load_config, get_user_data_path
import threading
import time
import os
import sys
from pathlib import Path
from datetime import datetime
from typing import Dict, Any, List, Optional

# 添加 backend 目录到 path，确保能导入分析模块
BACKEND_DIR = Path(__file__).resolve().parent.parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

# 导入卡片队列管理器
from api.routes.card_queue import card_queue_manager

analysis_bp = Blueprint('analysis', __name__, url_prefix='/api/analysis')

# ========== 全局状态管理 ==========
class AnalysisCancelled(Exception):
    """用于中断后台分析线程的取消异常（协作式取消）。"""
    pass


class AnalysisState:
    """分析任务状态管理"""
    def __init__(self):
        self.lock = threading.Lock()
        self.running = False
        # 本次分析运行 ID（每次 start_analysis 生成一次），用于区分多次扫描的 batch_id
        self.run_id: Optional[str] = None
        self.progress = 0
        self.stage = ""  # 当前阶段
        self.stage_progress = 0  # 当前阶段进度
        self.message = ""
        self.results: Optional[Dict[str, Any]] = None
        self.error: Optional[str] = None
        self.started_at: Optional[datetime] = None
        self.finished_at: Optional[datetime] = None
        self.total_files = 0
        self.logs: List[str] = []
        self.export_zip_path: Optional[str] = None  # 分析完成后导出的数据包 zip 路径
        # 取消控制：前端请求取消时置位；后台线程在检查点感知并退出
        self.cancel_event = threading.Event()
        self.cancel_requested = False
    
    def reset(self):
        """重置状态"""
        self.running = False
        self.run_id = None
        self.progress = 0
        self.stage = ""
        self.stage_progress = 0
        self.message = ""
        self.results = None
        self.error = None
        self.started_at = None
        self.finished_at = None
        self.total_files = 0
        self.logs = []
        self.export_zip_path = None
        self.cancel_event.clear()
        self.cancel_requested = False

    def request_cancel(self):
        """请求取消当前分析任务（协作式取消）。"""
        self.cancel_requested = True
        self.cancel_event.set()
        self.log("🛑 已收到终止分析请求，正在尝试停止…")
    
    def log(self, msg: str):
        """添加日志，并立即输出到控制台（flush 避免后台线程缓冲不显示）"""
        timestamp = datetime.now().strftime("%H:%M:%S")
        log_entry = f"[{timestamp}] {msg}"
        self.logs.append(log_entry)
        # Windows 控制台常为 gbk，emoji/生僻字会报错，用安全输出
        try:
            print(log_entry, flush=True)
        except UnicodeEncodeError:
            enc = getattr(sys.stdout, "encoding", None) or "utf-8"
            try:
                safe = log_entry.encode(enc, errors="replace").decode(enc, errors="replace")
            except Exception:
                safe = log_entry.encode("utf-8", errors="replace").decode("utf-8", errors="replace")
            print(safe, flush=True)
    
    def to_dict(self) -> Dict[str, Any]:
        """转换为字典"""
        return {
            "running": self.running,
            "run_id": self.run_id,
            "progress": self.progress,
            "stage": self.stage,
            "stage_progress": self.stage_progress,
            "message": self.message,
            "error": self.error,
            "started_at": self.started_at.isoformat() if self.started_at else None,
            "finished_at": self.finished_at.isoformat() if self.finished_at else None,
            "total_files": self.total_files,
            "logs": self.logs[-50:],  # 只返回最近50条日志
            "export_zip_path": self.export_zip_path,  # 分析完成后的数据包 zip 路径
        }

# 全局状态实例
state = AnalysisState()


def count_files(directory: str) -> int:
    """递归统计目录下的文件数量"""
    count = 0
    try:
        for root, dirs, files in os.walk(directory):
            # 跳过常见的忽略目录
            dirs[:] = [d for d in dirs if d not in {'logs', '__pycache__', '.git', '.svn', 'node_modules'}]
            count += len(files)
    except Exception:
        pass
    return count


def run_analysis_task(target_paths: List[str], options: Dict[str, Any]):
    """
    执行分析任务（在后台线程中运行）
    
    Args:
        target_paths: 目标目录路径列表（支持多文件夹）
        options: 分析选项
            - run_duplicate: 是否运行重复文件检测
            - run_process: 是否运行过程文件检测
            - run_history: 是否运行历史文件检测
            - run_similar: 是否运行相似文件检测
            - history_months: 历史文件阈值（月）
    """
    global state
    
    try:
        # 确保取消标志处于初始状态（按理说 start_analysis 会 reset）
        state.cancel_event.clear()
        state.cancel_requested = False

        state.started_at = datetime.now()
        state.running = True
        state.progress = 0
        
        # 清空卡片队列（但保留忽略文件列表）
        card_queue_manager.clear_queue()
        state.log("🔄 已清空卡片队列，保留忽略文件列表")
        
        # 获取忽略文件列表
        ignored_files = card_queue_manager.get_ignored_files()
        ignored_paths_set = set(ignored_files)
        state.log(f"📋 排除 {len(ignored_paths_set)} 个被忽略的文件（72小时内）")
        
        # 解析选项
        run_duplicate = options.get('run_duplicate', True)
        run_process = options.get('run_process', True)
        run_history = options.get('run_history', True)
        run_similar = options.get('run_similar', True)
        run_trash = options.get('run_trash', True)
        history_months = options.get('history_months', 6)
        
        # 确保 target_paths 是列表
        if isinstance(target_paths, str):
            target_paths = [target_paths]
        
        state.log(f"🚀 开始分析 {len(target_paths)} 个目录")
        for path in target_paths:
            state.log(f"  - {path}")
        
        # 统计所有文件夹的文件数
        total_files = 0
        for path in target_paths:
            total_files += count_files(path)
        state.total_files = total_files
        state.log(f"📁 共发现 {total_files} 个文件")
        
        # 导入分析模块（重复/相似使用 analyze_files 的跨目录逻辑，过程/历史/垃圾桶用 core.analysis）
        from core.analysis import find_process_files, find_history_files, HistoryRule, scan_trash_files
        from analyze_files import run_duplicate_across_dirs, run_similar_across_dirs
        
        # 用于链路排除的已处理路径集合（包括忽略文件）
        excluded_paths = set(ignored_paths_set)
        
        # 结果收集
        results = {
            "target_dirs": target_paths,
            "total_files": state.total_files,
            "duplicate": [],
            "process": [],
            "history": [],
            "similar": [],
            "trash": [],
            "stats": {
                "duplicate_count": 0,
                "duplicate_size_mb": 0,
                "process_count": 0,
                "process_size_mb": 0,
                "history_count": 0,
                "history_size_mb": 0,
                "similar_count": 0,
                "trash_count": 0,
                "trash_size_mb": 0,
            }
        }
        
        # 阶段权重（用于计算总进度）
        stages = []
        if run_duplicate:
            stages.append(("duplicate", 18))
        if run_process:
            stages.append(("process", 18))
        if run_history:
            stages.append(("history", 18))
        if run_similar:
            stages.append(("similar", 36))
        if run_trash:
            stages.append(("trash", 10))
        
        if not stages:
            stages = [("none", 100)]
        
        total_weight = sum(w for _, w in stages)
        progress_base = 0
        
        def check_cancel(where: str = ""):
            """检查是否取消；若取消则抛出异常中止线程。"""
            if state.cancel_event.is_set():
                raise AnalysisCancelled(where or "cancelled")

        def update_progress(stage_name: str, stage_pct: int):
            """更新进度"""
            check_cancel(f"update_progress:{stage_name}:{stage_pct}")
            stage_weight = next((w for s, w in stages if s == stage_name), 0)
            state.stage = stage_name
            state.stage_progress = stage_pct
            state.progress = int(progress_base + (stage_weight * stage_pct / 100))
        
        def log_callback(msg: str):
            """日志回调"""
            check_cancel("log_callback")
            state.log(msg)
        
        # 将所有文件夹合并在一起分析（不分开逐个分析）
        state.log(f"📂 合并分析 {len(target_paths)} 个文件夹")
        state.log(f"📋 分析选项: 重复={run_duplicate}, 过程={run_process}, 历史={run_history}, 相似={run_similar}")
        state.log(f"📋 历史文件阈值: {history_months} 个月")
        
        # ========== 1. 重复文件检测（跨目录，与 update/analyze_files.py 一致） ==========
        if run_duplicate:
            check_cancel("before_duplicate")
            state.message = "正在检测重复文件..."
            update_progress("duplicate", 0)
            state.log("🔍 [1/4] 开始重复文件检测（跨目录 hash，不漏跨文件夹重复）")
            
            try:
                target_dirs_paths = [Path(p) for p in target_paths]
                all_duplicate_results = run_duplicate_across_dirs(
                    target_dirs_paths,
                    excluded_paths=excluded_paths,
                    ignore_dirs={"logs", "__pycache__", ".git", ".svn", "node_modules"},
                    log_callback=log_callback,
                ) or []
                check_cancel("after_duplicate")
                results["duplicate"] = all_duplicate_results
                for group in all_duplicate_results:
                    for f in group.get("files", []) or []:
                        path = f.get("path")
                        if path:
                            excluded_paths.add(_norm_path(path))
                state.log(f"✅ 重复文件检测完成: {len(all_duplicate_results)} 组")
            except Exception as e:
                state.log(f"⚠️ 重复文件检测出错: {e}")
            
            update_progress("duplicate", 100)
            progress_base += 20
        
        # ========== 2. 过程文件检测 ==========
        if run_process:
            check_cancel("before_process")
            state.message = "正在检测过程文件..."
            update_progress("process", 0)
            state.log("🔍 [2/4] 开始过程文件检测（所有文件夹合并分析）")
            
            try:
                # 对每个文件夹分别调用，但结果合并在一起
                all_process_results = []
                for target_path in target_paths:
                    check_cancel(f"process:{target_path}")
                    proc_results = find_process_files(
                        target_path,
                        log_callback=log_callback,
                        recursive=True,
                        debug=False,
                        excluded_paths=excluded_paths
                    ) or []
                    all_process_results.extend(proc_results)
                    
                    # 统计并收集已处理路径
                    for group in proc_results:
                        files = group.get("files", [])
                        for f in files:
                            path = f.get("path")
                            if path:
                                excluded_paths.add(_norm_path(path))
                
                results["process"] = all_process_results
                state.log(f"✅ 过程文件检测完成: {len(all_process_results)} 组")
                
            except Exception as e:
                state.log(f"⚠️ 过程文件检测出错: {e}")
            
            update_progress("process", 100)
            progress_base += 20
        
        # ========== 3. 历史文件检测 ==========
        if run_history:
            check_cancel("before_history")
            state.message = "正在检测历史文件..."
            update_progress("history", 0)
            state.log("🔍 [3/4] 开始历史文件检测（所有文件夹合并分析）")
            
            try:
                # 创建规则对象
                rule = HistoryRule(
                    inactive_months=history_months,
                    age_months=history_months,
                    max_depth=10**9  # 不限制深度
                )
                
                # 对每个文件夹分别调用，但结果合并在一起
                all_history_results = []
                for target_path in target_paths:
                    check_cancel(f"history:{target_path}")
                    hist_results = find_history_files(
                        target_path,
                        log_callback=log_callback,
                        rule=rule,
                        excluded_paths=excluded_paths
                    ) or []
                    all_history_results.extend(hist_results)
                    
                    # 统计并收集已处理路径
                    for group in hist_results:
                        files = group.get("files", [])
                        for f in files:
                            path = f.get("path")
                            if path:
                                excluded_paths.add(_norm_path(path))
                
                results["history"] = all_history_results
                state.log(f"✅ 历史文件检测完成: {len(all_history_results)} 组")
                
            except Exception as e:
                state.log(f"⚠️ 历史文件检测出错: {e}")
            
            update_progress("history", 100)
            progress_base += 20
        
        # ========== 4. 相似文件检测（跨目录，与 update/analyze_files.py 一致） ==========
        if run_similar:
            check_cancel("before_similar")
            state.message = "正在检测相似文件（AI分析）..."
            update_progress("similar", 0)
            state.log("🔍 [4/4] 开始相似文件检测（跨目录语义/视觉，不漏跨文件夹相似，此步骤需要调用AI，可能耗时较长）")
            
            try:
                target_dirs_paths = [Path(p) for p in target_paths]
                all_similar_results = run_similar_across_dirs(
                    target_dirs_paths,
                    excluded_paths=excluded_paths,
                    log_callback=log_callback,
                    recursive=True,
                ) or []
                check_cancel("after_similar")
                results["similar"] = all_similar_results
                state.log(f"✅ 相似文件检测完成: {len(all_similar_results)} 组结果")
            except Exception as e:
                state.log(f"⚠️ 相似文件检测出错（可能缺少 API Key 或依赖）: {e}")
                import traceback
                state.log(traceback.format_exc())
            
            update_progress("similar", 100)
        
        # ========== 5. 垃圾桶扫描（macOS/Linux） ==========
        if run_trash:
            check_cancel("before_trash")
            state.message = "正在扫描垃圾桶..."
            update_progress("trash", 0)
            state.log("🔍 [5/5] 开始垃圾桶扫描（macOS/Linux）")
            try:
                trash_results = scan_trash_files(log_callback=log_callback) or []
                check_cancel("after_trash")
                results["trash"] = trash_results
                state.log(f"✅ 垃圾桶扫描完成: {len(trash_results)} 组")
            except Exception as e:
                state.log(f"⚠️ 垃圾桶扫描出错: {e}")
            update_progress("trash", 100)
            progress_base += 10
        
        # 统计结果
        dup_count = sum(len(g.get("files", [])) for g in results["duplicate"])
        dup_size = sum(f.get("size", 0) for g in results["duplicate"] for f in g.get("files", []))
        proc_count = sum(len(g.get("files", [])) for g in results["process"])
        proc_size = sum(f.get("size", 0) for g in results["process"] for f in g.get("files", []))
        hist_count = sum(len(g.get("files", [])) for g in results["history"])
        hist_size = sum(f.get("size", 0) for g in results["history"] for f in g.get("files", []))
        sim_count = sum(
            2 if ("file1" in item and "file2" in item) else len(item.get("files", []))
            for item in results["similar"]
        )
        trash_count = sum(len(g.get("files", [])) for g in results["trash"])
        trash_size = sum(
            f.get("size", 0) or f.get("size_bytes", 0)
            for g in results["trash"] for f in g.get("files", [])
        )
        
        results["stats"]["duplicate_count"] = dup_count
        results["stats"]["duplicate_size_mb"] = round(dup_size / (1024 * 1024), 2)
        results["stats"]["process_count"] = proc_count
        results["stats"]["process_size_mb"] = round(proc_size / (1024 * 1024), 2)
        results["stats"]["history_count"] = hist_count
        results["stats"]["history_size_mb"] = round(hist_size / (1024 * 1024), 2)
        results["stats"]["similar_count"] = sim_count
        results["stats"]["trash_count"] = trash_count
        results["stats"]["trash_size_mb"] = round(trash_size / (1024 * 1024), 2)
        
        state.log(f"📊 分析结果: 重复{len(results['duplicate'])}组, 过程{len(results['process'])}组, 历史{len(results['history'])}组, 相似{len(results['similar'])}组, 垃圾桶{len(results['trash'])}组")
        
        # ========== 6. 生成优先级排序 ==========
        state.message = "正在生成优先级排序..."
        update_progress("priority", 90)
        state.log("🔍 [6/6] 开始生成优先级排序")
        
        try:
            check_cancel("before_priority")
            from file_priority_sort import build_priority_ranking
            
            target_dirs = [Path(p) for p in target_paths] if target_paths else None
            priority_list = build_priority_ranking(
                duplicate_results=results["duplicate"],
                process_results=results["process"],
                history_results=results["history"],
                similar_results=results["similar"],
                target_dirs=target_dirs,
            )

            # 为每组生成详细 delete_reason（与 update/analyze_files.py 一致）
            from analyze_files import _build_group_delete_reason_from_priority_group
            for group in priority_list or []:
                if isinstance(group, dict):
                    group["delete_reason"] = _build_group_delete_reason_from_priority_group(group)
            
            state.log(f"✅ 优先级排序完成: {len(priority_list)} 组卡片")
            
            # 将优先级排序结果转换为卡片格式并推送到队列
            cards = []
            for group in priority_list:
                card = {
                    "group_id": str(group.get("group_id", "")),
                    "type": group.get("type", ""),
                    "carbon": group.get("carbon", "A"),
                    "status": "pending",
                    "ignored_at": None,
                    "group_data": group  # 保存完整的组数据
                }
                cards.append(card)
            
            card_queue_manager.add_cards(cards)
            state.log(f"📦 已推送 {len(cards)} 张卡片到队列")
            
        except Exception as e:
            state.log(f"⚠️ 优先级排序出错: {e}")
            import traceback
            state.log(traceback.format_exc())
        
        # ========== 7. 导出数据包（表1 xlsx、表2 json、priority.json）并打包为 zip ==========
        priority_list_for_export = []
        try:
            priority_list_for_export = priority_list
        except NameError:
            pass
        try:
            check_cancel("before_export")
            from analyze_files import export_redundant_data_package, run_duplicate_across_dirs, run_similar_across_dirs
            export_dir = get_user_data_path() / "data" / "exports"
            cfg = load_config()
            export_user_id = (cfg.get("NICKNAME") or "").strip() or "匿名"
            zip_path = export_redundant_data_package(
                results=results,
                target_paths=target_paths,
                priority_list=priority_list_for_export,
                total_files=state.total_files,
                user_id=export_user_id,
                output_dir=export_dir,
                log_callback=log_callback,
            )
            check_cancel("after_export")
            if zip_path and zip_path.exists():
                state.export_zip_path = str(zip_path)
                state.log(f"📦 数据包已生成: {zip_path.name}")
            else:
                state.log("⚠️ 数据包生成跳过或失败")
        except Exception as e:
            state.log(f"⚠️ 数据包导出失败: {e}")
        
        # 完成
        state.progress = 100
        state.message = "分析完成"
        state.results = results
        state.finished_at = datetime.now()
        
        duration = (state.finished_at - state.started_at).total_seconds()
        state.log(f"🎉 分析完成！总耗时: {duration:.1f} 秒")
    
    except AnalysisCancelled:
        state.message = "分析已终止"
        state.finished_at = datetime.now()
        # 不把“终止”当成错误
        state.error = None
        state.log("🛑 分析已终止")
    except Exception as e:
        state.error = str(e)
        state.log(f"❌ 分析失败: {e}")
        import traceback
        state.log(traceback.format_exc())
    finally:
        state.running = False


def _norm_path(p: str) -> str:
    """标准化路径用于比较"""
    try:
        ap = os.path.abspath(p)
    except Exception:
        ap = str(p)
    ap = os.path.normpath(ap)
    try:
        ap = os.path.normcase(ap)
    except Exception:
        pass
    return ap


# ========== API 路由 ==========

@analysis_bp.route('/start', methods=['POST'])
def start_analysis():
    """
    启动文件分析（支持多文件夹）
    
    请求体:
    {
        "paths": ["/path/to/directory1", "/path/to/directory2"],  # 支持多个路径
        "path": "/path/to/directory",  # 单个路径（向后兼容）
        "options": {
            "run_duplicate": true,
            "run_process": true,
            "run_history": true,
            "run_similar": true,
            "run_trash": true,
            "history_months": 6
        }
    }
    
    返回:
    {
        "status": "started",
        "message": "分析已启动",
        "estimated_seconds": 120,
        "total_files": 1000
    }
    """
    global state
    
    try:
        data = request.json or {}
        # 支持 paths（数组）或 path（单个，向后兼容）
        target_paths = data.get('paths', [])
        if not target_paths:
            single_path = data.get('path')
            if single_path:
                target_paths = [single_path]
        
        options = data.get('options', {})
        
        if not target_paths:
            return jsonify({"error": "paths 或 path 参数是必需的"}), 400
        
        # 验证所有路径
        valid_paths = []
        for path in target_paths:
            path_obj = Path(path)
            if path_obj.exists() and path_obj.is_dir():
                valid_paths.append(str(path_obj.resolve()))
            else:
                return jsonify({"error": f"无效的目录: {path}"}), 400
        
        if not valid_paths:
            return jsonify({"error": "没有有效的目录"}), 400
        
        # 检查是否已有任务在运行
        if state.running:
            return jsonify({
                "error": "已有分析任务正在运行，请等待完成后再开始新的分析",
                "current_progress": state.progress,
                "current_stage": state.stage
            }), 409
        
        # 重置状态
        state.reset()
        # 为本次分析生成 run_id（用于埋点 batch_id 跨多次扫描区分）
        try:
            state.run_id = datetime.now().strftime("%Y%m%d_%H%M%S")
        except Exception:
            state.run_id = None
        
        # 预估时间
        total_files = sum(count_files(path) for path in valid_paths)
        cfg = load_config()
        
        # 根据选项计算预估时间
        estimated_seconds = int(cfg.get('ESTIMATE_BASE_SECONDS', 15))
        if options.get('run_duplicate', True):
            estimated_seconds += int(total_files * float(cfg.get('ESTIMATE_PER_FILE_DUPLICATE', 0.15)))
        if options.get('run_process', True):
            estimated_seconds += int(total_files * 0.1)
        if options.get('run_history', True):
            estimated_seconds += int(total_files * 0.05)
        if options.get('run_similar', True):
            estimated_seconds += int(total_files * float(cfg.get('ESTIMATE_PER_FILE_SIMILAR', 6.0)))
        
        # 启动分析线程
        thread = threading.Thread(
            target=run_analysis_task,
            args=(valid_paths, options),
            daemon=True
        )
        thread.start()
        
        return jsonify({
            "status": "started",
            "message": "分析已启动",
            "run_id": state.run_id,
            "estimated_seconds": estimated_seconds,
            "total_files": total_files,
            "paths": valid_paths
        })
        
    except Exception as e:
        return jsonify({"error": str(e)}), 500


@analysis_bp.route('/progress', methods=['GET'])
def get_progress():
    """
    获取分析进度
    
    返回:
    {
        "running": true,
        "progress": 45,
        "stage": "duplicate",
        "stage_progress": 80,
        "message": "正在检测重复文件...",
        "logs": ["[10:30:01] 开始分析...", ...],
        "export_zip_path": "/path/to/xxx.zip"  // 分析完成后的数据包路径
    }
    """
    return jsonify(state.to_dict())


@analysis_bp.route('/cancel', methods=['POST'])
def cancel_analysis():
    """
    请求终止当前分析任务（协作式取消）。

    - 若当前有任务在运行：置位 cancel_event，后台线程会在检查点尽快退出
    - 若没有任务：返回 no-op
    """
    global state
    try:
        if not state.running:
            return jsonify({
                "status": "noop",
                "message": "当前没有正在运行的分析任务",
            })

        # 避免重复写入日志
        if not state.cancel_requested:
            state.request_cancel()
        else:
            state.log("🛑 终止请求已在处理中…")

        return jsonify({
            "status": "cancelling",
            "message": "已请求终止分析，正在停止后台任务",
            "current_stage": state.stage,
            "current_progress": state.progress,
        })
    except Exception as e:
        return jsonify({"error": str(e)}), 500


@analysis_bp.route('/export/download-all', methods=['GET'])
def download_all_export_zips():
    """
    下载所有分析历史数据包，将 data/exports 目录下所有 zip 打包成一个 zip 供下载。
    """
    import zipfile
    import io

    exports_dir = get_user_data_path() / "data" / "exports"
    exports_dir.mkdir(parents=True, exist_ok=True)

    zip_files = sorted(exports_dir.glob("*.zip"))
    if not zip_files:
        return jsonify({"error": "暂无分析历史文件"}), 404

    ts = datetime.now().strftime("%Y%m%d_%H%M%S")
    bundle_name = f"analysis_history_{ts}.zip"

    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as zf:
        for zp in zip_files:
            if zp.is_file():
                zf.write(zp, zp.name)

    buffer.seek(0)
    return send_file(
        buffer,
        as_attachment=True,
        download_name=bundle_name,
        mimetype="application/zip",
    )


@analysis_bp.route('/export/download', methods=['GET'])
def download_export_zip():
    """
    下载分析完成后的数据包 zip 文件。
    仅在分析完成后且 export_zip_path 存在时可用。
    """
    zip_path_str = state.export_zip_path
    if not zip_path_str:
        return jsonify({"error": "暂无可用数据包，请先完成分析"}), 404
    zip_path = Path(zip_path_str)
    if not zip_path.exists() or not zip_path.is_file():
        return jsonify({"error": "数据包文件不存在或已失效"}), 404
    # 安全校验：确保路径在 data/exports 目录下（与打包后用户数据目录一致）
    exports_dir = get_user_data_path() / "data" / "exports"
    try:
        zip_path = zip_path.resolve()
        exports_dir = exports_dir.resolve()
        try:
            zip_path.relative_to(exports_dir)
        except ValueError:
            return jsonify({"error": "非法路径"}), 403
    except Exception:
        return jsonify({"error": "路径校验失败"}), 403
    return send_file(
        zip_path,
        as_attachment=True,
        download_name=zip_path.name,
        mimetype="application/zip",
    )


@analysis_bp.route('/results', methods=['GET'])
def get_results():
    """
    获取分析结果
    
    返回:
    {
        "status": "completed",
        "results": {
            "target_dir": "/path/to/dir",
            "total_files": 1000,
            "duplicate": [...],
            "process": [...],
            "history": [...],
            "similar": [...],
            "stats": {
                "duplicate_count": 50,
                "duplicate_size_mb": 120.5,
                ...
            }
        }
    }
    """
    if state.running:
        return jsonify({
            "status": "running",
            "progress": state.progress,
            "message": "分析仍在进行中"
        })
    
    if state.error:
        return jsonify({
            "status": "error",
            "error": state.error,
            "logs": state.logs
        })
    
    if state.results is None:
        return jsonify({
            "status": "no_results",
            "message": "没有可用的分析结果，请先启动分析"
        })
    
    return jsonify({
        "status": "completed",
        "results": state.results,
        "started_at": state.started_at.isoformat() if state.started_at else None,
        "finished_at": state.finished_at.isoformat() if state.finished_at else None,
    })


@analysis_bp.route('/stop', methods=['POST'])
def stop_analysis():
    """
    停止当前分析（注意：由于分析模块内部没有中断机制，此接口主要用于标记状态）
    """
    global state
    
    if not state.running:
        return jsonify({
            "status": "not_running",
            "message": "当前没有正在运行的分析任务"
        })
    
    state.running = False
    state.message = "分析已被用户停止"
    state.log("⚠️ 分析被用户停止")
    
    return jsonify({
        "status": "stopped",
        "message": "已发送停止信号（正在处理的步骤将完成后停止）"
    })


@analysis_bp.route('/estimate', methods=['POST'])
def estimate_time():
    """
    预估分析时间（不启动分析）
    
    请求体:
    {
        "paths": ["/path/to/directory1", "/path/to/directory2"],
        "path": "/path/to/directory",  # 向后兼容
        "options": {...}
    }
    
    返回:
    {
        "total_files": 1000,
        "estimated_seconds": 120,
        "estimated_minutes": 2
    }
    """
    try:
        data = request.json or {}
        target_paths = data.get('paths', [])
        if not target_paths:
            single_path = data.get('path')
            if single_path:
                target_paths = [single_path]
        
        options = data.get('options', {})
        
        if not target_paths:
            return jsonify({"error": "paths 或 path 参数是必需的"}), 400
        
        # 验证路径并计算总文件数
        total_files = 0
        for path in target_paths:
            path_obj = Path(path)
            if not path_obj.exists() or not path_obj.is_dir():
                return jsonify({"error": f"无效的目录: {path}"}), 400
            total_files += count_files(path)
        
        cfg = load_config()
        
        # 计算预估时间
        estimated_seconds = int(cfg.get('ESTIMATE_BASE_SECONDS', 15))
        if options.get('run_duplicate', True):
            estimated_seconds += int(total_files * float(cfg.get('ESTIMATE_PER_FILE_DUPLICATE', 0.15)))
        if options.get('run_process', True):
            estimated_seconds += int(total_files * 0.1)
        if options.get('run_history', True):
            estimated_seconds += int(total_files * 0.05)
        if options.get('run_similar', True):
            estimated_seconds += int(total_files * float(cfg.get('ESTIMATE_PER_FILE_SIMILAR', 6.0)))
        
        return jsonify({
            "total_files": total_files,
            "estimated_seconds": estimated_seconds,
            "estimated_minutes": round(estimated_seconds / 60, 1)
        })
        
    except Exception as e:
        return jsonify({"error": str(e)}), 500


# ========== 卡片队列相关 API ==========

@analysis_bp.route('/cards', methods=['GET'])
def get_cards():
    """
    获取当前批次的卡片（最多5张，按队列下标固定窗口）。
    查询参数 next=1：若当前批 5 张已全部处理完，则推进到下一批再返回新一批 5 张（用于「下一批」按钮）。
    返回:
    {
        "cards": [...],
        "batch_info": {
            "current_batch_start": 0,
            "has_more": true,
            "total_pending": n,
            "total_cards": n,
            "total_batches": n
        }
    }
    """
    try:
        want_next = request.args.get("next") == "1"
        # #region agent log
        try:
            import json as _json
            log_path = r"d:\cybersec\codes\Projects\digital-carbon-ai-agent\.cursor\debug.log"
            payload = {"sessionId": "debug-session", "hypothesisId": "H3", "location": "analysis_routes.GET_cards", "message": "request", "data": {"want_next": want_next}, "timestamp": int(__import__("time").time() * 1000)}
            with open(log_path, "a", encoding="utf-8") as _f:
                _f.write(_json.dumps(payload, ensure_ascii=False) + "\n")
        except Exception:
            pass
        # #endregion agent log
        if want_next:
            # 仅在当前批全部处理完时推进到下一批
            card_queue_manager.advance_batch()
        batch = card_queue_manager.get_current_batch(batch_size=5)
        status = card_queue_manager.get_status()
        total = status.get("total", 0)
        total_batches = (total + 4) // 5 if total else 0
        # #region agent log
        try:
            import json as _json
            log_path = r"d:\cybersec\codes\Projects\digital-carbon-ai-agent\.cursor\debug.log"
            payload = {"sessionId": "debug-session", "hypothesisId": "H2,H3", "location": "analysis_routes.GET_cards", "message": "response", "data": {"current_batch_start": status["current_batch_start"], "has_more": status["has_more"], "batch_len": len(batch), "statuses": [c.get("status") for c in batch]}, "timestamp": int(__import__("time").time() * 1000)}
            with open(log_path, "a", encoding="utf-8") as _f:
                _f.write(_json.dumps(payload, ensure_ascii=False) + "\n")
        except Exception:
            pass
        # #endregion agent log
        return jsonify({
            "cards": batch,
            "batch_info": {
                "run_id": state.run_id,
                "current_batch_start": status["current_batch_start"],
                # batch_id: run_id + 当前窗口起点；用于跨多次分析区分同一批次位置
                "batch_id": f"{state.run_id}_{status['current_batch_start']}" if state.run_id else str(status["current_batch_start"]),
                "batch_size": 5,
                "has_more": status["has_more"],
                "total_pending": status["pending"],
                "total_cards": total,
                "total_batches": total_batches,
                "generated_cards_recommended_mb": status.get("generated_cards_recommended_mb", 0),
            }
        })
    except Exception as e:
        return jsonify({"error": str(e)}), 500


@analysis_bp.route('/cards/<group_id>/clean', methods=['POST'])
def mark_card_cleaned(group_id: str):
    """
    标记卡片为已清理
    
    返回:
    {
        "status": "success",
        "message": "卡片已标记为已清理",
        "batch_index": 当前批次下标（用于清理日志）
    }
    """
    try:
        # 清理前记录当前批次下标，供前端写清理日志
        status_before = card_queue_manager.get_status()
        batch_index = status_before.get("current_batch_start", 0)
        batch_id = f"{state.run_id}_{batch_index}" if state.run_id else str(batch_index)
        success = card_queue_manager.mark_cleaned(group_id)
        if success:
            # 不在此处 advance_batch：由前端「下一批」请求 GET /cards?next=1 时再推进
            # 更新统计数据
            # 获取卡片信息以计算清理的文件大小和数量
            body = request.get_json(silent=True) or {}
            paths_from_body = list(body.get("paths_to_delete") or [])
            for card in card_queue_manager.queue:
                if str(card.get("group_id")) == str(group_id):
                    group_data = card.get("group_data", {})
                    files_map = group_data.get("files", {})
                    files_list = list(files_map.values())
                    # 优先使用前端传来的用户选中路径；否则按 label 为 delete 的选
                    selected_files = []
                    if paths_from_body:
                        path_set = {str(p).strip() for p in paths_from_body if p}
                        for f in files_list:
                            if isinstance(f, dict) and f.get("path") and f.get("path") in path_set:
                                selected_files.append(f)
                    else:
                        for f in files_list:
                            if isinstance(f, dict):
                                label = f.get("label", "")
                                if label == "delete" or label == "删除":
                                    selected_files.append(f)
                    
                    # #region agent log
                    try:
                        import json as _json
                        from datetime import datetime as _dt
                        log_path = r"d:\cybersec\codes\Projects\digital-carbon-ai-agent\.cursor\debug.log"
                        payload = {
                            "sessionId": "debug-session",
                            "runId": "post-fix",
                            "hypothesisId": "H5",
                            "location": "analysis_routes.py:mark_card_cleaned:selected_files",
                            "message": "selected_files calculated",
                            "data": {
                                "group_id": group_id,
                                "total_files": len(files_list),
                                "selected_files_count": len(selected_files),
                                "sample_labels": [f.get("label", "") for f in files_list[:3]] if files_list else [],
                            },
                            "timestamp": int(_dt.now().timestamp() * 1000),
                        }
                        with open(log_path, "a", encoding="utf-8") as lf:
                            lf.write(_json.dumps(payload, ensure_ascii=False) + "\n")
                    except Exception:
                        pass
                    # #endregion agent log
                    
                    # 计算总大小（MB）
                    total_size_mb = sum(f.get("size_mb", 0) for f in selected_files)
                    file_count = len(selected_files)
                    
                    # 实际删除文件
                    deleted_count = 0
                    deleted_paths = []
                    failed_paths = []
                    
                    if file_count > 0:
                        # 尝试导入 send2trash
                        send2trash_error = None
                        try:
                            from send2trash import send2trash
                        except Exception as e:
                            send2trash = None
                            send2trash_error = str(e)
                        
                        # 获取文件路径列表
                        file_paths = [f.get("path", "") for f in selected_files if f.get("path")]
                        
                        # 尝试从配置获取根目录，如果没有则从第一个文件路径推断
                        try:
                            config = load_config()
                            root_paths = config.get("FOLDER_PATHS", [])
                            root_path = Path(root_paths[0]).resolve() if root_paths else None
                        except Exception:
                            root_path = None
                        
                        # 如果没有配置，尝试从第一个文件路径推断根目录
                        if not root_path and file_paths:
                            first_file = Path(file_paths[0])
                            # 尝试找到共同的父目录（至少是文件所在目录）
                            root_path = first_file.parent.resolve()
                        
                        # #region agent log
                        try:
                            import json as _json
                            from datetime import datetime as _dt
                            log_path = r"d:\cybersec\codes\Projects\digital-carbon-ai-agent\.cursor\debug.log"
                            payload = {
                                "sessionId": "debug-session",
                                "runId": "post-fix",
                                "hypothesisId": "H4",
                                "location": "analysis_routes.py:mark_card_cleaned:before_delete",
                                "message": "about to delete files",
                                "data": {
                                    "group_id": group_id,
                                    "file_count": file_count,
                                "file_paths": file_paths[:5],  # 只记录前5个路径
                                "root_path": str(root_path) if root_path else None,
                                "send2trash_available": send2trash is not None,
                                "send2trash_error": send2trash_error,
                            },
                                "timestamp": int(_dt.now().timestamp() * 1000),
                            }
                            with open(log_path, "a", encoding="utf-8") as lf:
                                lf.write(_json.dumps(payload, ensure_ascii=False) + "\n")
                        except Exception:
                            pass
                        # #endregion agent log
                        
                        # 删除文件
                        if not send2trash:
                            # #region agent log
                            try:
                                import json as _json
                                from datetime import datetime as _dt
                                log_path = r"d:\cybersec\codes\Projects\digital-carbon-ai-agent\.cursor\debug.log"
                                payload = {
                                    "sessionId": "debug-session",
                                    "runId": "post-fix",
                                    "hypothesisId": "H6",
                                    "location": "analysis_routes.py:mark_card_cleaned:send2trash_unavailable",
                                    "message": "send2trash not available, cannot delete files",
                                    "data": {
                                        "group_id": group_id,
                                        "file_count": file_count,
                                        "error": send2trash_error or "send2trash import failed",
                                    },
                                    "timestamp": int(_dt.now().timestamp() * 1000),
                                }
                                with open(log_path, "a", encoding="utf-8") as lf:
                                    lf.write(_json.dumps(payload, ensure_ascii=False) + "\n")
                            except Exception:
                                pass
                            # #endregion agent log
                        
                        if send2trash and root_path:
                            for file_path_str in file_paths:
                                try:
                                    file_path = Path(file_path_str).resolve()
                                    # 安全校验：文件必须在 root 目录内
                                    if root_path not in file_path.parents and file_path != root_path:
                                        failed_paths.append({"path": file_path_str, "error": "path is outside root"})
                                        continue
                                    if not file_path.exists() or not file_path.is_file():
                                        failed_paths.append({"path": file_path_str, "error": "file not found"})
                                        continue
                                    
                                    # 移到回收站/废纸篓（跨平台）
                                    send2trash(str(file_path))
                                    deleted_paths.append(file_path_str)
                                    deleted_count += 1
                                except Exception as e:
                                    failed_paths.append({"path": file_path_str, "error": str(e)})
                        
                        # #region agent log
                        try:
                            import json as _json
                            from datetime import datetime as _dt
                            log_path = r"d:\cybersec\codes\Projects\digital-carbon-ai-agent\.cursor\debug.log"
                            payload = {
                                "sessionId": "debug-session",
                                "runId": "post-fix",
                                "hypothesisId": "H4",
                                "location": "analysis_routes.py:mark_card_cleaned:after_delete",
                                "message": "files deleted",
                                "data": {
                                    "group_id": group_id,
                                    "deleted_count": deleted_count,
                                    "failed_count": len(failed_paths),
                                },
                                "timestamp": int(_dt.now().timestamp() * 1000),
                            }
                            with open(log_path, "a", encoding="utf-8") as lf:
                                lf.write(_json.dumps(payload, ensure_ascii=False) + "\n")
                        except Exception:
                            pass
                        # #endregion agent log
                        
                        # 更新统计数据（基于实际删除的文件）
                        if deleted_count > 0:
                            # 重新计算实际删除的文件大小
                            actual_deleted_size_mb = sum(
                                f.get("size_mb", 0) for f in selected_files 
                                if f.get("path") in deleted_paths
                            )
                            
                            from core.stats.stats_manager import StatsManager
                            stats_manager = StatsManager()
                            stats_manager.add_cleaning_stats(deleted_count, actual_deleted_size_mb)

                            # #region agent log
                            try:
                                import json as _json
                                from datetime import datetime as _dt
                                log_path = r"d:\cybersec\codes\Projects\digital-carbon-ai-agent\.cursor\debug.log"
                                payload = {
                                    "sessionId": "debug-session",
                                    "runId": "post-fix",
                                    "hypothesisId": "H1",
                                    "location": "analysis_routes.py:mark_card_cleaned:stats_updated",
                                    "message": "mark_card_cleaned stats updated",
                                    "data": {
                                        "group_id": group_id,
                                        "file_count": deleted_count,
                                        "total_size_mb": actual_deleted_size_mb,
                                    },
                                    "timestamp": int(_dt.now().timestamp() * 1000),
                                }
                                with open(log_path, "a", encoding="utf-8") as lf:
                                    lf.write(_json.dumps(payload, ensure_ascii=False) + "\n")
                            except Exception:
                                pass
                            # #endregion agent log
                    
                    break
            # 不在此处 advance_batch：由前端「下一批」请求 GET /cards?next=1 时再推进
            return jsonify({
                "status": "success",
                "message": "卡片已标记为已清理",
                "batch_index": batch_index,
                "run_id": state.run_id,
                "batch_id": batch_id,
            })
        else:
            return jsonify({
                "status": "error",
                "message": "未找到指定的卡片"
            }), 404
    except Exception as e:
        return jsonify({"error": str(e)}), 500


@analysis_bp.route('/cards/<group_id>/ignore', methods=['POST'])
def mark_card_ignored(group_id: str):
    """
    标记卡片为已忽略（72小时内不会再次出现在分析中）
    
    返回:
    {
        "status": "success",
        "message": "卡片已标记为已忽略"
    }
    """
    try:
        success = card_queue_manager.mark_ignored(group_id)
        if success:
            # 不在此处 advance_batch：由前端「下一批」请求 GET /cards?next=1 时再推进
            return jsonify({
                "status": "success",
                "message": "卡片已标记为已忽略（72小时内不会再次出现）"
            })
        else:
            return jsonify({
                "status": "error",
                "message": "未找到指定的卡片"
            }), 404
    except Exception as e:
        return jsonify({"error": str(e)}), 500


@analysis_bp.route('/cards/status', methods=['GET'])
def get_card_status():
    """
    获取卡片队列状态
    
    返回:
    {
        "total": 100,
        "pending": 50,
        "cleaned": 30,
        "ignored": 20,
        "has_more": true,
        "current_batch_start": 0
    }
    """
    try:
        status = card_queue_manager.get_status()
        return jsonify(status)
    except Exception as e:
        return jsonify({"error": str(e)}), 500
