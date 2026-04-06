"""
文件分析模块
包含 5 个独立的分析器：
- find_duplicate_by_hash: 重复文件检测（基于 MD5 哈希）
- find_process_files: 过程文件检测（压缩包、安装包、导出件、下载文件）
- find_history_files: 历史文件检测（长期未修改的文件）
- find_similar_files: 相似文件检测（语义相似、图片相似）
- trash_scanner: 垃圾桶扫描（macOS/Linux）
"""

from core.analysis.find_duplicate_by_hash import process_directory as find_duplicates
from core.analysis.find_process_files import process_directory as find_process_files
from core.analysis.find_history_files import process_directory as find_history_files, HistoryRule
from core.analysis.trash_scanner import scan_trash_files

# find_similar_files 依赖较多，延迟导入
def find_similar_files(target_dir, log_callback=None, excluded_paths=None, recursive=True, save_logs=False):
    """相似文件检测（延迟导入以避免依赖问题）"""
    from core.analysis.find_similar_files import process_directory
    return process_directory(target_dir, log_callback=log_callback, excluded_paths=excluded_paths, recursive=recursive, save_logs=save_logs)

__all__ = [
    'find_duplicates',
    'find_process_files',
    'find_history_files',
    'find_similar_files',
    'scan_trash_files',
    'HistoryRule',
]
