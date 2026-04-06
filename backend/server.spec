# -*- mode: python ; coding: utf-8 -*-
# PyInstaller 配置：将后端打成独立可执行目录（onedir），供 Electron 打包后直接启动，用户无需安装 Python。
# 使用：在 backend 目录执行 pyinstaller server.spec，输出在 dist/server/（Windows: server.exe + 依赖）

block_cipher = None

a = Analysis(
    ['server.py'],
    # 明确把 backend 目录加入搜索路径，避免在不同 cwd 下漏打本地包
    pathex=['.'],
    binaries=[],
    # 注意：不要把整个源码目录当作 datas 复制进产物（会导致体积显著膨胀且重复打包）。
    # 本项目的 core/api 均会通过正常 import 被 PyInstaller 收集打包。
    datas=[],
    hiddenimports=[
        'flask',
        'flask_cors',
        'werkzeug',
        'send2trash',
        'openai',
        'dashscope',
        'docx',
        'PyPDF2',
        'pypdfium2',
        'openpyxl',
        'openpyxl.workbook',
        'openpyxl.writer',
        'openpyxl.styles',
        'et_xmlfile',
        'PIL',
        'PIL.Image',
        'PIL.ImageTk',
        'numpy',
        'tqdm',
        'altgraph',
        'packaging',
    ],
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=[
        'matplotlib',
        'pandas',
        'scipy',
        'jupyter',
        'notebook',
        'ipython',
    ],
    win_no_prefer_redirects=False,
    win_private_assemblies=False,
    cipher=block_cipher,
    noarchive=False,
)

pyz = PYZ(a.pure, a.zipped_data, cipher=block_cipher)

# onedir：输出目录 dist/server/，启动更快，Electron 打包该目录
exe = EXE(
    pyz,
    a.scripts,
    [],
    # onedir 标准写法：EXE 不内嵌 binaries，由 COLLECT 收集到 dist/server/ 目录
    exclude_binaries=True,
    name='server',
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=True,
    upx_exclude=[],
    runtime_tmpdir=None,
    console=False,
    disable_windowed_traceback=False,
    argv_emulation=False,
    target_arch=None,
    codesign_identity=None,
    entitlements_file=None,
)
coll = COLLECT(
    exe,
    a.binaries,
    a.zipfiles,
    a.datas,
    name='server',
)
