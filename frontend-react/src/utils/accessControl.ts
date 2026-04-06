/**
 * 实验组访问控制（前端）
 * 目标：集中管理“某实验组无法访问哪些页面/功能”的规则，避免散落在各处。
 */
 
// 目前设置页提供的实验组选项（仍允许后端返回其他字符串，前端会兜底处理）
export const EXPERIMENT_GROUP_OPTIONS = ['A', 'B', 'C'] as const;
export type ExperimentGroup = (typeof EXPERIMENT_GROUP_OPTIONS)[number];

// 实验组 C 关闭的页面权限
const GROUP_C_BLOCKED_ROUTES = new Set<string>([
  'decarbon-card',
  'decarbon-contribution', // 脱碳卡片的子页面，一并禁用更安全
  'personal-achievement',
  'community-incentive',
]);

/**
 * 判断某个路由在给定实验组下是否可访问。
 * - 目前仅对实验组 C 做强制限制，其他实验组不在此处改变既有行为（避免误伤）。
 */
export function hasRouteAccess(route: string, experimentGroup?: string | null): boolean {
  const group = (experimentGroup || 'A').toString().trim().toUpperCase();
  if (group === 'C' && GROUP_C_BLOCKED_ROUTES.has(route)) return false;
  return true;
}

