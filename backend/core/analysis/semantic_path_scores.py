"""
路径深度与语义评分模块
用于第四维度（深度&语义）排序：识别通用/默认路径 vs 有语义的路径
"""
from __future__ import annotations

import re
from pathlib import Path
from typing import List, Optional

_DEFAULT_NAME_PATTERNS = [
    # 常见系统/相机/截图/临时文件命名
    r"^IMG[_-]?\d{6,}$",
    r"^VID[_-]?\d{6,}$",
    r"^DSC[_-]?\d{6,}$",
    r"^PXL[_-]?\d{6,}$",
    r"^Screenshot[_-]?\d{4}[-_]\d{2}[-_]\d{2}.*$",
    r"^屏幕截图[_-]?\d{4}[-_]\d{2}[-_]\d{2}.*$",
    r"^屏幕录制[_-]?\d{4}[-_]\d{2}[-_]\d{2}.*$",
    r"^WeChat[_-]?\d{6,}$",
    # 纯日期/时间戳风格
    r"^\d{4}[-_./]?\d{2}[-_./]?\d{2}([ _-]?\d{2}[:.]\d{2}([:.]\d{2})?)?$",
    r"^\d{8,14}$",
    # GUID/哈希风格
    r"^[0-9a-fA-F]{8,}$",
]

_GENERIC_DIR_NAMES = {
    "new folder",
    "newfolder",
    "untitled",
    "temp",
    "tmp",
    "downloads",
    "download",
    "desktop",
    "documents",
    "doc",
    "misc",
    "others",
    "other",
    "test",
    "backup",
    "bak",
    "cache",
    "log",
    "logs",
    "data",
    "data1",
    "data2",
    "output",
    "outputs",
    "result",
    "results",
    "img",
    "imgs",
    "image",
    "images",
    "video",
    "videos",
    "photo",
    "photos",
    "music",
    "audio",
    "sample",
    "samples",
    "example",
    "examples",
    "demo",
    "demos",
    "new",
    "old",
    "tmp1",
    "tmp2",
    "test1",
    "test2",
    "backup1",
    "backup2",
    "misc1",
    "misc2",
    "其他",
    "其它",
    "未命名",
    "新建",
    "微信",
    "新建文件夹",
    "副本",
    "拷贝",
    "截屏",
    "截图",
    "屏幕截图",
    "屏幕录制",
}


def _has_cjk(s: str) -> bool:
    return bool(re.search(r"[\u4e00-\u9fff]", str(s or "")))


def _normalize_ascii_tokens(s: str) -> list:
    """
    把英文/数字命名做轻量归一化：
    - 非字母数字都视为分隔符（空格/下划线/中划线等）
    - 连续空格压缩
    """
    x = str(s or "").lower()
    x = re.sub(r"[^a-z0-9]+", " ", x)
    x = re.sub(r"\s+", " ", x).strip()
    return [t for t in x.split(" ") if t]


def _contains_generic_keyword(name: str) -> bool:
    """
    判断 name 是否"包含"通用/默认命名关键词：
    - 中文关键词：直接子串包含
    - 英文/数字关键词：按词边界包含（避免把 renewal 命中 new）
    """
    raw = str(name or "").strip()
    if not raw:
        return True

    lower_raw = raw.lower()
    words = _normalize_ascii_tokens(raw)
    joined = " ".join(words)

    for kw in _GENERIC_DIR_NAMES:
        k = str(kw or "").strip()
        if not k:
            continue

        # 中文：子串包含
        if _has_cjk(k):
            if k in raw:
                return True
            continue

        k_lower = k.lower()
        k_words = _normalize_ascii_tokens(k_lower)
        if not k_words:
            continue

        # 多词（如 "new folder"）：在归一化后的字符串中做子串匹配
        if len(k_words) >= 2:
            if " ".join(k_words) in joined:
                return True
            continue

        # 单词：优先按分词集合判断；再用"非字母数字边界"regex兜底
        w = k_words[0]
        if w in words:
            return True
        if re.search(rf"(^|[^a-z0-9]){re.escape(w)}([^a-z0-9]|$)", lower_raw):
            return True

    return False


def is_defaultish_name(name: str) -> bool:
    base = str(name or "").strip()
    if not base:
        return True
    s = base.lower()
    # 由"完全相等"改为"包含匹配"（中文子串；英文/数字按词边界）
    if _contains_generic_keyword(base):
        return True
    for pat in _DEFAULT_NAME_PATTERNS:
        if re.match(pat, base, flags=re.IGNORECASE):
            return True
    # "copy/副本/复制"等重复文件风格
    if " copy" in s or "副本" in base or "拷贝" in base:
        return True
    # 只有数字/符号/下划线
    if re.fullmatch(r"[\d\W_]+", base):
        return True
    return False


def is_semantic_segment(seg: str) -> bool:
    s = str(seg or "").strip()
    if not s:
        return False
    if is_defaultish_name(s):
        return False
    # 含中文或英文字母，认为更有语义
    if re.search(r"[A-Za-z\u4e00-\u9fff]", s):
        return True
    return False


def score_rename(path: str) -> float:
    base = Path(path).stem
    return 1.0 if is_defaultish_name(base) else 0.0


def score_path(path: str, *, target_dirs: Optional[List[Path]] = None) -> float:
    """
    路径语义评分 Ssemantic：以 0.6 为语义化路径与语义模糊路径的划分阈值。
    目录路径中语义段比例 >= 0.6 时返回 0（更有价值、更不可删），否则返回 1（更可删）。
    target_dirs: 扫描根目录列表，用于计算相对路径。
    """
    p = Path(path)
    dir_parts: List[str] = []
    matched_root: Optional[Path] = None
    for root in (target_dirs or []):
        try:
            rel = p.resolve().relative_to(Path(root).resolve())
            matched_root = Path(root)
            dir_parts = list(rel.parts[:-1])
            break
        except Exception:
            continue
    if matched_root is None:
        try:
            dir_parts = list(p.parts[:-1])
        except Exception:
            dir_parts = []

    # 过滤空段与根盘符
    cleaned = [seg for seg in dir_parts if seg and seg not in (p.anchor,)]
    if not cleaned:
        # 约定：当 depth=0（文件直接位于扫描根目录）时，默认 s_path=0
        return 0.0

    semantic_cnt = sum(1 for seg in cleaned if is_semantic_segment(seg))
    ratio = semantic_cnt / max(1, len(cleaned))
    return 0.0 if ratio >= 0.6 else 1.0
