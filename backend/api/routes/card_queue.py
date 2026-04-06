"""
卡片队列管理模块
实现卡片批次管理、状态管理、忽略文件机制
"""
import json
import threading
import time
from datetime import datetime, timedelta
from pathlib import Path
from typing import Dict, Any, List, Optional, Set

from core.config.config_loader import get_user_data_path

# 数据文件路径（使用 CONFIG_DIR/data，便于打包后写入用户目录）
DATA_DIR = get_user_data_path() / "data"
DATA_DIR.mkdir(parents=True, exist_ok=True)
QUEUE_FILE = DATA_DIR / "card_queue.json"

# 72小时（秒）
IGNORE_DURATION_SECONDS = 72 * 3600


class CardQueueManager:
    """卡片队列管理器"""
    
    def __init__(self):
        self.lock = threading.Lock()
        self.queue: List[Dict[str, Any]] = []
        self.current_batch_start = 0
        self.ignored_files: Dict[str, float] = {}  # 文件路径 -> 忽略时间戳
        # 系统生成的全部卡片建议清理总大小（MB），按 group_id 去重聚合 label=delete
        self.generated_cards_recommended_mb: float = 0.0
        
        # 从文件加载数据
        self.load_from_file()
    
    def clear_queue(self):
        """清空卡片队列，但保留忽略文件列表"""
        with self.lock:
            self.queue = []
            self.current_batch_start = 0
            self.generated_cards_recommended_mb = 0.0
            # ignored_files 保持不变
            self.save_to_file()
    
    def get_ignored_files(self) -> List[str]:
        """获取72小时内的忽略文件路径列表"""
        with self.lock:
            now = time.time()
            # 清理过期的忽略记录
            expired = [
                path for path, ignored_at in self.ignored_files.items()
                if now - ignored_at > IGNORE_DURATION_SECONDS
            ]
            for path in expired:
                del self.ignored_files[path]
            
            # 返回72小时内的忽略文件路径
            active_ignored = [
                path for path, ignored_at in self.ignored_files.items()
                if now - ignored_at <= IGNORE_DURATION_SECONDS
            ]
            
            if expired:
                self.save_to_file()
            
            return active_ignored
    
    def add_cards(self, cards: List[Dict[str, Any]]):
        """添加新的卡片到队列"""
        with self.lock:
            # 为每个卡片添加默认状态
            for card in cards:
                if "status" not in card:
                    card["status"] = "pending"
                if "ignored_at" not in card:
                    card["ignored_at"] = None
            
            self.queue.extend(cards)
            # 重置批次索引
            self.current_batch_start = 0
            self.generated_cards_recommended_mb = self._compute_generated_cards_recommended_mb()
            self.save_to_file()

    def _compute_generated_cards_recommended_mb(self) -> float:
        """Σ（每个 group 内 label=delete 的 size_mb 汇总）按 group_id 去重"""
        try:
            seen: Set[str] = set()
            total_mb = 0.0
            for card in self.queue:
                gid = str(card.get("group_id") or "")
                if not gid or gid in seen:
                    continue
                seen.add(gid)
                group_data = card.get("group_data") or {}
                files = (group_data.get("files") or {}) if isinstance(group_data, dict) else {}
                if not isinstance(files, dict):
                    continue
                group_mb = 0.0
                for f in files.values():
                    if not isinstance(f, dict):
                        continue
                    label = str(f.get("label") or "").lower()
                    if label == "delete" or label == "删除":
                        try:
                            group_mb += float(f.get("size_mb") or 0)
                        except Exception:
                            pass
                total_mb += group_mb
            return round(total_mb, 4)
        except Exception:
            return 0.0
    
    def get_current_batch(self, batch_size: int = 5) -> List[Dict[str, Any]]:
        """获取当前批次的卡片（按队列下标固定 5 张，不随清理/忽略变化）"""
        with self.lock:
            start = self.current_batch_start
            end = min(start + batch_size, len(self.queue))
            batch = self.queue[start:end]
            # #region agent log
            try:
                import json as _json
                log_path = r"d:\cybersec\codes\Projects\digital-carbon-ai-agent\.cursor\debug.log"
                statuses = [c.get("status") for c in batch]
                payload = {"sessionId": "debug-session", "hypothesisId": "H2", "location": "card_queue.get_current_batch", "message": "batch returned", "data": {"start": start, "end": end, "queue_len": len(self.queue), "batch_len": len(batch), "statuses": statuses}, "timestamp": int(__import__("time").time() * 1000)}
                with open(log_path, "a", encoding="utf-8") as _f:
                    _f.write(_json.dumps(payload, ensure_ascii=False) + "\n")
            except Exception:
                pass
            # #endregion agent log
            return batch
    
    def mark_cleaned(self, group_id: str) -> bool:
        """标记卡片为已清理"""
        with self.lock:
            for card in self.queue:
                if str(card.get("group_id")) == str(group_id):
                    card["status"] = "cleaned"
                    card["ignored_at"] = None
                    self.save_to_file()
                    return True
            return False
    
    def mark_ignored(self, group_id: str) -> bool:
        """标记卡片为已忽略，并记录文件路径和时间戳"""
        with self.lock:
            for card in self.queue:
                if str(card.get("group_id")) == str(group_id):
                    card["status"] = "ignored"
                    card["ignored_at"] = time.time()
                    
                    # 记录该组中的所有文件路径
                    files = card.get("group_data", {}).get("files", {})
                    if isinstance(files, dict):
                        for file_key, file_info in files.items():
                            if isinstance(file_info, dict):
                                file_path = file_info.get("path")
                                if file_path:
                                    self.ignored_files[file_path] = time.time()
                    
                    self.save_to_file()
                    return True
            return False
    
    def advance_batch(self):
        """推进到下一批次（仅当当前窗口 5 张全部为非 pending 时推进）"""
        with self.lock:
            batch_size = 5
            start = self.current_batch_start
            end = min(start + batch_size, len(self.queue))
            batch = self.queue[start:end]
            statuses = [card.get("status") for card in batch]
            all_done = bool(batch) and all(card.get("status") != "pending" for card in batch)
            # #region agent log
            try:
                import json as _json
                log_path = r"d:\cybersec\codes\Projects\digital-carbon-ai-agent\.cursor\debug.log"
                payload = {"sessionId": "debug-session", "hypothesisId": "H1", "location": "card_queue.advance_batch", "message": "advance check", "data": {"start": start, "batch_len": len(batch), "queue_len": len(self.queue), "statuses": statuses, "all_done": all_done}, "timestamp": int(__import__("time").time() * 1000)}
                with open(log_path, "a", encoding="utf-8") as _f:
                    _f.write(_json.dumps(payload, ensure_ascii=False) + "\n")
            except Exception:
                pass
            # #endregion agent log
            if not batch or not all_done:
                return
            if start + batch_size < len(self.queue):
                self.current_batch_start = start + batch_size
            else:
                self.current_batch_start = 0
            self.save_to_file()
            # #region agent log
            try:
                import json as _json
                log_path = r"d:\cybersec\codes\Projects\digital-carbon-ai-agent\.cursor\debug.log"
                payload = {"sessionId": "debug-session", "hypothesisId": "H1", "location": "card_queue.advance_batch", "message": "advanced", "data": {"new_start": self.current_batch_start}, "timestamp": int(__import__("time").time() * 1000)}
                with open(log_path, "a", encoding="utf-8") as _f:
                    _f.write(_json.dumps(payload, ensure_ascii=False) + "\n")
            except Exception:
                pass
            # #endregion agent log
    
    def get_status(self) -> Dict[str, Any]:
        """获取队列状态"""
        with self.lock:
            total = len(self.queue)
            pending = [c for c in self.queue if c.get("status") == "pending"]
            cleaned = [c for c in self.queue if c.get("status") == "cleaned"]
            ignored = [c for c in self.queue if c.get("status") == "ignored"]
            has_more = self.current_batch_start + 5 < total
            total_batches = (total + 4) // 5 if total else 0
            return {
                "total": total,
                "total_cards": total,
                "total_batches": total_batches,
                "pending": len(pending),
                "cleaned": len(cleaned),
                "ignored": len(ignored),
                "has_more": has_more,
                "current_batch_start": self.current_batch_start,
                "generated_cards_recommended_mb": self.generated_cards_recommended_mb,
            }
    
    def save_to_file(self):
        """持久化到 JSON 文件"""
        try:
            data = {
                "queue": self.queue,
                "current_batch_start": self.current_batch_start,
                "ignored_files": self.ignored_files,
                "generated_cards_recommended_mb": self.generated_cards_recommended_mb,
            }
            with open(QUEUE_FILE, 'w', encoding='utf-8') as f:
                json.dump(data, f, ensure_ascii=False, indent=2)
        except Exception as e:
            print(f"保存卡片队列失败: {e}")
    
    def load_from_file(self):
        """从 JSON 文件加载"""
        try:
            if QUEUE_FILE.exists():
                with open(QUEUE_FILE, 'r', encoding='utf-8') as f:
                    data = json.load(f)
                    self.queue = data.get("queue", [])
                    self.current_batch_start = data.get("current_batch_start", 0)
                    self.ignored_files = data.get("ignored_files", {})
                    self.generated_cards_recommended_mb = float(data.get("generated_cards_recommended_mb", 0) or 0)
                    
                    # 清理过期的忽略记录
                    now = time.time()
                    expired = [
                        path for path, ignored_at in self.ignored_files.items()
                        if now - ignored_at > IGNORE_DURATION_SECONDS
                    ]
                    for path in expired:
                        del self.ignored_files[path]
                    
                    if expired:
                        self.save_to_file()
        except Exception as e:
            print(f"加载卡片队列失败: {e}")
            self.queue = []
            self.current_batch_start = 0
            self.ignored_files = {}
            self.generated_cards_recommended_mb = 0.0


# 全局实例
card_queue_manager = CardQueueManager()
