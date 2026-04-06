import os
import sys
import time
from pathlib import Path
from typing import List, Optional

try:
    from openpyxl import Workbook
except ImportError:
    Workbook = None

def get_trash_roots() -> List[Path]:
    home = Path.home()
    if sys.platform == "darwin":
        return [home / ".Trash"]
    if sys.platform.startswith("linux"):
        return [home / ".local/share/Trash/files"]
    return []

def iter_files_recursive(root: Path):
    for dirpath, _, filenames in os.walk(str(root)):
        for name in filenames:
            yield Path(dirpath) / name

def export_trash_xlsx_minimal(out_path: Path, user_id: str, scan_date: str) -> str:
    """
    扫描 macOS 垃圾桶并导出最小化信息的 XLSX。
    字段：user_id, scan_date, file_id, folder_type='trash', file_size_mb
    """
    if Workbook is None:
        raise ImportError("缺少 openpyxl，请运行 pip install openpyxl")

    roots = get_trash_roots()
    rows = []
    
    import hashlib
    def _sha1(s: str) -> str:
        return hashlib.sha1(s.encode("utf-8", errors="replace")).hexdigest()

    for root in roots:
        if not root.exists() or not root.is_dir():
            continue
        for p in iter_files_recursive(root):
            try:
                st = p.stat()
                size_mb = st.st_size / (1024 * 1024)
                # 使用路径的 hash 作为 file_id (匿名化)
                file_id = _sha1(str(p.absolute()))
                
                rows.append({
                    "user_id": user_id,
                    "scan_date": scan_date,
                    "file_id": file_id,
                    "folder_type": "trash",
                    "file_size_mb": round(size_mb, 6)
                })
            except Exception:
                continue

    wb = Workbook()
    ws = wb.active
    ws.title = "Trash Scan"
    
    headers = ["user_id", "scan_date", "file_id", "folder_type", "file_size_mb"]
    ws.append(headers)
    
    for r in rows:
        ws.append([r.get(h) for h in headers])
        
    out_path.parent.mkdir(parents=True, exist_ok=True)
    wb.save(str(out_path))
    return str(out_path)
