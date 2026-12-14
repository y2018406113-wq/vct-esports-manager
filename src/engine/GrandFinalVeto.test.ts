import { describe, expect, it } from 'vitest';
import { TEAMS_BY_ID } from '../data';
import { packPreparation, preparationKey, restorePreparation } from '../components/bp/preparation';
import { generateKickoffRegionBracket, hasUpperFinalist, selectSeriesMaps } from '../store/tournamentEngine';
import {
  applyBPVetoAction, autoCompleteBPVeto, buildBPSteps, createInitialBPVetoState, stepAIIfNeeded,
} from './BPEngine';

const teams = { teamA: TEAMS_BY_ID.xlg!, teamB: TEAMS_BY_ID.edg! };
const final = { ...teams, bestOf: 5 as const, upperBracketAdvantageTeamA: true };

describe('双败 BO5 总决赛：胜者组 2 Ban', () => {
  it('胜者组可连续禁两图，禁止重复；败者组 AI 不会插队', () => {
    const initial = createInitialBPVetoState(final);
    const [m1, m2] = initial.availableMaps;
    const first = applyBPVetoAction(initial, { mapId: m1 });
    expect(stepAIIfNeeded(first)).toBe(first);
    expect(() => applyBPVetoAction(first, { mapId: m1 })).toThrow('Invalid BAN');
    const second = applyBPVetoAction(first, { mapId: m2 });
    expect(second.bannedMaps).toEqual([m1, m2]);
    expect(second.vetoLog.map(e => e.actor)).toEqual(['A', 'A']);
    expect(second.availableMaps).toHaveLength(5);
  });

  it('胜者组 AI 先连禁两图，随后人机轮流选图选边，剩余第 7 图自动锁定', () => {
    let state = createInitialBPVetoState({ ...final, userSide: 'B' });
    const pool = state.availableMaps;
    state = stepAIIfNeeded(stepAIIfNeeded(state));
    expect(state.bannedMaps).toHaveLength(2);
    expect(state.vetoLog.map(e => e.actor)).toEqual(['A', 'A']);
    for (let i = 0; i < 9; i++) {
      const step = state.steps[state.currentStepIndex]!;
      state = step.actor === 'A' ? stepAIIfNeeded(state) :
        applyBPVetoAction(state, step.kind === 'SIDE' ? { stance:'DEFEND' } : { mapId:state.availableMaps[0] });
    }
    expect(state.completed).toBe(true);
    expect(state.pickedMaps.map(p => p.pickedBy)).toEqual(['A','B','A','B','DECIDER']);
    expect(state.pickedMaps.map(p => p.sidePickedBy)).toEqual(['B','A','B','A','B']);
    expect(state.availableMaps).toEqual([]);
    expect([...state.bannedMaps, ...state.pickedMaps.map(p => p.mapId)].sort()).toEqual([...pool].sort());
  });

  it('普通 BO5、败者组决赛保留各禁一图；BO3 不变', () => {
    for (const bestOf of [3, 5] as const) {
      const steps = buildBPSteps(bestOf);
      expect(steps.filter(s => s.kind === 'BAN').map(s => s.actor)).toEqual(bestOf === 3 ? ['A','B','A','B'] : ['A','B']);
      expect(steps.at(-1)?.actor).toBe('B');
    }
  });

  it('双败胜者组可让对方先选，禁图归属不交换，重载和撤销保留顺序', () => {
    const initial = createInitialBPVetoState({ ...final, firstPickSide: 'B' });
    const first = applyBPVetoAction(initial, { mapId: initial.availableMaps[0] });
    const key = preparationKey(initial, 'KICKOFF', 8);
    const packed = packPreparation('slot1', 'GF', key, first, [initial], {}, {}, 0);
    const restored = restorePreparation(createInitialBPVetoState(final), 'slot1','GF', key, packed)!;
    expect(restored.trail[0]!.steps).toEqual(initial.steps);
    const full = autoCompleteBPVeto(restored.veto);
    expect(full.vetoLog.slice(0, 2).map(e => e.actor)).toEqual(['A', 'A']);
    expect(full.pickedMaps.map(p => p.pickedBy)).toEqual(['B','A','B','A','DECIDER']);
    expect(full.pickedMaps.map(p => p.sidePickedBy)).toEqual(['A','B','A','B','A']);
  });

  it('015 已作出的双方禁图、决胜图选边方不变；撤回后按新规则连禁', () => {
    const initial = createInitialBPVetoState(final);
    const key = preparationKey(initial, 'KICKOFF', 8);
    const [m1, m2] = initial.availableMaps;
    const saved = { scope: 's', matchId: 'GF', signature: key,
      actions: [{mapId: m1}, {mapId: m2}], undoSteps: [0], activeMap: 0, drafts: {}, openings: {} };
    const old = restorePreparation(initial, 's', 'GF', key, saved)!;
    expect(old.veto.vetoLog.map(e => e.actor)).toEqual(['A','B']);
    expect(old.veto.steps.at(-1)?.actor).toBe('A');
    expect(old.trail[0]!.steps[1]!.actor).toBe('A');
    const one = restorePreparation(initial, 's', 'GF', key, { ...saved, actions: saved.actions.slice(0,1) })!;
    expect(one.veto.steps[1]!.actor).toBe('A');
  });

  it('仅双败 BO5 总决赛给连禁，旧档无标志可按同赛区胜者决赛晋级记录识别', () => {
    const stage = generateKickoffRegionBracket('CN', TEAMS_BY_ID);
    const gf = stage.find(m => m.bracketSlot === 'GF')!;
    expect(stage.filter(m => hasUpperFinalist(m, stage))).toEqual([gf]);
    const old = { ...gf, teamAId: teams.teamA.id, upperBracketAdvantage: undefined };
    const ub = { ...stage.find(m => m.bracketSlot === 'UB_F')!, winnerId: teams.teamA.id };
    expect(hasUpperFinalist(old, [ub])).toBe(true);
    expect(hasUpperFinalist(old, [{ ...ub, region: 'Pacific' }])).toBe(false);
    expect(hasUpperFinalist(old, [])).toBe(false); // 单败总决赛
    expect(hasUpperFinalist({ ...gf, bestOf: 3 }, stage)).toBe(false);
  });

  it('快速模拟与一键自动进场使用同一套双禁与图序', () => {
    const state = createInitialBPVetoState(final);
    const live = autoCompleteBPVeto(state);
    expect(selectSeriesMaps(teams.teamA, teams.teamB, 5, true, state.availableMaps)).toEqual(live.pickedMaps.map(p => p.mapId));
  });
});
