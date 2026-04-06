"""
API 路由模块初始化文件
"""
from api.routes.config_routes import config_bp
from api.routes.ai_routes import ai_bp
from api.routes.directory_routes import directory_bp
from api.routes.analysis_routes import analysis_bp

__all__ = ['config_bp', 'ai_bp', 'directory_bp', 'analysis_bp']