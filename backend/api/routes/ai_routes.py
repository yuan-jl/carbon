"""
AI 相关 API 路由

注意：此模块提供向后兼容的接口。
新的分析功能请使用 /api/analysis/* 接口（analysis_routes.py）
"""
from flask import Blueprint, request, jsonify
from core.config.config_loader import load_config
from pathlib import Path

# 导入新的分析模块
from api.routes.analysis_routes import state as analysis_state, run_analysis_task, count_files
import threading

ai_bp = Blueprint('ai', __name__, url_prefix='/api/ai')


@ai_bp.route('/analyze', methods=['POST'])
def ai_analyze():
    """
    AI 分析接口（向后兼容）
    
    注意：推荐使用新接口 POST /api/analysis/start
    
    功能：使用 AI 模型分析指定目录中的文件，提供智能碳足迹分析和优化建议
    """
    global analysis_state
    
    try:
        data = request.json
        print(f"📥 收到 AI 分析请求: {data}")
        
        target_path = data.get('path')
        
        if not target_path:
            return jsonify({"error": "Path is required"}), 400
        
        path_obj = Path(target_path)
        if not path_obj.exists() or not path_obj.is_dir():
            return jsonify({"error": f"Invalid directory: {target_path}"}), 400
            
    except Exception as e:
        return jsonify({"error": str(e)}), 500

    # 检查是否已有任务在运行
    if analysis_state.running:
        return jsonify({
            "error": "已有分析任务正在运行，请等待完成后再开始新的分析",
            "current_progress": analysis_state.progress
        }), 409
    
    # 重置状态
    analysis_state.reset()
    
    # 扫描文件并计算预估时间
    total_files = count_files(target_path)
    
    # 读取配置
    cfg = load_config()
    
    # 预估时间
    estimated_seconds = int(cfg.get('ESTIMATE_BASE_SECONDS', 15))
    estimated_seconds += int(total_files * float(cfg.get('ESTIMATE_PER_FILE_DUPLICATE', 0.15)))
    estimated_seconds += int(total_files * 0.1)  # process
    estimated_seconds += int(total_files * 0.05)  # history
    estimated_seconds += int(total_files * float(cfg.get('ESTIMATE_PER_FILE_SIMILAR', 6.0)))
    
    if estimated_seconds < 10:
        estimated_seconds = 10
    
    # 使用默认选项启动分析
    options = {
        'run_duplicate': True,
        'run_process': True,
        'run_history': True,
        'run_similar': True,
        'history_months': 6
    }
    
    # 启动分析线程
    thread = threading.Thread(
        target=run_analysis_task,
        args=(target_path, options),
        daemon=True
    )
    thread.start()
    
    # 返回分析状态和预估时间
    return jsonify({
        "status": "started",
        "message": "AI Analysis started",
        "estimated_seconds": estimated_seconds,
        "total_files": total_files
    })


@ai_bp.route('/progress', methods=['GET'])
def ai_progress():
    """
    获取 AI 分析进度（向后兼容）
    
    注意：推荐使用新接口 GET /api/analysis/progress
    
    功能：返回当前分析的进度百分比
    """
    return jsonify({
        "progress": analysis_state.progress,
        "running": analysis_state.running,
        "stage": analysis_state.stage,
        "message": analysis_state.message
    })


@ai_bp.route('/results', methods=['GET'])
def ai_results():
    """
    获取 AI 分析结果（向后兼容）
    
    注意：推荐使用新接口 GET /api/analysis/results
    """
    if analysis_state.running:
        return jsonify({
            "status": "running",
            "progress": analysis_state.progress,
            "message": "分析仍在进行中"
        })
    
    if analysis_state.error:
        return jsonify({
            "status": "error",
            "error": analysis_state.error
        })
    
    if analysis_state.results is None:
        return jsonify({
            "status": "no_results",
            "message": "没有可用的分析结果"
        })
    
    return jsonify({
        "status": "completed",
        "results": analysis_state.results
    })