import argparse
import json
import os
import re
import sys
import time
from dataclasses import dataclass
from difflib import SequenceMatcher
from pathlib import Path
from typing import Dict, Iterable, List, Optional, Tuple


# =========================
# 基础配置
# =========================
ARCHIVE_EXTS = {".zip", ".rar", ".7z"}
INSTALLER_EXTS = {".dmg", ".pkg", ".exe", ".msi", ".apk"}
EDITABLE_SOURCE_EXTS = {".docx", ".doc", ".pptx", ".ppt", ".xls", ".xlsx", ".png", ".jpg"}

#
# process_directory 产出用的“分类显示/删除理由”常量
# - analyze_files.py 会读取这两个字典，保证四类过程文件的 label 与 delete_reason 一致
#
CATEGORY_LABEL = {
    "archive_container": "压缩包类",
    "installer": "安装包类",
    "document_export": "文档导出类",
    "downloads": "下载类",
}

CATEGORY_DELETE_REASON = {
    "archive_container": "检测到压缩包已解压且存在对应解压目录，建议保留解压目录，删除压缩包。",
    "installer": "这是一个安装包，通常在安装完成后不再需要；确认已安装/可重新获取后建议删除。",
    "document_export": "存在对应可编辑源文件，导出 PDF 多为中间产物；建议保留源文件，删除导出 PDF。",
    "downloads": "文件为下载类临时文件，确认无引用后建议删除。",
}


@dataclass
class FileInfo:
    path: Path
    name: str
    stem: str
    ext: str
    parent: Path
    size: int
    ctime: float
    mtime: float
    atime: float


def _safe_print(msg: str):
    try:
        print(msg)
    except UnicodeEncodeError:
        enc = getattr(sys.stdout, "encoding", None) or "utf-8"
        try:
            safe_msg = msg.encode(enc, errors="replace").decode(enc, errors="replace")
        except Exception:
            safe_msg = msg.encode("utf-8", errors="replace").decode("utf-8", errors="replace")
        print(safe_msg)


def get_default_download_dirs() -> List[Path]:
    """根据系统推断默认下载目录。"""
    candidates = []
    home = Path.home()
    candidates.append(home / "Downloads")
    candidates.append(home / "下载")

    userprofile = os.environ.get("USERPROFILE")
    if userprofile:
        candidates.append(Path(userprofile) / "Downloads")
        candidates.append(Path(userprofile) / "下载")

    # 只保留存在的路径
    return [p for p in candidates if p.exists()]


def is_under_path(path: Path, root: Path) -> bool:
    try:
        return path.resolve().is_relative_to(root.resolve())
    except Exception:
        # 兼容老版本写法
        try:
            path.resolve().relative_to(root.resolve())
            return True
        except Exception:
            return False


def get_file_depth_relative_to_root(file_path: Path, root_dir: Path) -> int:
    """
    从用户选择的文件夹开始往下计算深度。
    
    定义：depth = 根目录到文件之间经过的子文件夹层数。
    - 文件直接在根目录下 → depth 0
    - 根目录/子目录/文件 → depth 1
    - 根目录/子1/子2/文件 → depth 2
    
    示例：用户选择分析文件夹为 D:/user/Desktop
    - D:/user/Desktop/1.txt           → depth 0
    - D:/user/Desktop/project/2.txt   → depth 1
    - D:/user/Desktop/a/b/3.txt       → depth 2
    """
    try:
        root = root_dir.resolve()
        path = file_path.resolve()
        rel = path.relative_to(root)
    except (ValueError, RuntimeError):
        return -1  # 文件不在 root 下，视为不满足深度条件
    parts = rel.parts
    if not parts:
        return 0
    # 最后一段是文件名，前面全是目录
    return max(0, len(parts) - 1)


def normalize_name(name: str) -> str:
    """去掉符号并统一大小写，用于名称相似度判断。"""
    name = name.lower()
    return re.sub(r"[^0-9a-z\u4e00-\u9fff]+", "", name)


_DATE_PATTERNS = [
    # 20250115 / 2025-01-15 / 2025_1_5 / 2025.01.15
    re.compile(r"20\d{2}[-_\.]?\d{1,2}[-_\.]?\d{1,2}"),
    # 2025Q1 / 2025q4
    re.compile(r"20\d{2}\s*[qQ]\s*[1-4]"),
]
_VERSION_PATTERNS = [
    # v1 / v1.2 / v2025.01
    re.compile(r"^v\d+([._-]\d+)*$", re.IGNORECASE),
    re.compile(r"^(ver|version|rev|release)\d*([._-]\d+)*$", re.IGNORECASE),
    # 1.2.3 / 2025.01.15 等纯数字点分
    re.compile(r"^\d+(\.\d+){1,4}$"),
]
_NOISE_TOKENS = {
    # 英文常见噪声
    "final", "draft", "copy", "temp", "tmp", "new", "untitled",
    "export", "output", "converted", "scan", "scanned",
    # 中文常见噪声
    # 注意：不要把可能具有语义的词（如“归档”）当作噪声剔除，否则会导致相似匹配失败
    "副本", "拷贝", "备份", "最终版", "终版", "草稿", "定稿", "新建", "未命名",
}


def _split_tokens(name: str) -> List[str]:
    """
    将文件名拆成 token：兼容中英文、数字、下划线/空格/括号等，以及 camelCase。
    """
    s = name.strip()
    # camelCase 边界插空格
    s = re.sub(r"([a-z])([A-Z])", r"\1 \2", s)
    # 统一分隔符为空格
    s = re.sub(r"[^\w\u4e00-\u9fff]+", " ", s, flags=re.UNICODE)
    raw = [t for t in s.split() if t]

    # 进一步拆分“中文/英文 + 数字”粘连的 token，例如：归档16、report2025
    tokens: List[str] = []
    for tok in raw:
        parts = re.findall(r"[A-Za-z\u4e00-\u9fff]+|\d+", tok, flags=re.UNICODE)
        tokens.extend(parts if parts else [tok])
    return tokens


def _is_date_like(token: str) -> bool:
    t = token.strip()
    for pat in _DATE_PATTERNS:
        if pat.fullmatch(t) or pat.search(t):
            return True
    return False


def _is_version_like(token: str) -> bool:
    t = token.strip()
    for pat in _VERSION_PATTERNS:
        if pat.fullmatch(t):
            return True
    return False


def _clean_tokens_for_similarity(name: str) -> List[str]:
    tokens = _split_tokens(name)
    cleaned: List[str] = []
    for tok in tokens:
        t = tok.strip().lower()
        if not t:
            continue
        # 去括号包裹的纯数字：(1) / [2]
        if re.fullmatch(r"[\(\[\{]?\d+[\)\]\}]?", t):
            continue
        if _is_date_like(t):
            continue
        if _is_version_like(t):
            continue
        # 回退到上一个版本：纯数字按噪声处理（用于更强的“语义名 + 时间尾巴”匹配）
        if t.isdigit():
            continue
        # 中文 token 也可能是“副本”等
        if t in _NOISE_TOKENS:
            continue
        # 诸如 x64/arm64/win64 这类平台信息通常是噪声
        if re.fullmatch(r"(x64|x86|arm64|amd64|win\d*|mac|linux)", t):
            continue
        cleaned.append(t)
    return cleaned


def _core_string(tokens: List[str]) -> str:
    """
    将 token 合成“核心串”，用于编辑距离；中文/英文统一小写，移除符号。
    """
    if not tokens:
        return ""
    joined = " ".join(tokens)
    return normalize_name(joined)


def name_similarity(a: str, b: str) -> float:
    """
    优化后的文件名相似度：
    - 先移除日期/版本/副本等噪声 token
    - 再综合 token Jaccard + 核心串编辑距离
    """
    ta = _clean_tokens_for_similarity(a)
    tb = _clean_tokens_for_similarity(b)

    ca = _core_string(ta) or normalize_name(a)
    cb = _core_string(tb) or normalize_name(b)
    if not ca or not cb:
        return 0.0

    seq = SequenceMatcher(None, ca, cb).ratio()

    set_a = set(ta)
    set_b = set(tb)
    if not set_a or not set_b:
        token_j = 0.0
    else:
        inter = len(set_a & set_b)
        union = len(set_a | set_b)
        token_j = inter / union if union else 0.0

    # 子串加成：比如“报告” vs “报告更新”
    substr_bonus = 0.0
    if ca in cb or cb in ca:
        substr_bonus = 0.05

    score = 0.6 * seq + 0.4 * token_j + substr_bonus
    return min(1.0, max(0.0, score))


def is_recently_accessed(atime: float, days: int) -> bool:
    return (time.time() - atime) <= days * 86400


def is_recently_accessed_hours(atime: float, hours: float) -> bool:
    return (time.time() - atime) <= hours * 3600


def last_activity_ts_by_mtime_ctime(ctime: float, mtime: float) -> float:
    """
    过程文件判定不再依赖 atime（访问时间）。
    统一用 max(mtime, ctime) 作为“最近活动时间”。
    """
    return max(ctime, mtime)


def is_inactive_for_days_by_mtime_ctime(ctime: float, mtime: float, days: float) -> bool:
    """今天 - 修改日期/创建日期 > N天（用 max(mtime, ctime) 计算）"""
    ts = last_activity_ts_by_mtime_ctime(ctime, mtime)
    return (time.time() - ts) > days * 86400


def opened_within_minutes(ctime: float, atime: float, minutes: int) -> bool:
    if atime < ctime:
        return False
    return (atime - ctime) <= minutes * 60


def recently_used_within_minutes(ctime: float, atime: float, mtime: float, minutes: int) -> bool:
    """创建后短时间内被使用（访问或修改）"""
    # “被使用”的定义：访问时间或修改时间任一满足即可
    threshold = minutes * 60
    ok_access = atime >= ctime and (atime - ctime) <= threshold
    ok_modify = mtime >= ctime and (mtime - ctime) <= threshold
    return ok_access or ok_modify


def list_editable_sources_nearby(file_path: Path, max_siblings: int = 5) -> List[Path]:
    """在同目录或相邻目录寻找可编辑源文件。"""
    candidates = []
    parent = file_path.parent

    # 同目录
    for p in parent.glob("*"):
        if p.is_file() and p.suffix.lower() in EDITABLE_SOURCE_EXTS:
            candidates.append(p)

    # 父目录下的相邻目录（限制数量避免扫描太大）
    parent_parent = parent.parent
    if parent_parent.exists():
        siblings = [d for d in parent_parent.iterdir() if d.is_dir()]
        for d in siblings[:max_siblings]:
            for p in d.glob("*"):
                if p.is_file() and p.suffix.lower() in EDITABLE_SOURCE_EXTS:
                    candidates.append(p)

    return candidates


def find_similar_named_folder(file_path: Path) -> Tuple[Optional[Path], float]:
    """在同一父目录下查找同名/相似文件夹。"""
    parent = file_path.parent
    best_match = None
    best_score = 0.0
    for p in parent.iterdir():
        if p.is_dir():
            score = name_similarity(p.name, file_path.stem)
            if score > best_score:
                best_score = score
                best_match = p
    return best_match, best_score


def build_file_info(path: Path) -> FileInfo:
    st = path.stat()
    return FileInfo(
        path=path,
        name=path.name,
        stem=path.stem,
        ext=path.suffix.lower(),
        parent=path.parent,
        size=st.st_size,
        ctime=st.st_ctime,
        mtime=st.st_mtime,
        atime=st.st_atime,
    )


def evaluate_archive_file(
    info: FileInfo,
    target_dir: Path,
) -> Optional[Dict]:
    if info.ext not in ARCHIVE_EXTS:
        return None

    # 从用户选择的文件夹开始计算深度，必须 <= 3
    depth = get_file_depth_relative_to_root(info.path, target_dir)
    if depth < 0 or depth > 3:
        return None

    folder_match, score = find_similar_named_folder(info.path)
    has_extract_folder = bool(folder_match and score >= 0.9)
    if not has_extract_folder:
        return None

    # 最后条件：大于 1 天未访问（今天 - 修改日期/创建日期 > 1天）
    if not is_inactive_for_days_by_mtime_ctime(info.ctime, info.mtime, 1):
        return None

    return {
        "category": "archive_container",
        "path": str(info.path),
        "evidence": {
            "extract_folder": str(folder_match) if folder_match else "",
            "folder_match_score": round(score, 3),
            "depth_level": depth,
        },
    }


def evaluate_installer_file(
    info: FileInfo,
    target_dir: Path,
) -> Optional[Dict]:
    if info.ext not in INSTALLER_EXTS:
        return None

    # 从用户选择的文件夹开始计算深度，必须 <= 3
    depth = get_file_depth_relative_to_root(info.path, target_dir)
    if depth < 0 or depth > 3:
        return None

    # 最后条件：大于 1 天未访问（今天 - 修改日期/创建日期 > 1天）
    if not is_inactive_for_days_by_mtime_ctime(info.ctime, info.mtime, 1):
        return None

    return {
        "category": "installer",
        "path": str(info.path),
        "evidence": {
            "depth_level": depth,
        },
    }


def evaluate_document_export(
    info: FileInfo,
    target_dir: Path,
) -> Optional[Dict]:
    if info.ext != ".pdf":
        return None

    # 从用户选择的文件夹开始计算深度，必须 <= 3
    depth = get_file_depth_relative_to_root(info.path, target_dir)
    if depth < 0 or depth > 3:
        return None

    # 必要条件：存在相同或相似名称的可编辑源文件
    similar_source = None
    similar_score = 0.0
    sources = list_editable_sources_nearby(info.path)
    for src in sources:
        score = name_similarity(info.stem, src.stem)
        if score > similar_score:
            similar_score = score
            similar_source = src

    if similar_score < 0.9:
        return None

    # 最后条件：大于 3 天未访问（今天 - 修改日期/创建日期 > 3天）
    if not is_inactive_for_days_by_mtime_ctime(info.ctime, info.mtime, 3):
        return None

    return {
        "category": "document_export",
        "path": str(info.path),
        "evidence": {
            "similar_source": str(similar_source) if similar_source else "",
            "name_similarity": round(similar_score, 3),
            "depth_level": depth,
        },
    }


def evaluate_single_use_download(
    info: FileInfo,
    target_dir: Path,
) -> Optional[Dict]:
    if info.ext in ARCHIVE_EXTS or info.ext in INSTALLER_EXTS:
        return None

    # 1. 深度必须为 0（直接在所选目录下）
    depth = get_file_depth_relative_to_root(info.path, target_dir)
    if depth != 0:
        return None

    # 2. 创建时间 >= 修改时间 (ctime >= mtime)
    if info.ctime < info.mtime:
        return None

    # 3. 大于 3 天未活动（今天 - 修改日期/创建日期 > 3天）
    if not is_inactive_for_days_by_mtime_ctime(info.ctime, info.mtime, 3):
        return None

    return {
        "category": "downloads",
        "path": str(info.path),
        "evidence": {
            "depth_level": depth,
            "ctime_mtime_order": "ctime >= mtime",
        },
    }


def scan_files(target_dir: Path, recursive: bool = True) -> List[FileInfo]:
    """扫描目标目录下的文件，默认递归扫描所有子文件夹"""
    if recursive:
        files = [p for p in target_dir.rglob("*") if p.is_file()]
    else:
        files = [p for p in target_dir.iterdir() if p.is_file()]
    return [build_file_info(p) for p in files]


def _norm_path_str(p: Path) -> str:
    try:
        s = str(p.resolve())
    except Exception:
        s = str(p)
    s = os.path.normpath(s)
    try:
        s = os.path.normcase(s)
    except Exception:
        pass
    return s


def find_process_files(
    target_dir: Path,
    recursive: bool = True,
    debug: bool = False,
    excluded_paths: Optional[Iterable[str]] = None,
) -> List[Dict]:
    results: List[Dict] = []
    infos = scan_files(target_dir, recursive=recursive)
    # 扫描完成后，先排除前序链路命中的文件，再进入分析逻辑
    if excluded_paths:
        ex = {os.path.normcase(os.path.normpath(str(x))) for x in excluded_paths if x}
        if ex:
            infos = [info for info in infos if _norm_path_str(info.path) not in ex]
    if debug:
        _safe_print(f"[DEBUG] 目标目录: {target_dir.resolve()}")
        _safe_print(f"[DEBUG] 递归扫描: {'是' if recursive else '否'}")
        _safe_print(f"[DEBUG] 扫描到文件数: {len(infos)}")
        if len(infos) == 0:
            _safe_print("[DEBUG] 未扫描到任何文件（可能目录为空，或只有子文件夹且无文件）")

    root = target_dir.resolve()

    # -------------------------
    # 两段式判定：
    # 1) 先判定 archive_container / installer / document_export
    #    并把“已命中路径（含 keep）”加入 protected_paths
    # 2) 再判定 downloads，并跳过 protected_paths
    #
    # 目的：防止同一路径同时出现在两个子类别（尤其是 document_export 的源文件被 downloads 再命中）。
    # -------------------------
    protected_paths: set[str] = set()
    matched_primary: set[str] = set()

    def _protect_path(p: Optional[Path | str]) -> None:
        if not p:
            return
        try:
            s = os.path.normcase(os.path.normpath(str(p)))
        except Exception:
            s = str(p)
        if s:
            protected_paths.add(s)

    def _mark_primary_hit(info_obj: FileInfo, res_obj: Dict) -> None:
        ap = _norm_path_str(info_obj.path)
        matched_primary.add(ap)
        _protect_path(str(info_obj.path))
        # archive_container: keep 为解压目录
        try:
            if res_obj.get("category") == "archive_container":
                ev = res_obj.get("evidence", {}) or {}
                _protect_path(ev.get("extract_folder"))
        except Exception:
            pass
        # document_export: keep 为相似源文件
        try:
            if res_obj.get("category") == "document_export":
                ev = res_obj.get("evidence", {}) or {}
                _protect_path(ev.get("similar_source"))
        except Exception:
            pass

    # 第一遍：三类 primary
    primary_results: List[Dict] = []
    for info in infos:
        if debug:
            now = time.time()
            cdt = time.strftime("%Y-%m-%d %H:%M:%S", time.localtime(info.ctime))
            mdt = time.strftime("%Y-%m-%d %H:%M:%S", time.localtime(info.mtime))
            adt = time.strftime("%Y-%m-%d %H:%M:%S", time.localtime(info.atime))
            dm_min = (info.mtime - info.ctime) / 60.0
            last_ts = last_activity_ts_by_mtime_ctime(info.ctime, info.mtime)
            last_dt = time.strftime("%Y-%m-%d %H:%M:%S", time.localtime(last_ts))
            inactive_days = (now - last_ts) / 86400.0
            depth = get_file_depth_relative_to_root(info.path, root)
            _safe_print(
                f"\n[DEBUG] {info.path}\n"
                f"  ctime={cdt}  mtime={mdt}  atime={adt}\n"
                f"  last_activity(ctime/mtime)={last_dt}  inactive={inactive_days:.2f}d  (mtime-ctime)={dm_min:.2f}min\n"
                f"  depth_level={depth}  (must_be<=3={'Y' if 0 <= depth <= 3 else 'N'})"
            )

        # 1) 压缩包类
        res = evaluate_archive_file(info, root)
        if res:
            primary_results.append(res)
            _mark_primary_hit(info, res)
        elif debug and info.ext in ARCHIVE_EXTS:
            depth = get_file_depth_relative_to_root(info.path, root)
            folder_match, score = find_similar_named_folder(info.path)
            _safe_print(
                f"  [archive_container] depth_level={depth}  depth_<=3={'Y' if 0 <= depth <= 3 else 'N'} "
                f"folder_match_score={score:.3f} "
                f"has_folder={'Y' if (folder_match and score >= 0.9) else 'N'} "
                f"inactive_>1d={'Y' if is_inactive_for_days_by_mtime_ctime(info.ctime, info.mtime, 1) else 'N'}"
            )

        if res:
            continue

        # 2) 安装包类
        res = evaluate_installer_file(info, root)
        if res:
            primary_results.append(res)
            _mark_primary_hit(info, res)
        elif debug and info.ext in INSTALLER_EXTS:
            depth = get_file_depth_relative_to_root(info.path, root)
            _safe_print(
                f"  [installer] depth_level={depth}  depth_<=3={'Y' if 0 <= depth <= 3 else 'N'} "
                f"inactive_>1d={'Y' if is_inactive_for_days_by_mtime_ctime(info.ctime, info.mtime, 1) else 'N'}"
            )

        if res:
            continue

        # 3) 文档导出类
        res = evaluate_document_export(info, root)
        if res:
            primary_results.append(res)
            _mark_primary_hit(info, res)
        elif debug and info.ext == ".pdf":
            depth = get_file_depth_relative_to_root(info.path, root)
            similar_source = None
            similar_score = 0.0
            sources = list_editable_sources_nearby(info.path)
            for src in sources:
                score = name_similarity(info.stem, src.stem)
                if score > similar_score:
                    similar_score = score
                    similar_source = src
            _safe_print(
                f"  [document_export] depth_level={depth}  depth_<=3={'Y' if 0 <= depth <= 3 else 'N'} "
                f"best_name_similarity={similar_score:.3f} "
                f"has_source={'Y' if similar_source else 'N'} "
                f"inactive_>3d={'Y' if is_inactive_for_days_by_mtime_ctime(info.ctime, info.mtime, 3) else 'N'} "
                f"best_source={similar_source}"
            )

    # 第二遍：downloads（跳过 protected_paths / matched_primary）
    download_results: List[Dict] = []
    for info in infos:
        ap = _norm_path_str(info.path)
        if ap in matched_primary:
            continue
        # 关键：前序命中的（包括 keep）不会再落入 downloads
        if os.path.normcase(os.path.normpath(str(info.path))) in protected_paths:
            continue

        res = evaluate_single_use_download(info, root)
        if res:
            download_results.append(res)
            # downloads 本身也加入保护，避免后续重复（虽然当前两遍扫描已足够）
            _protect_path(str(info.path))
        elif debug:
            depth = get_file_depth_relative_to_root(info.path, root)
            ctime_ge_mtime = info.ctime >= info.mtime
            inactive_3d = is_inactive_for_days_by_mtime_ctime(info.ctime, info.mtime, 3)
            _safe_print(
                f"  [downloads] depth={depth} (must_be_0)  "
                f"ctime>=mtime={'Y' if ctime_ge_mtime else 'N'}  "
                f"inactive_>3d={'Y' if inactive_3d else 'N'}"
            )

    # 合并输出：primary 优先，其次 downloads
    results.extend(primary_results)
    results.extend(download_results)
    return results


def process_directory(
    target_dir,
    log_callback=None,
    recursive: bool = True,
    debug: bool = False,
    excluded_paths: Optional[Iterable[str]] = None,
) -> List[Dict]:
    """
    与其它模块保持一致的入口：接收目标目录并返回“组卡片”结果列表，供前端渲染。

    输出结构（每组）：
    - type: "process"
    - group_id
    - label: 分类名称
    - file_size_mb / fileSize
    - need_cleanup
    - files: [{path,name,size,mtime,suggestion,category,evidence}]
    - analysis: 解释文本
    """
    def log(msg: str):
        if log_callback:
            log_callback(msg)
        else:
            _safe_print(msg)

    base = Path(target_dir)
    if not base.exists() or not base.is_dir():
        log(f"❌ 目录不存在或不可访问：{base}")
        return []

    # 说明：CATEGORY_LABEL / CATEGORY_DELETE_REASON 为模块级常量，便于其它模块复用

    def _dir_size_bytes(path: Path) -> int:
        total = 0
        try:
            for root, _dirs, files in os.walk(str(path)):
                for fn in files:
                    fp = os.path.join(root, fn)
                    try:
                        total += int(os.path.getsize(fp))
                    except Exception:
                        continue
        except Exception:
            return 0
        return int(total)

    def _file_obj(path: Path, *, suggestion: str, category: str, evidence: Dict) -> Dict:
        try:
            st = path.stat()
            size = int(getattr(st, "st_size", 0) or 0)
            mtime = float(getattr(st, "st_mtime", 0.0) or 0.0)
        except OSError:
            size = 0
            mtime = 0.0
        return {
            "path": str(path),
            "name": path.name,
            "size": size,
            "mtime": mtime,
            "suggestion": suggestion,
            "category": category,
            "evidence": evidence or {},
        }

    def _folder_obj(path: Path, *, suggestion: str, category: str, evidence: Dict) -> Dict:
        # 用“文件对象”形式表达解压后的文件夹信息
        try:
            st = path.stat()
            mtime = float(getattr(st, "st_mtime", 0.0) or 0.0)
        except OSError:
            mtime = 0.0
        size = _dir_size_bytes(path)
        return {
            "path": str(path),
            "name": path.name,
            "size": int(size),
            "mtime": mtime,
            "suggestion": suggestion,
            "category": category,
            "is_dir": True,
            "evidence": evidence or {},
        }

    log(f"🚀 开始扫描过程文件: {str(base)} (递归: {'是' if recursive else '否'})")
    raw = find_process_files(base, recursive=recursive, debug=debug, excluded_paths=excluded_paths)
    if not raw:
        log("✅ 未发现过程文件")
        return []

    # 按你定义的输出方式组装（每个元素都是“文件组”）
    results: List[Dict] = []
    gid = 1
    for item in raw:
        category = item.get("category") or "process"
        path_str = item.get("path") or ""
        evidence = item.get("evidence", {}) or {}
        if not path_str:
            continue
        p = Path(path_str)

        label = CATEGORY_LABEL.get(category, "过程文件")
        delete_reason = CATEGORY_DELETE_REASON.get(category, "过程文件清理建议")

        files: List[Dict] = []

        if category == "archive_container":
            # 一个组：压缩包（delete） + 解压文件夹（keep）
            extract_folder = str(evidence.get("extract_folder") or "")
            extract_path = Path(extract_folder) if extract_folder else None

            files.append(_file_obj(p, suggestion="删除", category=category, evidence={"role": "archive", **evidence}))
            if extract_path and extract_path.exists() and extract_path.is_dir():
                files.append(_folder_obj(extract_path, suggestion="保留", category=category, evidence={"role": "extracted_folder", **evidence}))

        elif category == "installer":
            # 单个文件一个组：delete
            files.append(_file_obj(p, suggestion="删除", category=category, evidence=evidence))

        elif category == "document_export":
            # 一个组：导出 PDF（delete） + 源文档（keep）
            src_path_str = str(evidence.get("similar_source") or "")
            src_path = Path(src_path_str) if src_path_str else None
            files.append(_file_obj(p, suggestion="删除", category=category, evidence={"role": "export_pdf", **evidence}))
            if src_path and src_path.exists() and src_path.is_file():
                files.append(_file_obj(src_path, suggestion="保留", category=category, evidence={"role": "source_doc", **evidence}))

        elif category == "downloads":
            # 单个文件一个组：delete
            files.append(_file_obj(p, suggestion="删除", category=category, evidence=evidence))

        else:
            # 兜底：单个文件一个组，默认 delete
            files.append(_file_obj(p, suggestion="删除", category=category, evidence=evidence))

        if not files:
            continue

        total_mb = round(sum(int(f.get("size", 0) or 0) for f in files) / (1024 * 1024), 2)
        results.append(
            {
                "type": "process",
                "group_id": gid,
                "label": label,
                "delete_reason": delete_reason,
                "fileSize": total_mb,
                "file_size_mb": total_mb,
                "need_cleanup": True,
                "files": files,
                "analysis": f"{label}：{delete_reason}",
                "criteria": {
                    "recursive": bool(recursive),
                    "category": category,
                },
            }
        )
        gid += 1

    log(f"✅ 过程文件扫描完成：{len(results)} 组")
    return results


def parse_args():
    parser = argparse.ArgumentParser(description="查找文件夹内的过程文件")
    parser.add_argument("target_dir", type=str, help="要扫描的目录")
    parser.add_argument("--no-recursive", action="store_true", dest="no_recursive", help="不递归扫描子文件夹（默认递归扫描）")
    parser.add_argument("--debug", action="store_true", help="输出每个文件的判定细节（用于排查未命中原因）")
    return parser.parse_args()


def main():
    args = parse_args()
    target_dir = Path(args.target_dir)
    if not target_dir.exists():
        _safe_print(f"❌ 目录不存在：{target_dir}")
        sys.exit(1)

    # 默认递归扫描，除非指定了 --no-recursive
    recursive = not getattr(args, "no_recursive", False)
    results = find_process_files(
        target_dir=target_dir,
        recursive=recursive,
        debug=args.debug,
    )

    _safe_print(f"✅ 共发现 {len(results)} 个过程文件")
    _safe_print(json.dumps(results, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
