import { legacyScoreFixture } from '../engine/legacyScoreFixture';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MatchSimulator } from '../engine';
import type { ScheduleMatch } from '../types';
import { simulateSingleMapScore } from './tournamentEngine';
import { findMatchById, getActiveStageMatches, liveMatchScope, useCareerStore } from './useCareerStore';

const career = useCareerStore.getState;
const rng = () => 0.5;

function game(match: ScheduleMatch, finished: boolean) {
  const { teams } = career();
  const teamA = teams[match.teamAId!]!, teamB = teams[match.teamBId!]!;
  const restore = finished ? legacyScoreFixture('icebox','breeze') : undefined;
  const sim = new MatchSimulator({
    matchId: match.id, bestOf: match.bestOf, teamA, teamB, rng,
    mapOrder: finished ? ['icebox', 'breeze', 'split'] : ['lotus', 'haven', 'bind'],
    scoreOnlyMap: (map, side, roll) =>
      simulateSingleMapScore(teamA, teamB, map, roll, false, { forceStartingAttackSide: side }),
  });
  const snapshot = sim.exportSessionState(true)!;
  restore?.();
  return snapshot;
}

function setup(finished = false, regular = false) {
  career().startNewCareer('xlg', 'isolated-guard');
  if (regular) {
    career().simulateCurrentStage(rng);
    career().simulateCurrentStage(rng);
    expect(career().phase).toBe('STAGE_1_REGULAR');
  } else career().simulateCurrentRound(rng);
  const match = career().getNextUserMatch()!;
  const live = game(match, finished);
  career().saveActiveLiveMatch(live, liveMatchScope(career()));
  expect(career().activeLiveMatch?.matchId).toBe(match.id);
  expect(Boolean(career().activeLiveMatch?.awaitingConfirmation)).toBe(finished);
  return match;
}

afterEach(() => {
  vi.unstubAllGlobals();
  career().resetStore();
});

describe('生涯同场保护', () => {
  it.each([false, true])('直播或待确认（%s）时拒绝替代模拟、整轮整段和重复开赛', finished => {
    const match = setup(finished);
    const state = career();
    const roll = vi.fn(rng);
    expect(state.simulateMatch(match.id, roll)).toBeNull();
    expect(state.simulateNextUserMatch(roll)).toBeNull();
    expect(state.simulateCurrentRound(roll)).toEqual([]);
    expect(state.simulateCurrentPlayoffRound(roll)).toEqual([]);
    state.simulateCurrentStage(roll);
    state.simulateAllPlayoffs(roll);
    expect(roll).not.toHaveBeenCalled();
    expect(career()).toBe(state);
    expect(findMatchById(career(), match.id)?.status).toBe('PENDING');
    const other = getActiveStageMatches(state).find(m =>
      m.id !== match.id && m.status === 'PENDING' && m.teamAId && m.teamBId)!;
    state.saveActiveLiveMatch(game(other, false), liveMatchScope(state));
    expect(career().activeLiveMatch).toBe(state.activeLiveMatch);
    expect(state.simulateMatch(other.id, rng)?.status).toBe('COMPLETED');
    expect(career().activeLiveMatch).toBe(state.activeLiveMatch);
    expect(findMatchById(career(), match.id)?.status).toBe('PENDING');
  });

  it('常规赛阻止同周、批量和手工替代，不影响正常确认', () => {
    const match = setup(false, true);
    const state = career();
    const roll = vi.fn(rng);
    expect(state.simulateNextUserRegularMatch(roll)).toBeNull();
    expect(state.simulateRegularRound(match.round, roll)).toEqual([]);
    state.simulateAllRegularSeason(roll);
    expect(roll).not.toHaveBeenCalled();
    expect(state.recordManualMatchResult(match.id, game(match, true).mapScoreRecords)).toBeNull();
    expect(career()).toBe(state);
  });

  it('待确认不接受迟到的回合快照和不同比分，同场原赛果只提交一次', () => {
    const match = setup(true);
    const state = career();
    const scores = state.activeLiveMatch!.mapScoreRecords;
    const other = structuredClone(scores);
    other[0]!.teamAScore++;
    state.saveActiveLiveMatch(game(match, false), liveMatchScope(state));
    expect(state.recordManualMatchResult(match.id, other)).toBeNull();
    expect(career()).toBe(state);
    const copied = structuredClone(scores);
    copied[0]!.mvpPlayerId = 'not-a-game-result';
    const result = state.recordManualMatchResult(match.id, copied);
    expect(result?.mapResults).toEqual(scores);
    expect(career().activeLiveMatch).toBeNull();
    expect(career().recordManualMatchResult(match.id, scores)).toBeNull();
  });

  it('读档时较晚写入的旧局缓存不能回退已待确认的复盘', () => {
    const match = setup(true);
    const state = career();
    const delayed = { ...game(match, false), scope: liveMatchScope(state),
      updatedAt: new Date(Date.parse(state.activeLiveMatch!.updatedAt) + 1000).toISOString() };
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => key === 'vct2026_active_live_match_v1' ? JSON.stringify(delayed) : null,
    });
    expect(state.hydrateActiveLiveMatch()).toEqual(state.activeLiveMatch);
    expect(career().activeLiveMatch?.awaitingConfirmation).toBe(true);
  });
});
