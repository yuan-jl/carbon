import json
from pathlib import Path
from datetime import datetime, timedelta
from core.config.config_loader import get_user_data_path

class DailyStats:
    def __init__(self, date, file_count=0, total_size_mb=0, carbon_saved=0):
        self.date = date  # 日期格式：YYYY-MM-DD
        self.file_count = file_count  # 清理文件数量
        self.total_size_mb = total_size_mb  # 清理文件总大小（MB）
        self.carbon_saved = carbon_saved  # 节省碳足迹（MB × 1.42）

class StatsManager:
    def __init__(self, data_file=None):
        # 统计数据属于用户数据：打包后（.app 安装到 /Applications）应用目录通常不可写。
        # 统一写到 CONFIG_DIR（Electron 打包时传入）/data 下，便于跨平台持久化。
        default_path = get_user_data_path() / "data" / "cleaning_stats.json"
        self.data_file = Path(data_file) if data_file else default_path
        self.stats_data = self._load_stats()
    
    def _load_stats(self):
        """从文件加载统计数据"""
        try:
            if self.data_file.exists():
                with open(self.data_file, 'r', encoding='utf-8') as f:
                    return json.load(f)
        except Exception as e:
            print(f"加载统计数据失败: {e}")
        
        # 默认数据结构
        return {
            "daily_stats": {},
            "total_stats": {
                "file_count": 0,
                "total_size_mb": 0,
                "carbon_saved": 0
            }
        }
    
    def _save_stats(self):
        """保存统计数据到文件"""
        try:
            # 确保目录存在
            self.data_file.parent.mkdir(parents=True, exist_ok=True)
            
            with open(self.data_file, 'w', encoding='utf-8') as f:
                json.dump(self.stats_data, f, indent=2, ensure_ascii=False)
        except Exception as e:
            print(f"保存统计数据失败: {e}")
    
    def add_cleaning_stats(self, file_count, total_size_mb):
        """添加清理统计数据"""
        today = datetime.now().strftime("%Y-%m-%d")
        # 按照产品设定：节省碳足迹 = 清理文件总大小(MB) × 1.42
        carbon_saved = total_size_mb * 1.42
        
        # 更新今日统计
        if today not in self.stats_data["daily_stats"]:
            self.stats_data["daily_stats"][today] = {
                "file_count": 0,
                "total_size_mb": 0,
                "carbon_saved": 0
            }
        
        self.stats_data["daily_stats"][today]["file_count"] += file_count
        self.stats_data["daily_stats"][today]["total_size_mb"] += total_size_mb
        self.stats_data["daily_stats"][today]["carbon_saved"] += carbon_saved
        
        # 更新总统计
        self.stats_data["total_stats"]["file_count"] += file_count
        self.stats_data["total_stats"]["total_size_mb"] += total_size_mb
        self.stats_data["total_stats"]["carbon_saved"] += carbon_saved
        
        # 保存数据
        self._save_stats()
    
    def get_today_stats(self):
        """获取今日统计数据"""
        today = datetime.now().strftime("%Y-%m-%d")
        if today not in self.stats_data["daily_stats"]:
            return DailyStats(today)
        
        stats = self.stats_data["daily_stats"][today]
        return DailyStats(
            today,
            stats["file_count"],
            stats["total_size_mb"],
            stats["carbon_saved"]
        )
    
    def get_stats_by_date(self, date):
        """获取指定日期的统计数据"""
        if date not in self.stats_data["daily_stats"]:
            return None
        
        stats = self.stats_data["daily_stats"][date]
        return DailyStats(
            date,
            stats["file_count"],
            stats["total_size_mb"],
            stats["carbon_saved"]
        )
    
    def get_total_stats(self):
        """获取总统计数据"""
        return self.stats_data["total_stats"]
    
    def get_history_stats(self, days=30):
        """获取最近指定天数的统计数据"""
        history_stats = []
        today = datetime.now()
        
        for i in range(days):
            date = (today - timedelta(days=i)).strftime("%Y-%m-%d")
            stats = self.get_stats_by_date(date)
            if stats:
                history_stats.append({
                    "date": stats.date,
                    "file_count": stats.file_count,
                    "total_size_mb": stats.total_size_mb,
                    "carbon_saved": stats.carbon_saved
                })
            else:
                history_stats.append({
                    "date": date,
                    "file_count": 0,
                    "total_size_mb": 0,
                    "carbon_saved": 0
                })
        
        # 按日期正序排序
        history_stats.reverse()
        return history_stats
    
    def clean_old_data(self, keep_days=90):
        """清理旧数据，保留最近指定天数的详细数据"""
        today = datetime.now()
        cutoff_date = (today - timedelta(days=keep_days)).strftime("%Y-%m-%d")
        
        # 过滤出需要保留的数据
        self.stats_data["daily_stats"] = {
            date: stats for date, stats in self.stats_data["daily_stats"].items()
            if date >= cutoff_date
        }
        
        # 保存清理后的数据
        self._save_stats()
