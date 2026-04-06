/**
 * 脱碳卡片主题配置
 * 定义 A-E 五个等级的颜色和样式
 */

export type CardLevel = 'A' | 'B' | 'C' | 'D' | 'E';

export interface CardTheme {
  level: CardLevel;
  /** A-E 等级 emoji 图片（放在 public/A-E_emoji/ 下） */
  emojiSrc: string;
  title: string;
  subtitle: string;
  // 颜色配置
  cardBg: string;              // 卡片背景
  contentBg: string;           // 内容区背景
  titleColor: string;          // 标题颜色
  contributionBg: string;      // 贡献区背景
  contributionBorder: string;  // 贡献区边框
  buttonGradientFrom: string;  // 按钮渐变起始色
  buttonGradientTo: string;    // 按钮渐变结束色
  buttonBorder: string;        // 按钮边框
}

/**
 * 五种卡片主题配置
 * A: 绿色系 - 低碳负担 (5-1764)
 * B: 黄绿系 - 轻度碳负担 (5-1698)
 * C: 黄色系 - 中等碳负担 (5-1632)
 * D: 橙黄系 - 高碳负担 (5-1566)
 * E: 红色系 - 极高碳负担 (5-2432)
 */
export const cardThemes: Record<CardLevel, CardTheme> = {
  A: {
    level: 'A',
    emojiSrc: 'A-E_emoji/A.png',
    title: 'A级',
    subtitle: '低碳负担',
    cardBg: 'var(--decarbon-card-A-cardBg, #c2f6dd)',
    contentBg: 'var(--decarbon-card-A-contentBg, #edfcf5)',
    titleColor: 'var(--decarbon-card-A-titleColor, #065f33)',
    contributionBg: 'var(--decarbon-card-A-contributionBg, rgba(238, 255, 247, 0.2))',
    contributionBorder: 'var(--decarbon-card-A-contributionBorder, rgba(161, 239, 200, 0.6))',
    buttonGradientFrom: 'var(--decarbon-card-A-buttonGradientFrom, #52f7a5)',
    buttonGradientTo: 'var(--decarbon-card-A-buttonGradientTo, #4cebde)',
    buttonBorder: 'var(--decarbon-card-A-buttonBorder, rgba(161, 239, 200, 0.6))',
  },
  B: {
    level: 'B',
    emojiSrc: 'A-E_emoji/B.png',
    title: 'B级',
    subtitle: '轻度碳负担',
    // 黄绿色系 - 来自 Figma 设计稿
    cardBg: 'var(--decarbon-card-B-cardBg, #defab7)',
    contentBg: 'var(--decarbon-card-B-contentBg, #f5fde9)',
    titleColor: 'var(--decarbon-card-B-titleColor, #3a5f06)',
    contributionBg: 'var(--decarbon-card-B-contributionBg, rgba(254, 255, 238, 0.2))',
    contributionBorder: 'var(--decarbon-card-B-contributionBorder, rgba(176, 246, 77, 0.6))',
    buttonGradientFrom: 'var(--decarbon-card-B-buttonGradientFrom, #aff152)',
    buttonGradientTo: 'var(--decarbon-card-B-buttonGradientTo, #52f7a5)',
    buttonBorder: 'var(--decarbon-card-B-buttonBorder, rgba(176, 246, 77, 0.6))',
  },
  C: {
    level: 'C',
    emojiSrc: 'A-E_emoji/C.png',
    title: 'C级',
    subtitle: '中等碳负担',
    // 黄色系 - 来自 Figma 设计稿 (5-1632)
    cardBg: 'var(--decarbon-card-C-cardBg, #fff4c2)',
    contentBg: 'var(--decarbon-card-C-contentBg, #fffcf2)',
    titleColor: 'var(--decarbon-card-C-titleColor, #5f4806)',
    contributionBg: 'var(--decarbon-card-C-contributionBg, rgba(255, 252, 238, 0.2))',
    contributionBorder: 'var(--decarbon-card-C-contributionBorder, rgba(246, 225, 117, 0.6))',
    buttonGradientFrom: 'var(--decarbon-card-C-buttonGradientFrom, #f7d83c)',
    buttonGradientTo: 'var(--decarbon-card-C-buttonGradientTo, #ffb780)',
    buttonBorder: 'var(--decarbon-card-C-buttonBorder, rgba(246, 225, 117, 0.6))',
  },
  D: {
    level: 'D',
    emojiSrc: 'A-E_emoji/D.png',
    title: 'D级',
    subtitle: '高碳负担',
    // 橙色系 - 来自 Figma 设计稿 (5-1566)
    cardBg: 'var(--decarbon-card-D-cardBg, #ffe7d5)',
    contentBg: 'var(--decarbon-card-D-contentBg, #fff8f2)',
    titleColor: 'var(--decarbon-card-D-titleColor, #5f2b06)',
    contributionBg: 'var(--decarbon-card-D-contributionBg, rgba(255, 245, 238, 0.2))',
    contributionBorder: 'var(--decarbon-card-D-contributionBorder, rgba(255, 215, 187, 0.6))',
    buttonGradientFrom: 'var(--decarbon-card-D-buttonGradientFrom, #ffb780)',
    buttonGradientTo: 'var(--decarbon-card-D-buttonGradientTo, #f7d83c)',
    buttonBorder: 'var(--decarbon-card-D-buttonBorder, rgba(255, 214, 184, 0.6))',
  },
  E: {
    level: 'E',
    emojiSrc: 'A-E_emoji/E.png',
    title: 'E级',
    subtitle: '极高碳负担',
    cardBg: 'var(--decarbon-card-E-cardBg, #ffe4e4)',
    contentBg: 'var(--decarbon-card-E-contentBg, #fff7f7)',
    titleColor: 'var(--decarbon-card-E-titleColor, #5f0606)',
    contributionBg: 'var(--decarbon-card-E-contributionBg, rgba(255, 238, 238, 0.2))',
    contributionBorder: 'var(--decarbon-card-E-contributionBorder, rgba(255, 198, 198, 0.6))',
    buttonGradientFrom: 'var(--decarbon-card-E-buttonGradientFrom, #ff838c)',
    buttonGradientTo: 'var(--decarbon-card-E-buttonGradientTo, #ffb780)',
    buttonBorder: 'var(--decarbon-card-E-buttonBorder, rgba(255, 198, 198, 0.6))',
  },
};

/**
 * 获取卡片主题
 */
export const getCardTheme = (level: CardLevel): CardTheme => {
  return cardThemes[level];
};
