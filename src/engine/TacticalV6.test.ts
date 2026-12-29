import { describe, expect, it } from 'vitest';
import { ALL_MAPS, MAPS_BY_ID, TEAMS_BY_ID } from '../data';
import type { TeamSide } from '../types';
import { formationOrders } from './OpeningSetup';
import { MatchSimulator } from './SimulationLoop';
import { desperateSave, RetakeClock } from './UtilityChoreographer';
import { distance } from './Navigation';

const map = MAPS_BY_ID.haven;

function game(side: TeamSide = 'A') {
  let seed = 26;
  return new MatchSimulator({
    matchId: 'v6', teamA: TEAMS_BY_ID.xlg!, teamB: TEAMS_BY_ID.edg!, controlledSide: side,
    mapOrder: ['haven', 'bind', 'lotus'], bestOf: 3,
    rng: () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296,
  });
}

function run(sim: MatchSimulator, ticks = 1) {
  sim.skipBuyPhase();
  for (let i = 0; i < ticks; i++) sim.stepFixedTick();
}

describe('职业战术与教练指令', () => {
  it('单人微操不阻断其余四人的开局指挥', () => {
    const sim = game();
    const id = sim.getSnapshot().players.find(p => p.teamSide === 'A' && !p.hasSpike)!.playerId;
    sim.setPlayerMicroCommand(id, 'LURK');
    run(sim);
    expect(sim['tacticalAI'].getStrategyHistory()?.attack).toBeTruthy();
    expect(sim['players'].filter(p => p.microCommand === 'LURK').map(p => p.playerId)).toEqual([id]);
  });

  it('强攻从集结进入烟闪破点，屏障消失时没有空烟', () => {
    const sim = game();
    sim.setTeamTactic('A', 'EXECUTE_B');
    const plan = sim['tacticalAI'].getPlan();
    run(sim);
    expect(plan.executeStartSec).toBeNull();
    for (let i=0; i<425 && plan.executeStartSec === null; i++) sim.stepFixedTick();
    expect(plan.executeStartSec).toBeGreaterThan(0);
    expect(plan.executeStartSec).toBeLessThanOrEqual(7.02);
    expect(plan.executeEntryLaunched).toBeFalsy();
    run(sim, 29);
    expect(plan.executeEntryLaunched).toBeFalsy();
    expect(plan.executeFlashThrown).toBe(true);
    expect(sim.getSnapshot().telestratorRoutes.some(r => r.kind === 'beats')).toBe(true);
    for (let i=0; i<360 && !plan.executeEntryLaunched; i++) sim.stepFixedTick();
    expect(plan.executeEntryLaunched).toBe(true);
  });

  it('假打点与主攻点不同，诱敌后切换爆弹', () => {
    const sim = game();
    sim.setTeamTactic('A', 'FAKE_ROTATE');
    run(sim, 90);
    const plan = sim['tacticalAI'].getPlan();
    expect(plan.secondarySite).not.toBe(plan.targetSite);
    expect(plan.fakeUtilityThrown).toBe(true);
    expect(sim.getSnapshot().telestratorRoutes.some(r => r.kind === 'decoy')).toBe(true);
    run(sim, 120);
    expect(plan.executeStartSec).toBeCloseTo(3.2, 1);
    expect(sim.getSnapshot().telestratorRoutes.some(r => r.kind === 'decoy')).toBe(false);
  });

  it('每张地图各包点均可绘制真攻及诱敌路线', () => {
    const ai = game()['tacticalAI'];
    for (const level of ALL_MAPS) for (const site of level.sites) {
      const plan = ai.getPlan();
      plan.targetSite = site;
      plan.secondarySite = level.sites.find(s => s !== site)!;
      plan.fakeStartSec = 0;
      plan.executeStartSec = null;
      const routes = ai.buildTelestratorRoutes(level, 'A', false, null);
      for (const kind of ['push','decoy']) {
        expect(routes.find(r => r.kind === kind)?.points.length, level.id + site + kind).toBeGreaterThan(1);
      }
    }
  });

  it('五人提速立即推进，四人重防向指定点落位', () => {
    for (const side of ['A','B'] as const) {
      const sim = game(side);
      const board = sim.getCoachBoard()!;
      const orders = formationOrders(map, board.attacking, board.players, side === 'A' ? 'rush-a' : 'stack-a');
      expect(sim.setCoachPlan({ ...board, orders })).toBe(true);
      const start = sim.getSnapshot().players.filter(p => p.teamSide === side).map(p => ({...p.position}));
      run(sim, 30);
      const plan = sim['tacticalAI'].getPlan();
      if (side === 'A') {
        expect(plan.targetSite).toBe('A');
        expect(sim['players'].filter(p => p.teamSide === side).every((p,i) => distance(p.position, start[i]!) > 1)).toBe(true);
      } else expect([...plan.defenderAssignedSites.values()].filter(s => s === 'A')).toHaveLength(4);
    }
  });

  it('回防不因两人靠近提前跳步，落烟后等反清，拆包硬底线优先', () => {
    const clock = new RetakeClock();
    clock.update(10, 2, 4, 12);
    clock.update(12.9, 2, 4, 9);
    expect(clock.smoke).toBeUndefined();
    clock.update(13, 3, 4, 8);
    expect(clock.smoke).toBe(13);
    clock.update(13.36, 3, 4, 7);
    expect(clock.push).toBeUndefined();
    clock.update(13.61, 3, 4, 7);
    expect(clock.push).toBe(13.61);
    const rush = new RetakeClock();
    rush.update(4, 0, 3, 0);
    expect(rush.push).toBe(4);
  });

  it('保枪只在非关键且极端人数劣势下开放', () => {
    expect(desperateSave(1,4,false)).toBe(true);
    expect(desperateSave(2,5,false)).toBe(true);
    expect(desperateSave(1,5,true)).toBe(false);
    for (const alive of [1,2,3]) expect(desperateSave(1,alive,false)).toBe(false);
  });

  it.each([
    ['A','FAKE_WEAK','fake'], ['A','UTILITY_SYNC','split'],
    ['B','ANTI_ECO_PROTOCOL','shade'], ['B','PISTOL_EXECUTE_BOOST','retake'],
  ] as const)('%s 暂停卡 %s 改写实际呼叫', (side,card,call) => {
    const sim = game(side);
    expect(sim.requestTacticalTimeout(side)).toBe(true);
    sim.applyTimeoutBuff(side, card);
    run(sim);
    expect(sim['tacticalAI'].getStrategyHistory()?.[side === 'A' ? 'attack' : 'defense']).toBe(call);
  });

  it('心态卡仅清除对抗低迷，不改经济连败', () => {
    const sim = game();
    sim['lossStreakA'] = 3;
    sim.applyExternalTimeoutBuff('A','CLUTCH_COMPOSURE');
    run(sim, 130);
    expect(sim['combatFrame']?.teamALossStreak).toBe(0);
    expect(sim['lossStreakA']).toBe(3);
  });

  it('同步节点先到者等候，队友未到也在 3.5 秒后解除', () => {
    const sim = game();
    const pair = sim['players'].filter(p => p.teamSide === 'A' && !p.hasSpike).slice(0,2);
    const orders = pair.map((p,i) => ({
      playerId:p.playerId, agentId:p.agentId, marks:[], sync:[1],
      route:[i ? map.navNodes.find(n => n.id === 'a-site')!.position : {...p.position, x:p.position.x+5}, map.navNodes.find(n => n.id === 'a-lobby')!.position],
    }));
    expect(sim.setWhiteboard({ ...sim.getWhiteboard()!, orders })).toBeNull();
    run(sim, 20);
    expect(pair[0]!.intentLabel).toContain('同步等待');
    run(sim, 215);
    expect(pair[0]!.intentLabel).not.toContain('同步等待');
  });
});
