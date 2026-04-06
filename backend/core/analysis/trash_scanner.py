"""
垃圾桶扫描模块
扫描系统垃圾桶（macOS/Linux/Windows），产出与 process/history 一致的分析组格式，供分析流程与优先级排序使用。
"""
import hashlib
import os
import struct
import sys
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Tuple


def _get_windows_sid() -> Optional[str]:
    """获取当前用户的 Windows SID（用于 $Recycle.Bin\\SID 路径）。使用 ctypes 调用 Windows API。"""
    if sys.platform != "win32":
        return None
    try:
        import ctypes
        from ctypes import wintypes

        advapi32 = ctypes.windll.advapi32  # type: ignore[attr-defined]
        kernel32 = ctypes.windll.kernel32  # type: ignore[attr-defined]

        TOKEN_QUERY = 0x0008
        TokenUser = 1
        PROCESS_QUERY_INFORMATION = 0x0400

        class SID_AND_ATTRIBUTES(ctypes.Structure):
            _fields_ = [("Sid", ctypes.c_void_p), ("Attributes", wintypes.DWORD)]

        class TOKEN_USER(ctypes.Structure):
            _fields_ = [("User", SID_AND_ATTRIBUTES)]

        ph = kernel32.GetCurrentProcess()
        if not ph:
            return None
        token = wintypes.HANDLE()
        if not advapi32.OpenProcessToken(ph, TOKEN_QUERY, ctypes.byref(token)):
            return None
        try:
            size = wintypes.DWORD(0)
            advapi32.GetTokenInformation(token, TokenUser, None, 0, ctypes.byref(size))
            if size.value == 0:
                return None
            buf = ctypes.create_string_buffer(size.value)
            if not advapi32.GetTokenInformation(token, TokenUser, buf, size, ctypes.byref(size)):
                return None
            tu = ctypes.cast(buf, ctypes.POINTER(TOKEN_USER)).contents
            sid_ptr = tu.User.Sid
            if not sid_ptr:
                return None
            sid_str_ptr = ctypes.c_wchar_p()
            if not advapi32.ConvertSidToStringSidW(sid_ptr, ctypes.byref(sid_str_ptr)):
                return None
            return sid_str_ptr.value
        finally:
            kernel32.CloseHandle(token)
    except Exception:
        return None


def _get_windows_drives() -> List[str]:
    """返回 Windows 上存在的盘符列表（如 ['C:\\', 'D:\\']）。"""
    if sys.platform != "win32":
        return []
    try:
        import ctypes
        k = ctypes.windll.kernel32.GetLogicalDriveStringsW(0, None)  # type: ignore[attr-defined]
        if k <= 0:
            return []
        buf = ctypes.create_unicode_buffer(k)
        ctypes.windll.kernel32.GetLogicalDriveStringsW(k, buf)  # type: ignore[attr-defined]
        return [s for s in buf.value.split("\x00") if s.strip()]
    except Exception:
        return []


def get_trash_roots() -> List[Path]:
    """返回当前系统垃圾桶根目录列表（macOS/Linux/Windows）。"""
    home = Path.home()
    if sys.platform == "darwin":
        return [home / ".Trash"]
    if sys.platform.startswith("linux"):
        return [home / ".local/share/Trash/files"]
    if sys.platform == "win32":
        sid = _get_windows_sid()
        if not sid:
            return []
        roots = []
        for drive in _get_windows_drives():
            p = Path(drive) / "$Recycle.Bin" / sid
            roots.append(p)
        return roots
    return []


def _iter_files_recursive(root: Path):
    for dirpath, _, filenames in os.walk(str(root)):
        for name in filenames:
            yield Path(dirpath) / name


def _parse_windows_i_file(i_path: Path) -> Optional[Tuple[str, int]]:
    """
    解析 Windows 回收站 $I 元数据文件。
    Vista/Win10 格式（version=2）：8 字节 header，8 字节 size，8 字节 FILETIME，4 字节 path_len，UTF-16LE 路径。
    Win7/8.1 格式（version=1）：8 字节 header，8 字节 size，8 字节 FILETIME，剩余为 UTF-16LE 路径（以 null 结尾）。
    返回 (original_path, size_bytes) 或 None。
    """
    try:
        with open(i_path, "rb") as f:
            raw = f.read()
    except Exception:
        return None
    if len(raw) < 24:
        return None
    off = 0
    if raw[:2] in (b"\xff\xfe", b"\xfe\xff"):
        off = 2
    if len(raw) - off < 24:
        return None
    version, size_bytes, _deletion_time = struct.unpack_from("<QQQ", raw, off)
    off += 24
    size_bytes = int(size_bytes) if size_bytes >= 0 else 0
    try:
        if version == 2 and len(raw) - off >= 4:
            path_len, = struct.unpack_from("<I", raw, off)
            off += 4
            if 0 < path_len <= 32767 and len(raw) - off >= path_len * 2:
                path_bytes = raw[off : off + path_len * 2]
                path_str = path_bytes.decode("utf-16-le", errors="replace").rstrip("\x00").strip()
            else:
                path_str = raw[off:].decode("utf-16-le", errors="replace").split("\x00")[0].strip()
        else:
            path_str = raw[off:].decode("utf-16-le", errors="replace").split("\x00")[0].strip()
    except Exception:
        return None
    if not path_str:
        return None
    return (path_str, size_bytes)


def _iter_windows_recycle_bin_entries(roots: List[Path]):
    """
    遍历 Windows 回收站根目录，对每个 $I* 文件解析元数据，产出 (path_str, name, size_bytes)。
    """
    for root in roots:
        if not root.exists() or not root.is_dir():
            continue
        try:
            names = os.listdir(root)
        except (OSError, PermissionError):
            continue
        for name in names:
            if not name.startswith("$I"):
                continue
            i_path = root / name
            if not i_path.is_file():
                continue
            parsed = _parse_windows_i_file(i_path)
            if not parsed:
                continue
            path_str, size_bytes = parsed
            base_name = os.path.basename(path_str) or name
            yield (path_str, base_name, size_bytes)


def _sha1_hex(s: str) -> str:
    return hashlib.sha1(s.encode("utf-8", errors="replace")).hexdigest()

def _safe_md5_file(path_str: str, *, block_size: int = 1024 * 1024) -> str:
    """
    计算文件内容 MD5（完整文件）。
    失败返回空串。
    注意：垃圾桶扫描可能文件很多，MD5 会有一定耗时；这里做最小化实现，避免抛异常中断扫描。
    """
    if not path_str:
        return ""
    try:
        md5 = hashlib.md5()
        with open(path_str, "rb") as f:
            while True:
                b = f.read(block_size)
                if not b:
                    break
                md5.update(b)
        return md5.hexdigest()
    except Exception:
        return ""


def scan_trash_files(
    log_callback: Optional[Callable[[str], None]] = None,
) -> List[Dict[str, Any]]:
    """
    扫描垃圾桶中的文件，返回与 process/history 一致的「组」列表。
    返回格式: [ { "type": "trash", "group_id": str, "files": [ { path, name, size_bytes, ... } ], "delete_reason": str } ]
    若当前系统无垃圾桶或为空，返回 []。
    """
    def log(msg: str) -> None:
        if log_callback:
            try:
                log_callback(msg)
            except Exception:
                pass

    roots = get_trash_roots()
    if not roots:
        log("⚠️ 当前系统暂无支持的垃圾桶路径（支持 macOS/Linux/Windows）")
        return []

    file_list: List[Dict[str, Any]] = []
    if sys.platform == "win32":
        for path_str, name, size_bytes in _iter_windows_recycle_bin_entries(roots):
            file_list.append({
                "path": path_str,
                "name": name,
                "size": size_bytes,
                "size_bytes": size_bytes,
                # Windows 回收站这里拿到的是 original_path，通常无法直接读取内容计算 hash，留空
                "hash_md5": "",
                "suggestion": "删除",
                "is_dir": False,
            })
    else:
        for root in roots:
            if not root.exists() or not root.is_dir():
                continue
            for p in _iter_files_recursive(root):
                try:
                    st = p.stat()
                    size_bytes = int(st.st_size)
                    path_str = str(p.resolve())
                    name = p.name
                    file_list.append({
                        "path": path_str,
                        "name": name,
                        "size": size_bytes,
                        "size_bytes": size_bytes,
                        "hash_md5": _safe_md5_file(path_str),
                        "suggestion": "删除",
                        "is_dir": False,
                    })
                except Exception:
                    continue

    if not file_list:
        log("📂 垃圾桶为空，跳过")
        return []

    log(f"📂 垃圾桶共 {len(file_list)} 个文件")
    group_id = "trash_" + _sha1_hex("trash_group")
    group = {
        "type": "trash",
        "group_id": group_id,
        "files": file_list,
        "delete_reason": "垃圾桶中的文件，可清空以释放空间。",
    }
    return [group]
