import { afterEach, describe, expect, it, vi } from 'vitest';
import { TEAMS_BY_ID } from '../../data';
import {
  applyBPVetoAction, autoCompleteBPVeto, buildAutoMatchDrafts, createInitialBPVetoState, stepAIIfNeeded,
} from '../../engine/BPEngine';
import { liveMatchScope, useCareerStore } from '../../store/useCareerStore';
import type { MatchPreparation } from '../../types';
import { packPreparation, preparationKey, restorePreparation } from './preparation';

const teams = {teamA: TEAMS_BY_ID.xlg!, teamB: TEAMS_BY_ID.te!};
const first = createInitialBPVetoState({...teams, bestOf: 3});
const key = preparationKey(first, 'KICKOFF', 2);
const second = applyBPVetoAction(first, {mapId: first.availableMaps[0]});
const third = stepAIIfNeeded(second);
const pack = () => packPreparation('slot1', 'final', key, third, [first], {}, {}, 0);
const restore = (save: MatchPreparation) => restorePreparation(first, 'slot1', 'final', key, save);

describe('备战断点', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('恢复 AI 回应前后的选图、撤销边界，断点不保存队伍快照', () => {
    const restored = restore(JSON.parse(JSON.stringify(pack())))!;
    expect(restored.veto.availableMaps).toEqual(third.availableMaps);
    expect(restored.trail).toEqual([first]);
    expect(JSON.stringify(pack())).not.toContain('roster');
    const waiting = restore({...pack(), actions: pack().actions.slice(0, 1)})!;
    expect(stepAIIfNeeded(waiting.veto).bannedMaps).toEqual(third.bannedMaps);
  });

  it.each([3, 5] as const)('BO%i 决胜图不重复选图，保留攻守、首局部署、特工与所选图', bestOf => {
    const initial = createInitialBPVetoState({...teams, bestOf, upperBracketAdvantageTeamA: true});
    const signature = preparationKey(initial, 'FINAL', 1);
    const done = autoCompleteBPVeto(initial);
    const drafts = Object.fromEntries(buildAutoMatchDrafts(done).map(({teamAAgents, teamBAgents}, i) =>
      [i, {teamAAgents: teamAAgents!, teamBAgents: teamBAgents!}]));
    const orders = {[done.pickedMaps[1]!.mapId]: 'EXECUTE_A' as const};
    const packed = packPreparation('slot1', 'final', signature, done, [initial], drafts, orders, 1);
    const restored = restorePreparation(initial, 'slot1', 'final', signature, JSON.parse(JSON.stringify(packed)))!;
    expect(restored.veto.pickedMaps).toEqual(done.pickedMaps);
    expect(restored).toMatchObject({drafts, openings: orders, activeMap: 1});
    const invalid = structuredClone(packed);
    invalid.drafts[1]!.teamAAgents[teams.teamA.roster[0]!.id] = 'does-not-exist';
    expect(restorePreparation(initial, 'slot1', 'final', signature, invalid)).toBeUndefined();
  });

  it('忽略其他档、其他场、跨周、图池或阵容更换、非法选图或撤销点', () => {
    const changed = {...first, teamB: TEAMS_BY_ID.edg!};
    expect(preparationKey(changed, 'KICKOFF', 2)).not.toBe(key);
    expect(preparationKey({...first, availableMaps: [...first.availableMaps].reverse()}, 'KICKOFF', 2)).not.toBe(key);
    for (const diff of [{scope:'slot2'}, {matchId:'other'}, {signature:preparationKey(first,'KICKOFF',3)},
      {actions:[pack().actions[0]!,pack().actions[0]!]}, {undoSteps:[99]}, {activeMap:2}]) {
      expect(restore({...pack(), ...diff})).toBeUndefined();
    }
  });

  it('生涯归档内可读回同一场，换档拒绝旧写入，完赛清除备战', async () => {
    const entries = new Map<string,string>();
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => entries.get(k) ?? null,
      setItem: (k: string, v: string) => entries.set(k,v),
      removeItem: (k: string) => entries.delete(k),
    });
    const state = useCareerStore.getState;
    state().startNewCareer('xlg','bp-synthetic');
    state().simulateCurrentRound(() => 0.5);
    const fixture = state().getNextUserMatch()!;
    const scope = liveMatchScope(state());
    const save = {...pack(), scope, matchId:fixture.id};
    expect(await state().savePreparation(fixture.id,scope,save)).toBe(true);
    state().returnToLobby();
    expect(await state().savePreparation(fixture.id,scope,save)).toBe(false);
    expect(await state().loadCareerFromSlot('bp-synthetic')).toBe(true);
    expect(state().preparation).toEqual(save);
    expect(state().simulateMatch(fixture.id, () => .5)).toBeTruthy();
    expect(state().preparation).toBeUndefined();
    expect(await state().savePreparation(fixture.id,scope,save)).toBe(false);
    state().resetStore();
  });
});
