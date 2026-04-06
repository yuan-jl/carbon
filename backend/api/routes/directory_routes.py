"""
目录相关 API 路由
"""
from flask import Blueprint, request, jsonify
import os
from pathlib import Path

directory_bp = Blueprint('directory', __name__, url_prefix='/api/directory')

def get_folder_size(directory):
    """Get total size of folder in bytes"""
    total_size = 0
    try:
        for root, dirs, files in os.walk(directory):
            for file in files:
                try:
                    file_path = os.path.join(root, file)
                    if os.path.exists(file_path):
                        total_size += os.path.getsize(file_path)
                except Exception:
                    continue
    except Exception:
        pass
    return total_size

def format_size(size_bytes):
    """Format size to human-readable format"""
    if size_bytes == 0:
        return "0 B"
    units = ["B", "KB", "MB", "GB", "TB"]
    unit_index = 0
    size = size_bytes
    while size >= 1024 and unit_index < len(units) - 1:
        size /= 1024
        unit_index += 1
    return f"{size:.2f} {units[unit_index]}"

@directory_bp.route('/list', methods=['GET'])
def get_directory_list():
    """
    获取目录列表和大小
    功能：获取指定路径下的所有子目录及其大小
    """
    try:
        path = request.args.get('path')
        
        if not path:
            return jsonify({"error": "Path parameter is required"}), 400
        
        path_obj = Path(path)
        if not path_obj.exists() or not path_obj.is_dir():
            return jsonify({"error": f"Invalid directory: {path}"}), 400
        
        # 获取所有子目录
        directories = []
        for item in path_obj.iterdir():
            if item.is_dir():
                try:
                    size = get_folder_size(item)
                    directories.append({
                        "path": str(item),
                        "name": item.name,
                        "size": size,
                        "size_formatted": format_size(size)
                    })
                except Exception as e:
                    # 跳过无权限的目录
                    continue
        
        return jsonify({
            "directories": directories,
            "parent_path": str(path_obj)
        })
    except Exception as e:
        return jsonify({"error": str(e)}), 500

@directory_bp.route('/size', methods=['POST'])
def get_folder_size_api():
    """
    获取文件夹大小
    功能：获取指定文件夹的总大小（字节）
    """
    try:
        data = request.json
        if not data:
            return jsonify({"error": "Request body is required"}), 400
        
        folder_path = data.get('folder_path')
        
        if not folder_path:
            return jsonify({"error": "folder_path parameter is required"}), 400
        
        path_obj = Path(folder_path)
        if not path_obj.exists():
            return jsonify({"error": f"Directory does not exist: {folder_path}"}), 400
        
        if not path_obj.is_dir():
            return jsonify({"error": f"Path is not a directory: {folder_path}"}), 400
        
        # 获取文件夹大小
        size = get_folder_size(folder_path)
        
        return jsonify({
            "size": size,
            "path": folder_path,
            "size_formatted": format_size(size)
        })
    except Exception as e:
        print(f"[ERROR] 获取文件夹大小失败: {e}")
        return jsonify({"error": str(e)}), 500
