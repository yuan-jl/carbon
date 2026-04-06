from __future__ import annotations

import os
import hashlib
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

try:
    from core.analysis.semantic_path_scores import score_path as _score_path_semantic
except Exception:
    _score_path_semantic = None

# priority 只用于“待整理文件夹”的清理建议，不应包含垃圾桶（trash）类别
REDUNDANT_CATEGORIES = ("duplicate", "process", "history", "similar")


def _norm_path(p: str) -> str:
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


def _bytes_to_mb(n: int) -> float:
    try:
        return float(n) / (1024.0 * 1024.0)
    except Exception:
        return 0.0


def _sha1_hex(s: str) -> str:
    return hashlib.sha1(s.encode("utf-8", errors="replace")).hexdigest()


def _file_key_for_path(path: str) -> str:
    # 用规范化路径生成稳定 key，避免路径做 dict key 带来的转义/重复问题
    return _sha1_hex(_norm_path(path))


def _get_size_bytes_from_file_obj(file_obj: Dict[str, Any]) -> int:
    for k in ("size", "size_bytes", "bytes"):
        v = file_obj.get(k)
        if v is None:
            continue
        try:
            return int(v)
        except Exception:
            continue
    return 0


def _safe_stat(path: str) -> Tuple[int, float, float]:
    """
    返回 (size_bytes, mtime_ts, ctime_ts)
    """
    try:
        st = os.stat(path)
        return (
            int(getattr(st, "st_size", 0) or 0),
            float(getattr(st, "st_mtime", 0.0) or 0.0),
            float(getattr(st, "st_ctime", 0.0) or 0.0),
        )
    except Exception:
        return 0, 0.0, 0.0


def _safe_iso(ts: float) -> str:
    try:
        if not ts:
            return ""
        return datetime.fromtimestamp(float(ts), tz=timezone.utc).isoformat(timespec="seconds")
    except Exception:
        return ""


def carbon_grade_from_size_mb(size_mb: float) -> str:
    """
    carbon 标签（A-E）：
    - E：> 10MB
    - D：3-10MB
    - C：1-3MB
    - B：0.4-1MB
    - A：<= 0.4MB
    """
    try:
        x = float(size_mb or 0.0)
    except Exception:
        x = 0.0

    if x > 10.0:
        return "E"
    if x >= 3.0:
        return "D"
    if x >= 1.0:
        return "C"
    if x >= 0.4:
        return "B"
    return "A"


CARBON_RANK = {"E": 5, "D": 4, "C": 3, "B": 2, "A": 1}


TYPE_CN = {"duplicate": "重复", "process": "过程", "history": "历史", "similar": "相似"}  # 仅保留备用（当前输出用英文 type）


def score_redundancy_structure(category: str) -> float:
    """
    冗余结构类型维度 Sredundancy（满分 1）：
    按冗余类型区分可删程度，duplicate 最可删，similar 最需谨慎。
    """
    return {
        "duplicate": 1.00,
        "process": 0.75,
        "history": 0.50,
        "similar": 0.25,
    }.get(category, 0.0)


EXT_SCORE: List[Tuple[float, Tuple[str, ...]]] = [
    (1.0, ("jpg", "jpeg", "png", "heic", "webp", "gif", "avif", "jp2")),
    (0.9, ("pdf", "caj", "epub", "xmind")),
    (0.8, ("zip", "rar", "7z", "gz", "bz2", "xz", "tar")),
    (0.7, ("py", "cs", "c", "m", "js", "sh", "ino")),
    (0.6, ("xls", "xlsx", "xlsb", "xlsm", "csv", "csvsv", "numbers", "et")),
    (0.5, ("mov", "mp4", "mkv", "avi")),
    (0.4, ("doc", "docx", "wbk", "dotm", "pages", "one")),
    (0.3, ("txt", "md", "log", "bib", "enw", "yaml", "yml", "rst")),
    (0.2, ("exe", "msi", "dmg", "pkg", "app", "ipa", "apk", "xpi")),
]


def score_file_type_feature(path: str) -> float:
    """
    文件类型特征维度 Stype（满分 1）：
    按扩展名区分可删程度，图片/文档等敏感类型得分高，通用临时类型得分低。
    """
    ext = Path(path).suffix.lower().lstrip(".")
    if not ext:
        return 0.1
    for s, exts in EXT_SCORE:
        if ext in exts:
            return float(s)
    return 0.1


def score_time_feature(last_touch_ts: float, *, now_ts: Optional[float] = None) -> Tuple[float, float]:
    """
    时间特征维度 Stime（满分 1）：
    按未用时间区间划分时间桶，越久未用或刚用过越可删。
    unused_before_delete = now - last_touch

    时间桶    未用时间区间    权重
    R0       ≤ 1 天          1
    R1       2–7 天          0.5
    R2       8–30 天         0.5
    R3       31–90 天        0.5
    R4       91–180 天       0.5
    R5       > 180 天        1

    返回 (score, unused_before_delete_days)
    """
    if now_ts is None:
        now_ts = datetime.now(tz=timezone.utc).timestamp()
    try:
        delta_days = max(0.0, (float(now_ts) - float(last_touch_ts)) / 86400.0)
    except Exception:
        delta_days = 0.0

    if delta_days <= 1.0:
        return 1.0, delta_days
    if 2.0 <= delta_days <= 7.0:
        return 0.5, delta_days
    if 8.0 <= delta_days <= 30.0:
        return 0.5, delta_days
    if 31.0 <= delta_days <= 90.0:
        return 0.5, delta_days
    if 91.0 <= delta_days <= 180.0:
        return 0.5, delta_days
    return 1.0, delta_days


def score_path_depth(path: str, *, target_dirs: Optional[List[Path]] = None) -> float:
    """
    路径层级深度评分 Sdepth（满分 1）：
    文件越浅（靠近根）越可删，得分越高。
    depth 0 -> 1.0, depth 1 -> 0.75, depth 2-3 -> 0.5, depth >= 4 -> 0.25
    """
    try:
        from core.analysis.find_process_files import get_file_depth_relative_to_root
    except Exception:
        def get_file_depth_relative_to_root(file_path: Path, root_dir: Path) -> int:
            try:
                root = root_dir.resolve()
                fp = file_path.resolve()
                rel = fp.relative_to(root)
            except Exception:
                return -1
            parts = rel.parts
            if not parts:
                return 0
            return max(0, len(parts) - 1)

    p = Path(path)
    depth = -1
    for root in (target_dirs or []):
        try:
            d = get_file_depth_relative_to_root(p, Path(root).resolve())
        except Exception:
            d = -1
        if d >= 0:
            depth = d if depth < 0 else min(depth, d)

    if depth < 0:
        try:
            depth = max(0, len(p.parts) - 1)
        except Exception:
            depth = 0

    if depth <= 0:
        return 1.0
    if depth == 1:
        return 0.75
    if depth in (2, 3):
        return 0.5
    return 0.25


def score_path_semantic(path: str, *, target_dirs: Optional[List[Path]] = None) -> float:
    """
    路径语义评分 Ssemantic（满分 1）：
    语义化路径（目录名有明确含义）得分低，语义模糊路径（通用/默认命名）得分高、更可删。
    以 0.6 为语义化路径与语义模糊路径的划分阈值。
    """
    if _score_path_semantic is not None:
        return float(_score_path_semantic(path, target_dirs=target_dirs))
    return 1.0  # 兜底


def score_path_structure(path: str, *, target_dirs: Optional[List[Path]] = None) -> Tuple[float, float, float]:
    """
    路径结构特征维度 Spath（满分 1）：
    Spath = (Sdepth + Ssemantic) / 2
    - Sdepth: 路径层级深度评分（浅层更可删）
    - Ssemantic: 路径语义评分（通用路径更可删）
    返回 (Spath, Sdepth, Ssemantic)
    """
    s_depth = score_path_depth(path, target_dirs=target_dirs)
    s_semantic = score_path_semantic(path, target_dirs=target_dirs)
    s_path = float((s_depth + s_semantic) / 2.0)
    return (s_path, s_depth, s_semantic)


def _quantile(sorted_vals: List[float], q: float) -> float:
    """线性插值分位数（0~1），输入必须为已排序列表。"""
    if not sorted_vals:
        return 0.0
    if q <= 0.0:
        return float(sorted_vals[0])
    if q >= 1.0:
        return float(sorted_vals[-1])
    n = len(sorted_vals)
    if n == 1:
        return float(sorted_vals[0])
    k = (n - 1) * float(q)
    f = int(k)
    c = min(n - 1, f + 1)
    if c == f:
        return float(sorted_vals[f])
    d = float(k - f)
    return float(sorted_vals[f] * (1.0 - d) + sorted_vals[c] * d)


def _clamp01(x: float) -> float:
    try:
        v = float(x)
    except Exception:
        v = 0.0
    if v <= 0.0:
        return 0.0
    if v >= 1.0:
        return 1.0
    return v


def _size_in_grade_score(size_mb: float, *, lower: float, upper: float) -> float:
    """
    第五维：在同一 carbon 档(A-E)内对 size_mb 做 0~1 归一化打分。
    使用 lower/upper 作为下/上界（可用分位数避免极端值）。
    """
    try:
        x = float(size_mb or 0.0)
        lo = float(lower or 0.0)
        hi = float(upper or 0.0)
    except Exception:
        return 0.0

    if hi <= lo:
        return 0.0
    if x <= lo:
        return 0.0
    if x >= hi:
        return 1.0
    return _clamp01((x - lo) / (hi - lo))


def _suggest_delete(suggestion: Any) -> bool:
    if isinstance(suggestion, dict):
        try:
            return bool(suggestion.get("delete"))
        except Exception:
            return False
    s = str(suggestion or "")
    return ("删除" in s) or ("清理" in s) or ("delete" in s.lower())


def _file_label_from_suggestion(suggestion: Any, *, default: str = "keep") -> str:
    """
    文件级 label：keep / delete
    - dict: {'delete': True} => delete
    - 文本包含 保留/keep => keep
    - 文本包含 删除/清理/delete => delete
    """
    if isinstance(suggestion, dict):
        try:
            return "delete" if bool(suggestion.get("delete")) else "keep"
        except Exception:
            return default
    s = str(suggestion or "").lower()
    if ("保留" in s) or ("keep" in s) or ("retain" in s):
        return "keep"
    if ("删除" in s) or ("清理" in s) or ("delete" in s):
        return "delete"
    return default


def _choose_redundant_from_pair(p1: str, p2: str) -> str:
    """
    similar 文本相似对：选出“更可能冗余”的那个。
    规则（与 analyze_files.py 保持一致趋势）：
    - 优先标记更大的那份为冗余
    - 若大小相同，标记 mtime 更旧的那份为冗余
    """
    try:
        s1, m1, _c1 = _safe_stat(p1)
        s2, m2, _c2 = _safe_stat(p2)
        if s1 != s2:
            return p1 if s1 > s2 else p2
        if m1 != m2:
            return p1 if m1 < m2 else p2
    except Exception:
        pass
    return p2


def _build_file_detail(
    *,
    path: str,
    category: str,
    group_id: str,
    group_max_size_bytes: int,
    now_ts: Optional[float] = None,
    target_dirs: Optional[List[Path]] = None,
    prefer_size_bytes: int = 0,
    suggestion: Any = None,
    detail: Any = None,
    include_scores: bool = True,
    source_subcategory: str = "",
    is_dir: bool = False,
) -> Dict[str, Any]:
    size_b, mtime_ts, ctime_ts = _safe_stat(path)
    if prefer_size_bytes > 0:
        size_b = int(prefer_size_bytes)

    # 上次触及时间：max(ctime, mtime)，不使用 atime
    last_touch_ts = max(float(mtime_ts or 0.0), float(ctime_ts or 0.0))
    s_time, unused_days = score_time_feature(last_touch_ts, now_ts=now_ts)
    s_redundancy = score_redundancy_structure(category)
    s_type = score_file_type_feature(path)
    s_path, s_depth, s_semantic = score_path_structure(path, target_dirs=target_dirs)
    total = float(s_redundancy + s_time + s_type + s_path)

    scores_obj: Dict[str, Any]
    if include_scores:
        scores_obj = {
            "Sredundancy": round(float(s_redundancy), 6),
            "Stime": round(float(s_time), 6),
            "Stype": round(float(s_type), 6),
            "Spath": round(float(s_path), 6),
            "Sdepth": round(float(s_depth), 6),
            "Ssemantic": round(float(s_semantic), 6),
            "total": round(float(total), 6),
        }
    else:
        scores_obj = {}

    return {
        "path": str(path),
        "name": Path(path).name,
        "label": _file_label_from_suggestion(suggestion, default=("delete" if category in {"process", "history"} else "keep")),
        "detail": detail if detail is not None else None,
        # process/history 等来源脚本可能携带更细分类（如 archive_container / installer / document_export / downloads）
        "source_subcategory": str(source_subcategory or "") if category in {"process"} else (str(source_subcategory or "") if source_subcategory else ""),
        "is_dir": bool(is_dir),
        "size_mb": round(_bytes_to_mb(int(size_b or 0)), 6),
        "unused_before_delete": round(float(unused_days), 6),
        # 同时保留 ISO 便于调试/展示（如不需要可在前端忽略）
        "last_touch_time_iso_utc": _safe_iso(last_touch_ts),
        "mtime_utc": _safe_iso(mtime_ts),
        "ctime_utc": _safe_iso(ctime_ts),
        "scores": scores_obj,
    }


def _max_total_score(files_map: Dict[str, Dict[str, Any]]) -> float:
    best = 0.0
    for v in (files_map or {}).values():
        scores = v.get("scores") if isinstance(v, dict) else None
        if not isinstance(scores, dict):
            continue
        try:
            best = max(best, float(scores.get("total") or 0.0))
        except Exception:
            continue
    return float(best)


def _sort_files_map(files_map: Dict[str, Dict[str, Any]]) -> Dict[str, Dict[str, Any]]:
    # 组内按得分降序插入（Python 3.7+ dict 保序，前端也更好用）
    def k(item: Tuple[str, Dict[str, Any]]) -> Tuple[float, float, str]:
        _, v = item
        scores = v.get("scores") if isinstance(v, dict) else {}
        try:
            total = float((scores or {}).get("total") or 0.0)
        except Exception:
            total = 0.0
        try:
            mb = float(v.get("size_mb") or 0.0)
        except Exception:
            mb = 0.0
        return (total, mb, str(v.get("path") or ""))

    ordered = sorted((files_map or {}).items(), key=k, reverse=True)
    return {kk: vv for kk, vv in ordered}


def build_priority_ranking(
    *,
    duplicate_results: List[Dict[str, Any]],
    process_results: List[Dict[str, Any]],
    history_results: List[Dict[str, Any]],
    similar_results: List[Dict[str, Any]],
    trash_results: Optional[List[Dict[str, Any]]] = None,
    now_ts: Optional[float] = None,
    target_dirs: Optional[List[Path]] = None,
) -> List[Dict[str, Any]]:
    """
    生成排序后的“文件组”列表：
    - 每组为一个元素
    - 组内 files 为 dict：一个文件一个子 key（hash key），value 为该文件详细信息
    - carbon 分级针对“文件组”（组内最大文件大小）
    - 排序：carbon E->D->C->B->A；同 carbon 内按组内最高用户习惯得分降序

    注意：trash_results 参数仅为兼容旧调用方保留，但 priority 输出**不会**包含 trash 类别。
    """
    groups: List[Dict[str, Any]] = []
    seen: set[str] = set()

    def _parse_similar_pair_analysis(analysis_obj: Any) -> Tuple[str, str, str]:
        """
        解析“相似文件差异分析”的输出。

        新格式（优先）：JSON 字符串或 dict，key 为：
        - 相同描述
        - A差异
        - B差异

        旧格式（兼容）：文本两行
        文件A：...
        文件B：...

        返回 (common, diff_a, diff_b)
        """
        # 1) dict
        if isinstance(analysis_obj, dict):
            common = str(analysis_obj.get("相同描述") or "").strip()
            da = str(analysis_obj.get("A差异") or "").strip()
            db = str(analysis_obj.get("B差异") or "").strip()
            if common or da or db:
                return common, da, db

        # 2) JSON string
        if isinstance(analysis_obj, str):
            s = str(analysis_obj).strip()
        else:
            s = str(analysis_obj or "").strip()
        if not s:
            return "", "", ""

        # 尝试 JSON
        try:
            import json as _json  # 局部引用避免顶层依赖变更

            obj = _json.loads(s)
            if isinstance(obj, dict):
                common = str(obj.get("相同描述") or "").strip()
                da = str(obj.get("A差异") or "").strip()
                db = str(obj.get("B差异") or "").strip()
                if common or da or db:
                    return common, da, db
        except Exception:
            pass

        # 3) 旧格式兜底：两行 A/B
        lines = [x.strip() for x in s.splitlines() if x.strip()]
        a = next((x for x in lines if x.startswith("文件A：") or x.startswith("文件A:")), "")
        b = next((x for x in lines if x.startswith("文件B：") or x.startswith("文件B:")), "")
        if (not a or not b) and len(lines) >= 2:
            a = a or lines[0]
            b = b or lines[1]

        def _strip_prefix(line: str) -> str:
            t = str(line or "").strip()
            for prefix in ("文件A：", "文件A:", "文件B：", "文件B:"):
                if t.startswith(prefix):
                    return t[len(prefix):].strip()
            return t

        return "", _strip_prefix(a), _strip_prefix(b)

    def add_group(
        *,
        category: str,
        group_id: str,
        files: List[Dict[str, Any]],
        group_max_size_bytes: int,
        delete_reason: str = "",
        source_subcategory: str = "",
    ) -> None:
        if not files:
            return
        group_max_mb = _bytes_to_mb(int(group_max_size_bytes or 0))
        carbon = carbon_grade_from_size_mb(group_max_mb)

        files_map: Dict[str, Dict[str, Any]] = {}
        for f in files:
            p = str(f.get("path") or "")
            if not p:
                continue
            ap = _norm_path(p)
            # 全局去重：默认一个路径只出现在一个组里，避免重复计数。
            #
            # 但“过程文件”的两类关键组需要成对展示：
            # - archive_container：压缩包(delete) + 解压目录(keep)
            # - document_export：导出 PDF(delete) + 源文件(keep)
            #
            # 这些组内的 keep 文件若也被其它组命中（例如同时被 downloads 规则命中），
            # 不能因为 seen 去重而丢失，否则会出现“每组只剩一个文件”的错误表现。
            #
            # 因此：process 组内的 keep 文件不受全局 seen 限制；delete 文件仍按 seen 去重。
            label = str(f.get("label") or "")
            is_keep = label == "keep"
            if ap in seen and not (category == "process" and is_keep):
                continue
            # 仅将非 keep 的 process 文件（以及其他类别文件）计入全局 seen
            if not (category == "process" and is_keep):
                seen.add(ap)
            fk = _file_key_for_path(p)
            files_map[fk] = f

        if not files_map:
            return

        files_map = _sort_files_map(files_map)
        best_total = _max_total_score(files_map)
        # 组内推荐删除量（MB）：sum(label=delete 的 size_mb)
        # 口径：Σ（每个 group 内 label=delete 的 size_mb 汇总）
        try:
            group_delete_sum_mb = round(
                sum(
                    float(v.get("size_mb") or 0.0)
                    for v in (files_map or {}).values()
                    if isinstance(v, dict) and str(v.get("label") or "").lower() == "delete"
                ),
                6,
            )
        except Exception:
            group_delete_sum_mb = 0.0

        groups.append(
            {
                # group_id 最终会在排序后重编号为 1..N，这里先保留来源编号
                "source_group_id": str(group_id or ""),
                "type": category,
                # 过程文件：四类子分类（archive_container / installer / document_export / downloads）
                "source_subcategory": str(source_subcategory or ""),
                "carbon": carbon,
                "group_max_size_mb": round(group_max_mb, 6),
                "group_delete_sum_mb": float(group_delete_sum_mb),
                "file_count": int(len(files_map)),
                "group_score_total": round(float(best_total), 6),
                "delete_reason": str(delete_reason or ""),
                "files": files_map,
            }
        )

    # 顺序保持与 analyze_files.py 的“去重优先级”一致
    # 1) duplicate：收集组内所有文件，并给出文件级 label（keep/delete）
    for g in duplicate_results or []:
        if not isinstance(g, dict):
            continue
        fs = g.get("files")
        if not isinstance(fs, list):
            continue
        gid = g.get("group_id", "") or g.get("id", "") or ""
        sizes = [_get_size_bytes_from_file_obj(x) for x in fs if isinstance(x, dict)]
        group_max = max([x for x in sizes if x > 0], default=0)
        files: List[Dict[str, Any]] = []
        for f in fs:
            if not isinstance(f, dict):
                continue
            p = str(f.get("path") or "")
            if not p:
                continue
            files.append(
                _build_file_detail(
                    path=p,
                    category="duplicate",
                    group_id=str(gid),
                    group_max_size_bytes=group_max,
                    now_ts=now_ts,
                    target_dirs=target_dirs,
                    prefer_size_bytes=_get_size_bytes_from_file_obj(f),
                    suggestion=f.get("suggestion"),
                    detail=None,
                )
            )
        add_group(
            category="duplicate",
            group_id=str(gid),
            files=files,
            group_max_size_bytes=group_max,
            delete_reason=str(g.get("delete_reason") or g.get("analysis") or "重复文件"),
        )

    # 2) process：收集组内所有文件（本类通常都是建议删除/清理）
    for g in process_results or []:
        if not isinstance(g, dict):
            continue
        fs = g.get("files")
        if not isinstance(fs, list):
            continue
        gid = g.get("group_id", "") or g.get("id", "") or ""
        # 来源子分类：find_process_files.process_directory 会写入 criteria.category
        src_subcat = ""
        try:
            crit = g.get("criteria") if isinstance(g.get("criteria"), dict) else {}
            src_subcat = str((crit or {}).get("category") or "")
        except Exception:
            src_subcat = ""
        sizes = [_get_size_bytes_from_file_obj(x) for x in fs if isinstance(x, dict)]
        group_max = max([x for x in sizes if x > 0], default=0)
        files = []
        for f in fs:
            if not isinstance(f, dict):
                continue
            p = str(f.get("path") or "")
            if not p:
                continue
            # 过程文件-压缩包类：解压文件夹不需要 scores（空 {}）
            include_scores = True
            try:
                if (f.get("category") == "archive_container") and bool(f.get("is_dir")):
                    include_scores = False
            except Exception:
                include_scores = True
            # 文件级子分类：来自 find_process_files 的 category 字段（archive_container/installer/...）
            file_subcat = ""
            try:
                file_subcat = str(f.get("category") or "")
            except Exception:
                file_subcat = ""
            is_dir = bool(f.get("is_dir")) if isinstance(f, dict) else False
            files.append(
                _build_file_detail(
                    path=p,
                    category="process",
                    group_id=str(gid),
                    group_max_size_bytes=group_max,
                    now_ts=now_ts,
                    target_dirs=target_dirs,
                    prefer_size_bytes=_get_size_bytes_from_file_obj(f),
                    suggestion=f.get("suggestion"),
                    detail=None,
                    include_scores=include_scores,
                    source_subcategory=file_subcat or src_subcat,
                    is_dir=is_dir,
                )
            )
        add_group(
            category="process",
            group_id=str(gid),
            files=files,
            group_max_size_bytes=group_max,
            delete_reason=str(g.get("delete_reason") or g.get("analysis") or g.get("label") or "过程文件"),
            source_subcategory=src_subcat,
        )

    # 3) history：全收
    for g in history_results or []:
        if not isinstance(g, dict):
            continue
        fs = g.get("files")
        if not isinstance(fs, list):
            continue
        gid = g.get("group_id", "") or g.get("id", "") or ""
        sizes = [_get_size_bytes_from_file_obj(x) for x in fs if isinstance(x, dict)]
        group_max = max([x for x in sizes if x > 0], default=0)
        files = []
        for f in fs:
            if not isinstance(f, dict):
                continue
            p = str(f.get("path") or "")
            if not p:
                continue
            files.append(
                _build_file_detail(
                    path=p,
                    category="history",
                    group_id=str(gid),
                    group_max_size_bytes=group_max,
                    now_ts=now_ts,
                    target_dirs=target_dirs,
                    prefer_size_bytes=_get_size_bytes_from_file_obj(f),
                    suggestion=f.get("suggestion"),
                    detail=None,
                )
            )
        add_group(
            category="history",
            group_id=str(gid),
            files=files,
            group_max_size_bytes=group_max,
            delete_reason=str(g.get("delete_reason") or g.get("analysis") or "历史文件"),
        )

    # 3.5) trash：明确不纳入 priority（保留 trash_results 参数仅为兼容旧调用方）

    # 4) similar：图片/截图组（files[]），文本相似对（包含两份文件，给 keep/delete）
    for item in similar_results or []:
        if not isinstance(item, dict):
            continue

        # 图片/截图相似组
        if isinstance(item.get("files"), list):
            fs = item.get("files") or []
            gid = item.get("group_id", "") or item.get("id", "") or item.get("type", "") or ""
            sizes = [_get_size_bytes_from_file_obj(x) for x in fs if isinstance(x, dict)]
            group_max = max([x for x in sizes if x > 0], default=0)
            files = []
            for f in fs:
                if not isinstance(f, dict):
                    continue
                p = str(f.get("path") or "")
                if not p:
                    continue
                files.append(
                    _build_file_detail(
                        path=p,
                        category="similar",
                        group_id=str(gid),
                        group_max_size_bytes=group_max,
                        now_ts=now_ts,
                        target_dirs=target_dirs,
                        prefer_size_bytes=_get_size_bytes_from_file_obj(f),
                        suggestion=f.get("suggestion"),
                        detail=None,
                    )
                )
            add_group(
                category="similar",
                group_id=str(gid),
                files=files,
                group_max_size_bytes=group_max,
                delete_reason=str(item.get("delete_reason") or item.get("label") or item.get("type") or "相似文件"),
            )
            continue

        # 文本相似对
        if isinstance(item.get("file1"), dict) and isinstance(item.get("file2"), dict):
            p1 = str((item.get("file1") or {}).get("path") or "")
            p2 = str((item.get("file2") or {}).get("path") or "")
            if not p1 or not p2:
                continue
            s1, _m1, _c1 = _safe_stat(p1)
            s2, _m2, _c2 = _safe_stat(p2)
            group_max = max(int(s1 or 0), int(s2 or 0))
            gid = item.get("group_id", "") or item.get("id", "") or f"pair:{Path(p1).name}__{Path(p2).name}"
            analysis_obj = item.get("analysis")
            common_desc, diff_a, diff_b = _parse_similar_pair_analysis(analysis_obj)
            # 相似文件不建议删除：两边都 keep，但仍写入 detail 差异说明
            # 关键：detail 绑定到文件本身：
            # - 文件A(p1) 的 detail = A差异
            # - 文件B(p2) 的 detail = B差异
            files = [
                _build_file_detail(
                    path=p1,
                    category="similar",
                    group_id=str(gid),
                    group_max_size_bytes=group_max,
                    now_ts=now_ts,
                    target_dirs=target_dirs,
                    suggestion="保留",
                    detail=(diff_a or None),
                ),
                _build_file_detail(
                    path=p2,
                    category="similar",
                    group_id=str(gid),
                    group_max_size_bytes=group_max,
                    now_ts=now_ts,
                    target_dirs=target_dirs,
                    suggestion="保留",
                    detail=(diff_b or None),
                ),
            ]
            add_group(
                category="similar",
                group_id=str(gid),
                files=files,
                group_max_size_bytes=group_max,
                # 组级 delete_reason：优先用“相同描述”
                delete_reason=str(common_desc or item.get("delete_reason") or "相似文件（差异分析见 detail）"),
            )

    # === 第五维：size_in_grade（按 carbon 档内归一化）===
    # 先收集每个 carbon 档内的 size_mb 分布，用分位数(5%/95%)做上下界，避免极端值压制。
    sizes_by_carbon: Dict[str, List[float]] = {}
    for g in groups:
        carbon = str(g.get("carbon") or "A")
        files_map = g.get("files") if isinstance(g, dict) else None
        if not isinstance(files_map, dict):
            continue
        for f in files_map.values():
            if not isinstance(f, dict):
                continue
            try:
                mb = float(f.get("size_mb") or 0.0)
            except Exception:
                mb = 0.0
            sizes_by_carbon.setdefault(carbon, []).append(mb)

    bounds_by_carbon: Dict[str, Tuple[float, float]] = {}
    for carbon, vals in (sizes_by_carbon or {}).items():
        sv = sorted([float(x) for x in vals if x is not None])
        if not sv:
            bounds_by_carbon[carbon] = (0.0, 0.0)
            continue
        if len(sv) < 5:
            bounds_by_carbon[carbon] = (float(sv[0]), float(sv[-1]))
            continue
        lo = _quantile(sv, 0.05)
        hi = _quantile(sv, 0.95)
        if hi <= lo:
            lo = float(sv[0])
            hi = float(sv[-1])
        bounds_by_carbon[carbon] = (float(lo), float(hi))

    # 回填文件级 scores，并重算 total（五维相加）
    for g in groups:
        carbon = str(g.get("carbon") or "A")
        lo, hi = bounds_by_carbon.get(carbon, (0.0, 0.0))
        files_map = g.get("files") if isinstance(g, dict) else None
        if not isinstance(files_map, dict):
            continue
        for fk, f in list(files_map.items()):
            if not isinstance(f, dict):
                continue
            scores = f.get("scores")
            if not isinstance(scores, dict) or "total" not in scores:
                continue
            try:
                mb = float(f.get("size_mb") or 0.0)
            except Exception:
                mb = 0.0
            s_size = _size_in_grade_score(mb, lower=lo, upper=hi)
            scores["size_in_grade"] = round(float(s_size), 6)
            try:
                r = float(scores.get("Sredundancy") or scores.get("redundancy_profile") or 0.0)
            except Exception:
                r = 0.0
            try:
                t = float(scores.get("Stime") or scores.get("temporal_staleness") or 0.0)
            except Exception:
                t = 0.0
            try:
                ts = float(scores.get("Stype") or scores.get("type_sensitivity") or 0.0)
            except Exception:
                ts = 0.0
            try:
                ls = float(scores.get("Spath") or scores.get("location_semantic") or 0.0)
            except Exception:
                ls = 0.0
            total5 = float(r + t + ts + ls + float(s_size))
            scores["total"] = round(float(total5), 6)
            f["scores"] = scores
            files_map[fk] = f
        g["files"] = _sort_files_map(files_map)
        g["group_score_total"] = round(float(_max_total_score(g["files"])), 6)

    def group_sort_key(g: Dict[str, Any]) -> Tuple[int, float, float, int, str]:
        carbon = str(g.get("carbon") or "A")
        try:
            best = float(g.get("group_score_total") or 0.0)
        except Exception:
            best = 0.0
        try:
            gmax = float(g.get("group_max_size_mb") or 0.0)
        except Exception:
            gmax = 0.0
        try:
            cnt = int(g.get("file_count") or 0)
        except Exception:
            cnt = 0
        gid = str(g.get("group_id") or "")
        return (int(CARBON_RANK.get(carbon, 1)), float(best), float(gmax), int(cnt), gid)

    groups.sort(key=group_sort_key, reverse=True)
    # 组号改为“排序后的顺序”（1..N）
    for i, g in enumerate(groups, start=1):
        g["group_id"] = str(i)
    return groups

