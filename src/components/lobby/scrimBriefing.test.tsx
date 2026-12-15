import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { academyPlayers } from '../../store/youthAcademy';
import { getScrimPlan, useCareerStore } from '../../store/useCareerStore';
import { ScrimPanel } from './ScrimPanel';
import { fixturePractice, mapReading, nextMatchAdvice, practiceMaps, practicePartners, practiceSides, seasonPractice } from './scrimBriefing';

// Server rendering otherwise reads Zustand's boot-time lobby instead of the test career.
vi.mock('../../store/useCareerStore', async importOriginal => {
  const store = await importOriginal<typeof import('../../store/useCareerStore')>();
  return { ...store, useCareerStore: Object.assign(() => store.useCareerStore.getState(), store.useCareerStore) };
});

const career = useCareerStore.getState;

function plan() {
  const result = getScrimPlan(career());
  if ('reason' in result) throw Error(result.reason);
  return result;
}

it('compares the XLG roster and active pool, then retires advice after a legal lineup change, match or new season', () => {
  career().startNewCareer('xlg','scrim-ui');
  const start = plan();
  const { best, weakest, cards } = practiceMaps(start);
  expect(cards).toHaveLength(7);
  expect(best?.id).toBe('lotus');
  expect(weakest?.id).toBe('haven');
  const { closest, choices, specialist } = practicePartners(start, 'haven');
  expect(closest.rating).toBe(86.8); // V2.3 XLG is 87.0; the nearest other lineup is 86.8.
  expect(specialist?.map.score).toBe(Math.max(...choices.map(c => c.map.score!)));
  expect(renderToStaticMarkup(<ScrimPanel readOnly/>)).not.toContain('安排训练赛');
  expect(renderToStaticMarkup(<ScrimPanel/>)).toContain('下场对手待定');
  career().playScrim({ token: start.token, mapId:'haven', partnerId:'edg', start:'defense' });
  const current = () => fixturePractice(plan(), seasonPractice(career()));
  const advice = () => nextMatchAdvice(plan(), current());
  expect(practiceMaps(plan(), current()).weakest?.played).toBe(1);
  expect(advice()).toContain('隐世修所');
  expect(advice()).toContain('对手待定');
  career().simulateCurrentRound(() => 0.4);
  expect(advice()).toContain(plan().opponent!.shortName);
  const team = career().teams.xlg!, other = career().teams.edg!;
  expect(career().tradeDynastyStarter(team.roster[0]!.id, other.id, other.roster[1]!.id)).toBe(false);
  expect(career().academyAction({kind:'scout',region:'CN'}).ok).toBe(true);
  const prospect=academyPlayers(career().youthAcademy,team.id)[0]!;
  expect(career().academyAction({kind:'promote',id:prospect.id,outgoing:team.roster[0]!.id}).ok).toBe(true);
  expect(advice()).toBeNull();
  career().playScrim({ token: plan().token, mapId:'lotus', partnerId:'edg', start:'attack' });
  expect(advice()).toContain('莲华古城');
  career().simulateNextUserMatch(() => 0.4);
  expect(renderToStaticMarkup(<ScrimPanel/>)).not.toContain('下场备战');
  expect(seasonPractice(career())).toHaveLength(2);
  career().startNextSeason();
  expect(seasonPractice(career())).toEqual([]);
});

it('labels historical samples separately from simulation parameters and does not invent missing scores', () => {
  career().startNewCareer('hist-2025:100t','hist-2025:scrim-samples');
  const { team } = plan();
  expect(team.mapMastery.abyss).toBeTypeOf('number');
  expect(mapReading(team, 'abyss')).toEqual({ score: undefined, label: '暂无数值' });
  expect(practiceMaps(plan()).weakest?.id).not.toBe('abyss');
  career().startNewCareer('hist-2026:ag','hist-2026:scrim-samples');
  expect(mapReading(plan().team, 'breeze')).toEqual({ score: 75, label: '75 小样本' });
});

it('compares wins per regulation round across both starting sides without treating overtime as a half', () => {
  career().startNewCareer('xlg','scrim-sides');
  for (const start of ['defense', 'attack'] as const) {
    career().playScrim({ token: plan().token, mapId: 'bind', partnerId: 'edg', start });
  }
  const results = seasonPractice(career());
  const [attack, defense] = results.map(r => r.report.score);
  Object.assign(attack!, { half1Score:{teamA:7,teamB:5}, half2Score:{teamA:6,teamB:0} });
  Object.assign(defense!, { half1Score:{teamA:5,teamB:7}, half2Score:{teamA:7,teamB:5}, overtimeScore:{teamA:4,teamB:2} });
  expect(practiceSides(results)).toBe('常规回合进攻 14/24，防守 11/18。防守拿分率更高，可试先守。');
});

it('keeps readable results in history but requires the correct season, phase, fixture and exact five for advice', () => {
  career().startNewCareer('xlg', 'scrim-scope');
  const p = plan();
  career().playScrim({ token: p.token, mapId: 'lotus', partnerId: 'edg', start: 'attack' });
  const [item] = seasonPractice(career());
  const current = () => fixturePractice(p, [item!]);
  expect(current()).toHaveLength(1);
  const original = item!.report;
  for (const patch of [
    { seasonYear: original.seasonYear + 1 }, { teamId: 'edg' }, { phase: 'COMPLETED' as const },
    { fixtureId: original.fixtureId + '-other' }, { lineup: [...original.lineup, 'extra'] },
  ]) {
    item!.report = { ...original, ...patch };
    expect(current()).toEqual([]);
  }
  item!.report = { ...original };
  Reflect.deleteProperty(item!.report, 'lineup');
  expect(current()).toEqual([]);
  delete item!.report.score.startingAttackTeamId;
  const html = renderToStaticMarkup(<ScrimPanel/>);
  expect(html).toContain('本次报告仅供回看');
  expect(html).not.toMatch(/下场备战|先攻|先守/);
});

it('does not invent side results from missing, malformed or foreign opening-side data', () => {
  career().startNewCareer('xlg', 'scrim-invalid-sides');
  career().playScrim({ token: plan().token, mapId: 'lotus', partnerId: 'edg', start: 'attack' });
  const results = seasonPractice(career());
  const score = results[0]!.report.score;
  score.startingAttackTeamId = 'other';
  expect(practiceSides(results)).toBe('');
  score.startingAttackTeamId = 'xlg';
  score.half1Score = { teamA: -1, teamB: 13 };
  expect(practiceSides(results)).toBe('');
  delete score.half1Score;
  expect(practiceSides(results)).toBe('');
});
