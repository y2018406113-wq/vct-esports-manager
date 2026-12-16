import { expect, it } from 'vitest';
import { TEAMS_2026 } from '../../data';
import { historicalEdition } from '../../data/eras/historicalSeasons';
import { useCareerStore } from '../../store/useCareerStore';
import { getTeamMapMastery } from './teamMapMastery';

it('uses annual results for Santiago without taking the saved simulation rating', () => {
  const career = useCareerStore.getState;
  career().startNewCareer('hist-2026:ag', 'hist-2026:mastery-test');
  career().simulateCurrentStage();
  const team = career().teams['hist-2026:ag']!;
  const mastery = getTeamMapMastery({ ...team, mapMastery: { ...team.mapMastery, breeze: 99 } }, career());

  expect(mastery).toMatchObject({ title: '2026 圣地亚哥大师赛 · 地图熟练度', patch: '12.03', recordedCount: 7, average: 75 });
  expect(mastery.cards.find(card => card.map.id === 'breeze')).toMatchObject({ score: 75, samples: 2, map: { assetPath: '/assets/maps/breeze.png' } });

  career().simulateCurrentStage();
  const cnStage = getTeamMapMastery(team, career());
  expect(cnStage).toMatchObject({ title: '2026 CN 第一赛段常规赛 · 第 1 周 · 地图熟练度', patch: '12.05', recordedCount: 7 });
  expect(cnStage.cards.map(card => card.map.id)).toEqual(['bind', 'breeze', 'fracture', 'haven', 'lotus', 'pearl', 'split']);
});

it('keeps a zero-sample map visible and excludes it from the historical average', () => {
  const team = historicalEdition(2025).playableTeams.find(team => team.id === 'hist-2025:100t')!;
  const mastery = getTeamMapMastery(team);

  expect(mastery.cards).toHaveLength(7);
  const abyss = mastery.cards.find(card => card.map.id === 'abyss');
  expect(abyss?.score).toBeUndefined();
  expect(abyss?.emptyReason).toContain('当年一级赛事无完赛样本');
  expect(mastery).toMatchObject({ recordedCount: 6, average: 75.5 });
});

it('keeps the classic active-pool average and retired Ascent rating', () => {
  const team = TEAMS_2026.find(team => team.id === 'xlg')!;
  const mastery = getTeamMapMastery(team);

  expect(mastery).toMatchObject({ historical: false, average: 85.1 });
  expect(mastery.cards.find(card => card.map.id === 'ascent')).toMatchObject({ active: false, score: 79 });
});
