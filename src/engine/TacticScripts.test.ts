import { afterEach, describe, expect, it, vi } from 'vitest';
import { MAPS_BY_ID, TEAMS_BY_ID } from '../data';
import { defaultScript, scriptFor, storeScript, validScript, type TacticScript } from '../data/tacticScripts';
import { loadCareerSnapshot } from '../store/storage';
import { liveMatchScope, useCareerStore } from '../store/useCareerStore';
import { simulateSingleMapScore } from '../store/tournamentEngine';
import { exportSaveJson, parseSaveTransfer } from '../store/saveTransfer';
import type { LivePlayerState, Team } from '../types';
import { executeTeamBuyPhase, KILL_CREDIT_REWARD } from './EconomyManager';
import { getTeamIglStats } from './IglModifiers';
import { iglBuyOrder } from './IglCalls';
import { quickScript, scriptRoundEdge } from './ScriptPlanner';
import { createSeededRng } from './SeededRng';
import { MatchSimulator } from './SimulationLoop';
import { TacticalAI } from './TacticalAI';
import { UtilitySystem } from './UtilitySystem';

const a = TEAMS_BY_ID.xlg!, b = TEAMS_BY_ID.edg!, map = MAPS_BY_ID.haven;
const striker = a.roster[3]!.id, flank = a.roster[1]!.id, anchor = a.roster[2]!.id;
const attack: TacticScript = { opening: 'mid', mid: 'burst', post: 'flank', risk: 'force', sniper: anchor,
  duties: { [striker]: 'entry', [flank]: 'lurk', [anchor]: 'anchor' } };
const defense: TacticScript = { ...defaultScript, opening: 'hold', mid: 'rotate', post: 'hunt', risk: 'eco' };
const home: Team = { ...a, tacticScripts: { haven: { attack: storeScript(a, attack), defense } } };
const rosterById = Object.fromEntries([...a.roster, ...b.roster].map(p => [p.id, p]));
const simulator = (teamA: Team = a) => new MatchSimulator({ matchId: 'script-check', mapOrder: ['haven'],
  mapDrafts: [{ mapId: 'haven', startingAttackSide: 'A' }], bestOf: 3, teamA, teamB: b, seed: 'script-check' });

function run(attackScript: TacticScript, defenseScript = defense) {
  const players: LivePlayerState[] = simulator().getSnapshot().players.map(p => ({
    ...p, weaponId: 'vandal', utilityCharges: { ...p.utilityCharges },
  }));
  const ai = new TacticalAI();
  const plan = ai.initRound({ map, players, rosterById, attackingSide: 'A', roundNumber: 6,
    captains: { A: getTeamIglStats(a), B: getTeamIglStats(b) }, attackScript, defenseScript,
    overrideTargets: { targetSite: 'A', secondarySite: 'B', defaultDurationSec: 10 } });
  const utilities = new UtilitySystem();
  const tick = (t: number, planted = false, manual = false) => ai.step({ dt: 1 / 60, map, players,
    attackingSide: 'A', roundTimeSec: t, phaseTimeRemainingSec: 95 - t, spikePlanted: planted,
    spikeSite: planted ? 'A' : null, spikePosition: planted ? map.siteZones[0]!.plantPoint : null,
    spikeTimerSec: planted ? 40 : 0, utilities, tacticalMarkers: [], coachOverrides: { A: manual, B: manual } });
  return { ai, plan, tick, atk: players.filter(p => p.teamSide === 'A'), def: players.filter(p => p.teamSide === 'B') };
}

afterEach(() => { useCareerStore.getState().resetStore(); vi.unstubAllGlobals(); });

describe('分图攻防战术剧本', () => {
  it('旧档缺省不写入；两侧独立、跨导出读档可用，过期槽和错误职责拒绝写入', async () => {
    const rows = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => rows.get(k) ?? null,
      setItem: (k: string, v: string) => rows.set(k, v), removeItem: (k: string) => rows.delete(k) });
    const get = useCareerStore.getState;
    const slot = 'hist-2024:edg:career:v340-script', club = 'hist-2024:edg';
    get().startNewCareer(club, slot);
    const current = () => get().teams[club]!;
    expect(current().tacticScripts).toBeUndefined();
    const scope = liveMatchScope(get());
    expect(await get().saveTacticScript(scope, club, 'haven', 'attack', attack)).toBe(false);
    expect(validScript({ ...attack, opening: 'constructor' })).toBe(false);
    const team = current(), id = team.roster[0]!.id;
    const local: TacticScript = { ...attack, sniper: id, duties: { [id]: 'entry' } };
    expect(await get().saveTacticScript(scope, club, 'haven', 'attack', local)).toBe(true);
    expect(await get().saveTacticScript(scope, club, 'haven', 'defense', defense)).toBe(true);
    expect(await get().saveTacticScript('other', club, 'haven', 'attack', null)).toBe(false);
    const migrated = await parseSaveTransfer(await exportSaveJson((await loadCareerSnapshot(slot))!));
    expect(scriptFor(migrated.teams[club]!, 'haven', 'attack')).toEqual(local);
    get().returnToLobby();
    expect(await get().loadCareerFromSlot(slot)).toBe(true);
    expect(scriptFor(current(), 'haven', 'defense')).toEqual(defense);
    expect(scriptFor(current(), 'bind', 'attack')).toBeUndefined();
    expect(await get().saveTacticScript(liveMatchScope(get()), club, 'haven', 'defense', null)).toBe(true);
    expect(scriptFor(current(), 'haven', 'defense')).toBeUndefined();
    expect(scriptFor(current(), 'haven', 'attack')).toEqual(local);
    expect(current().roster.find(p => p.handle === 'ZmjjKK')!.rating).toBe(94);
  });

  it('角色与主狙随人而不是座位，离队不串位', () => {
    const replacement = { ...a.roster[2]!, id: 'new' };
    const next = { ...home, roster: a.roster.map(p => p.id === anchor ? replacement : p).reverse() };
    const plan = scriptFor(next, 'haven', 'attack')!;
    expect(plan.duties).toEqual({ [striker]: 'entry', [flank]: 'lurk' });
    expect(plan.sniper).toBeUndefined();
  });

  it('实况载入剧本，控中、爆弹、包后绕后及防守回防实际执行，手动指令优先', () => {
    const sim = simulator(home);
    sim.skipBuyPhase();
    sim.stepFixedTick();
    expect(sim.getSnapshot().iglCall).toContain('控制中路');
    const game = run(attack), slow = run({ ...attack, mid: 'contact' });
    game.tick(0); slow.tick(0);
    expect(game.plan.attackerRoles.get(striker)).toBe('ENTRY');
    expect(game.plan.attackerRoles.get(flank)).toBe('LURK');
    expect(game.plan.attackerRoles.get(anchor)).toBe('SUPPORT');
    expect(game.atk.filter(p => p.intentLabel?.includes('中路'))).toHaveLength(3);
    expect(game.ai.getStrategyHistory()).toMatchObject({ attack: 'split', defense: 'cover' });
    game.tick(12.5); slow.tick(12.5);
    expect(game.plan.executeStartSec).toBe(12.5);
    expect(game.plan.executeSmokeAttempted).toBe(true);
    expect(slow.plan.executeStartSec).toBeNull();
    game.tick(22, true);
    expect(game.atk.find(p => p.playerId === flank)?.intentLabel).toContain('外围单摸');
    expect(game.def.every(p => p.aiState !== 'RETAKE_STAGING')).toBe(true);
    const manual = run(attack);
    manual.tick(0, false, true);
    expect(manual.ai.getStrategyHistory()?.attack).toBeUndefined();
  });

  it('自动换边与开局存档恢复都读取防守剧本，不再套用上半场进攻配置', () => {
    const sim = new MatchSimulator({ matchId: 'script-half', teamA: home, teamB: b, bestOf: 3,
      mapOrder: ['haven'], mapDrafts: [{ mapId: 'haven', startingAttackSide: 'A' }],
      initialScore: { roundNumber: 12, teamARounds: 6, teamBRounds: 5 }, seed: 30 });
    sim.fastForwardRound();
    expect(sim.getSnapshot().round.attackingSide).toBe('B');
    const restored = MatchSimulator.restore(JSON.parse(JSON.stringify(sim.exportSessionState(true))));
    for (const match of [sim, restored]) {
      match.skipBuyPhase();
      match.stepFixedTick();
      expect(match.getSnapshot().iglCall).toContain('收缩固守');
    }
    expect(restored.getSnapshot().players.map(p => p.intentLabel)).toEqual(sim.getSnapshot().players.map(p => p.intentLabel));
  });

  it('临执行前识别重防切换弱侧，守包有不同分工', () => {
    const game = run({ ...attack, mid: 'rotate', post: 'hunt' });
    game.tick(0);
    for (const def of game.def.slice(0, 3)) game.ai.recordKnownEnemy('A', def.playerId, map.siteZones[0]!.center, 13.95);
    game.tick(14);
    expect(game.plan.targetSite).not.toBe('A');
    game.tick(22, true);
    expect(game.atk.some(p => p.intentLabel === '主动抓回防')).toBe(true);
    const hold = run({ ...attack, post: 'cross' });
    hold.tick(0);
    hold.tick(22, true);
    expect(hold.plan.postPlantAssignments.size).toBe(5);
  });

  it('经济风险只改临界局；手动优先，主狙新购与保留交接不重复扣钱', () => {
    const captain = getTeamIglStats(a);
    const players = simulator().getSnapshot().players.filter(p => p.teamSide === 'A')
      .map(p => ({ ...p, credits: 2400, armor: 0, weaponId: 'classic' }));
    const buy = { players, rosterById, side: 'A' as const, roundNumber: 6, ownScore: 2, oppScore: 3,
      lossStreak: 1, wonPreviousRound: false, rng: () => 0 };
    expect(iglBuyOrder(captain, buy, attack.risk)).toBe('FORCE_BUY');
    expect(iglBuyOrder(captain, buy, defense.risk)).toBe('ECO');
    expect(iglBuyOrder(captain, { ...buy, overrideOrder: 'FULL_BUY' }, 'eco')).toBe('FULL_BUY');
    expect(iglBuyOrder(captain, { ...buy, roundNumber: 12 }, 'eco')).toBe('AUTO');
    players.forEach(p => { p.credits = 8100; });
    const pick = () => executeTeamBuyPhase({ ...buy, preferredSniper: anchor }).players;
    const selected = pick().filter(p => p.weaponId === 'operator');
    expect(selected.map(p => p.playerId)).toEqual([anchor]);
    players[0]!.weaponId = 'operator';
    const retained = pick().filter(p => p.weaponId === 'operator');
    expect(retained.map(p => p.playerId)).toEqual([anchor]);
    expect(retained[0]!.credits).toBeGreaterThan(selected[0]!.credits);
    expect(KILL_CREDIT_REWARD).toBe(200);
  });

  it('快算按地图、半场、当前连败与人员适配调整，保持同种子完全可复现', () => {
    const quick = (team: Team, mapId: 'bind' | 'haven', n: number) =>
      simulateSingleMapScore(team, b, mapId, createSeededRng('script-' + n));
    const config = quickScript(home, 'haven', 'attack');
    expect(scriptRoundEdge(config, 6, 1, 2, 3)).toBeGreaterThan(scriptRoundEdge(config, 6, 2, 2, 3));
    expect(quick(a, 'bind', 0)).toEqual(quick(home, 'bind', 0));
    let changes = 0;
    for (let i = 0; i < 32; i++) {
      const next = quick(home, 'haven', i);
      expect(quick(home, 'haven', i)).toEqual(next);
      if (JSON.stringify(next) !== JSON.stringify(quick(a, 'haven', i))) changes++;
    }
    expect(changes).toBeGreaterThan(0);
  });
});
