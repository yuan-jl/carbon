import argparse
import json
import os
import hashlib
from datetime import datetime
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional, Set, Tuple

SCRIPT_DIR = Path(__file__).resolve().parent
DEFAULT_LOG_DIR = SCRIPT_DIR / "logs"

try:
    from openpyxl import Workbook  # type: ignore
except Exception:  # pragma: no cover
    Workbook = None


REDUNDANT_CATEGORIES = ("duplicate", "process", "history", "similar")

_CANCELLED = False


def cancel_current_task() -> None:
    global _CANCELLED
    _CANCELLED = True


def _check_cancel() -> None:
    if _CANCELLED:
        raise RuntimeError("CANCELLED")


def _safe_print(msg: str) -> None:
    try:
        print(msg)
    except UnicodeEncodeError:
        print(msg.encode("utf-8", errors="replace").decode("utf-8", errors="replace"))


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


def _folder_id_for_path(folder_path: Path) -> str:
    # 允许“hash 或 路径 hash”，这里用绝对路径的 sha1
    try:
        p = str(folder_path.resolve())
    except Exception:
        p = str(folder_path)
    return _sha1_hex(_norm_path(p))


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
    生成“表 1｜文件级 · 单个冗余文件（.xlsx）”的行数据。
    字段：
    - scan_date
    - file_id
    - folder_id
    - folder_type: neat
    - file_size_mb
    - redundant_category
    """
    # 按优先级写入（duplicate > process > history > similar），避免同一路径多类别重复计数
    labeled: Dict[str, str] = {}
    size_by_path: Dict[str, int] = {}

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
    # - 文本相似对：选出一份标为冗余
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
            redundant = _choose_redundant_from_pair(p1, p2)
            # pair 结构里通常不带 size 字段：这里用 stat 获取
            _mark(redundant, "similar", _safe_stat_size_bytes(redundant))
            continue

    rows: List[Dict[str, Any]] = []
    for ap, cat in labeled.items():
        size_b = size_by_path.get(ap)
        if not size_b:
            size_b = _safe_stat_size_bytes(ap)
        rows.append(
            {
                "scan_date": scan_date,
                "file_id": _file_id_for_path(ap, folder_id=folder_id),
                "folder_id": folder_id,
                "folder_type": "neat",
                "file_size_mb": round(_bytes_to_mb(int(size_b or 0)), 6),
                "redundant_category": cat,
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
    target_dir: Path,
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
    status: Dict[str, Any],
) -> str:
    lines: List[str] = []
    lines.append(f"# 文件夹分析报告\n")
    lines.append(f"- **目标文件夹**：`{str(target_dir)}`")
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
    lines.append(json.dumps(status, ensure_ascii=False, indent=2))
    lines.append("```")
    lines.append("")

    # 1. 重复文件
    lines.append("## 1) 重复文件（hash 完全相同）\n")
    if not duplicate_results:
        lines.append("- **结果**：未发现重复文件\n")
    else:
        dup_status = (status or {}).get("stages", {}).get("duplicate", {}) if isinstance(status, dict) else {}
        try:
            a_files = int(dup_status.get("files", 0) or 0)
            x_groups = int(dup_status.get("groups", 0) or 0)
            suggest_delete = int(dup_status.get("suggest_delete_files", 0) or 0)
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


def _import_modules() -> Tuple[Any, Any, Any]:
    """
    兼容两种运行方式：
    - 在 document_sort 目录下直接运行：import find_xxx
    - 作为包导入：from document_sort import find_xxx
    """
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
        import find_similar_files as m_sim  # type: ignore
        return m_sim
    except Exception:
        from document_sort import find_similar_files as m_sim  # type: ignore
        return m_sim


def analyze_directory(
    target_dir: Path,
    *,
    output_dir: Optional[Path] = None,
    run_similar: bool = True,
    ignore_dirs: Optional[Set[str]] = None,
    log_callback=None,
    user_id: str = "",
    run_ts: str = "",
    scan_date: str = "",
    dashscope_key: Optional[str] = None,
) -> Tuple[Path, Path, Path, Path]:
    started_at = datetime.now()
    target_dir = Path(target_dir)
    if not target_dir.exists() or not target_dir.is_dir():
        raise ValueError(f"目录不存在或不可访问：{target_dir}")

    ignore_dirs = ignore_dirs or {"logs", "__pycache__", ".git", ".svn"}
    all_files = list(_iter_files(target_dir, ignore_dir_names=ignore_dirs))
    total_files = len(all_files)
    all_norm_map: Dict[str, Path] = {}
    for p in all_files:
        all_norm_map[_norm_path(str(p))] = p

    # 输出目录默认放到“本脚本所在文件夹”下的 logs/，避免污染用户选择的目标目录
    out_dir = Path(output_dir) if output_dir else DEFAULT_LOG_DIR
    out_dir.mkdir(parents=True, exist_ok=True)
    ts = (run_ts or "").strip() or datetime.now().strftime("%Y%m%d_%H%M%S")
    
    safe_user = (user_id or "").strip() or "匿名"
    safe_user = "".join(ch if ch.isalnum() or ch in ("-", "_") else "_" for ch in safe_user)[:48]

    # 按照要求的命名规范：姓名_日期（到秒）_文件类型
    md_path = out_dir / f"{safe_user}_{ts}_report.md"
    json_status_path = out_dir / f"{safe_user}_{ts}_status.json"
    summary_json_path = out_dir / f"{safe_user}_{ts}_summary.json"
    detail_neat_xlsx_path = out_dir / f"{safe_user}_{ts}_detail_neat.xlsx"

    errors: List[str] = []
    excluded_files: List[Dict[str, Any]] = []
    excluded: Set[str] = set()

    m_dup, m_proc, m_hist = _import_modules()
    logger = log_callback or _safe_print

    global _CANCELLED
    _CANCELLED = False

    # 1) 重复文件（hash）
    _check_cancel()
    duplicate_results: List[Dict[str, Any]] = []
    try:
        duplicate_results = m_dup.process_directory(target_dir, log_callback=logger) or []
    except Exception as e:
        if str(e) == "CANCELLED":
            raise
        errors.append(f"重复文件分析失败：{e}")
        duplicate_results = []

    _check_cancel()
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
    _check_cancel()
    process_results_raw: List[Dict[str, Any]] = []
    process_results: List[Dict[str, Any]] = []
    try:
        excluded_set = _to_excluded_path_set(excluded_files)
        # 每个链路扫描都递归到子文件夹（recursive=True）
        process_results_raw = (
            m_proc.process_directory(
                target_dir,
                log_callback=logger,
                recursive=True,
                debug=False,
                excluded_paths=excluded_set,
            )
            or []
        )
        process_results = process_results_raw
    except Exception as e:
        if str(e) == "CANCELLED":
            raise
        errors.append(f"过程文件分析失败：{e}")
        process_results = []

    _check_cancel()
    proc_paths = _extract_paths_from_group_results(process_results)
    excluded |= proc_paths
    for p in sorted(proc_paths):
        excluded_files.append({"path": p, "stage": "process"})

    # 3) 历史文件（同上：输入过滤）
    _check_cancel()
    history_results_raw: List[Dict[str, Any]] = []
    history_results: List[Dict[str, Any]] = []
    try:
        excluded_set = _to_excluded_path_set(excluded_files)
        # 扫描时递归到子文件夹：max_depth 设大值，避免剪枝
        try:
            rule = m_hist.HistoryRule(max_depth=10**9)
        except Exception:
            rule = None
        history_results_raw = (
            m_hist.process_directory(
                target_dir,
                log_callback=logger,
                rule=rule,
                excluded_paths=excluded_set,
            )
            or []
        )
        history_results = history_results_raw
    except Exception as e:
        if str(e) == "CANCELLED":
            raise
        errors.append(f"历史文件分析失败：{e}")
        history_results = []

    _check_cancel()
    hist_paths = _extract_paths_from_group_results(history_results)
    excluded |= hist_paths
    for p in sorted(hist_paths):
        excluded_files.append({"path": p, "stage": "history"})

    # 4) 相似文件（同上：输入过滤）
    _check_cancel()
    similar_results_raw: List[Dict[str, Any]] = []
    similar_results: List[Dict[str, Any]] = []
    if run_similar:
        try:
            m_sim = _import_similar_module()
            excluded_set = _to_excluded_path_set(excluded_files)
            if dashscope_key and hasattr(m_sim, "set_dashscope_key"):
                m_sim.set_dashscope_key(dashscope_key)
            similar_results_raw = (
                m_sim.process_directory(
                    target_dir,
                    log_callback=logger,
                    excluded_paths=excluded_set,
                    recursive=True,
                )
                or []
            )
            similar_results = similar_results_raw
        except Exception as e:
            if str(e) == "CANCELLED":
                raise
            errors.append(f"相似文件分析失败（可能缺少依赖或未配置 API Key）：{e}")
            similar_results = []
    
    _check_cancel()

    # 统计
    proc_file_count = len(proc_paths)
    hist_file_count = len(hist_paths)
    sim_text_pairs = sum(1 for x in similar_results if isinstance(x, dict) and "file1" in x and "file2" in x)
    sim_image_groups = sum(1 for x in similar_results if isinstance(x, dict) and "type" in x and "files" in x)

    status: Dict[str, Any] = {
        "target_dir": str(target_dir),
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
        target_dir,
        started_at=started_at,
        finished_at=finished_at,
        total_files=total_files,
        excluded_paths_final=excluded,
        duplicate_results=duplicate_results,
        process_results=process_results,
        history_results=history_results,
        similar_results=similar_results,
        errors=errors,
        status=status,
    )

    _write_text(md_path, md)
    _write_json(json_status_path, status)

    # === 按你定义的“表 1 / 表 2”导出 ===
    scan_date = (scan_date or "").strip() or started_at.strftime("%Y-%m-%d %H:%M:%S")
    folder_id = _folder_id_for_path(target_dir)

    # folder totals（MB，按遍历到的文件口径）
    try:
        folder_total_size_bytes = sum(_safe_stat_size_bytes(str(p)) for p in all_files)
    except Exception:
        folder_total_size_bytes = 0
    folder_total_size_mb = round(_bytes_to_mb(folder_total_size_bytes), 6)

    uid_value = (user_id or "").strip() or "匿名"
    table1_rows = _collect_redundant_file_rows(
        scan_date=scan_date,
        folder_id=folder_id,
        duplicate_results=duplicate_results,
        process_results=process_results,
        history_results=history_results,
        similar_results=similar_results,
    )
    # 增加 user_id 字段
    for r in table1_rows:
        r["user_id"] = uid_value
    headers = ["user_id", "scan_date", "file_id", "folder_id", "folder_type", "file_size_mb", "redundant_category"]
    _write_xlsx(detail_neat_xlsx_path, table1_rows, headers=headers)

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
        "scan_time": scan_date,
        "folder_id": folder_id,
        "folder_total_files_n": int(total_files),
        "folder_total_size_mb": float(folder_total_size_mb),
        "redundant_files_n": int(redundant_files_n),
        "redundant_size_mb": float(redundant_size_mb),
        "redundant_structure": struct,
    }
    _write_json(summary_json_path, table2_obj)

    return md_path, json_status_path, summary_json_path, detail_neat_xlsx_path


def parse_args() -> argparse.Namespace:
    p = argparse.ArgumentParser(description="按链路分析文件夹：重复→过程→历史→相似，并输出 md/json")
    p.add_argument("target_dir", type=str, help="要分析的文件夹")
    p.add_argument("--output-dir", type=str, default="", help="输出目录（默认：本脚本所在文件夹下 logs/）")
    p.add_argument("--skip-similar", action="store_true", help="跳过相似文件分析（避免缺少依赖/API Key 时失败）")
    return p.parse_args()


def main() -> None:
    args = parse_args()
    target_dir = Path(args.target_dir)
    output_dir = Path(args.output_dir) if args.output_dir else None
    md_path, json_status_path, summary_json_path, detail_neat_xlsx_path = analyze_directory(
        target_dir,
        output_dir=output_dir,
        run_similar=not bool(getattr(args, "skip_similar", False)),
    )
    _safe_print(f"✅ 分析完成")
    _safe_print(f"📄 Markdown：{md_path}")
    _safe_print(f"📊 状态 JSON：{json_status_path}")
    _safe_print(f"📦 summary.json：{summary_json_path}")
    _safe_print(f"📦 detail_neat.xlsx：{detail_neat_xlsx_path}")


if __name__ == "__main__":
    main()

