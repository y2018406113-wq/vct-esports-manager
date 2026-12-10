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

const CHAMPIONS = {
  2024: { city: '首尔', name: 'Seoul', direct: 3,
    source: 'https://valorantesports.com/en-SG/valorantesports/news/everything-you-need-to-know-champions-seoul',
    pointsSource: 'https://liquipedia.net/commons/images/4/40/VCT_2024_EMEA_Official_Competiton_Rulebook.pdf#page=48',
    points: '两段常规赛胜场 +1，季后赛胜场或首轮轮空 +1，启点赛、两站大师赛和 Stage 1 季后赛冠军各 +3。',
  },
  2025: { city: '巴黎', name: 'Paris', direct: 2,
    source: 'https://valorantesports.com/en-US/tournament/113482263742879102/overview',
    pointsSource: 'https://manuals.plus/m/eace437a01a480584d1f53f6257edcda8c9d14c4be66fe674ae9881028317cee.pdf#page=40',
    points: '启点 3/2/1/1 · 曼谷 5/3/2/1 · Stage 1 季后 5/3/2/1 · 多伦多 7/5/4/3/2/2 · Stage 2 季后 7/5/4/3 · 两段常规赛每胜 +1。',
  },
  2026: { city: '上海', name: 'Shanghai', direct: 2,
    source: 'https://valorantesports.com/en-US/tournament/115576361459045501/overview',
    pointsSource: 'https://valorantesports.com/en-SG/season/115571062868511862/handbook',
    points: '启点 4/3/2/1 · 圣地亚哥 6/4/3/2/1/1 · Stage 1 季后 6/4/3/2 · 伦敦 8/6/5/4/3/3 · Stage 2 季后 8/6/5/4 · 两段常规赛每胜 +1。',
  },
} as const;

export function historicalChampionsRule(year: number | undefined) {
  return year === 2024 || year === 2025 || year === 2026 ? CHAMPIONS[year] : undefined;
}

// 2025 VCT EMEA Official Competition Ruleset §3.6.5, pp. 40–41.
export const POINTS_2025 = {
  kickoff: [3, 2, 1, 1],
  mastersSantiago: [5, 3, 2, 1],
  stage1Playoffs: [5, 3, 2, 1],
  mastersLondon: [7, 5, 4, 3, 2],
  stage2Playoffs: [7, 5, 4, 3],
} as const;
