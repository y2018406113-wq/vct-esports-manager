import type { MastersTournamentState } from '../../types';

type MastersId = MastersTournamentState['id'];

const MASTERS = {
  2024: {
    MASTERS_SANTIAGO: { city: '马德里', name: 'Madrid', slug: 'madrid', seeds: 2,
      source: 'https://valorantesports.com/en-GB/valorantesports/news/everything-you-need-to-know-masters-madrid' },
    MASTERS_LONDON: { city: '上海', name: 'Shanghai', slug: 'shanghai', seeds: 3,
      source: 'https://valorantesports.com/en-GB/valorantesports/news/everything-you-need-to-know-masters-shanghai' },
  },
  2025: {
    MASTERS_SANTIAGO: { city: '曼谷', name: 'Bangkok', slug: 'bangkok', seeds: 2,
      source: 'https://valorantesports.com/en-GB/news/masters-bangkok-eyntk-2025' },
    MASTERS_LONDON: { city: '多伦多', name: 'Toronto', slug: 'toronto', seeds: 3,
      source: 'https://valorantesports.com/en-US/news/masters-toronto-everything-you' },
  },
  2026: {
    MASTERS_SANTIAGO: { city: '圣地亚哥', name: 'Santiago', slug: 'santiago', seeds: 3,
      source: 'https://valorantesports.com/en-US/news/masters-santiago-everything-you-need-to-know' },
    MASTERS_LONDON: { city: '伦敦', name: 'London', slug: 'london', seeds: 3,
      source: 'https://valorantesports.com/news/masters-london-everything-you-need-to-know' },
  },
} as const;

export function historicalMastersRule(year: number | undefined, id: MastersId) {
  return year === 2024 || year === 2025 || year === 2026 ? MASTERS[year][id] : undefined;
}
