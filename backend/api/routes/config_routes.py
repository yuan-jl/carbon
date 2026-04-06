"""
配置相关 API 路由
"""
from flask import Blueprint, request, jsonify
from core.config.config_loader import load_config, save_config

config_bp = Blueprint('config', __name__, url_prefix='/api/config')

@config_bp.route('/ai', methods=['GET', 'POST'])
def ai_config():
    if request.method == 'GET':
        config = load_config()
        return jsonify({
            'dashscope_key': config.get('DASHSCOPE_API_KEY', '')
        })
    
    data = request.json
    config = load_config()
    config.update({
        'DASHSCOPE_API_KEY': data.get('dashscope_key')
    })
    save_config(config)
    return jsonify({'status': 'success'})

@config_bp.route('/folders', methods=['GET', 'POST', 'DELETE', 'PUT'])
def folders_config():
    config = load_config()
    folder_paths = config.get('FOLDER_PATHS', [])
    
    if request.method == 'GET':
        return jsonify({'folders': folder_paths})
    
    elif request.method == 'POST':
        data = request.json
        new_folder = data.get('folder')
        if new_folder and new_folder not in folder_paths:
            folder_paths.append(new_folder)
            config['FOLDER_PATHS'] = folder_paths
            save_config(config)
        return jsonify({'status': 'success', 'folders': folder_paths})
    
    elif request.method == 'DELETE':
        data = request.json
        folder_to_delete = data.get('folder')
        if folder_to_delete and folder_to_delete in folder_paths:
            folder_paths.remove(folder_to_delete)
            config['FOLDER_PATHS'] = folder_paths
            save_config(config)
        return jsonify({'status': 'success', 'folders': folder_paths})
    
    elif request.method == 'PUT':
        data = request.json
        new_folders = data.get('folders', [])
        # 确保是列表且去重
        if isinstance(new_folders, list):
            # 去重
            unique_folders = []
            seen = set()
            for folder in new_folders:
                if folder not in seen:
                    unique_folders.append(folder)
                    seen.add(folder)
            config['FOLDER_PATHS'] = unique_folders
            save_config(config)
        return jsonify({'status': 'success'})

@config_bp.route('/all', methods=['GET'])
def get_all_config():
    config = load_config()
    return jsonify({
        'nickname': config.get('NICKNAME'),
        'reminder_time': config.get('REMINDER_TIME'),
        'auto_start': config.get('AUTO_START'),
        'experiment_group': config.get('EXPERIMENT_GROUP'),
        'dashscope_key': config.get('DASHSCOPE_API_KEY', ''),
        'history_file_months': config.get('HISTORY_FILE_MONTHS', 6),
        'report_generation_time': config.get('REPORT_GENERATION_TIME', '22:00'),
        'enable_similarity_analysis': config.get('ENABLE_SIMILARITY_ANALYSIS', True)  # 默认启用
    })

@config_bp.route('/save', methods=['POST'])
def save_all_config():
    data = request.json
    config = load_config()
    
    # 更新配置
    config.update({
        'NICKNAME': data.get('nickname'),
        'REMINDER_TIME': data.get('reminder_time'),
        'AUTO_START': data.get('auto_start'),
        'EXPERIMENT_GROUP': data.get('experiment_group'),
        'DASHSCOPE_API_KEY': data.get('dashscope_key'),
        'HISTORY_FILE_MONTHS': data.get('history_file_months'),
        'ENABLE_SIMILARITY_ANALYSIS': data.get('enable_similarity_analysis', True)  # 默认启用
    })

    # 兼容：前端若不再传 report_generation_time，则不覆盖旧值
    if isinstance(data, dict) and 'report_generation_time' in data:
        config['REPORT_GENERATION_TIME'] = data.get('report_generation_time')
    
    save_config(config)
    return jsonify({'status': 'success'})