# 静态资源组织规范

## 目录结构

```
frontend-react/
├── public/                    # 公共静态资源目录（所有页面共享）
│   ├── *.svg                 # SVG 图标和矢量图
│   ├── *.png                 # PNG 图片资源
│   ├── *.jpg                 # JPG 图片资源
│   └── figma_assets/         # Figma 导出的原始资源备份
│
└── src/
    ├── assets/               # 需要打包处理的资源（通过 import 引入）
    └── pages/
        └── [PageName]/       # 页面目录（不存放静态资源）
            └── [PageName].tsx
```

## 资源命名规范

- 使用 **hash 命名**：从 Figma 导出的资源保持原始 hash 文件名
- 格式：`[hash].[ext]`，例如：`02eea8844ce2fd4377466882d5d2936529bd799f.svg`

## 资源引用方式

### 在组件中使用 public 目录的资源

```tsx
// ✅ 正确：使用绝对路径引用 public 目录下的资源
<img src="/02eea8844ce2fd4377466882d5d2936529bd799f.svg" alt="图标" />

// ❌ 错误：不要使用相对路径
<img src="../assets/icon.svg" alt="图标" />
```

### 在组件中使用 src/assets 目录的资源

```tsx
// ✅ 正确：通过 import 引入，会被 Vite 打包处理
import icon from '@/assets/icon.svg';

<img src={icon} alt="图标" />
```

## 资源管理原则

1. **所有页面共享的静态资源** → 放在 `public/` 目录
2. **需要打包优化的资源** → 放在 `src/assets/` 目录，通过 import 引入
3. **页面特定的资源** → 也放在 `public/` 目录，使用 hash 命名避免冲突
4. **Figma 原始资源备份** → 放在 `public/figma_assets/` 目录

## 注意事项

- `public/` 目录下的文件会直接复制到构建输出，不会被 Vite 处理
- `src/assets/` 目录下的文件会被 Vite 打包，支持优化和 hash 文件名
- 使用 `src="/文件名"` 时，路径相对于 `public/` 目录
- 不要将静态资源文件放在 `src/pages/` 子目录中
