import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { TEAMS_BY_ID } from '../../data';
import { applyBPVetoAction, createInitialBPVetoState, MatchSimulator } from '../../engine';
import type { CoachMapNote, MapScoreRecord, RoundHistoryEntry, ScheduleMatch, TeamSide } from '../../types';
import { previousRecord, scoutVeto, simulationMastery } from '../bp/scouting';
import { SavedCoachReview } from './CoachReview';
import { commandName, MatchNotebook, turningPoint, withNotes } from './matchday';

const teamA = TEAMS_BY_ID.xlg!;
const teamB = TEAMS_BY_ID.edg!;
const options = { matchId: 'coach-test', teamA, teamB, bestOf: 3 as const };
const score: MapScoreRecord = { mapId: 'bind', teamAScore: 13, teamBScore: 8, winnerId: teamA.id, mvpPlayerId: '' };
const game: ScheduleMatch = {
  id: 'round-1', stage: 'KICKOFF', round: 1, bestOf: 3, status: 'COMPLETED', teamAMapsWon: 2, teamBMapsWon: 0,
  teamAId: teamA.id, teamBId: teamB.id, winnerId: teamA.id, mapResults: [score],
};

function rounds(winners: string): RoundHistoryEntry[] {
  return [...winners].map((winner, i) => ({
    roundNumber: i + 1, winnerSide: winner as TeamSide, reason: 'ELIMINATION',
    attackingSide: i < 12 ? 'A' : 'B', teamABuyTier: 'Full', teamBBuyTier: 'Eco',
  }));
}

describe('赛前情报', () => {
  it('区分真 75 和缺值，按当前操作方、禁选类型和剩余图池比较', () => {
    const veto = createInitialBPVetoState({ ...options,
      teamA: { ...teamA, mapMastery: { ...teamA.mapMastery, bind: 75, lotus: 40 } },
      teamB: { ...teamB, mapMastery: { ...teamB.mapMastery, bind: 70, lotus: 90 } },
    });
    veto.availableMaps = ['icebox', 'bind', 'lotus'];
    expect(simulationMastery(veto.teamA, 'icebox')).toBeUndefined();
    expect(scoutVeto(veto)).toMatchObject({ count: 2, banning: true, best: { id: 'lotus', gap: -50 } });
    const next = applyBPVetoAction(veto, { mapId: 'lotus' });
    expect(scoutVeto(next)).toBeUndefined();
    expect(scoutVeto({ ...next, userSide: 'B' })).toMatchObject({ best: { id: 'bind', gap: -5 } });
    expect(scoutVeto({ ...veto, currentStepIndex: 2 })).toMatchObject({ banning: false, best: { id: 'bind', ours: 75 } });
    expect(scoutVeto({ ...veto, availableMaps: ['icebox'] })).toBeUndefined();
    expect(scoutVeto({ ...veto, completed: true })).toBeUndefined();
  });

  it('排除同轮、未来轮、未完赛、其他赛段、匿名和无图池依据的历史比分', () => {
    const fixture = { ...game, id: 'next', round: 2 };
    const games: ScheduleMatch[] = [game, fixture, { ...game, round: 2 }, { ...game, round: 3 },
      { ...game, status: 'PENDING' }, { ...game, stage: 'STAGE_PLAYOFFS' },
      { ...game, historicalMapPoolId: null }, { ...game, id: 'hist-old' }];
    expect(previousRecord(games, fixture, teamB.id, 'bind')).toBe('0胜1负 · 小样本');
    expect(previousRecord(games, fixture, teamA.id, 'haven')).toBe('暂无记录');
    expect(previousRecord(games, undefined, teamA.id, 'bind')).toBe('暂无记录');
  });
});

describe('临场与复盘', () => {
  it('首局只下达一次，临场改令覆盖预设，断点恢复不重发，换回合重置', () => {
    const sim = new MatchSimulator({ ...options, mapOrder: ['bind', 'lotus', 'haven'], controlledSide: 'B' });
    const notebook = new MatchNotebook([{ mapId: 'bind', side: 'B', orders: [], opening: 'EXECUTE_A' }]);
    expect(notebook.read(sim).teamTactic).toBe('EXECUTE_A');
    sim.setTeamTactic('B', 'DEFAULT');
    expect(notebook.read(sim).teamTactic).toBe('DEFAULT');
    const saved = { ...sim.exportResumeState()!, coachNotes: notebook.notes };
    const resume = MatchSimulator.restore(saved);
    const restored = new MatchNotebook(undefined, saved);
    expect(restored.read(resume).teamTactic).toBe('DEFAULT');
    resume.setTeamTactic('B', 'AGGRO_INFO');
    restored.read(resume);
    resume.fastForwardRound();
    const next = restored.read(resume);
    expect(next.teamTactic).toBe('DEFAULT');
    expect(restored.notes[0]?.orders).toEqual([{
      round: 1, attackingSide: 'A', command: 'AGGRO_INFO', won: next.round.roundHistory[0]?.winnerSide === 'B',
    }]);
    expect(saved.coachNotes[0]?.orders).toHaveLength(0);
    const old = resume.exportResumeState()!;
    const legacy = new MatchNotebook(undefined, old);
    legacy.read(MatchSimulator.restore(old));
    expect(legacy.notes[0]?.orders).toHaveLength(0);
  });

  it('BO5 从仅比分地图转到实况，未出场地图不套用战术，不给比分图补造回合', () => {
    const sim = new MatchSimulator({ ...options, bestOf: 5, mapOrder: ['breeze', 'bind', 'haven', 'lotus', 'sunset'],
      scoreOnlyMap: mapId => ({ ...score, mapId }),
    });
    const notes: CoachMapNote[] = [
      { mapId: 'breeze', pickedBy: 'B', side: 'A', orders: [] },
      { mapId: 'bind', side: 'A', orders: [], opening: 'EXECUTE_B' },
      { mapId: 'haven', side: 'A', orders: [], opening: 'AGGRO_INFO' },
    ];
    const book = new MatchNotebook(notes);
    const snap = book.read(sim);
    expect(snap.bo3.currentMapIndex).toBe(1);
    expect(snap.teamTactic).toBe('EXECUTE_B');
    expect(withNotes(snap.mapScoreRecords, book.notes)).toEqual([{ ...score, mapId: 'breeze', coachNote: notes[0] }]);
    expect(withNotes([score], notes)).toEqual([score]);
    expect(book.notes[2]?.orders).toHaveLength(0);
  });

  it('直接快进不补造已清空的上图回合，跨图按图号下达新命令', () => {
    const start = new MatchSimulator({ ...options, mapOrder: ['bind', 'lotus', 'haven'] }).exportResumeState()!;
    start.prngState = 123456;
    const sim = MatchSimulator.restore(start);
    const book = new MatchNotebook([
      { mapId: 'bind', side: 'A', orders: [], opening: 'AGGRO_INFO' },
      { mapId: 'lotus', side: 'A', orders: [], opening: 'EXECUTE_C' },
    ]);
    book.read(sim);
    sim.fastForwardMap();
    book.read(sim);
    expect(sim.getSnapshot().map.id).toBe('lotus');
    expect(sim.getSnapshot().teamTactic).toBe('EXECUTE_C');
    expect(book.notes[0]?.orders[0]).toMatchObject({ command: 'AGGRO_INFO', won: undefined });
    expect(book.notes[0]?.pivot).toBeUndefined();
    expect(book.notes[1]?.pivot).toBeUndefined();
  }, 30000);

  it('换边和加时按记录解释攻守，存在缺失回合不推断转折，不把队伍 B 的比分写反', () => {
    expect(commandName('EXECUTE_B', false)).toBe('重防 B 区');
    expect(commandName('EXECUTE_B', true)).toBe('B 区爆弹');
    expect(turningPoint(rounds('BAAABBBB'), 'B')).toMatchObject({ before: [1, 3], after: [5, 3], start: 5, end: 8 });
    expect(turningPoint(rounds('AB'.repeat(12) + 'BB'), 'B')).toMatchObject({ end: 26, after: [14, 12] });
    expect(turningPoint(rounds('AAABB').slice(1), 'A')).toBeUndefined();
    expect(turningPoint([], 'B')).toBeUndefined();
  });

  it('确认后仅回看已附笔记的赛果，旧档、未完赛和图池待核不补录', () => {
    const note: CoachMapNote = { mapId: 'bind', side: 'B', orders: [], pivot: turningPoint(rounds('AAABBBB'), 'B') };
    const match = { ...game, mapResults: withNotes([score], [note]) };
    const render = (m: ScheduleMatch) => renderToStaticMarkup(<SavedCoachReview match={m} teamA={teamA} teamB={teamB} />);
    expect(render(match)).toContain('我方反超');
    expect(render(match)).not.toContain('<button');
    expect(render({ ...match, status: 'PENDING' })).toBe('');
    expect(render({ ...match, historicalMapPoolId: null })).toBe('');
    expect(render(game)).toBe('');
  });
});
