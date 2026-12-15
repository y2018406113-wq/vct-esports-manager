import { afterEach, expect, it } from 'vitest';
import { draftIssues } from './customPlayer';
import { listPlayers } from '../components/lobby/manager/market';
import { playerKey } from './playerRegions';
import { masteryAfterSeries } from './scrims';
import { contractOf, transferBook } from './transferEngine';
import { getActiveStageMatches, useCareerStore } from './useCareerStore';

const get = useCareerStore.getState;
afterEach(() => get().resetStore());

it('preserves negotiated deals for both registered and academy reserves and refuses duplicate normalized IDs', () => {
  get().startNewCareer('xlg', 'club-reserve-union');
  const s = get();
  const less = s.teams.kru!.reserves!.find(p => p.handle.toLowerCase() === 'less')!;
  const draft = { handle: ' Ｌｅｓｓ ', nationality: 'Brazil', age: 20 };
  expect(listPlayers(s, 'ALL', 'ALL', '').filter(row => row.seller)).toHaveLength(235);
  expect(listPlayers(s, 'ALL', 'ALL', 'Less')).toEqual(expect.arrayContaining([
    expect.objectContaining({ player: less, bench: true }),
  ]));
  expect(listPlayers(s, 'Americas', 'ALL', '', 'kru')).toHaveLength(6);
  expect(draftIssues(s, draft).handle).toBeTruthy();
  expect(draftIssues(s, draft, less).handle).toBeUndefined();
  const academyPlayer = { ...s.teams.xlg!.roster[0]!, id: 'club-qa-academy-reserve', handle: 'QA-Academy' };
  const academy = { ...s.youthAcademy, reserves: [{ player: academyPlayer }] };
  const benchDeal = { ...contractOf(s.transferMarket, less), salary: 54000, years: 3 as const };
  const academyDeal = { ...contractOf(s.transferMarket, academyPlayer), salary: 43000, years: 2 as const };
  const saved = { ...s.transferMarket, contracts: { ...s.transferMarket.contracts,
    [playerKey(less)]: benchDeal, [playerKey(academyPlayer)]: academyDeal } };
  const book = transferBook({ ...s, youthAcademy: academy }, saved);
  expect(book.contracts[playerKey(less)]).toEqual(benchDeal);
  expect(book.contracts[playerKey(academyPlayer)]).toEqual(academyDeal);
  expect(draftIssues({ ...s, youthAcademy: academy }, { ...draft, handle: academyPlayer.handle }).handle).toBeTruthy();
});

it('retains official map proficiency on the same real fixture that opens the seeded league window', () => {
  get().startNewCareer('xlg', 'club-window-training');
  let counted = 0;
  const stop = useCareerStore.subscribe((next, previous) => {
    if ((next.transferMarket.window ?? 0) <= (previous.transferMarket.window ?? 0)) return;
    const pending = new Set(getActiveStageMatches(previous).filter(m => m.status === 'PENDING').map(m => m.id));
    const closed = Object.values(next.kickoffBrackets ?? {}).flat().filter(m => pending.has(m.id) && m.status === 'COMPLETED');
    expect(closed).toHaveLength(1);
    const match = closed[0]!;
    const expected = masteryAfterSeries(previous.teams, match);
    expect(expected).not.toBe(previous.teams);
    const ids = [match.teamAId!, match.teamBId!];
    expect(ids.some(id => JSON.stringify(expected[id]!.mapMastery) !== JSON.stringify(previous.teams[id]!.mapMastery))).toBe(true);
    for (const id of ids) expect(next.teams[id]!.mapMastery).toEqual(expected[id]!.mapMastery);
    expect(next.transferMarket.news?.length).toBeGreaterThan(0);
    counted++;
  });
  try { get().simulateCurrentStage(() => .38); } finally { stop(); }
  expect(counted).toBe(1);
});
