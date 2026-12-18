export const CAREER_DIFFICULTIES = {
  relaxed: { label: '轻松', detail: '图池不衰减、不洗牌，无奢侈税或冠军溢价，AI 维持常规策略。' },
  standard: { label: '标准', detail: '闲置地图缓慢衰减，高薪一级队缴阶梯奢侈税，强敌研究你的王牌图。' },
  hardcore: { label: '硬核王朝', detail: '衰减与跨年洗牌更强，奢侈税和冠军续约溢价更高，强敌更积极针对与补强。' },
} as const;
export type CareerDifficulty = keyof typeof CAREER_DIFFICULTIES;
export function isCareerDifficulty(value: unknown): value is CareerDifficulty {
  return value === 'relaxed' || value === 'standard' || value === 'hardcore';
}
export function normalizeCareerDifficulty(value: unknown): CareerDifficulty {
  return isCareerDifficulty(value) ? value : 'standard';
}
