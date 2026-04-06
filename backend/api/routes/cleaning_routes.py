"""
文件清理相关 API 路由
实现文件删除、统计等功能，与 AI 分析逻辑分离
"""
from flask import Blueprint, request, jsonify
from pathlib import Path
import sys

# 添加 backend 目录到 path，确保能导入统计模块
sys.path.append(str(Path(__file__).resolve().parent.parent.parent))

# 导入卡片队列管理器
from api.routes.card_queue import card_queue_manager

cleaning_bp = Blueprint('cleaning', __name__, url_prefix='/api/cleaning')


@cleaning_bp.route('/delete', methods=['POST'])
def delete_files():
    """
    删除文件（移到回收站）
    
    请求体:
    {
        "root": "/path/to/root",
        "paths": ["/path/to/file1", "/path/to/file2"]
    }
    
    返回:
    {
        "deleted": ["/path/to/file1"],
        "failed": [{"path": "/path/to/file2", "error": "错误信息"}]
    }
    """
    try:
        data = request.json or {}
        root = data.get('root')
        paths = data.get('paths') or []

        if not root:
            return jsonify({"error": "root is required"}), 400
        if not isinstance(paths, list) or not paths:
            return jsonify({"error": "paths must be a non-empty list"}), 400

        root_path = Path(root).resolve()
        if not root_path.exists() or not root_path.is_dir():
            return jsonify({"error": f"Invalid root directory: {root}"}), 400

        deleted = []
        failed = []
        total_size_bytes = 0

        # 尝试导入 send2trash
        try:
            from send2trash import send2trash
        except Exception:
            send2trash = None

        for p in paths:
            try:
                fp = Path(p).resolve()
                # 安全校验：必须在 root 目录内
                if root_path not in fp.parents and fp != root_path:
                    failed.append({"path": p, "error": "path is outside root"})
                    continue
                if not fp.exists() or not fp.is_file():
                    failed.append({"path": p, "error": "file not found"})
                    continue
                if send2trash is None:
                    failed.append({"path": p, "error": "send2trash not available"})
                    continue
                
                # 计算文件大小
                try:
                    total_size_bytes += fp.stat().st_size
                except Exception:
                    pass
                
                # 移到回收站/废纸篓（跨平台）
                send2trash(str(fp))
                deleted.append(p)
            except Exception as e:
                failed.append({"path": p, "error": str(e)})

        # 更新统计数据
        if deleted:
            from core.stats.stats_manager import StatsManager
            total_size_mb = total_size_bytes / (1024 * 1024)  # 转换为MB
            stats_manager = StatsManager()
            stats_manager.add_cleaning_stats(len(deleted), total_size_mb)

            # #region agent log
            try:
                import json as _json
                from datetime import datetime as _dt
                log_path = r"d:\cybersec\codes\Projects\digital-carbon-ai-agent\.cursor\debug.log"
                payload = {
                    "sessionId": "debug-session",
                    "runId": "pre-fix",
                    "hypothesisId": "H2",
                    "location": "cleaning_routes.py:delete_files",
                    "message": "delete_files stats updated",
                    "data": {
                        "deleted_count": len(deleted),
                        "total_size_mb": total_size_mb,
                    },
                    "timestamp": int(_dt.now().timestamp() * 1000),
                }
                with open(log_path, "a", encoding="utf-8") as lf:
                    lf.write(_json.dumps(payload, ensure_ascii=False) + "\n")
            except Exception:
                pass
            # #endregion agent log

        return jsonify({"deleted": deleted, "failed": failed}), 200
    except Exception as e:
        print(f"删除文件时出错: {e}")
        import traceback
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500


@cleaning_bp.route('/cards/<group_id>/clean', methods=['POST'])
def mark_card_cleaned(group_id: str):
    """
    标记卡片为已清理
    
    返回:
    {
        "status": "success",
        "message": "卡片已标记为已清理"
    }
    """
    try:
        success = card_queue_manager.mark_cleaned(group_id)
        if success:
            # 不在此处 advance_batch：由前端「下一批」请求 GET /cards?next=1 时再推进
            # 更新统计数据
            # 获取卡片信息以计算清理的文件大小和数量
            for card in card_queue_manager.queue:
                if str(card.get("group_id")) == str(group_id):
                    group_data = card.get("group_data", {})
                    files_map = group_data.get("files", {})
                    files_list = list(files_map.values())
                    
                    # 计算选中的文件大小和数量
                    selected_files = []
                    for f in files_list:
                        if isinstance(f, dict):
                            label = f.get("label", "")
                            if label == "delete" or label == "删除":
                                selected_files.append(f)
                    
                    # 计算总大小（MB）
                    total_size_mb = sum(f.get("size_mb", 0) for f in selected_files)
                    file_count = len(selected_files)
                    
                    # 更新统计数据
                    if file_count > 0:
                        from core.stats.stats_manager import StatsManager
                        stats_manager = StatsManager()
                        stats_manager.add_cleaning_stats(file_count, total_size_mb)

                        # #region agent log
                        try:
                            import json as _json
                            from datetime import datetime as _dt
                            log_path = r"d:\cybersec\codes\Projects\digital-carbon-ai-agent\.cursor\debug.log"
                            payload = {
                                "sessionId": "debug-session",
                                "runId": "pre-fix",
                                "hypothesisId": "H2",
                                "location": "cleaning_routes.py:mark_card_cleaned",
                                "message": "mark_card_cleaned stats updated",
                                "data": {
                                    "group_id": group_id,
                                    "file_count": file_count,
                                    "total_size_mb": total_size_mb,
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
                "message": "卡片已标记为已清理"
            })
        else:
            return jsonify({
                "status": "error",
                "message": "未找到指定的卡片"
            }), 404
    except Exception as e:
        print(f"标记卡片为已清理时出错: {e}")
        import traceback
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500


# ========== 统计相关 API ==========

@cleaning_bp.route('/stats/today', methods=['GET'])
def get_today_stats():
    """
    获取今日统计数据
    
    返回:
    {
        "date": "2024-01-01",
        "file_count": 10,
        "total_size_mb": 150.5,
        "carbon_saved": 221.235
    }
    """
    try:
        from core.stats.stats_manager import StatsManager
        stats_manager = StatsManager()
        today_stats = stats_manager.get_today_stats()

        result = {
            "date": today_stats.date,
            "file_count": today_stats.file_count,
            "total_size_mb": today_stats.total_size_mb,
            "carbon_saved": today_stats.carbon_saved
        }

        # #region agent log
        try:
            import json as _json
            from datetime import datetime as _dt
            log_path = r"d:\cybersec\codes\Projects\digital-carbon-ai-agent\.cursor\debug.log"
            payload = {
                "sessionId": "debug-session",
                "runId": "pre-fix",
                "hypothesisId": "H3",
                "location": "cleaning_routes.py:get_today_stats",
                "message": "get_today_stats response",
                "data": result,
                "timestamp": int(_dt.now().timestamp() * 1000),
            }
            with open(log_path, "a", encoding="utf-8") as lf:
                lf.write(_json.dumps(payload, ensure_ascii=False) + "\n")
        except Exception:
            pass
        # #endregion agent log

        return jsonify(result)
    except Exception as e:
        print(f"获取今日统计数据时出错: {e}")
        import traceback
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500


@cleaning_bp.route('/stats/total', methods=['GET'])
def get_total_stats():
    """
    获取总统计数据
    
    返回:
    {
        "file_count": 100,
        "total_size_mb": 1500.5,
        "carbon_saved": 2205.735
    }
    """
    try:
        from core.stats.stats_manager import StatsManager
        stats_manager = StatsManager()
        total_stats = stats_manager.get_total_stats()
        return jsonify({
            "file_count": total_stats['file_count'],
            "total_size_mb": total_stats['total_size_mb'],
            "carbon_saved": total_stats['carbon_saved']
        })
    except Exception as e:
        print(f"获取总统计数据时出错: {e}")
        import traceback
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500


@cleaning_bp.route('/stats/history', methods=['GET'])
def get_history_stats():
    """
    获取历史统计数据
    
    参数:
    - days: 天数（默认30）
    
    返回:
    [
        {
            "date": "2024-01-01",
            "file_count": 10,
            "total_size_mb": 150.5,
            "carbon_saved": 221.235
        }
    ]
    """
    try:
        days = request.args.get('days', 30, type=int)
        from core.stats.stats_manager import StatsManager
        stats_manager = StatsManager()
        history_stats = stats_manager.get_history_stats(days)
        return jsonify(history_stats)
    except Exception as e:
        print(f"获取历史统计数据时出错: {e}")
        import traceback
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500


@cleaning_bp.route('/stats/week', methods=['GET'])
def get_week_stats():
    """
    获取本周节省碳足迹等统计数据（最近7天，包括今天）
    
    返回:
    {
        "carbon_saved": 2229.0,
        "file_count": 40,
        "total_size_mb": 1578.3
    }
    """
    try:
        from core.stats.stats_manager import StatsManager
        stats_manager = StatsManager()
        history_stats = stats_manager.get_history_stats(days=7)

        total_carbon_saved = 0.0
        total_file_count = 0
        total_size_mb = 0.0

        for item in history_stats:
            total_carbon_saved += float(item.get("carbon_saved", 0) or 0)
            total_file_count += int(item.get("file_count", 0) or 0)
            total_size_mb += float(item.get("total_size_mb", 0) or 0)

        result = {
            "carbon_saved": total_carbon_saved,
            "file_count": total_file_count,
            "total_size_mb": total_size_mb
        }

        # #region agent log
        try:
            import json as _json
            from datetime import datetime as _dt
            log_path = r"d:\cybersec\codes\Projects\digital-carbon-ai-agent\.cursor\debug.log"
            payload = {
                "sessionId": "debug-session",
                "runId": "pre-fix",
                "hypothesisId": "H3",
                "location": "cleaning_routes.py:get_week_stats",
                "message": "get_week_stats response",
                "data": result,
                "timestamp": int(_dt.now().timestamp() * 1000),
            }
            with open(log_path, "a", encoding="utf-8") as lf:
                lf.write(_json.dumps(payload, ensure_ascii=False) + "\n")
        except Exception:
            pass
        # #endregion agent log

        return jsonify(result)
    except Exception as e:
        print(f"获取本周统计数据时出错: {e}")
        import traceback
        traceback.print_exc()
        return jsonify({"error": str(e)}), 500
