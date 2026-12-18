import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { getScrimPlan, useCareerStore } from '../../store/useCareerStore';
import { BpScrimHint } from './BpScrimHint';

vi.mock('../../store/useCareerStore', async importOriginal => {
  const store = await importOriginal<typeof import('../../store/useCareerStore')>();
  return { ...store, useCareerStore: Object.assign((select?: (s: ReturnType<typeof store.useCareerStore.getState>) => unknown) => {
    const state=store.useCareerStore.getState(); return select ? select(state) : state;
  }, store.useCareerStore) };
});

const career = useCareerStore.getState;
function plan() {
  const r = getScrimPlan(career());
  if ('reason' in r) throw Error(r.reason);
  return r;
}
function train(mapId: 'lotus' | 'haven' = 'lotus') {
  career().playScrim({ token: plan().token, mapId, partnerId: career().teams.edg ? 'edg' : plan().partners[0]!.id, start: 'attack' });
}

it('shows the same-fixture training result only for the pending match, user team and trained map', () => {
  career().startNewCareer('xlg', 'bp-scrim-hint');
  const p = plan();
  expect(renderToStaticMarkup(<BpScrimHint matchId={p.fixture.id} team={p.team} mapId="lotus" />)).toBe('');
  train('lotus');
  const hint = renderToStaticMarkup(<BpScrimHint matchId={p.fixture.id} team={p.team} mapId="lotus" />);
  expect(hint).toContain('本图训练');
  expect(hint).toContain('进攻');
  // Other map, other match (exhibition), other team: nothing.
  expect(renderToStaticMarkup(<BpScrimHint matchId={p.fixture.id} team={p.team} mapId="haven" />)).toBe('');
  expect(renderToStaticMarkup(<BpScrimHint matchId="exhibition-1" team={p.team} mapId="lotus" />)).toBe('');
  const other = Object.values(career().teams).find(t => t.id !== p.team.id)!;
  expect(renderToStaticMarkup(<BpScrimHint matchId={p.fixture.id} team={other} mapId="lotus" />)).toBe('');
});

it('retires the hint after a trade changes the lineup, and works for historical and 2027 careers', () => {
  career().startNewCareer('xlg', 'bp-scrim-trade');
  const p = plan();
  train('lotus');
  const team = career().teams.xlg!, other = career().teams.edg!;
  expect(career().tradeDynastyStarter(team.roster[0]!.id, other.id, other.roster[1]!.id)).toBe(true);
  expect(renderToStaticMarkup(<BpScrimHint matchId={p.fixture.id} team={career().teams.xlg!} mapId="lotus" />)).toBe('');

  career().startNewCareer('hist-2025:edg', 'hist-2025:bp-scrim-hint');
  const hp = plan();
  career().playScrim({ token: hp.token, mapId: hp.maps[0]!, partnerId: hp.partners[0]!.id, start: 'defense' });
  expect(renderToStaticMarkup(<BpScrimHint matchId={hp.fixture.id} team={hp.team} mapId={hp.maps[0]!} />)).toContain('本图训练');

  career().startNewCareer('xlg', 'bp-scrim-2027');
  career().startNextSeason();
  const p27 = plan();
  expect(career().seasonYear).toBe(2027);
  career().playScrim({ token: p27.token, mapId: p27.maps[0]!, partnerId: p27.partners[0]!.id, start: 'attack' });
  expect(renderToStaticMarkup(<BpScrimHint matchId={p27.fixture.id} team={p27.team} mapId={p27.maps[0]!} />)).toContain('本图训练');
});

it('does not use an old or partial lineup even with the same team and fixture ids', () => {
  career().startNewCareer('xlg', 'bp-lineup');
  train();
  const { team, fixture } = plan();
  const snapshot = { ...team, roster: team.roster.slice().reverse() };
  expect(renderToStaticMarkup(<BpScrimHint matchId={fixture.id} team={snapshot} mapId="lotus" />)).toBe('');
  const item = career().scrimQuota.history[0]!;
  const render = () => renderToStaticMarkup(<BpScrimHint matchId={fixture.id} team={team} mapId="lotus" />);
  item.report!.lineup.push('extra');
  expect(render()).toBe('');
  Reflect.deleteProperty(item.report!, 'lineup');
  expect(render()).toBe('');
  Reflect.deleteProperty(item, 'report');
  expect(render()).toBe('');
});

it('keeps a score-only report without inventing sides; ignores mismatched map, phase, season or score', () => {
  career().startNewCareer('hist-2025:edg', 'hist-2025:bp-score-only');
  const { team, fixture, token, partners } = plan();
  const record = career().playScrim({ token, mapId: 'split', partnerId: partners[0]!.id, start: 'defense' })!;
  const render = () => renderToStaticMarkup(<BpScrimHint matchId={fixture.id} team={team} mapId="split" />);
  const report = record.report!;
  delete report.score.startingAttackTeamId;
  expect(render()).toContain('本图训练');
  expect(render()).not.toMatch(/防守|进攻|先守|先攻/);
  delete report.score.half1Score;
  delete report.score.half2Score;
  expect(render()).toContain('本图训练');
  for (const patch of [
    { seasonYear: 2024 }, { phase: 'STAGE_1_REGULAR' as const }, { fixtureId: fixture.id + '-other' },
    { score: { ...report.score, mapId: 'haven' as const } },
    { score: { ...report.score, winnerId: 'unrelated' } },
  ]) {
    record.report = { ...report, ...patch };
    expect(render()).toBe('');
  }
  Reflect.deleteProperty(record.report!, 'score');
  expect(render()).toBe('');
});

it('uses both training starts for the live fixture and never leaks to exhibitions or other opponents', async () => {
  const { PreMatchBPStage } = await import('./PreMatchBPStage');
  career().startNewCareer('xlg', 'bp-routes');
  train();
  career().simulateCurrentRound(() => 0.4);
  const { team, opponent, fixture, token, maps } = plan();
  const other = Object.values(career().teams).find(t => t.id !== team.id && t.id !== opponent!.id)!;
  career().playScrim({ token, mapId: 'lotus', partnerId: other.id, start: 'defense' });
  const userSide = fixture.teamAId === team.id ? 'A' : 'B';
  const render = (isCareerMatch: boolean, rival = opponent!) => renderToStaticMarkup(<PreMatchBPStage
    matchId={fixture.id} isCareerMatch={isCareerMatch} userSide={userSide} bestOf={fixture.bestOf}
    teamA={userSide === 'A' ? team : rival} teamB={userSide === 'A' ? rival : team}
    mapPool={maps} onComplete={() => {}} />);
  const before = structuredClone(career().scrimQuota);
  const bp = render(true);
  const wins = before.history.filter(r => r.report!.score.winnerId === team.id).length;
  expect(bp).toContain(`本图训练 ${wins} 胜 ${2 - wins} 负`);
  expect(bp.match(/data-testid="bp-scrim-hint-/g)).toHaveLength(1);
  expect(render(false)).not.toContain('本图训练');
  expect(render(true, other)).not.toContain('本图训练');
  expect(career().scrimQuota).toEqual(before);
});

it('keeps identical team and match keys isolated between saves and across game weeks', async () => {
  career().startNewCareer('xlg', 'bp-first-save');
  train();
  await career().saveCurrentCareer();
  const last = plan();
  const hint = () => renderToStaticMarkup(<BpScrimHint matchId={plan().fixture.id} team={plan().team} mapId="lotus" />);
  expect(hint()).toContain('本图训练');
  career().startNewCareer('xlg', 'bp-second-save');
  expect(plan().fixture.id).toEqual(last.fixture.id);
  expect(hint()).toBe('');
  expect(await career().loadCareerFromSlot('bp-first-save')).toBe(true);
  expect(hint()).toContain('本图训练');
  let seed = 912;
  const rng = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
  career().simulateCurrentStage(rng);
  career().simulateCurrentStage(rng);
  expect(career().currentWeek).toBe(1);
  expect(hint()).toBe('');
  const job = { token: plan().token, mapId: 'lotus' as const, partnerId: 'edg', start: 'attack' as const };
  expect(career().playScrim(job)).toBeTruthy();
  expect(hint()).toContain('本图训练');
  career().simulateRegularRound(1, rng);
  expect(career().currentWeek).toBe(2);
  expect(career().scrimQuota.remainingThisWeek).toBe(3);
  expect(career().playScrim(job)).toBeNull();
  expect(hint()).toBe('');
});
