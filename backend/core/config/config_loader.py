"""
配置加载模块
从 config.json 或环境变量中加载 API keys 和其他配置
"""
import os
import sys
import json
from pathlib import Path


def _safe_print(msg: str) -> None:
    """按当前控制台编码输出，避免 Windows 下中文/emoji 乱码或崩溃。"""
    try:
        print(msg, flush=True)
    except UnicodeEncodeError:
        enc = getattr(sys.stdout, "encoding", None) or ("gbk" if sys.platform == "win32" else "utf-8")
        try:
            out = msg.encode(enc, errors="replace").decode(enc, errors="replace")
            print(out, flush=True)
        except Exception:
            print(msg.encode("utf-8", errors="replace").decode("utf-8", errors="replace"), flush=True)

def get_user_data_path():
    """
    获取用户数据目录
    优先从环境变量 CONFIG_DIR 获取（Electron 传递）
    否则使用默认的用户数据目录逻辑
    """
    # 优先从环境变量获取
    config_dir = os.getenv('CONFIG_DIR')
    if config_dir:
        return Path(config_dir)
    
    # 默认用户数据目录逻辑
    # 兼容：源码运行 / 打包运行（PyInstaller onefile/onedir）
    try:
        import sys
        # PyInstaller 打包环境
        if hasattr(sys, '_MEIPASS'):
            return Path(sys._MEIPASS).parent
    except Exception:
        pass
    
    # 源码运行环境
    return Path.cwd()

def load_config():
    """加载配置文件或环境变量"""
    config = {}
    
    # 配置文件路径
    user_data_path = get_user_data_path()
    config_file = user_data_path / "config.json"
    
    # 尝试从 config.json 加载
    if config_file.exists():
        try:
            with open(config_file, 'r', encoding='utf-8') as f:
                config = json.load(f)
            _safe_print(f"[OK] 成功从 {config_file} 加载配置")
        except Exception as e:
            _safe_print(f"[WARN] 读取配置文件失败: {e}")
    else:
        _safe_print(f"[WARN] 配置文件不存在: {config_file}")
    
    # 环境变量优先级更高
    if os.getenv('DASHSCOPE_API_KEY'):
        config['DASHSCOPE_API_KEY'] = os.getenv('DASHSCOPE_API_KEY')
    
    # 设置默认值
    config.setdefault('EMBED_MODEL', 'text-embedding-v3')
    config.setdefault('CHAT_MODEL', 'deepseek-chat')
    config.setdefault('SIMILARITY_THRESHOLD', 0.6)
    # 预计时间（秒/文件 & 基础秒数）
    config.setdefault('ESTIMATE_PER_FILE_DUPLICATE', 0.15)
    config.setdefault('ESTIMATE_PER_FILE_SIMILAR', 6.0)
    config.setdefault('ESTIMATE_PER_FILE_IMAGE', 5.0)
    # 相似文件对：LLM 深度分析（秒/对）。该步骤通常耗时显著，需单独计入进度条
    config.setdefault('ESTIMATE_PER_SIMILAR_PAIR_LLM', 3.5)
    config.setdefault('ESTIMATE_BASE_SECONDS', 15)
    # 文件夹路径配置
    config.setdefault('FOLDER_PATHS', [])
    # 新增设置项
    config.setdefault('NICKNAME', 'yjl')
    config.setdefault('REMINDER_TIME', '22:00')
    config.setdefault('AUTO_START', False)
    config.setdefault('EXPERIMENT_GROUP', 'A')
    
    return config

def get_api_key(key_name):
    """获取指定的 API key"""
    config = load_config()
    return config.get(key_name)

def save_config(new_config):
    """保存配置到 config.json"""
    user_data_path = get_user_data_path()
    config_file = user_data_path / "config.json"

    try:
        # 确保目录存在
        user_data_path.mkdir(parents=True, exist_ok=True)
        
        with open(config_file, 'w', encoding='utf-8') as f:
            json.dump(new_config, f, indent=4, ensure_ascii=False)
        _safe_print(f"[OK] 成功保存配置到 {config_file}")
        return True
    except Exception as e:
        _safe_print(f"[WARN] 保存配置失败: {e}")
        return False