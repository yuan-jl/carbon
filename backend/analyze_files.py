import argparse
import json
import os
import hashlib
import sys
import zipfile
from collections import defaultdict
from datetime import datetime
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional, Set, Tuple

from core.config.config_loader import get_user_data_path

SCRIPT_DIR = Path(__file__).resolve().parent
# 数据与导出目录使用用户数据目录，便于打包后写入
_USER_DATA = get_user_data_path()
DEFAULT_LOG_DIR = _USER_DATA / "logs"
DATA_DIR = _USER_DATA / "data"
EXPORT_DIR = DATA_DIR / "exports"

try:
    from openpyxl import Workbook  # type: ignore
except Exception:  # pragma: no cover
    Workbook = None


# “待整理文件夹”的冗余类别（不包含垃圾桶）
REDUNDANT_CATEGORIES = ("duplicate", "process", "history", "similar")
TRASH_CATEGORY = "trash"
EXPORT_CATEGORIES = REDUNDANT_CATEGORIES + (TRASH_CATEGORY,)


def _safe_print(msg: str) -> None:
    try:
        print(msg)
    except UnicodeEncodeError:
        # Windows 控制台常见为 gbk 编码，遇到 emoji 等字符会报错；这里用当前 stdout 编码做 replace 降级输出
        enc = getattr(sys.stdout, "encoding", None) or "utf-8"
        try:
            safe = msg.encode(enc, errors="replace").decode(enc, errors="replace")
        except Exception:
            safe = msg.encode("utf-8", errors="replace").decode("utf-8", errors="replace")
        print(safe)


def _norm_path(p: str) -> str:
    """
    统一路径用于去重/比较：
    - 绝对路径
    - 规范大小写（Windows）
    - 规范分隔符
    """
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


def _iter_files(root_dir: Path, ignore_dir_names: Optional[Set[str]] = None) -> Iterable[Path]:
    ignore_dir_names = ignore_dir_names or set()
    for dirpath, dirnames, filenames in os.walk(str(root_dir)):
        # 剪枝忽略目录
        dirnames[:] = [d for d in dirnames if d not in ignore_dir_names]
        for fn in filenames:
            yield Path(dirpath) / fn


def _write_text(path: Path, content: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        f.write(content)


def _write_json(path: Path, data: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)


def _sha1_hex(s: str) -> str:
    return hashlib.sha1(s.encode("utf-8", errors="replace")).hexdigest()

_MD5_CACHE: Dict[str, str] = {}

def _safe_md5_file(path_str: str, *, block_size: int = 1024 * 1024) -> str:
    """
    计算文件内容 MD5（完整文件）。
    失败返回空串。
    使用简单缓存避免同一文件重复计算（以规范化后的绝对路径作为 key）。
    """
    if not path_str:
        return ""
    ap = _norm_path(str(path_str))
    cached = _MD5_CACHE.get(ap)
    if cached is not None:
        return cached
    try:
        md5 = hashlib.md5()
        with open(ap, "rb") as f:
            while True:
                b = f.read(block_size)
                if not b:
                    break
                md5.update(b)
        h = md5.hexdigest()
    except Exception:
        h = ""
    # 简单限流：避免无限增长
    if len(_MD5_CACHE) > 50000:
        _MD5_CACHE.clear()
    _MD5_CACHE[ap] = h
    return h


def _folder_id_for_path(folder_path: Path) -> str:
    # 允许“hash 或 路径 hash”，这里用绝对路径的 sha1
    try:
        p = str(folder_path.resolve())
    except Exception:
        p = str(folder_path)
    return _sha1_hex(_norm_path(p))


def _folder_id_for_paths(folder_paths: List[Path]) -> str:
    """
    多文件夹输入时的“集合 folder_id”：
    - 以规范化后的绝对路径列表（排序后）生成稳定 sha1
    """
    normed: List[str] = []
    for p in folder_paths or []:
        try:
            normed.append(_norm_path(str(Path(p).resolve())))
        except Exception:
            normed.append(_norm_path(str(p)))
    normed = sorted({x for x in normed if x})
    return _sha1_hex("||".join(normed))


def _file_id_for_path(file_path: str, *, folder_id: str) -> str:
    # 匿名 file_id：基于 folder_id + 规范化路径做稳定 hash（不输出明文路径）
    return _sha1_hex(f"{folder_id}|{_norm_path(str(file_path))}")


def _bytes_to_mb(n: int) -> float:
    try:
        return float(n) / (1024.0 * 1024.0)
    except Exception:
        return 0.0


def _get_size_bytes_from_file_obj(file_obj: Dict[str, Any]) -> int:
    # 兼容多脚本输出字段：size(bytes)/size_bytes/bytes
    for k in ("size", "size_bytes", "bytes"):
        v = file_obj.get(k)
        if v is None:
            continue
        try:
            return int(v)
        except Exception:
            continue
    return 0


def _safe_stat_size_bytes(path: str) -> int:
    try:
        return int(os.path.getsize(path))
    except Exception:
        return 0


def _suggest_delete(suggestion: Any) -> bool:
    """
    兼容 suggestion 的多形态：
    - 文本：包含“删除/清理”
    - dict：{'delete': True/False}
    """
    if isinstance(suggestion, dict):
        try:
            return bool(suggestion.get("delete"))
        except Exception:
            return False
    s = str(suggestion or "")
    return ("删除" in s) or ("清理" in s) or ("delete" in s.lower())


def _choose_redundant_from_pair(p1: str, p2: str) -> str:
    """
    similar 文本相似对：选出“更可能冗余”的那个。
    规则（与 metrics_collector 保持一致趋势）：
    - 优先标记更大的那份为冗余
    - 若大小相同，标记 mtime 更旧的那份为冗余
    """
    try:
        s1 = _safe_stat_size_bytes(p1)
        s2 = _safe_stat_size_bytes(p2)
        if s1 != s2:
            return p1 if s1 > s2 else p2
        m1 = 0.0
        m2 = 0.0
        try:
            m1 = float(os.path.getmtime(p1))
        except Exception:
            m1 = 0.0
        try:
            m2 = float(os.path.getmtime(p2))
        except Exception:
            m2 = 0.0
        if m1 != m2:
            return p1 if m1 < m2 else p2
    except Exception:
        pass
    return p2


def _safe_stat_times(path: str) -> Dict[str, Any]:
    """
    读取文件系统时间信息（本地时间格式化在下游处理）。
    返回：size_bytes/atime/mtime/ctime（均为 timestamp float，失败则为 0）。
    """
    try:
        st = os.stat(path)
        return {
            "size_bytes": int(getattr(st, "st_size", 0) or 0),
            "atime": float(getattr(st, "st_atime", 0.0) or 0.0),
            "mtime": float(getattr(st, "st_mtime", 0.0) or 0.0),
            "ctime": float(getattr(st, "st_ctime", 0.0) or 0.0),
        }
    except Exception:
        return {"size_bytes": 0, "atime": 0.0, "mtime": 0.0, "ctime": 0.0}


def _fmt_local_time(ts: float) -> str:
    try:
        if not ts:
            return ""
        return datetime.fromtimestamp(float(ts)).strftime("%Y-%m-%d %H:%M:%S")
    except Exception:
        return ""


def _build_group_delete_reason_from_priority_group(group_obj: Dict[str, Any]) -> str:
    """
    为 priority.json 的每个“文件组”生成更详细的 delete_reason。

    约定：
    - duplicate：强调“内容完全相同”，并根据时间信息推荐保留最近操作的版本
    - process/history：基于组内文件时间/大小补充说明（不替代上游语义）
    - similar：强调相似≠重复，默认不自动删除
    """
    if not isinstance(group_obj, dict):
        return ""

    category = str(group_obj.get("type") or "")
    files_map = group_obj.get("files") if isinstance(group_obj.get("files"), dict) else {}
    files_list: List[Dict[str, Any]] = [v for v in files_map.values() if isinstance(v, dict)]

    group_id = str(group_obj.get("group_id") or "")
    source_group_id = str(group_obj.get("source_group_id") or "")

    try:
        group_max_mb = float(group_obj.get("group_max_size_mb") or 0.0)
    except Exception:
        group_max_mb = 0.0

    # 收集文件时间信息
    enriched: List[Dict[str, Any]] = []
    for f in files_list:
        p = str(f.get("path") or "")
        if not p:
            continue
        st = _safe_stat_times(p)
        enriched.append(
            {
                "path": p,
                "name": str(f.get("name") or os.path.basename(p)),
                "label": str(f.get("label") or ""),
                # 来自 file_priority_sort.build_priority_ranking：保留过程文件的细分类
                "source_subcategory": str(f.get("source_subcategory") or ""),
                "is_dir": bool(f.get("is_dir")) if f.get("is_dir") is not None else False,
                "size_bytes": int(st.get("size_bytes", 0) or 0),
                "atime": float(st.get("atime", 0.0) or 0.0),
                "mtime": float(st.get("mtime", 0.0) or 0.0),
                "ctime": float(st.get("ctime", 0.0) or 0.0),
            }
        )

    n = len(enriched)
    if n <= 0:
        # 兜底：保持原 delete_reason（如果有）
        return str(group_obj.get("delete_reason") or "")

    # 组内最大文件大小：优先使用 group 字段，其次从文件 size 估计
    if group_max_mb <= 0.0:
        try:
            group_max_mb = round(max(x["size_bytes"] for x in enriched) / (1024 * 1024), 6)
        except Exception:
            group_max_mb = 0.0

    delete_candidates = [x for x in enriched if str(x.get("label")) == "delete"]
    keep_candidates = [x for x in enriched if str(x.get("label")) != "delete"]

    # “最近操作”优先级：atime（访问）> mtime（修改）> ctime（创建/元数据）
    def _recent_key(x: Dict[str, Any]) -> Tuple[float, float, float, str]:
        return (
            float(x.get("atime") or 0.0),
            float(x.get("mtime") or 0.0),
            float(x.get("ctime") or 0.0),
            str(x.get("path") or ""),
        )

    newest = max(enriched, key=_recent_key)

    # 尽量把“建议保留对象”对齐到已有 label（duplicate 阶段通常会标 1 个 keep）
    if keep_candidates:
        keep_best = max(keep_candidates, key=_recent_key)
    else:
        keep_best = newest

    keep_name = keep_best.get("name") or os.path.basename(str(keep_best.get("path") or ""))
    keep_path = str(keep_best.get("path") or "")
    keep_at = _fmt_local_time(float(keep_best.get("atime") or 0.0))
    keep_mt = _fmt_local_time(float(keep_best.get("mtime") or 0.0))
    keep_ct = _fmt_local_time(float(keep_best.get("ctime") or 0.0))

    # base（可能来自上游 analysis/common_desc）
    base = str(group_obj.get("delete_reason") or "").strip()

    if category == "duplicate":
        parts: List[str] = []
        parts.append(f"根据哈希值检测结果，这是一组重复文件，建议保留最近操作过的版本，其余 {len(delete_candidates)} 个文件与保留文件内容完全相同，属于冗余副本，建议删除以释放空间。")
        return "\n".join([p for p in parts if p])

    if category == "process":
        # 直接复用 find_process_files 的 CATEGORY_LABEL / CATEGORY_DELETE_REASON（优先 core.analysis）
        try:
            from core.analysis import find_process_files as m_proc  # type: ignore
        except Exception:
            try:
                import find_process_files as m_proc  # type: ignore
            except Exception:
                try:
                    from document_sort import find_process_files as m_proc  # type: ignore
                except Exception:
                    m_proc = None

        label_map = {}
        reason_map = {}
        if m_proc is not None:
            try:
                label_map = dict(getattr(m_proc, "CATEGORY_LABEL", {}) or {})
            except Exception:
                label_map = {}
            try:
                reason_map = dict(getattr(m_proc, "CATEGORY_DELETE_REASON", {}) or {})
            except Exception:
                reason_map = {}

        subcat = str(group_obj.get("source_subcategory") or "").strip()
        if not subcat:
            subcat = str((enriched[0] if enriched else {}).get("source_subcategory") or "").strip()
        group_label = str(label_map.get(subcat) or "过程文件")

        # base 可能很短/很泛（例如只剩“这是一组过程文件（过程文件）。”），
        # 这里改为：优先保留 base，同时把子类别的标准理由补齐（避免丢失“下载类临时文件…”等关键信息）
        base_reason = str(base or "").strip()
        mapped_reason = str(reason_map.get(subcat) or "").strip()

        parts: List[str] = []
        prefix_line = f"这是一组过程文件（{group_label}）。"
        # 上游 delete_reason 可能已包含同一句前缀，避免重复追加导致“同一句出现两次”
        if not str(base_reason or "").strip().startswith(prefix_line):
            parts.append(prefix_line)
        # base_reason：仅当不是“只有前缀”的空理由时再追加（避免重复）
        if base_reason and base_reason != prefix_line:
            parts.append(base_reason)
        # mapped_reason：如果存在且不在 base_reason 中，则追加
        if mapped_reason and mapped_reason not in base_reason:
            parts.append(mapped_reason)
        # 兜底：若两者都没有，就给一个通用说明
        if not base_reason and not mapped_reason:
            parts.append("过程文件清理建议")

        merged = "\n".join([p for p in parts if p])
        # 兜底：去掉相邻重复行（例如前缀被重复写入两次）
        deduped_lines: List[str] = []
        for raw_ln in str(merged or "").splitlines():
            ln = raw_ln.strip()
            if not ln:
                continue
            if deduped_lines and ln == deduped_lines[-1]:
                continue
            deduped_lines.append(ln)
        return "\n".join(deduped_lines)

    if category == "history":
        parts: List[str] = []
        if base:
            parts.append(base)
        parts.append("这是一组历史文件：通常为旧版本/归档副本，长期未更新且不再作为主要入口文件，建议删除。")
        return "\n".join([p for p in parts if p])

    if category == "trash":
        parts: List[str] = []
        if base:
            parts.append(base)
        parts.append("垃圾桶中的文件，可清空以释放空间。")
        return "\n".join([p for p in parts if p])


def _collect_redundant_file_rows(
    *,
    scan_date: str,
    folder_id: str,
    duplicate_results: List[Dict[str, Any]],
    process_results: List[Dict[str, Any]],
    history_results: List[Dict[str, Any]],
    similar_results: List[Dict[str, Any]],
) -> List[Dict[str, Any]]:
    """
    生成“表 1｜文件级 · 单个冗余文件（.xlsx）”的行数据（不包含 trash）。
    字段：
    - scan_date
    - file_id
    - folder_id
    - file_name（文件名称）
    - folder_type: redundant
    - file_size_mb
    - redundant_category
    """
    # 按优先级写入（duplicate > process > history > similar），避免同一路径多类别重复计数
    labeled: Dict[str, str] = {}
    size_by_path: Dict[str, int] = {}

    def _file_name_from_path(p: str) -> str:
        s = str(p or "").strip()
        if not s:
            return ""
        s2 = s.replace("\\", "/")
        try:
            return s2.split("/")[-1] or s
        except Exception:
            return s

    def _mark(path: str, cat: str, size_bytes: int) -> None:
        if not path:
            return
        ap = _norm_path(path)
        if ap in labeled:
            return
        if cat not in REDUNDANT_CATEGORIES:
            return
        labeled[ap] = cat
        if size_bytes > 0:
            size_by_path[ap] = size_bytes

    # 1) duplicate：只记 suggestion=删除 的文件
    for g in duplicate_results or []:
        for f in (g.get("files") or []) if isinstance(g, dict) else []:
            if not isinstance(f, dict):
                continue
            p = str(f.get("path") or "")
            if not p:
                continue
            if not _suggest_delete(f.get("suggestion")):
                continue
            _mark(p, "duplicate", _get_size_bytes_from_file_obj(f))

    # 2) process：只记 suggestion=删除/清理 的文件
    for g in process_results or []:
        for f in (g.get("files") or []) if isinstance(g, dict) else []:
            if not isinstance(f, dict):
                continue
            p = str(f.get("path") or "")
            if not p:
                continue
            if not _suggest_delete(f.get("suggestion")):
                continue
            _mark(p, "process", _get_size_bytes_from_file_obj(f))

    # 3) history：默认全记（历史文件本身就是“建议归档/清理”）
    for g in history_results or []:
        for f in (g.get("files") or []) if isinstance(g, dict) else []:
            if not isinstance(f, dict):
                continue
            p = str(f.get("path") or "")
            if not p:
                continue
            _mark(p, "history", _get_size_bytes_from_file_obj(f))

    # 4) similar：
    # - 图片/截图类：files[] 里 suggestion=删除 的文件
    # - 文本相似对：不默认计入“冗余删除”
    for item in similar_results or []:
        if not isinstance(item, dict):
            continue
        if isinstance(item.get("files"), list):
            for f in item.get("files") or []:
                if not isinstance(f, dict):
                    continue
                p = str(f.get("path") or "")
                if not p:
                    continue
                if not _suggest_delete(f.get("suggestion")):
                    continue
                _mark(p, "similar", _get_size_bytes_from_file_obj(f))
            continue

        if isinstance(item.get("file1"), dict) and isinstance(item.get("file2"), dict):
            p1 = str((item.get("file1") or {}).get("path") or "")
            p2 = str((item.get("file2") or {}).get("path") or "")
            if not p1 or not p2:
                continue
            # 仅当上游显式给出删除建议时，才计入冗余文件表
            s1 = (item.get("file1") or {}).get("suggestion")
            s2 = (item.get("file2") or {}).get("suggestion")
            if _suggest_delete(s1):
                _mark(p1, "similar", _safe_stat_size_bytes(p1))
            if _suggest_delete(s2):
                _mark(p2, "similar", _safe_stat_size_bytes(p2))
            continue

    rows: List[Dict[str, Any]] = []
    for ap, cat in labeled.items():
        size_b = size_by_path.get(ap)
        if not size_b:
            size_b = _safe_stat_size_bytes(ap)
        # 冗余文件内容 hash（MD5）
        hash_md5 = _safe_md5_file(ap)
        rows.append(
            {
                "scan_date": scan_date,
                "file_id": _file_id_for_path(ap, folder_id=folder_id),
                "folder_id": folder_id,
                "file_name": _file_name_from_path(ap),
                "folder_type": "redundant",
                "file_size_mb": round(_bytes_to_mb(int(size_b or 0)), 6),
                "redundant_category": cat,
                "hash_md5": hash_md5,
            }
        )
    return rows


def _collect_trash_file_rows(
    *,
    scan_date: str,
    folder_id: str,
    trash_results: Optional[List[Dict[str, Any]]] = None,
) -> List[Dict[str, Any]]:
    """
    生成“trash｜文件级 · 垃圾桶文件（.xlsx）”的行数据（仅 trash，不包含 redundant_category）。
    字段：
    - scan_date
    - file_id
    - folder_id
    - file_name（文件名称）
    - folder_type: trash
    - file_size_mb
    - hash_md5
    """

    def _file_name_from_path(p: str) -> str:
        s = str(p or "").strip()
        if not s:
            return ""
        s2 = s.replace("\\", "/")
        try:
            return s2.split("/")[-1] or s
        except Exception:
            return s

    rows: List[Dict[str, Any]] = []
    for g in (trash_results or []):
        if not isinstance(g, dict):
            continue
        for f in (g.get("files") or []):
            if not isinstance(f, dict):
                continue
            p = str(f.get("path") or "")
            if not p:
                continue
            ap = _norm_path(p)
            size_b = _get_size_bytes_from_file_obj(f) or _safe_stat_size_bytes(ap)
            hash_md5 = _safe_md5_file(ap)
            rows.append(
                {
                    "scan_date": scan_date,
                    "file_id": _file_id_for_path(ap, folder_id=folder_id),
                    "folder_id": folder_id,
                    "file_name": _file_name_from_path(ap),
                    "folder_type": "trash",
                    "file_size_mb": round(_bytes_to_mb(int(size_b or 0)), 6),
                    "hash_md5": hash_md5,
                }
            )
    return rows


def _write_xlsx(path: Path, rows: List[Dict[str, Any]], headers: List[str]) -> None:
    if Workbook is None:
        raise RuntimeError("缺少 openpyxl，无法导出 xlsx。请先安装：pip install openpyxl")
    path.parent.mkdir(parents=True, exist_ok=True)
    wb = Workbook()
    ws = wb.active
    ws.title = "Sheet1"
    ws.append(headers)
    for r in rows:
        ws.append([r.get(h, "") for h in headers])
    # 简单自适应列宽（避免过慢：仅按字符串长度粗略估计）
    try:
        for col in ws.columns:
            max_len = 0
            for cell in col:
                v = "" if cell.value is None else str(cell.value)
                if len(v) > max_len:
                    max_len = len(v)
            ws.column_dimensions[col[0].column_letter].width = min(max_len + 2, 60)
    except Exception:
        pass
    wb.save(str(path))


def _compute_folder_total_size_mb(target_paths: List[str]) -> float:
    """递归统计多个目录下所有文件的总大小（MB）"""
    total_bytes = 0
    ignore_dirs = {"logs", "__pycache__", ".git", ".svn", "node_modules"}
    for root_dir in target_paths or []:
        try:
            for root, dirs, files in os.walk(root_dir):
                dirs[:] = [d for d in dirs if d not in ignore_dirs]
                for fn in files:
                    try:
                        fp = os.path.join(root, fn)
                        if os.path.isfile(fp):
                            total_bytes += os.path.getsize(fp)
                    except Exception:
                        pass
        except Exception:
            pass
    return round(float(total_bytes) / (1024.0 * 1024.0), 6)


def export_redundant_data_package(
    *,
    results: Dict[str, Any],
    target_paths: List[str],
    priority_list: List[Dict[str, Any]],
    total_files: int,
    folder_total_size_mb: Optional[float] = None,
    user_id: str = "匿名",
    output_dir: Optional[Path] = None,
    log_callback: Optional[Any] = None,
) -> Optional[Path]:
    """
    分析完成后导出：
    - user_id_YYYYMMDD_HHMMSS_detail_redundant.xlsx
    - user_id_YYYYMMDD_HHMMSS_detail_trash.xlsx
    - user_id_YYYYMMDD_HHMMSS_report.md
    - user_id_YYYYMMDD_HHMMSS_status.json
    - user_id_YYYYMMDD_HHMMSS_summary.json

    同时保留 priority.json / priority.md（供前端/用户阅读决策），并统一带时间戳命名。
    最终将所有生成文件打包为 zip 并返回 zip 路径。
    返回 zip 文件路径，失败时返回 None。
    """
    def log(msg: str) -> None:
        if log_callback:
            try:
                log_callback(msg)
            except Exception:
                pass

    if output_dir is None:
        EXPORT_DIR.mkdir(parents=True, exist_ok=True)
        output_dir = EXPORT_DIR

    started_at = datetime.now()
    ts = started_at.strftime("%Y%m%d_%H%M%S")

    uid_value = (user_id or "").strip() or "匿名"
    # 用户名前缀（用于所有生成文件名）：仅保留字母数字、横线、下划线，最长 48 字符
    safe_prefix = "".join(ch if ch.isalnum() or ch in ("-", "_") else "_" for ch in uid_value)[:48] or "匿名"

    package_dir = output_dir / f"{safe_prefix}_{ts}"
    package_dir.mkdir(parents=True, exist_ok=True)

    try:
        duplicate_results = results.get("duplicate") or []
        process_results = results.get("process") or []
        history_results = results.get("history") or []
        similar_results = results.get("similar") or []
        trash_results = results.get("trash") or []

        target_dirs = [Path(p) for p in target_paths] if target_paths else []
        folder_id = _folder_id_for_paths(target_dirs)
        # 冗余文件夹名称（用于用户阅读；HTML 标题区展示该名称而不是 folder_id）
        try:
            names = [Path(p).name for p in (target_paths or []) if p]
            names = [n for n in names if n]
            if len(names) == 0:
                folder_name = ""
            elif len(names) == 1:
                folder_name = names[0]
            elif len(names) <= 3:
                folder_name = "、".join(names)
            else:
                folder_name = "、".join(names[:3]) + " 等"
        except Exception:
            folder_name = ""
        scan_date = datetime.now().strftime("%Y-%m-%d %H:%M:%S")

        if folder_total_size_mb is None:
            folder_total_size_mb = _compute_folder_total_size_mb(target_paths)

        # trash：文件级 · 垃圾桶文件（不含 redundant_category）
        trash_rows = _collect_trash_file_rows(
            scan_date=scan_date,
            folder_id=folder_id,
            trash_results=trash_results,
        )
        for r in trash_rows:
            r["user_id"] = uid_value
            r["scan_date"] = scan_date

        # 优先级排序结果：以 priority 为最终口径生成“冗余文件表”（避免 suggestion 缺失导致漏记）
        priority_json = package_dir / f"{safe_prefix}_{ts}_priority.json"
        priority_md = package_dir / f"{safe_prefix}_{ts}_priority.md"
        priority_html = package_dir / f"{safe_prefix}_{ts}_priority.html"
        pl = [g for g in (priority_list or []) if isinstance(g, dict) and str(g.get("type") or "").strip().lower() != "trash"]
        for g in pl:
            if isinstance(g, dict):
                g["delete_reason"] = _build_group_delete_reason_from_priority_group(g)

        # 冗余文件表：只要进入 priority 的四类冗余组，文件都计入（keep/delete 都算）
        redundant_rows = _flatten_priority_redundant_files(pl, folder_id=folder_id, only_delete=False)
        for r in redundant_rows:
            r["user_id"] = uid_value
            r["scan_date"] = scan_date
            r["folder_type"] = "redundant"

        redundant_files_n = int(len(redundant_rows))
        redundant_size_mb = round(sum(float(r.get("file_size_mb") or 0.0) for r in redundant_rows), 6)

        priority_payload = {
            "folder_id": folder_id,
            "folder_name": folder_name,
            "user_id": uid_value,
            "scan_time": scan_date,
            "groups": pl,
            "errors": [],
            # 你要的“完整冗余文件表”（与 detail_redundant.xlsx 同口径）
            "redundant_files_n": redundant_files_n,
            "redundant_size_mb": redundant_size_mb,
            "redundant_files_table": redundant_rows,
        }
        _write_json(priority_json, priority_payload)
        _write_text(priority_md, _render_priority_md(priority_payload))
        _write_text(priority_html, _render_priority_html(priority_payload))
        log(f"📄 已生成 {safe_prefix}_{ts}_priority.json / {safe_prefix}_{ts}_priority.md / {safe_prefix}_{ts}_priority.html")

        # 表 1：文件级 · 冗余文件明细（含 group_no）
        detail_xlsx = package_dir / f"{safe_prefix}_{ts}_detail_redundant.xlsx"
        if Workbook is not None:
            headers_redundant = [
                "user_id",
                "scan_date",
                "file_id",
                "folder_id",
                "file_name",
                "group_no",
                "folder_type",
                "file_size_mb",
                "redundant_category",
                "recommend_label",
                "hash_md5",
            ]
            _write_xlsx(detail_xlsx, redundant_rows, headers=headers_redundant)
            log(f"📄 已生成表1: {safe_prefix}_{ts}_detail_redundant.xlsx（冗余文件 {len(redundant_rows)} 条）")

            headers_trash = [
                "user_id",
                "scan_date",
                "file_id",
                "folder_id",
                "file_name",
                "folder_type",
                "file_size_mb",
                "hash_md5",
            ]
            detail_trash_xlsx = package_dir / f"{safe_prefix}_{ts}_detail_trash.xlsx"
            _write_xlsx(detail_trash_xlsx, trash_rows, headers=headers_trash)
            log(f"📄 已生成 {safe_prefix}_{ts}_detail_trash.xlsx（垃圾桶扫描结果 {len(trash_rows)} 条）")
        else:
            log("⚠️ 跳过 xlsx（未安装 openpyxl）")

        # 表 2：文件夹级 · 冗余总数（仅 redundant 四类；trash 单独统计）
        struct = {c: {"count": 0, "size_mb": 0.0} for c in REDUNDANT_CATEGORIES}
        for r in redundant_rows:
            c = str(r.get("redundant_category") or "")
            if c not in struct:
                struct[c] = {"count": 0, "size_mb": 0.0}
            struct[c]["count"] += 1
            try:
                struct[c]["size_mb"] += float(r.get("file_size_mb") or 0.0)
            except Exception:
                pass
        for c in list(struct.keys()):
            struct[c]["size_mb"] = round(float(struct[c]["size_mb"]), 6)

        trash_files_n = int(len(trash_rows))
        trash_size_mb = round(sum(float(r.get("file_size_mb") or 0.0) for r in trash_rows), 6)

        # 推荐清理（按 group_delete_sum_mb 口径：Σ(每组内 label=delete 的 size_mb)）
        # - recommend_clean_groups_n: 有推荐删除量的组数
        # - recommend_clean_groups_mb: 推荐删除总量（MB）
        try:
            recommend_clean_groups_n = int(sum(1 for g in (pl or []) if float(g.get("group_delete_sum_mb") or 0.0) > 0.0))
        except Exception:
            recommend_clean_groups_n = 0
        try:
            recommend_clean_groups_mb = round(sum(float(g.get("group_delete_sum_mb") or 0.0) for g in (pl or [])), 6)
        except Exception:
            recommend_clean_groups_mb = 0.0
        # 同时补充文件级推荐清理口径，便于对账
        try:
            recommend_clean_files = [r for r in (redundant_rows or []) if str(r.get("recommend_label") or "").lower() == "delete"]
        except Exception:
            recommend_clean_files = []
        recommend_clean_files_n = int(len(recommend_clean_files))
        try:
            recommend_clean_files_mb = round(sum(float(r.get("file_size_mb") or 0.0) for r in recommend_clean_files), 6)
        except Exception:
            recommend_clean_files_mb = 0.0

        summary_json = package_dir / f"{safe_prefix}_{ts}_summary.json"
        table2_obj = {
            "user_id": uid_value,
            "scan_time": scan_date,
            "folder_id": folder_id,
            "folder_total_files_n": int(total_files),
            "folder_total_size_mb": float(folder_total_size_mb),
            "redundant_files_n": redundant_files_n,
            "redundant_size_mb": redundant_size_mb,
            "redundant_structure": struct,
            "trash_files_n": trash_files_n,
            "trash_size_mb": trash_size_mb,
            # priority 元数据（便于对账）
            "priority_groups_n": int(len(pl or [])),
            "priority_files_n": int(len(redundant_rows or [])),
            # 推荐清理（组级 / 文件级）
            "recommend_clean_groups_n": recommend_clean_groups_n,
            "recommend_clean_groups_mb": float(recommend_clean_groups_mb),
            "recommend_clean_files_n": recommend_clean_files_n,
            "recommend_clean_files_mb": float(recommend_clean_files_mb),
        }
        _write_json(summary_json, table2_obj)
        log(f"📄 已生成表2: {safe_prefix}_{ts}_summary.json")

        # status.json + report.md（与 analyze_files_week1.py 的输出文件体系对齐）
        def _extract_paths_from_similar(items: List[Dict[str, Any]]) -> Set[str]:
            out: Set[str] = set()
            for it in items or []:
                if not isinstance(it, dict):
                    continue
                if "file1" in it and "file2" in it and isinstance(it.get("file1"), dict) and isinstance(it.get("file2"), dict):
                    p1 = (it.get("file1") or {}).get("path")
                    p2 = (it.get("file2") or {}).get("path")
                    if p1:
                        out.add(_norm_path(str(p1)))
                    if p2:
                        out.add(_norm_path(str(p2)))
                    continue
                files = it.get("files")
                if isinstance(files, list):
                    for f in files:
                        if isinstance(f, dict) and f.get("path"):
                            out.add(_norm_path(str(f["path"])))
            return out

        excluded_paths_final: Set[str] = set()
        excluded_paths_final |= _extract_paths_from_group_results(duplicate_results)
        excluded_paths_final |= _extract_paths_from_group_results(process_results)
        excluded_paths_final |= _extract_paths_from_group_results(history_results)
        excluded_paths_final |= _extract_paths_from_similar(similar_results)
        excluded_paths_final |= _extract_paths_from_group_results(trash_results)

        dup_paths = _extract_paths_from_group_results(duplicate_results)
        proc_paths = _extract_paths_from_group_results(process_results)
        hist_paths = _extract_paths_from_group_results(history_results)
        trash_paths = _extract_paths_from_group_results(trash_results)
        sim_text_pairs = sum(1 for x in (similar_results or []) if isinstance(x, dict) and "file1" in x and "file2" in x)
        sim_image_groups = sum(1 for x in (similar_results or []) if isinstance(x, dict) and "type" in x and "files" in x)

        stats: Dict[str, Any] = {
            "target_dirs": [str(x) for x in target_dirs],
            "started_at": started_at.isoformat(timespec="seconds"),
            "finished_at": datetime.now().isoformat(timespec="seconds"),
            "total_files_scanned_excluding_logs": int(total_files),
            "excluded_files_total_unique": int(len(excluded_paths_final)),
            "stages": {
                "duplicate": {
                    "groups": int(len(duplicate_results or [])),
                    "files": int(len(dup_paths)),
                    "suggest_delete_files": max(0, int(len(dup_paths)) - int(len(duplicate_results or []))),
                },
                "process": {"groups": int(len(process_results or [])), "files": int(len(proc_paths))},
                "history": {"groups": int(len(history_results or [])), "files": int(len(hist_paths))},
                "similar": {"text_pairs": int(sim_text_pairs), "image_groups": int(sim_image_groups)},
                "trash": {"groups": int(len(trash_results or [])), "files": int(len(trash_paths))},
            },
        }

        status_json = package_dir / f"{safe_prefix}_{ts}_status.json"
        _write_json(status_json, stats)
        log(f"📄 已生成 {safe_prefix}_{ts}_status.json")

        report_md = package_dir / f"{safe_prefix}_{ts}_report.md"
        report_md_text = _render_md(
            target_dirs,
            started_at=started_at,
            finished_at=datetime.now(),
            total_files=int(total_files),
            excluded_paths_final=excluded_paths_final,
            duplicate_results=duplicate_results,
            process_results=process_results,
            history_results=history_results,
            similar_results=similar_results,
            errors=[],
            stats=stats,
        )
        _write_text(report_md, report_md_text)
        log(f"📄 已生成 {safe_prefix}_{ts}_report.md")

        # priority.json / priority.md 已在前面生成（同时生成 redundant_files_table）

        # 打包为 zip（zip 文件名也带用户名前缀）
        zip_path = output_dir / f"{safe_prefix}_{ts}.zip"
        with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED) as zf:
            for f in package_dir.iterdir():
                if f.is_file():
                    zf.write(f, f.name)

        # 删除临时目录，仅保留 zip
        import shutil
        try:
            shutil.rmtree(package_dir)
        except Exception:
            pass

        log(f"📦 已打包: {zip_path.name}")
        return zip_path

    except Exception as e:
        log(f"⚠️ 导出数据包失败: {e}")
        import traceback
        log(traceback.format_exc())
        try:
            import shutil
            if package_dir.exists():
                shutil.rmtree(package_dir)
        except Exception:
            pass
        return None


def _to_excluded_path_set(excluded_files: List[Dict[str, Any]]) -> Set[str]:
    s: Set[str] = set()
    for item in excluded_files or []:
        p = item.get("path") if isinstance(item, dict) else None
        if p:
            s.add(_norm_path(str(p)))
    return s


def _extract_paths_from_group_results(results: List[Dict[str, Any]]) -> Set[str]:
    paths: Set[str] = set()
    for g in results or []:
        files = g.get("files")
        if not isinstance(files, list):
            continue
        for f in files:
            if isinstance(f, dict) and f.get("path"):
                paths.add(_norm_path(str(f["path"])))
    return paths


def run_duplicate_across_dirs(
    target_dirs: List[Path],
    *,
    excluded_paths: Optional[Set[str]] = None,
    ignore_dirs: Optional[Set[str]] = None,
    log_callback: Optional[Any] = None,
) -> List[Dict[str, Any]]:
    """
    跨多个根目录执行“重复文件（hash）”分析（与 update/analyze_files.py 逻辑一致）。
    不能逐目录调用 process_directory，否则会漏掉跨文件夹重复。
    使用 get_file_info / compute_md5 / suggest_cleanup_for_duplicates。
    """
    try:
        from core.analysis import find_duplicate_by_hash as m_dup
    except Exception:
        return []

    ex: Set[str] = set()
    if excluded_paths:
        ex = {_norm_path(str(x)) for x in excluded_paths if x}
    ignore_dirs = ignore_dirs or {"logs", "__pycache__", ".git", ".svn", "node_modules"}

    file_infos: List[Dict[str, Any]] = []
    for root in target_dirs:
        for p in _iter_files(Path(root), ignore_dir_names=ignore_dirs):
            sp = str(p)
            if ex and _norm_path(sp) in ex:
                continue
            try:
                info = m_dup.get_file_info(sp)
            except Exception:
                info = None
            if info:
                file_infos.append(info)

    size_groups: Dict[int, List[Dict[str, Any]]] = defaultdict(list)
    for info in file_infos:
        try:
            size_groups[int(info.get("size", 0) or 0)].append(info)
        except Exception:
            continue

    hash_dict: Dict[str, List[Dict[str, Any]]] = defaultdict(list)
    for _size, group in size_groups.items():
        if len(group) < 2:
            continue
        for item in group:
            pth = item.get("path")
            if not pth:
                continue
            try:
                md5 = m_dup.compute_md5(pth)
            except Exception:
                md5 = None
            if md5:
                hash_dict[str(md5)].append(item)

    duplicates = [g for g in hash_dict.values() if len(g) > 1]
    try:
        duplicates.sort(key=lambda g: int(g[0].get("size", 0) or 0), reverse=True)
    except Exception:
        pass

    try:
        result = m_dup.suggest_cleanup_for_duplicates(
            duplicates, inactive_days=180, active_days=30, large_file_mb=20
        ) or []
        return result
    except Exception:
        return []


def run_similar_across_dirs(
    target_dirs: List[Path],
    *,
    excluded_paths: Optional[Set[str]] = None,
    log_callback: Optional[Any] = None,
    recursive: bool = True,
) -> List[Dict[str, Any]]:
    """
    跨多个根目录执行“相似文件（语义/视觉）”分析（与 update/analyze_files.py 逻辑一致）。
    不能逐目录调用 process_directory，否则会漏掉跨文件夹相似。
    """
    try:
        import core.analysis.find_similar_files as m_sim
    except Exception:
        return []

    def log(msg: str) -> None:
        if log_callback:
            try:
                log_callback(msg)
            except Exception:
                pass

    for cache_name in ("IMAGE_ANALYSIS_CACHE", "PHOTO_FEATURE_CACHE", "PHOTO_PHASH_CACHE", "PHOTO_HIST_CACHE"):
        try:
            getattr(m_sim, cache_name).clear()
        except Exception:
            pass

    file_infos_list: List[Dict[str, Any]] = []
    excluded_set = set(excluded_paths or [])
    for d in target_dirs:
        try:
            file_infos_list.extend(
                m_sim.scan_files(d, recursive=recursive, excluded_paths=excluded_set) or []
            )
        except Exception as e:
            log(f"⚠️ 相似文件扫描失败：{d} -> {e}")

    if not file_infos_list:
        return []

    image_results: List[Dict[str, Any]] = []
    try:
        img_exts = set(getattr(m_sim, "IMAGE_EXTENSIONS", set()) or set())
        image_analyzer = getattr(m_sim, "image_analyzer", None)
        images = [f for f in file_infos_list if Path(str(f.get("path") or "")).suffix.lower() in img_exts]

        analyzed_images: List[Dict[str, Any]] = []
        if images and image_analyzer:
            log(f"🖼️ 开始扫描并分析图片（跨目录 BestShot 去重）... (共 {len(images)} 张)")
            for img in images:
                pth = str(img.get("path") or "")
                if not pth:
                    continue
                try:
                    res = m_sim.get_or_run_image_analysis(pth) or {}
                    if not res:
                        continue
                    is_real_photo = not bool(res.get("likely_screenshot", False))
                    if not is_real_photo:
                        try:
                            llm_result = image_analyzer.screenshot_classify_with_llm(res) or {}
                            res["category"] = llm_result.get("category", res.get("category", "saved"))
                            res["app_name"] = llm_result.get("app_name", res.get("app_name", ""))
                            if llm_result.get("suggestion") == "delete":
                                res.setdefault("suggestion", {})
                                res["suggestion"]["delete"] = True
                                res["suggestion"]["reason"] = f"LLM建议删除（{res.get('category','saved')}）"
                        except Exception:
                            res["category"] = res.get("category", "saved") or "saved"
                            res["app_name"] = res.get("app_name", "") or ""
                    if res.get("embedding"):
                        img["embedding"] = res.get("embedding")
                    analyzed_images.append(res)
                except Exception as e:
                    log(f"⚠️ 图片分析失败：{Path(pth).name} -> {e}")

            try:
                real_photos = [r for r in analyzed_images if not bool(r.get("likely_screenshot", False))]
                non_photos = [r for r in analyzed_images if bool(r.get("likely_screenshot", False))]
                m_sim.mark_similar_photos(real_photos, debug=False)
                m_sim.mark_similar_screenshots(non_photos)

                photo_groups: Dict[str, List[Dict[str, Any]]] = {}
                for item in real_photos:
                    if item.get("duplicate_of"):
                        photo_groups.setdefault(str(item["duplicate_of"]), []).append(item)
                for best_path, dups in photo_groups.items():
                    best_item = next((r for r in real_photos if str(r.get("path")) == best_path), None)
                    files_info = [
                        {
                            "path": best_path,
                            "name": Path(best_path).name,
                            "size": int((best_item or {}).get("size", 0) or 0),
                            "mtime": float((best_item or {}).get("mtime", 0) or 0),
                            "suggestion": "保留",
                        }
                    ]
                    for dup in dups:
                        dp = str(dup.get("path") or "")
                        if dp:
                            files_info.append({
                                "path": dp, "name": Path(dp).name,
                                "size": int(dup.get("size", 0) or 0),
                                "mtime": float(dup.get("mtime", 0) or 0),
                                "suggestion": "删除",
                            })
                    image_results.append({"type": "photo_group", "files": files_info, "best_shot": best_path})

                screenshot_groups: Dict[str, List[Dict[str, Any]]] = {}
                for item in non_photos:
                    if item.get("duplicate_of"):
                        screenshot_groups.setdefault(str(item["duplicate_of"]), []).append(item)
                for best_path, dups in screenshot_groups.items():
                    best_item = next((r for r in non_photos if str(r.get("path")) == best_path), None)
                    files_info = [
                        {
                            "path": best_path,
                            "name": Path(best_path).name,
                            "size": int((best_item or {}).get("size", 0) or 0),
                            "mtime": float((best_item or {}).get("mtime", 0) or 0),
                            "suggestion": "保留",
                        }
                    ]
                    for dup in dups:
                        dp = str(dup.get("path") or "")
                        if dp:
                            files_info.append({
                                "path": dp, "name": Path(dp).name,
                                "size": int(dup.get("size", 0) or 0),
                                "mtime": float(dup.get("mtime", 0) or 0),
                                "suggestion": "删除",
                            })
                    image_results.append({"type": "screenshot_dedup_group", "files": files_info, "best_shot": best_path})

                screenshot_by_category: Dict[str, List[Dict[str, Any]]] = {"temporary": [], "reference": [], "saved": [], "memory": []}
                for item in non_photos:
                    if item.get("duplicate_of"):
                        continue
                    sug = item.get("suggestion", {}) if isinstance(item.get("suggestion"), dict) else {}
                    category = str(item.get("category", "saved") or "saved").lower()
                    if category not in screenshot_by_category:
                        category_mapping = {
                            "screenshot": "temporary", "software": "temporary",
                            "flowchart": "reference", "document": "reference",
                            "photo": "memory", "other": "saved",
                        }
                        category = category_mapping.get(category, "saved")
                    is_delete = bool(sug.get("delete", False))
                    ip = str(item.get("path") or "")
                    screenshot_by_category[category].append({
                        "path": ip, "name": Path(ip).name,
                        "size": int(item.get("size", 0) or 0),
                        "mtime": float(item.get("mtime", 0) or 0),
                        "suggestion": "删除" if is_delete else "保留",
                        "reason": str(sug.get("reason", "")) if is_delete else "LLM建议保留",
                    })
                category_labels = {
                    "temporary": "🗑️ 临时类截图（删除倾向90%）",
                    "reference": "📋 参考类截图（删除倾向60%）",
                    "saved": "💾 收藏类截图（删除倾向30%）",
                    "memory": "❓ 记忆类截图（删除倾向10%）",
                }
                for cat in ("temporary", "reference", "saved", "memory"):
                    if screenshot_by_category.get(cat):
                        image_results.append({
                            "type": "screenshot_category",
                            "category": cat,
                            "label": category_labels.get(cat, cat),
                            "files": screenshot_by_category[cat],
                        })
            except Exception as e:
                log(f"⚠️ 图片聚类/汇总失败：{e}")
    except Exception as e:
        log(f"⚠️ 图片相似分析失败：{e}")

    text_results: List[Dict[str, Any]] = []
    try:
        img_exts = set(getattr(m_sim, "IMAGE_EXTENSIONS", set()) or set())
        text_like_files = [f for f in file_infos_list if Path(str(f.get("path") or "")).suffix.lower() not in img_exts]
        if len(text_like_files) >= 2:
            log(f"🔍 正在分析 {len(text_like_files)} 个文本文件的相似度（跨目录）...")
            thr = getattr(m_sim, "SIMILARITY_THRESHOLD", 0.6) or 0.6
            similar_pairs = m_sim.find_similar_file_pairs(text_like_files, thr) or []
        else:
            similar_pairs = []

        if similar_pairs:
            log(f"✅ 找到 {len(similar_pairs)} 对相似文件（跨目录），正在使用大模型分析差异...")
            for i, (file1, file2, similarity) in enumerate(similar_pairs, 1):
                log(f"📊 分析第 {i}/{len(similar_pairs)} 对: {file1.get('name')} <-> {file2.get('name')}")
                analysis = m_sim.analyze_similar_files_with_llm(file1, file2, similarity)
                text_results.append({"file1": file1, "file2": file2, "similarity": similarity, "analysis": analysis})
    except Exception as e:
        log(f"⚠️ 文本相似分析失败：{e}")

    return text_results + image_results


def _filter_group_results_by_excluded_paths(
    results: List[Dict[str, Any]],
    excluded: Set[str],
    *,
    recompute_total_size: bool = True,
) -> List[Dict[str, Any]]:
    """
    过滤形如 {files:[{path,size,mtime,...}], fileSize/file_size_mb,...} 的“组卡片”结果。
    """
    if not results:
        return []
    out: List[Dict[str, Any]] = []
    for g in results:
        files = g.get("files")
        if not isinstance(files, list):
            # 非组结构：原样保留
            out.append(g)
            continue

        kept_files = []
        for f in files:
            if not isinstance(f, dict):
                continue
            p = f.get("path")
            if not p:
                continue
            if _norm_path(str(p)) in excluded:
                continue
            kept_files.append(f)

        if not kept_files:
            continue

        new_g = dict(g)
        new_g["files"] = kept_files

        if recompute_total_size:
            try:
                total_mb = round(sum(int(x.get("size", 0) or 0) for x in kept_files) / (1024 * 1024), 2)
            except Exception:
                total_mb = new_g.get("file_size_mb", new_g.get("fileSize", 0))
            new_g["fileSize"] = total_mb
            new_g["file_size_mb"] = total_mb

        out.append(new_g)
    return out


def _filter_similar_results_by_excluded_paths(results: List[Dict[str, Any]], excluded: Set[str]) -> List[Dict[str, Any]]:
    """
    过滤 find_similar_files.process_directory 返回的混合结构：
    - 文本相似：{file1:{path...}, file2:{path...}, similarity, analysis}
    - 图片/截图：{type:..., files:[{path...},...]} 或 {type:'screenshot_category', files:[...]}
    """
    if not results:
        return []
    out: List[Dict[str, Any]] = []
    for item in results:
        if not isinstance(item, dict):
            continue

        if "file1" in item and "file2" in item and isinstance(item.get("file1"), dict) and isinstance(item.get("file2"), dict):
            p1 = item["file1"].get("path")
            p2 = item["file2"].get("path")
            if p1 and _norm_path(str(p1)) in excluded:
                continue
            if p2 and _norm_path(str(p2)) in excluded:
                continue
            out.append(item)
            continue

        files = item.get("files")
        if isinstance(files, list):
            kept_files = []
            for f in files:
                if not isinstance(f, dict):
                    continue
                p = f.get("path")
                if not p:
                    continue
                if _norm_path(str(p)) in excluded:
                    continue
                kept_files.append(f)
            if not kept_files:
                continue
            # 对“相似组”需要至少2个文件才有意义
            t = item.get("type")
            if t in {"photo_group", "screenshot_dedup_group"} and len(kept_files) < 2:
                continue
            new_item = dict(item)
            new_item["files"] = kept_files
            out.append(new_item)
            continue

        out.append(item)
    return out


def _render_md(
    target_dirs: List[Path],
    *,
    started_at: datetime,
    finished_at: datetime,
    total_files: int,
    excluded_paths_final: Set[str],
    duplicate_results: List[Dict[str, Any]],
    process_results: List[Dict[str, Any]],
    history_results: List[Dict[str, Any]],
    similar_results: List[Dict[str, Any]],
    errors: List[str],
    stats: Dict[str, Any],
) -> str:
    lines: List[str] = []
    lines.append(f"# 文件夹分析报告\n")
    if len(target_dirs) <= 1:
        lines.append(f"- **目标文件夹**：`{str(target_dirs[0])}`" if target_dirs else "- **目标文件夹**：`(空)`")
    else:
        lines.append(f"- **目标文件夹（{len(target_dirs)} 个）**：")
        for d in target_dirs:
            lines.append(f"  - `{str(d)}`")
    lines.append(f"- **开始时间**：{started_at.strftime('%Y-%m-%d %H:%M:%S')}")
    lines.append(f"- **结束时间**：{finished_at.strftime('%Y-%m-%d %H:%M:%S')}")
    lines.append(f"- **扫描到文件数（排除 logs 等目录）**：{total_files}")
    lines.append(f"- **最终被前序链路剔除的文件数（去重后路径数）**：{len(excluded_paths_final)}")
    lines.append("")

    if errors:
        lines.append("## 运行警告/错误\n")
        for e in errors:
            lines.append(f"- {e}")
        lines.append("")

    # 统计
    lines.append("## 统计结果（概要）\n")
    lines.append("```json")
    lines.append(json.dumps(stats, ensure_ascii=False, indent=2))
    lines.append("```")
    lines.append("")

    # 1. 重复文件
    lines.append("## 1) 重复文件（hash 完全相同）\n")
    if not duplicate_results:
        lines.append("- **结果**：未发现重复文件\n")
    else:
        dup_stats = (stats or {}).get("stages", {}).get("duplicate", {}) if isinstance(stats, dict) else {}
        try:
            a_files = int(dup_stats.get("files", 0) or 0)
            x_groups = int(dup_stats.get("groups", 0) or 0)
            suggest_delete = int(dup_stats.get("suggest_delete_files", 0) or 0)
        except Exception:
            x_groups, a_files, suggest_delete = 0, 0, 0
        lines.append(f"- **结果**：发现 {len(duplicate_results)} 组（hash 分组）重复文件")
        lines.append(f"- **统计**：{x_groups} 组重复文件，共 {a_files} 个文件，建议删除 {suggest_delete} 个（a-组数）\n")
        for g in duplicate_results:
            gid = g.get("group_id", "")
            mb = g.get("file_size_mb", g.get("fileSize", ""))
            analysis = g.get("analysis", "")
            lines.append(f"### 重复组 {gid}（约 {mb} MB）\n")
            if analysis:
                lines.append(f"- **说明**：{analysis}")
            files = g.get("files") or []
            for f in files:
                if not isinstance(f, dict):
                    continue
                lines.append(f"- `{f.get('path','')}`  {f.get('suggestion','')}")
            lines.append("")

    # 2. 过程文件
    lines.append("## 2) 过程文件\n")
    if not process_results:
        lines.append("- **结果**：未发现过程文件（或均被前序链路剔除）\n")
    else:
        for g in process_results:
            gid = g.get("group_id", "")
            label = g.get("label", "过程文件")
            mb = g.get("file_size_mb", g.get("fileSize", ""))
            analysis = g.get("analysis", "")
            lines.append(f"### 过程组 {gid}：{label}（约 {mb} MB）\n")
            if analysis:
                lines.append(f"- **说明**：{analysis}")
            files = g.get("files") or []
            for f in files:
                if not isinstance(f, dict):
                    continue
                lines.append(f"- `{f.get('path','')}`  {f.get('suggestion','')}")
            lines.append("")

    # 3. 历史文件
    lines.append("## 3) 历史文件\n")
    if not history_results:
        lines.append("- **结果**：未发现历史文件（或均被前序链路剔除）\n")
    else:
        for g in history_results:
            gid = g.get("group_id", "")
            mb = g.get("file_size_mb", g.get("fileSize", ""))
            analysis = g.get("analysis", "")
            lines.append(f"### 历史组 {gid}（约 {mb} MB）\n")
            if analysis:
                lines.append(f"- **说明**：{analysis}")
            files = g.get("files") or []
            for f in files:
                if not isinstance(f, dict):
                    continue
                lines.append(f"- `{f.get('path','')}`  {f.get('suggestion','')}")
            lines.append("")

    # 4. 相似文件
    lines.append("## 4) 相似文件（语义/视觉）\n")
    if not similar_results:
        lines.append("- **结果**：未发现相似文件（或该步骤未运行/全部被前序链路剔除）\n")
    else:
        # 文本相似对
        text_pairs = [x for x in similar_results if isinstance(x, dict) and "file1" in x and "file2" in x]
        image_like = [x for x in similar_results if isinstance(x, dict) and "type" in x and "files" in x]

        if text_pairs:
            lines.append(f"### 文本相似文件对（{len(text_pairs)} 对）\n")
            for i, item in enumerate(text_pairs, 1):
                f1 = item.get("file1") or {}
                f2 = item.get("file2") or {}
                sim = item.get("similarity", 0.0)
                lines.append(f"#### 相似对 {i}（similarity={sim:.3f}）\n")
                lines.append(f"- 文件1：`{f1.get('path','')}`")
                lines.append(f"- 文件2：`{f2.get('path','')}`")
                analysis = item.get("analysis", "")
                if analysis:
                    lines.append("\n**LLM 分析**：\n")
                    lines.append("```")
                    lines.append(str(analysis))
                    lines.append("```")
                lines.append("")
        else:
            lines.append("### 文本相似文件对\n\n- **结果**：无\n")

        if image_like:
            lines.append(f"### 图片/截图相关结果（{len(image_like)} 组）\n")
            for i, item in enumerate(image_like, 1):
                t = item.get("type", "image")
                label = item.get("label") or item.get("category") or ""
                lines.append(f"#### 图片结果 {i}：{t} {label}\n")
                for f in item.get("files", []) or []:
                    if not isinstance(f, dict):
                        continue
                    reason = f.get("reason", "")
                    sug = f.get("suggestion", "")
                    extra = f"（{reason}）" if reason else ""
                    lines.append(f"- `{f.get('path','')}`  {sug}{extra}")
                lines.append("")
        else:
            lines.append("### 图片/截图相关结果\n\n- **结果**：无\n")

    return "\n".join(lines).strip() + "\n"


def _one_line_reason(s: Any) -> str:
    """
    将 delete_reason 压缩为“一句话”：
    - 去掉换行与多余空白
    - 取第一条非空行
    """
    if s is None:
        return ""
    text = str(s).strip()
    if not text:
        return ""
    for line in text.splitlines():
        t = str(line).strip()
        if t:
            return " ".join(t.split())
    return " ".join(text.split())


def _category_cn(category: str) -> str:
    mapping = {
        "duplicate": "重复文件",
        "process": "过程文件",
        "history": "历史文件",
        "similar": "相似文件",
    }
    return mapping.get(str(category or "").strip().lower(), str(category or ""))


def _label_cn(label: Any) -> str:
    s = str(label or "").strip().lower()
    if s == "keep":
        return "✅ 保留"
    if s == "delete":
        return "🗑 删除"
    if "保留" in s:
        return "✅ 保留"
    if ("删除" in s) or ("清理" in s):
        return "🗑 删除"
    return s or ""


def _render_priority_md(priority_payload: Dict[str, Any]) -> str:
    """
    将 priority.json 渲染为 Markdown（供用户直接阅读/决策）。
    期望输入结构：folder_id, user_id, scan_time, groups, errors

    渲染规则（按用户需求）：
    - 增加 Batch：Batch1（Group1-5）/Batch2（Group6-10）...
    - Batch 下按 Group1/Group2... 展示
    - 去掉：source_group_id、carbon、group_max_size_mb
    - 文件列表增加“文件名称”，并按：文件名称、路径、大小、最后触达时间（YYYY-MM-DD HH:MM:SS）
    - 参数名称使用中文
    """
    def _fmt_num(v: Any, ndigits: int = 6) -> str:
        try:
            if v is None or v == "":
                return ""
            x = float(v)
            return str(round(x, ndigits))
        except Exception:
            return ""

    def _fmt_touch_time(v: Any) -> str:
        """
        输出 YYYY-MM-DD HH:MM:SS（不含时区信息）。
        输入常见为 ISO：2026-01-01T12:34:56Z / 2026-01-01T12:34:56+00:00 / 带毫秒。
        """
        if v is None:
            return ""
        s = str(v).strip()
        if not s:
            return ""
        # epoch seconds
        try:
            if s.isdigit():
                return datetime.fromtimestamp(float(s)).strftime("%Y-%m-%d %H:%M:%S")
        except Exception:
            pass
        t = s.replace("T", " ").strip()
        if t.endswith("Z"):
            t = t[:-1]
        if "+" in t:
            t = t.split("+", 1)[0]
        if "." in t:
            t = t.split(".", 1)[0]
        return t[:19]

    def _file_name_from_path(p: str) -> str:
        s = str(p or "").strip()
        if not s:
            return ""
        s2 = s.replace("\\", "/")
        try:
            return s2.split("/")[-1] or s
        except Exception:
            return s

    def _md_table_escape(s: Any) -> str:
        if s is None:
            return ""
        t = str(s).replace("\n", " ").replace("\r", " ")
        # markdown table 的分隔符是 |，这里做最小转义
        return t.replace("|", "\\|")

    folder_id = str(priority_payload.get("folder_id") or "")
    folder_name = str(priority_payload.get("folder_name") or "")
    user_id = str(priority_payload.get("user_id") or "")
    scan_time = str(priority_payload.get("scan_time") or "")
    groups = priority_payload.get("groups") if isinstance(priority_payload.get("groups"), list) else []
    errors = priority_payload.get("errors") if isinstance(priority_payload.get("errors"), list) else []

    lines: List[str] = []
    lines.append("# 文件清理优先级（priority）\n")
    if user_id:
        lines.append(f"- **用户**：{user_id}")
    if scan_time:
        lines.append(f"- **扫描时间**：{scan_time}")
    if folder_id:
        lines.append(f"- **文件夹ID**：`{folder_id}`")
    lines.append(f"- **分组数**：{len(groups)}")
    lines.append("")

    if errors:
        lines.append("## 错误/警告\n")
        for e in errors:
            lines.append(f"- {e}")
        lines.append("")

    batch_size = 5
    total_groups = len(groups)
    for base in range(0, total_groups, batch_size):
        batch_no = base // batch_size + 1
        start_no = base + 1
        end_no = min(base + batch_size, total_groups)
        lines.append(f"## Batch{batch_no}（Group{start_no}-{end_no}）\n")

        for idx in range(base, end_no):
            g = groups[idx]
            if not isinstance(g, dict):
                continue

            group_no = idx + 1
            cat = str(g.get("type") or "")
            cat_cn = _category_cn(cat)
            is_similar = str(cat or "").strip().lower() == "similar"
            reason = "" if is_similar else _one_line_reason(g.get("delete_reason"))
            files_map = g.get("files") if isinstance(g.get("files"), dict) else {}

            lines.append(f"### Group{group_no}\n")
            # 组ID（保留真实 group_id，便于和前端卡片/日志对齐）
            if g.get("group_id") is not None:
                lines.append(f"- **组ID**：{_md_table_escape(g.get('group_id'))}")
            lines.append(f"- **类型**：{cat_cn}")
            if g.get("source_subcategory"):
                lines.append(f"- **子类别**：{_md_table_escape(g.get('source_subcategory'))}")
            if g.get("file_count") is not None:
                lines.append(f"- **文件数**：{_md_table_escape(g.get('file_count'))}")
            # 相似文件：去掉“删除理由”，改为给每个文件输出差异化解释（见下方表格）
            if not is_similar:
                if reason:
                    lines.append(f"- **删除理由**：{reason}")
                else:
                    lines.append(f"- **删除理由**：")

            lines.append("")
            lines.append("**文件列表**\n")
            if is_similar:
                lines.append("| 文件名称 | 路径 | 大小(MB) | 最后触达时间 | 差异化解释 |")
                lines.append("| --- | --- | --- | --- | --- |")
            else:
                lines.append("| 文件名称 | 路径 | 大小(MB) | 最后触达时间 |")
                lines.append("| --- | --- | --- | --- |")
            if not files_map:
                lines.append("| （空） |  |  |  |" + ("  |" if is_similar else ""))
            else:
                for _fk, f in (files_map or {}).items():
                    if not isinstance(f, dict):
                        continue
                    p = str(f.get("path") or "").strip()
                    if not p:
                        continue
                    name = _file_name_from_path(p)
                    size_mb = _fmt_num(f.get("size_mb"), ndigits=6)
                    touch = _fmt_touch_time(f.get("last_touch_time_iso_utc"))
                    if is_similar:
                        diff = (
                            f.get("detail")
                            or f.get("diff")
                            or f.get("difference")
                            or f.get("unique")
                            or ""
                        )
                        lines.append(
                            "| "
                            + _md_table_escape(name)
                            + " | `"
                            + _md_table_escape(p)
                            + "` | "
                            + _md_table_escape(size_mb)
                            + " | "
                            + _md_table_escape(touch)
                            + " | "
                            + _md_table_escape(diff)
                            + " |"
                        )
                    else:
                        lines.append(
                            "| "
                            + _md_table_escape(name)
                            + " | `"
                            + _md_table_escape(p)
                            + "` | "
                            + _md_table_escape(size_mb)
                            + " | "
                            + _md_table_escape(touch)
                            + " |"
                        )
            lines.append("")

    return "\n".join(lines).strip() + "\n"


def _render_priority_html(priority_payload: Dict[str, Any]) -> str:
    """
    将 priority.json 渲染为更易读的 HTML（可直接浏览器/Chromium“打印为 PDF”）。
    说明：为了跨平台与中文字体兼容，优先走浏览器的 PDF 打印能力，
    这里生成可读性高的 HTML（内联 CSS），不依赖额外 PDF 转换工具。
    """
    import html as _html

    def esc(x: Any) -> str:
        return _html.escape("" if x is None else str(x), quote=True)

    def _fmt_num(v: Any, ndigits: int = 6) -> str:
        try:
            if v is None or v == "":
                return ""
            x = float(v)
            return str(round(x, ndigits))
        except Exception:
            return ""

    def _fmt_touch_time(v: Any) -> str:
        if v is None:
            return ""
        s = str(v).strip()
        if not s:
            return ""
        try:
            if s.isdigit():
                return datetime.fromtimestamp(float(s)).strftime("%Y-%m-%d %H:%M:%S")
        except Exception:
            pass
        t = s.replace("T", " ").strip()
        if t.endswith("Z"):
            t = t[:-1]
        if "+" in t:
            t = t.split("+", 1)[0]
        if "." in t:
            t = t.split(".", 1)[0]
        return t[:19]

    folder_id = str(priority_payload.get("folder_id") or "")
    folder_name = str(priority_payload.get("folder_name") or "")
    user_id = str(priority_payload.get("user_id") or "")
    scan_time = str(priority_payload.get("scan_time") or "")
    groups = priority_payload.get("groups") if isinstance(priority_payload.get("groups"), list) else []
    errors = priority_payload.get("errors") if isinstance(priority_payload.get("errors"), list) else []

    batch_size = 5
    total_groups = len(groups)

    toc_items: List[str] = []
    for base in range(0, total_groups, batch_size):
        batch_no = base // batch_size + 1
        start_no = base + 1
        end_no = min(base + batch_size, total_groups)
        toc_items.append(f'<li><a href="#batch-{batch_no}">Batch {batch_no}（Group {start_no}-{end_no}）</a></li>')

    parts: List[str] = []
    parts.append("<!doctype html>")
    parts.append('<html lang="zh-CN"><head><meta charset="utf-8" />')
    parts.append('<meta name="viewport" content="width=device-width, initial-scale=1" />')
    parts.append("<title>文件脱碳清单</title>")
    parts.append(
        """
<style>
  :root { --fg:#111; --muted:#666; --border:#e5e7eb; --bg:#fff; --codebg:#f6f7f8; --accent:#2563eb; }
  html, body { background: var(--bg); color: var(--fg); }
  body { margin: 0; padding: 32px 18px; font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", "Source Han Sans SC", "Helvetica Neue", Arial, sans-serif; }
  .container { max-width: 980px; margin: 0 auto; }
  h1 { font-size: 28px; margin: 0 0 12px; }
  h2 { font-size: 20px; margin: 28px 0 10px; padding-top: 10px; border-top: 1px solid var(--border); }
  h3 { font-size: 16px; margin: 18px 0 8px; }
  .meta { color: var(--muted); font-size: 13px; line-height: 1.7; margin-bottom: 18px; }
  .meta code { background: var(--codebg); padding: 1px 6px; border-radius: 6px; }
  .toc { background: #fafafa; border: 1px solid var(--border); border-radius: 12px; padding: 14px 16px; }
  .toc h2 { border: 0; padding-top: 0; margin-top: 0; }
  .toc ul { margin: 8px 0 0 18px; }
  .toc a { color: var(--accent); text-decoration: none; }
  .toc a:hover { text-decoration: underline; }
  .warn { background: #fff7ed; border: 1px solid #fed7aa; padding: 12px 14px; border-radius: 12px; margin: 14px 0; }
  .group { border: 1px solid var(--border); border-radius: 12px; padding: 14px 14px 8px; margin: 12px 0; }
  .kv { margin: 0 0 10px; font-size: 13px; color: var(--muted); }
  .kv b { color: var(--fg); font-weight: 600; }
  .reason { margin: 10px 0 6px; font-size: 13px; }
  table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
  th, td { border: 1px solid var(--border); padding: 8px 8px; vertical-align: top; }
  th { background: #f9fafb; text-align: left; font-weight: 600; }
  td code { background: var(--codebg); padding: 1px 6px; border-radius: 6px; word-break: break-all; }
  .muted { color: var(--muted); }
  @media print {
    body { padding: 0; }
    .toc { page-break-after: always; }
    .group { page-break-inside: avoid; }
    a { color: inherit; text-decoration: none; }
  }
</style>
"""
    )
    parts.append("</head><body><div class='container'>")
    parts.append("<h1>文件脱碳清单</h1>")
    parts.append("<div class='meta'>")
    if user_id:
        parts.append(f"<div><b>用户</b>：{esc(user_id)}</div>")
    if scan_time:
        parts.append(f"<div><b>扫描时间</b>：{esc(scan_time)}</div>")
    if folder_name:
        parts.append(f"<div><b>冗余文件夹</b>：{esc(folder_name)}</div>")
    elif folder_id:
        parts.append(f"<div><b>冗余文件夹</b>：<code>{esc(folder_id)}</code></div>")
    parts.append(f"<div><b>分组数</b>：{total_groups}</div>")
    parts.append("</div>")

    if errors:
        parts.append("<div class='warn'><b>错误/警告</b><ul>")
        for e in errors:
            parts.append(f"<li>{esc(e)}</li>")
        parts.append("</ul></div>")

    parts.append("<div class='toc'>")
    parts.append("<h2>目录</h2>")
    parts.append("<ul>" + "".join(toc_items) + "</ul>")
    parts.append("</div>")

    for base in range(0, total_groups, batch_size):
        batch_no = base // batch_size + 1
        start_no = base + 1
        end_no = min(base + batch_size, total_groups)
        parts.append(f"<h2 id='batch-{batch_no}'>Batch {batch_no}（Group {start_no}-{end_no}）</h2>")

        for idx in range(base, end_no):
            g = groups[idx]
            if not isinstance(g, dict):
                continue
            group_no = idx + 1
            cat = str(g.get("type") or "")
            cat_cn = _category_cn(cat)
            is_similar = str(cat or "").strip().lower() == "similar"
            reason = "" if is_similar else _one_line_reason(g.get("delete_reason"))
            files_map = g.get("files") if isinstance(g.get("files"), dict) else {}

            parts.append("<div class='group'>")
            parts.append(f"<h3>Group {group_no}</h3>")
            kvs: List[str] = []
            if g.get("group_id") is not None:
                kvs.append(f"<span><b>组ID</b>：{esc(g.get('group_id'))}</span>")
            kvs.append(f"<span><b>类型</b>：{esc(cat_cn)}</span>")
            if g.get("source_subcategory"):
                kvs.append(f"<span><b>子类别</b>：{esc(g.get('source_subcategory'))}</span>")
            if g.get("file_count") is not None:
                kvs.append(f"<span><b>文件数</b>：{esc(g.get('file_count'))}</span>")
            parts.append("<div class='kv'>" + "　".join(kvs) + "</div>")
            if not is_similar:
                parts.append(f"<div class='reason'><b>删除理由</b>：{esc(reason)}</div>")

            # 文件表格
            if is_similar:
                parts.append("<table><thead><tr>"
                             "<th>文件名称</th><th>路径</th><th>建议</th><th>大小(MB)</th><th>最后触达时间</th><th>差异化解释</th>"
                             "</tr></thead><tbody>")
            else:
                parts.append("<table><thead><tr>"
                             "<th>文件名称</th><th>路径</th><th>建议</th><th>大小(MB)</th><th>最后触达时间</th>"
                             "</tr></thead><tbody>")
            if not files_map:
                parts.append("<tr><td class='muted' colspan='6'>（空）</td></tr>" if is_similar else "<tr><td class='muted' colspan='5'>（空）</td></tr>")
            else:
                for _fk, f in (files_map or {}).items():
                    if not isinstance(f, dict):
                        continue
                    p = str(f.get("path") or "").strip()
                    if not p:
                        continue
                    name = str(f.get("name") or "") or (p.replace("\\", "/").split("/")[-1] if p else "")
                    suggest = _label_cn(f.get("label"))
                    size_mb = _fmt_num(f.get("size_mb"), ndigits=6)
                    touch = _fmt_touch_time(f.get("last_touch_time_iso_utc"))
                    if is_similar:
                        diff = f.get("detail") or f.get("diff") or f.get("difference") or f.get("unique") or ""
                        parts.append(
                            "<tr>"
                            f"<td>{esc(name)}</td>"
                            f"<td><code>{esc(p)}</code></td>"
                            f"<td>{esc(suggest)}</td>"
                            f"<td>{esc(size_mb)}</td>"
                            f"<td>{esc(touch)}</td>"
                            f"<td>{esc(diff)}</td>"
                            "</tr>"
                        )
                    else:
                        parts.append(
                            "<tr>"
                            f"<td>{esc(name)}</td>"
                            f"<td><code>{esc(p)}</code></td>"
                            f"<td>{esc(suggest)}</td>"
                            f"<td>{esc(size_mb)}</td>"
                            f"<td>{esc(touch)}</td>"
                            "</tr>"
                        )
            parts.append("</tbody></table>")
            parts.append("</div>")

    parts.append("</div></body></html>")
    return "\n".join(parts)


def _flatten_priority_redundant_files(
    groups: List[Dict[str, Any]],
    *,
    folder_id: str,
    only_delete: bool = False,
) -> List[Dict[str, Any]]:
    """
    将 priority groups 展开为“冗余文件明细表”（用于导出 xlsx / status.json / priority.json 的汇总表）。

    说明：
    - 以 priority 的 files.label 作为“推荐清理/保留”的字段，但默认 **keep/delete 都计入冗余表**
    - 这样能拿到“进入 priority 的所有冗余文件”，并且可拿到 group 序号（group_id）
    """

    def _file_name_from_path(p: str) -> str:
        s = str(p or "").strip()
        if not s:
            return ""
        s2 = s.replace("\\", "/")
        try:
            return s2.split("/")[-1] or s
        except Exception:
            return s

    out: List[Dict[str, Any]] = []
    for g in groups or []:
        if not isinstance(g, dict):
            continue
        cat = str(g.get("type") or "").strip().lower()
        if cat not in REDUNDANT_CATEGORIES:
            continue
        group_no = str(g.get("group_id") or "").strip()
        files_map = g.get("files") if isinstance(g.get("files"), dict) else {}
        for _fk, f in (files_map or {}).items():
            if not isinstance(f, dict):
                continue
            p = str(f.get("path") or "").strip()
            if not p:
                continue
            label = str(f.get("label") or "").strip().lower()
            if only_delete and label != "delete":
                continue
            ap = _norm_path(p)
            try:
                size_mb = float(f.get("size_mb") or 0.0)
            except Exception:
                size_mb = 0.0
            if not size_mb:
                size_mb = round(_bytes_to_mb(_safe_stat_size_bytes(ap)), 6)
            out.append(
                {
                    "group_no": group_no,  # 卡片组序号（与 priority.json 的 group_id 对齐）
                    "redundant_category": cat,
                    "recommend_label": label or "",
                    "file_id": _file_id_for_path(ap, folder_id=folder_id),
                    "folder_id": folder_id,
                    "file_name": _file_name_from_path(ap),
                    "file_size_mb": round(float(size_mb), 6),
                    "hash_md5": _safe_md5_file(ap),
                }
            )
    return out


def _import_modules() -> Tuple[Any, Any, Any]:
    """
    兼容两种运行方式：
    - 后端包内：from core.analysis import find_xxx
    - 在 document_sort/update 目录下直接运行：import find_xxx 或 from document_sort import find_xxx
    """
    try:
        from core.analysis import find_duplicate_by_hash as m_dup  # type: ignore
        from core.analysis import find_process_files as m_proc  # type: ignore
        from core.analysis import find_history_files as m_hist  # type: ignore
        return m_dup, m_proc, m_hist
    except Exception:
        try:
            import find_duplicate_by_hash as m_dup  # type: ignore
            import find_process_files as m_proc  # type: ignore
            import find_history_files as m_hist  # type: ignore
            return m_dup, m_proc, m_hist
        except Exception:
            from document_sort import find_duplicate_by_hash as m_dup  # type: ignore
            from document_sort import find_process_files as m_proc  # type: ignore
            from document_sort import find_history_files as m_hist  # type: ignore
            return m_dup, m_proc, m_hist


def _import_similar_module() -> Any:
    try:
        import core.analysis.find_similar_files as m_sim  # type: ignore
        return m_sim
    except Exception:
        try:
            import find_similar_files as m_sim  # type: ignore
            return m_sim
        except Exception:
            from document_sort import find_similar_files as m_sim  # type: ignore
            return m_sim


def _run_duplicate_across_dirs(
    m_dup: Any,
    *,
    target_dirs: List[Path],
    ignore_dirs: Set[str],
    excluded_paths: Optional[Iterable[str]] = None,
) -> List[Dict[str, Any]]:
    """
    跨多个根目录执行“重复文件（hash）”分析。
    说明：
    - 不能简单逐目录调用 m_dup.process_directory，否则会漏掉“跨文件夹重复”
    - 这里复用 m_dup.get_file_info / compute_md5 / suggest_cleanup_for_duplicates
    """
    ex: Set[str] = set()
    if excluded_paths:
        try:
            ex = {_norm_path(str(x)) for x in excluded_paths if x}
        except Exception:
            ex = set()

    file_infos: List[Dict[str, Any]] = []
    for root in target_dirs:
        for p in _iter_files(Path(root), ignore_dir_names=ignore_dirs):
            sp = str(p)
            if ex and _norm_path(sp) in ex:
                continue
            try:
                info = m_dup.get_file_info(sp)
            except Exception:
                info = None
            if info:
                file_infos.append(info)

    size_groups: Dict[int, List[Dict[str, Any]]] = defaultdict(list)
    for info in file_infos:
        try:
            size_groups[int(info.get("size", 0) or 0)].append(info)
        except Exception:
            continue

    hash_dict: Dict[str, List[Dict[str, Any]]] = defaultdict(list)
    for _size, group in size_groups.items():
        if len(group) < 2:
            continue
        for item in group:
            pth = item.get("path")
            if not pth:
                continue
            try:
                md5 = m_dup.compute_md5(pth)
            except Exception:
                md5 = None
            if md5:
                hash_dict[str(md5)].append(item)

    duplicates = [g for g in hash_dict.values() if len(g) > 1]
    try:
        duplicates.sort(key=lambda g: int(g[0].get("size", 0) or 0), reverse=True)
    except Exception:
        pass

    try:
        return m_dup.suggest_cleanup_for_duplicates(duplicates, inactive_days=180, active_days=30, large_file_mb=20) or []
    except Exception:
        return []


def _run_similar_across_dirs(
    m_sim: Any,
    *,
    target_dirs: List[Path],
    excluded_paths: Optional[Iterable[str]],
    logger,
    recursive: bool = True,
) -> List[Dict[str, Any]]:
    """
    跨多个根目录执行“相似文件（语义/视觉）”分析。
    说明：
    - 不能逐目录调用 m_sim.process_directory，否则会漏掉“跨文件夹相似”
    - 这里复用 m_sim.scan_files / find_similar_file_pairs / analyze_similar_files_with_llm
      以及图片分析相关的 get_or_run_image_analysis / mark_similar_photos / mark_similar_screenshots
    """
    log = logger

    for cache_name in ("IMAGE_ANALYSIS_CACHE", "PHOTO_FEATURE_CACHE", "PHOTO_PHASH_CACHE", "PHOTO_HIST_CACHE"):
        try:
            getattr(m_sim, cache_name).clear()
        except Exception:
            pass

    file_infos: List[Dict[str, Any]] = []
    for d in target_dirs:
        try:
            file_infos.extend(m_sim.scan_files(d, recursive=recursive, excluded_paths=excluded_paths) or [])
        except Exception as e:
            log(f"⚠️ 相似文件扫描失败：{d} -> {e}")

    if not file_infos:
        return []

    # === 图片分析（跨目录聚类） ===
    image_results: List[Dict[str, Any]] = []
    try:
        img_exts = set(getattr(m_sim, "IMAGE_EXTENSIONS", set()) or set())
        image_analyzer = getattr(m_sim, "image_analyzer", None)
        images = [f for f in file_infos if Path(str(f.get("path") or "")).suffix.lower() in img_exts]

        analyzed_images: List[Dict[str, Any]] = []
        if images and image_analyzer:
            log(f"🖼️ 开始扫描并分析图片（跨目录 BestShot 去重）... (共 {len(images)} 张)")
            for img in images:
                pth = str(img.get("path") or "")
                if not pth:
                    continue
                try:
                    res = m_sim.get_or_run_image_analysis(pth) or {}
                    if not res:
                        continue

                    is_real_photo = not bool(res.get("likely_screenshot", False))
                    if not is_real_photo:
                        try:
                            llm_result = image_analyzer.screenshot_classify_with_llm(res) or {}
                            res["category"] = llm_result.get("category", res.get("category", "saved"))
                            res["app_name"] = llm_result.get("app_name", res.get("app_name", ""))
                            if llm_result.get("suggestion") == "delete":
                                res.setdefault("suggestion", {})
                                res["suggestion"]["delete"] = True
                                res["suggestion"]["reason"] = f"LLM建议删除（{res.get('category','saved')}）"
                        except Exception:
                            res["category"] = res.get("category", "saved") or "saved"
                            res["app_name"] = res.get("app_name", "") or ""

                    if res.get("embedding"):
                        img["embedding"] = res.get("embedding")
                    analyzed_images.append(res)
                except Exception as e:
                    log(f"⚠️ 图片分析失败：{Path(pth).name} -> {e}")

            try:
                real_photos = [r for r in analyzed_images if not bool(r.get("likely_screenshot", False))]
                non_photos = [r for r in analyzed_images if bool(r.get("likely_screenshot", False))]
                m_sim.mark_similar_photos(real_photos, debug=False)
                m_sim.mark_similar_screenshots(non_photos)

                photo_groups: Dict[str, List[Dict[str, Any]]] = {}
                for item in real_photos:
                    if item.get("duplicate_of"):
                        photo_groups.setdefault(str(item["duplicate_of"]), []).append(item)
                for best_path, dups in photo_groups.items():
                    best_item = next((r for r in real_photos if str(r.get("path")) == best_path), None)
                    files_info = [
                        {
                            "path": best_path,
                            "name": Path(best_path).name,
                            "size": int((best_item or {}).get("size", 0) or 0),
                            "mtime": float((best_item or {}).get("mtime", 0) or 0),
                            "suggestion": "保留",
                        }
                    ]
                    for dup in dups:
                        dp = str(dup.get("path") or "")
                        if not dp:
                            continue
                        files_info.append(
                            {"path": dp, "name": Path(dp).name, "size": int(dup.get("size", 0) or 0), "mtime": float(dup.get("mtime", 0) or 0), "suggestion": "删除"}
                        )
                    image_results.append({"type": "photo_group", "files": files_info, "best_shot": best_path})

                screenshot_groups: Dict[str, List[Dict[str, Any]]] = {}
                for item in non_photos:
                    if item.get("duplicate_of"):
                        screenshot_groups.setdefault(str(item["duplicate_of"]), []).append(item)
                for best_path, dups in screenshot_groups.items():
                    best_item = next((r for r in non_photos if str(r.get("path")) == best_path), None)
                    files_info = [
                        {
                            "path": best_path,
                            "name": Path(best_path).name,
                            "size": int((best_item or {}).get("size", 0) or 0),
                            "mtime": float((best_item or {}).get("mtime", 0) or 0),
                            "suggestion": "保留",
                        }
                    ]
                    for dup in dups:
                        dp = str(dup.get("path") or "")
                        if not dp:
                            continue
                        files_info.append(
                            {"path": dp, "name": Path(dp).name, "size": int(dup.get("size", 0) or 0), "mtime": float(dup.get("mtime", 0) or 0), "suggestion": "删除"}
                        )
                    image_results.append({"type": "screenshot_dedup_group", "files": files_info, "best_shot": best_path})

                screenshot_by_category: Dict[str, List[Dict[str, Any]]] = {"temporary": [], "reference": [], "saved": [], "memory": []}
                for item in non_photos:
                    if item.get("duplicate_of"):
                        continue
                    sug = item.get("suggestion", {}) if isinstance(item.get("suggestion", {}), dict) else {}
                    category = str(item.get("category", "saved") or "saved").lower()
                    if category not in screenshot_by_category:
                        category_mapping = {
                            "screenshot": "temporary",
                            "software": "temporary",
                            "flowchart": "reference",
                            "document": "reference",
                            "photo": "memory",
                            "other": "saved",
                        }
                        category = category_mapping.get(category, "saved")
                    is_delete = bool(sug.get("delete", False))
                    ip = str(item.get("path") or "")
                    screenshot_by_category[category].append(
                        {
                            "path": ip,
                            "name": Path(ip).name,
                            "size": int(item.get("size", 0) or 0),
                            "mtime": float(item.get("mtime", 0) or 0),
                            "suggestion": "删除" if is_delete else "保留",
                            "reason": str(sug.get("reason", "")) if is_delete else "LLM建议保留",
                        }
                    )
                category_labels = {
                    "temporary": "🗑️ 临时类截图（删除倾向90%）",
                    "reference": "📋 参考类截图（删除倾向60%）",
                    "saved": "💾 收藏类截图（删除倾向30%）",
                    "memory": "❓ 记忆类截图（删除倾向10%）",
                }
                for cat in ("temporary", "reference", "saved", "memory"):
                    if screenshot_by_category.get(cat):
                        image_results.append({"type": "screenshot_category", "category": cat, "label": category_labels.get(cat, cat), "files": screenshot_by_category[cat]})
            except Exception as e:
                log(f"⚠️ 图片聚类/汇总失败：{e}")
    except Exception as e:
        log(f"⚠️ 图片相似分析失败：{e}")

    # === 文本相似（跨目录） ===
    text_results: List[Dict[str, Any]] = []
    try:
        img_exts = set(getattr(m_sim, "IMAGE_EXTENSIONS", set()) or set())
        text_like_files = [f for f in file_infos if Path(str(f.get("path") or "")).suffix.lower() not in img_exts]
        if len(text_like_files) >= 2:
            log(f"🔍 正在分析 {len(text_like_files)} 个文本文件的相似度（跨目录）...")
            thr = getattr(m_sim, "SIMILARITY_THRESHOLD", 0.6) or 0.6
            similar_pairs = m_sim.find_similar_file_pairs(text_like_files, thr) or []
        else:
            similar_pairs = []

        if similar_pairs:
            log(f"✅ 找到 {len(similar_pairs)} 对相似文件（跨目录），正在使用大模型分析差异...")
            for i, (file1, file2, similarity) in enumerate(similar_pairs, 1):
                log(f"📊 分析第 {i}/{len(similar_pairs)} 对: {file1.get('name')} <-> {file2.get('name')}")
                analysis = m_sim.analyze_similar_files_with_llm(file1, file2, similarity)
                text_results.append({"file1": file1, "file2": file2, "similarity": similarity, "analysis": analysis})
    except Exception as e:
        log(f"⚠️ 文本相似分析失败：{e}")

    return text_results + image_results


def analyze_directory(
    target_dir: Any,
    *,
    output_dir: Optional[Path] = None,
    run_similar: bool = True,
    ignore_dirs: Optional[Set[str]] = None,
    log_callback=None,
    user_id: str = "",
    run_ts: str = "",
    scan_date: str = "",
) -> Tuple[Path, Path, Path, Path, Path, List[Dict[str, Any]]]:
    """
    支持用户一次输入多个文件夹：
    - 四类分析（重复/过程/历史/相似）按“全局串联”执行，跨文件夹联通
    - 但“深度 depth_level”的定义仍以各自原始根文件夹为准（过程/历史阶段通过逐根目录运行实现）
    """
    # 归一化输入为 target_dirs（稳定顺序 + 去重）
    if isinstance(target_dir, (list, tuple, set)):
        raw_dirs = [Path(x) for x in list(target_dir)]
    else:
        raw_dirs = [Path(target_dir)]
    raw_dirs = [d for d in raw_dirs if str(d).strip()]
    if not raw_dirs:
        raise ValueError("未提供要分析的文件夹")
    uniq: Dict[str, Path] = {}
    for d in raw_dirs:
        uniq[_norm_path(str(d))] = d
    target_dirs = [uniq[k] for k in sorted(uniq.keys())]

    started_at = datetime.now()
    scan_date_value = (scan_date or "").strip() or started_at.strftime("%Y-%m-%d %H:%M:%S")
    folder_id = _folder_id_for_paths(target_dirs)
    for d in target_dirs:
        if not d.exists() or not d.is_dir():
            raise ValueError(f"目录不存在或不可访问：{d}")

    ignore_dirs = ignore_dirs or {"logs", "__pycache__", ".git", ".svn"}

    # 用于统计：扫描所有根目录下的文件
    all_files: List[Path] = []
    for d in target_dirs:
        all_files.extend(list(_iter_files(d, ignore_dir_names=ignore_dirs)))
    total_files = len(all_files)

    # 输出目录默认放到“本脚本所在文件夹”下的 logs/，避免污染用户选择的目标目录
    out_dir = Path(output_dir) if output_dir else DEFAULT_LOG_DIR
    out_dir.mkdir(parents=True, exist_ok=True)
    ts = (run_ts or "").strip() or datetime.now().strftime("%Y%m%d_%H%M%S")
    safe_user = (user_id or "").strip() or "匿名"
    safe_user = "".join(ch if ch.isalnum() or ch in ("-", "_") else "_" for ch in safe_user)[:48]
    # 所有输出文件名均带用户名前缀
    md_path = out_dir / f"{safe_user}_analyze_files_{ts}.md"
    json_path = out_dir / f"{safe_user}_analyze_files_stats_{ts}.json"
    summary_json_path = out_dir / f"{safe_user}_{ts}_summary.json"
    detail_redundant_xlsx_path = out_dir / f"{safe_user}_{ts}_detail_redundant.xlsx"
    # 新增：优先级排序输出（便于前端直接展示）
    priority_json_path = out_dir / f"{safe_user}_{ts}_priority.json"
    priority_md_path = out_dir / f"{safe_user}_{ts}_priority.md"

    errors: List[str] = []
    excluded_files: List[Dict[str, Any]] = []
    excluded: Set[str] = set()

    m_dup, m_proc, m_hist = _import_modules()
    logger = log_callback or _safe_print

    # 1) 重复文件（hash）
    duplicate_results: List[Dict[str, Any]] = []
    try:
        duplicate_results = _run_duplicate_across_dirs(m_dup, target_dirs=target_dirs, ignore_dirs=ignore_dirs) or []
    except Exception as e:
        errors.append(f"重复文件分析失败：{e}")
        duplicate_results = []

    dup_paths = _extract_paths_from_group_results(duplicate_results)
    excluded |= dup_paths
    # 用“列表”存储前序命中文件元信息（后续链路按此排除）
    for p in sorted(dup_paths):
        excluded_files.append({"path": p, "stage": "duplicate"})

    # 统计重复文件（按“组”的概念）
    dup_group_count = len(duplicate_results)
    dup_file_count = len(dup_paths)
    dup_suggest_delete = max(0, dup_file_count - dup_group_count)  # 每组保留1个 => 删除 a-组数

    # 2) 过程文件（前序命中不参与后续分析：用过滤视图目录作为输入）
    process_results_raw: List[Dict[str, Any]] = []
    process_results: List[Dict[str, Any]] = []
    try:
        excluded_set = _to_excluded_path_set(excluded_files)
        # 多文件夹：逐根目录执行，确保 depth_level 以原文件夹为根
        merged: List[Dict[str, Any]] = []
        for d in target_dirs:
            merged.extend(
                m_proc.process_directory(
                    d,
                    log_callback=logger,
                    recursive=True,
                    debug=False,
                    excluded_paths=excluded_set,
                )
                or []
            )
        # 统一重编号 group_id，避免多个目录 group_id 冲突
        for i, g in enumerate(merged, start=1):
            if isinstance(g, dict):
                g["group_id"] = i
        process_results_raw = merged
        process_results = merged
    except Exception as e:
        errors.append(f"过程文件分析失败：{e}")
        process_results = []

    proc_paths = _extract_paths_from_group_results(process_results)
    excluded |= proc_paths
    for p in sorted(proc_paths):
        excluded_files.append({"path": p, "stage": "process"})

    # 3) 历史文件（同上：输入过滤）
    history_results_raw: List[Dict[str, Any]] = []
    history_results: List[Dict[str, Any]] = []
    try:
        excluded_set = _to_excluded_path_set(excluded_files)
        # 扫描时递归到子文件夹：max_depth 设大值，避免剪枝
        try:
            rule = m_hist.HistoryRule(max_depth=10**9)
        except Exception:
            rule = None
        merged: List[Dict[str, Any]] = []
        for d in target_dirs:
            merged.extend(
                m_hist.process_directory(
                    d,
                    log_callback=logger,
                    rule=rule,
                    excluded_paths=excluded_set,
                )
                or []
            )
        for i, g in enumerate(merged, start=1):
            if isinstance(g, dict):
                g["group_id"] = i
        history_results_raw = merged
        history_results = merged
    except Exception as e:
        errors.append(f"历史文件分析失败：{e}")
        history_results = []

    hist_paths = _extract_paths_from_group_results(history_results)
    excluded |= hist_paths
    for p in sorted(hist_paths):
        excluded_files.append({"path": p, "stage": "history"})

    # 4) 相似文件（同上：输入过滤）
    similar_results_raw: List[Dict[str, Any]] = []
    similar_results: List[Dict[str, Any]] = []
    if run_similar:
        try:
            m_sim = _import_similar_module()
            excluded_set = _to_excluded_path_set(excluded_files)
            similar_results_raw = _run_similar_across_dirs(
                m_sim,
                target_dirs=target_dirs,
                excluded_paths=excluded_set,
                logger=logger,
                recursive=True,
            )
            similar_results = similar_results_raw or []
        except Exception as e:
            errors.append(f"相似文件分析失败（可能缺少依赖或未配置 API Key）：{e}")
            similar_results = []

    # 统计
    proc_file_count = len(proc_paths)
    hist_file_count = len(hist_paths)
    sim_text_pairs = sum(1 for x in similar_results if isinstance(x, dict) and "file1" in x and "file2" in x)
    sim_image_groups = sum(1 for x in similar_results if isinstance(x, dict) and "type" in x and "files" in x)

    stats: Dict[str, Any] = {
        "target_dirs": [str(x) for x in target_dirs],
        "started_at": started_at.isoformat(timespec="seconds"),
        "finished_at": datetime.now().isoformat(timespec="seconds"),
        "total_files_scanned_excluding_logs": total_files,
        "excluded_files_total_unique": len(excluded),
        "stages": {
            "duplicate": {
                "groups": dup_group_count,
                "files": dup_file_count,
                "suggest_delete_files": dup_suggest_delete,  # a-x（按需求）
            },
            "process": {
                "groups": len(process_results),
                "files": proc_file_count,
            },
            "history": {
                "groups": len(history_results),
                "files": hist_file_count,
            },
            "similar": {
                "text_pairs": sim_text_pairs,
                "image_groups": sim_image_groups,
            },
        },
    }

    finished_at = datetime.now()
    md = _render_md(
        target_dirs,
        started_at=started_at,
        finished_at=finished_at,
        total_files=total_files,
        excluded_paths_final=excluded,
        duplicate_results=duplicate_results,
        process_results=process_results,
        history_results=history_results,
        similar_results=similar_results,
        errors=errors,
        stats=stats,
    )

    _write_text(md_path, md)
    _write_json(json_path, stats)

    uid_value = (user_id or "").strip() or "匿名"

    # === 优先级排序（与 update/analyze_files.py 一致：先输出 priority.json / priority.md，再表1/表2） ===
    priority_list: List[Dict[str, Any]] = []
    try:
        from file_priority_sort import build_priority_ranking  # type: ignore

        priority_list = build_priority_ranking(
            duplicate_results=duplicate_results,
            process_results=process_results,
            history_results=history_results,
            similar_results=similar_results,
            target_dirs=target_dirs,
        )

        # 为每个文件组生成详细 delete_reason（基于真实文件时间信息）
        for g in priority_list or []:
            if not isinstance(g, dict):
                continue
            g["delete_reason"] = _build_group_delete_reason_from_priority_group(g)

        priority_payload = {
            "folder_id": folder_id,
            "user_id": uid_value,
            "scan_time": scan_date_value,
            "groups": priority_list,
            "errors": [],
        }
        _write_json(priority_json_path, priority_payload)
        _write_text(priority_md_path, _render_priority_md(priority_payload))
    except Exception as e:
        err = f"优先级排序输出失败：{e}"
        errors.append(err)
        priority_payload = {
            "folder_id": folder_id,
            "user_id": uid_value,
            "scan_time": scan_date_value,
            "groups": [],
            "errors": [err],
        }
        _write_json(priority_json_path, priority_payload)
        _write_text(priority_md_path, _render_priority_md(priority_payload))

    # === 按你定义的“表 1 / 表 2”导出 ===
    # folder totals（MB，按遍历到的文件口径）
    try:
        folder_total_size_bytes = sum(_safe_stat_size_bytes(str(p)) for p in all_files)
    except Exception:
        folder_total_size_bytes = 0
    folder_total_size_mb = round(_bytes_to_mb(folder_total_size_bytes), 6)

    table1_rows = _collect_redundant_file_rows(
        scan_date=scan_date_value,
        folder_id=folder_id,
        duplicate_results=duplicate_results,
        process_results=process_results,
        history_results=history_results,
        similar_results=similar_results,
    )
    # 增加 user_id 字段
    for r in table1_rows:
        r["user_id"] = uid_value
    headers = [
        "user_id",
        "scan_date",
        "file_id",
        "folder_id",
        "file_name",
        "folder_type",
        "file_size_mb",
        "redundant_category",
        "hash_md5",
    ]
    _write_xlsx(detail_redundant_xlsx_path, table1_rows, headers=headers)

    struct = {c: {"count": 0, "size_mb": 0.0} for c in REDUNDANT_CATEGORIES}
    for r in table1_rows:
        c = str(r.get("redundant_category") or "")
        if c not in struct:
            struct[c] = {"count": 0, "size_mb": 0.0}
        struct[c]["count"] += 1
        try:
            struct[c]["size_mb"] += float(r.get("file_size_mb") or 0.0)
        except Exception:
            pass
    for c in list(struct.keys()):
        struct[c]["size_mb"] = round(float(struct[c]["size_mb"]), 6)

    redundant_files_n = int(len(table1_rows))
    redundant_size_mb = round(sum(float(r.get("file_size_mb") or 0.0) for r in table1_rows), 6)

    table2_obj = {
        "user_id": uid_value,
        "scan_time": scan_date_value,
        "folder_id": folder_id,
        "folder_total_files_n": int(total_files),
        "folder_total_size_mb": float(folder_total_size_mb),
        "redundant_files_n": int(redundant_files_n),
        "redundant_size_mb": float(redundant_size_mb),
        "redundant_structure": struct,
        "priority_json_path": str(priority_json_path),
        "priority_md_path": str(priority_md_path),
    }
    _write_json(summary_json_path, table2_obj)

    return md_path, json_path, summary_json_path, detail_redundant_xlsx_path, priority_json_path, priority_list


def parse_args() -> argparse.Namespace:
    p = argparse.ArgumentParser(description="按链路分析文件夹：重复→过程→历史→相似，并输出 md/json")
    p.add_argument("target_dir", type=str, nargs="+", help="要分析的文件夹（可一次输入多个）")
    p.add_argument("--output-dir", type=str, default="", help="输出目录（默认：本脚本所在文件夹下 logs/）")
    p.add_argument("--skip-similar", action="store_true", help="跳过相似文件分析（避免缺少依赖/API Key 时失败）")
    return p.parse_args()


def main() -> None:
    args = parse_args()
    target_dir = [Path(x) for x in (getattr(args, "target_dir", None) or [])]
    output_dir = Path(args.output_dir) if args.output_dir else None
    md_path, json_path, summary_json_path, detail_redundant_xlsx_path, priority_json_path, priority_list = analyze_directory(
        target_dir,
        output_dir=output_dir,
        run_similar=not bool(getattr(args, "skip_similar", False)),
    )
    _safe_print("分析完成")
    _safe_print(f"Markdown：{md_path}")
    _safe_print(f"统计 JSON：{json_path}")
    _safe_print(f"summary.json：{summary_json_path}")
    _safe_print(f"detail_redundant.xlsx：{detail_redundant_xlsx_path}")
    #_safe_print(f"priority.json：{priority_json_path}")
    # 直接打印排序结果（列表/字典形式，便于你“打印 analyze_directory”看到结果）
    try:
        # 按需求：中文不做转义（存入字典/输出保持原样）
        _safe_print(json.dumps(priority_list, ensure_ascii=False, indent=2))
    except Exception:
        _safe_print(str(priority_list))


if __name__ == "__main__":
    main()

