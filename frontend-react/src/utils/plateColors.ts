import type { CardLevel } from '@/components/DecarbonCard/cardThemes';

/**
 * 文件详情页 / 脱碳贡献详情页统一“底板”颜色（按脱碳等级）。
 */
export const PLATE_BG_BY_LEVEL: Record<CardLevel, string> = {
  E: '#FFF7F7',
  D: '#FFF8F2',
  C: '#FFFCEC',
  B: '#F5FDE9',
  A: '#EDFCF5',
};

export function getPlateBgByLevel(level: CardLevel): string {
  return PLATE_BG_BY_LEVEL[level] ?? PLATE_BG_BY_LEVEL.E;
}

