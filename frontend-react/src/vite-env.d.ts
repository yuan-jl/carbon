/// <reference types="vite/client" />

declare module '*.svg' {
  const content: string;
  export default content;
}

declare module '*.svg?react' {
  import React = require('react');
  export const ReactComponent: React.FC<React.SVGProps<SVGSVGElement>>;
  const src: string;
  export default src;
}

interface Window {
  electronAPI?: {
    selectFolder: () => Promise<string | null>;
    platform: string;
    // 打包后后端为动态端口（避免 5000 被系统占用）
    getBackendPort: () => Promise<number>;
    downloadAnalysisHistory: () => Promise<{ success: boolean; cancelled?: boolean; filePath?: string; error?: string }>;
    // 悬浮球窗口控制
    dragWindow: (relativeX: number, relativeY: number) => void;
    dragEnd: () => void;
    resizeWindow: (width: number, height: number) => void;
    getWindowPosition: () => Promise<{ x: number; y: number }>;
    setWindowPosition: (x: number, y: number) => Promise<void>;
    openMainWindow: (page?: string) => void;
    closeMainWindow: () => void;
    onMainWindowClosed: (callback: () => void) => () => void;
    // 主窗口拖拽控制
    mainWindowDrag: (relativeX: number, relativeY: number) => void;
    mainWindowDragEnd: () => void;
    getScreenCursorPosition: () => Promise<{ x: number; y: number }>;
    setIgnoreMouseEvents: (ignore: boolean, forward: boolean) => void;
    // 开机自启动
    setAutoLaunch: (enable: boolean) => Promise<boolean>;
    getAutoLaunch: () => Promise<boolean>;
  };
}
