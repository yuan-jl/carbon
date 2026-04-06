"""
主服务入口
"""
import sys
if sys.platform == 'win32':
    pre_enc = getattr(sys.stdout, 'encoding', None) or ''
    try:
        sys.stdout.reconfigure(encoding='utf-8', errors='replace')
        sys.stderr.reconfigure(encoding='utf-8', errors='replace')
    except Exception:
        pre_enc = ''
    if pre_enc and pre_enc.lower() not in ('utf-8', 'utf8', 'cp65001'):
        try:
            print("(Tip: To avoid garbled Chinese, run 'chcp 65001' in this terminal and restart.)", flush=True)
        except Exception:
            pass

from flask import Flask, request, jsonify, send_file
from flask_cors import CORS
from api.routes.config_routes import config_bp
from api.routes.ai_routes import ai_bp
from api.routes.directory_routes import directory_bp
from api.routes.analysis_routes import analysis_bp
from api.routes.cleaning_routes import cleaning_bp
import os
import io
from pathlib import Path
from urllib.parse import unquote

app = Flask(__name__)
# 允许前端读取 Content-Disposition（用于拿到下载文件名）
CORS(app, expose_headers=["Content-Disposition"])

# 可作为缩略图返回的图片扩展名（小写）
IMAGE_EXTENSIONS = {'.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp'}
THUMBNAIL_MAX_SIZE = 400  # 缩略图最长边像素
PDF_RENDER_SCALE = 150 / 72  # PDF 第一页渲染缩放（用于缩略图）


def _pil_thumbnail_to_response(pil_img):
    """将 PIL 图缩放到 THUMBNAIL_MAX_SIZE，以 PNG 写入 BytesIO，返回 (buf, 'image/png')。"""
    from PIL import Image
    w, h = pil_img.size
    if w <= THUMBNAIL_MAX_SIZE and h <= THUMBNAIL_MAX_SIZE:
        buf = io.BytesIO()
        pil_img.save(buf, format='PNG')
        buf.seek(0)
        return buf, 'image/png'
    ratio = min(THUMBNAIL_MAX_SIZE / w, THUMBNAIL_MAX_SIZE / h)
    new_w, new_h = int(w * ratio), int(h * ratio)
    thumb = pil_img.resize((new_w, new_h), Image.Resampling.LANCZOS)
    buf = io.BytesIO()
    thumb.save(buf, format='PNG')
    buf.seek(0)
    return buf, 'image/png'


def _thumbnail_pdf(file_path):
    """PDF：渲染第一页为缩略图。"""
    try:
        import pypdfium2 as pdfium
        from PIL import Image
    except ImportError:
        return None
    try:
        pdf = pdfium.PdfDocument(str(file_path))
        if len(pdf) == 0:
            return None
        try:
            page = pdf[0]
        except (TypeError, AttributeError):
            page = pdf.get_page(0)
        bitmap = page.render(scale=PDF_RENDER_SCALE)
        if not bitmap:
            return None
        if hasattr(bitmap, 'to_pil'):
            pil_img = bitmap.to_pil()
        elif hasattr(bitmap, 'asarray'):
            import numpy as np
            arr = bitmap.asarray()
            pil_img = Image.fromarray(arr)
        else:
            return None
        return _pil_thumbnail_to_response(pil_img)
    except Exception:
        return None


@app.route('/api/image', methods=['GET'])
def serve_image():
    """
    根据 path 查询参数返回该文件的缩略图。
    - 图片：缩放后返回
    - PDF：第一页渲染为图片后缩放返回
    - 其他：返回 404，前端显示占位图
    """
    path_arg = request.args.get('path')
    if not path_arg:
        return jsonify({"error": "缺少 path 参数"}), 400
    path_str = unquote(path_arg)
    try:
        file_path = Path(path_str).resolve()
    except Exception:
        return jsonify({"error": "无效路径"}), 400
    if not file_path.exists() or not file_path.is_file():
        return jsonify({"error": "文件不存在"}), 404
    ext = file_path.suffix.lower()

    # 1) 图片：PIL 缩放后以 PNG 返回
    if ext in IMAGE_EXTENSIONS:
        try:
            from PIL import Image, ImageOps
            with Image.open(file_path) as img:
                img.load()
                # 关键：修正手机照片等携带 EXIF Orientation 的图片方向
                # 否则缩略图可能出现“竖图变横图/被旋转”的问题
                img = ImageOps.exif_transpose(img)
                buf, mimetype = _pil_thumbnail_to_response(img)
                return send_file(buf, mimetype=mimetype, as_attachment=False)
        except Exception:
            return send_file(str(file_path), mimetype=None, as_attachment=False)

    # 2) PDF：第一页渲染为缩略图
    if ext == '.pdf':
        result = _thumbnail_pdf(file_path)
        if result is not None:
            buf, mimetype = result
            return send_file(buf, mimetype=mimetype, as_attachment=False)
        return jsonify({"error": "PDF 缩略图生成失败"}), 404

    # 3) 其他类型：暂无预览，返回 404，前端用占位图
    return jsonify({"error": "该类型暂不支持缩略图预览"}), 404


# 注册蓝图
app.register_blueprint(config_bp)
app.register_blueprint(ai_bp)
app.register_blueprint(directory_bp)
app.register_blueprint(analysis_bp)  # 文件分析 API
app.register_blueprint(cleaning_bp)  # 清理与统计 API

if __name__ == '__main__':
    # 打包后（PyInstaller + Electron）务必关闭 debug/reloader：
    # - reloader 会产生额外子进程，在端口占用/异常情况下可能导致“无数个 server”与内存暴涨
    # - macOS 上 5000 端口也可能被系统服务占用（例如 Control Center / AirPlay Receiver）
    #
    # 端口由 Electron 主进程挑选空闲端口并通过环境变量 PORT 传入；
    # 开发模式下未传 PORT 时保持 5000。
    try:
        port = int(os.environ.get('PORT', '5000'))
    except Exception:
        port = 5000

    try:
        app.run(host='127.0.0.1', port=port, debug=False, use_reloader=False, threaded=True)
    except OSError as e:
        # 端口占用等：让进程明确失败退出（由上层决定是否重试/换端口）
        try:
            print(f"[FATAL] Failed to bind http://127.0.0.1:{port}: {e}", flush=True)
        except Exception:
            pass
        raise
