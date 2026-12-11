import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { createMastersTournamentState } from '../../store';
import type { ScheduleMatch } from '../../types';
import { MastersTournamentPanel } from './MastersTournamentPanel';
import { getKickoffRoundSections, getTeamStageRecord, isWaitingForKickoffByeOpponent } from './TournamentStagePresentation';

function match(
  round: number,
  status: ScheduleMatch['status'],
  ready = true,
): ScheduleMatch {
  return {
    id: `match-${round}`,
    stage: 'KICKOFF',
    round,
    status,
    bestOf: 3,
    teamAId: 'a',
    teamBId: ready ? 'b' : null,
    teamAMapsWon: status === 'COMPLETED' ? 2 : 0,
    teamBMapsWon: 0,
    winnerId: status === 'COMPLETED' ? 'a' : null,
    mapResults: [],
  };
}

describe('tournament stage presentation', () => {
  it('identifies a seeded opening bye only while the first opponent is pending', () => {
    const opener = { ...match(1, 'PENDING'), teamAId: 'b', teamBId: 'c' };
    const bye = match(2, 'PENDING', false);

    expect(isWaitingForKickoffByeOpponent([opener, bye], 'a')).toBe(true);
    expect(isWaitingForKickoffByeOpponent([opener, bye], 'b')).toBe(false);
    expect(isWaitingForKickoffByeOpponent([opener, bye], 'd')).toBe(false);
    expect(isWaitingForKickoffByeOpponent([opener, { ...bye, teamBId: 'b' }], 'a')).toBe(false);
    expect(isWaitingForKickoffByeOpponent([match(1, 'COMPLETED'), bye], 'a')).toBe(false);
  });

  it('pins the earliest playable Kickoff round and moves completed rounds to history', () => {
    const result = getKickoffRoundSections([
      match(1, 'COMPLETED'),
      match(2, 'PENDING'),
      match(3, 'PENDING', false),
      match(4, 'COMPLETED'),
      match(5, 'PENDING'),
    ]);
    expect(result.active?.round).toBe(2);
    expect(result.upcoming.map(({ round }) => round)).toEqual([3, 5]);
    expect(result.history.map(({ round }) => round)).toEqual([4, 1]);
    expect(getTeamStageRecord(result.history.flatMap(({ matches }) => matches), 'a')).toBe('我队 2 胜 0 负');
  });

  it('keeps seeds first during Swiss and folds Swiss below the active playoff bracket', () => {
    const swiss = createMastersTournamentState({
      id: 'MASTERS_SANTIAGO',
      nameZh: '大师赛',
      qualifiersByRegion: {
        CN: ['c1', 'c2', 'c3'], Americas: ['a1', 'a2', 'a3'],
        EMEA: ['e1', 'e2', 'e3'], Pacific: ['p1', 'p2', 'p3'],
      },
    });
    const swissHtml = renderToStaticMarkup(<MastersTournamentPanel masters={swiss} onInspectTeam={() => {}} readOnly />);
    expect(swissHtml.indexOf('4 支赛区 #1 种子（')).toBeLessThan(swissHtml.indexOf('瑞士轮阶段 Swiss Stage'));
    expect(swissHtml).not.toContain('<details');

    const masters = {
      ...swiss,
      playoffMatches: [{ ...match(1, 'PENDING'), stage: 'MASTERS_PLAYOFFS' as const, bracketSlot: 'UB_QF1' as const }],
    };
    const playoffHtml = renderToStaticMarkup(<MastersTournamentPanel masters={masters} onInspectTeam={() => {}} readOnly />);
    expect(playoffHtml.indexOf('UB QF1')).toBeLessThan(playoffHtml.indexOf('4 支赛区 #1 种子（'));
    expect(playoffHtml).toMatch(/<details (?:(?!\bopen=).)*><summary[^>]*>.*?瑞士轮 · 已结束/s);
    expect(playoffHtml.indexOf('瑞士轮 · 已结束')).toBeLessThan(playoffHtml.indexOf('瑞士轮阶段 Swiss Stage'));
  });
});
