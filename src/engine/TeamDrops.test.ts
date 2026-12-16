import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { CoachControlDialog } from '../components/broadcast/CoachControlDialog';
import { TEAMS_BY_ID } from '../data';
import type { CoachOrder, DroppedWeapon, LivePlayerState, RoundHistoryEntry } from '../types';
import { loadoutFrom, validateOpening } from './CoachControl';
import { KILL_CREDIT_REWARD, getPlayerLoadoutValue, getWeaponCost } from './EconomyManager';
import { FIXED_DT, MatchSimulator } from './SimulationLoop';
import { distance, isSegmentWalkable } from './Navigation';
import type { UtilitySystem } from './UtilitySystem';

function start(round = 8) {
  const sim = new MatchSimulator({
    matchId: 'drop-gun', teamA: TEAMS_BY_ID.xlg!, teamB: TEAMS_BY_ID.edg!, controlledSide: 'A',
    bestOf: 3, mapOrder: ['haven', 'bind', 'lotus'], rng: () => 0.5,
    initialScore: { roundNumber: round, teamARounds: Math.floor(round / 2), teamBRounds: Math.floor((round - 1) / 2) },
  });
  const save = sim.exportSessionState(false)!;
  save.preBuyBaselineA.forEach((p, i) => Object.assign(p, {
    alive: i === 0, weaponId: i === 0 ? 'vandal' : 'classic', armor: i === 0 ? 50 : 0,
    credits: [8500, 1600, 5000, 5000, 5000][i], ultPoints: 0, sidearmId: 'classic',
  }));
  const restored = MatchSimulator.restore(save);
  expect(restored.setCoachBuyOrder('A', 'FULL_BUY')).toBe(true);
  return restored;
}

function assertLedger(sim: MatchSimulator) {
  const { players, round } = sim.getSnapshot();
  for (const p of players.filter(p => p.teamSide === 'A')) {
    const b = p.buyDetail!;
    expect(b.weaponSpent + b.armorSpent + b.utilitySpent).toBe(b.creditsSpent);
    expect(p.credits + b.creditsSpent).toBe(b.startingCredits);
    expect(b.creditsRemaining).toBe(p.credits);
    expect(p.credits).toBeGreaterThanOrEqual(0);
  }
  expect(round.teamAEconomy!.totalCredits + round.teamAEconomy!.totalSpent).toBe(25100);
  expect(KILL_CREDIT_REWARD).toBe(200);
}

describe('队友代买', () => {
  it('教练台按真实余款列出可代买的队友和主武器，不把待付的钱重复算成可用额度', () => {
    const sim = start();
    const board = sim.getCoachBoard()!;
    const [giver, receiver] = board.players;
    const html = renderToStaticMarkup(createElement(CoachControlDialog, {
      board, map: sim.getSnapshot().map, teamId: 'xlg', initialPlayerId: receiver!.playerId,
      onApply: () => false, onDismiss: () => {},
    }));
    expect(html).toContain('由队友发枪');
    expect(html).toContain(giver!.handle + ' · 冥驹 $4700');
    expect(html).not.toContain(receiver!.handle + ' · 冥驹');
  });

  it('自动发枪人被教练接管后退回原单；余额不足的代买预案不连带取消其他自购项目', () => {
    const sim = start();
    const board = sim.getCoachBoard()!;
    const [giver, receiver] = board.players;
    const direct = { playerId: giver!.playerId, agentId: giver!.agentId,
      buy: { ...loadoutFrom(), primaryWeaponId: 'operator' } };
    const second = { playerId: receiver!.playerId, agentId: receiver!.agentId,
      buy: { ...loadoutFrom(), primaryWeaponId: 'operator', primaryPayerId: giver!.playerId } };
    const partial = validateOpening(sim.getSnapshot().map, board, [second, direct], true)!;
    expect(partial.skipped).toHaveLength(1);
    expect(partial.orders).toEqual([direct]);
    expect(sim.setCoachPlan({ ...board, orders: partial.orders })).toBe(true);
    const snapshot = sim.getSnapshot();
    expect(snapshot.playersById[giver!.playerId]!.buyDetail!.weaponSpent).toBe(4700);
    expect(snapshot.playersById[receiver!.playerId]!.buyDetail!.weaponSpent).toBe(1600);
    assertLedger(sim);
  });

  it('AI 在本队买齐后以余款发枪，收枪人不重复购买冲锋枪；切 ECO 还原', () => {
    const sim = start();
    const [donor, target] = sim.getSnapshot().players.filter(p => p.teamSide === 'A');
    expect(getWeaponCost(target!.weaponId)).toBe(2900);
    expect(target!.buyDetail).toMatchObject({ primaryPayerId: donor!.playerId, weaponSpent: 0, armorAmount: 50 });
    expect(donor!.buyDetail).toMatchObject({ weaponSpent: 2900, primaryWeaponId: 'vandal', armorAmount: 50 });
    assertLedger(sim);
    expect(sim.setCoachBuyOrder('A', 'ECO')).toBe(true);
    expect(sim.getSnapshot().playersById[target!.playerId]!.buyDetail?.primaryPayerId).toBeUndefined();
    assertLedger(sim);
  });

  it('教练指定同队付款；重选、读档与撤销不重扣，超额/伪造付款整单拒绝', () => {
    const sim = start();
    const board = sim.getCoachBoard()!;
    const [donor, target, other] = board.players;
    const before = sim.getSnapshot();
    const gift = (i: number, payer = donor!.playerId): CoachOrder => ({
      playerId: board.players[i]!.playerId, agentId: board.players[i]!.agentId,
      buy: { ...loadoutFrom(), primaryWeaponId: 'operator', primaryPayerId: payer, armorTier: 'HEAVY' },
    });
    const plan = (...orders: CoachOrder[]) => sim.setCoachPlan({ ...board, orders });
    expect(plan(gift(1))).toBe(true);
    expect(plan(gift(1))).toBe(true);
    const after = sim.getSnapshot();
    expect(after.playersById[donor!.playerId]!.buyDetail!.weaponSpent).toBe(4700);
    expect(after.playersById[target!.playerId]).toMatchObject({ weaponId: 'operator', armor: 50, credits: 600 });
    assertLedger(sim);
    expect(plan(gift(1), gift(2))).toBe(false);
    expect(plan(gift(1, target!.playerId))).toBe(false);
    expect(plan(gift(1, other!.playerId))).toBe(false);
    expect(plan(gift(1, after.players.find(p => p.teamSide === 'B')!.playerId))).toBe(false);
    expect(sim.getSnapshot()).toEqual(after);
    const restored = MatchSimulator.restore(JSON.parse(JSON.stringify(sim.exportSessionState(false))));
    expect(restored.getCoachBoard()!.orders).toEqual([gift(1)]);
    restored.skipBuyPhase();
    expect(restored.getSnapshot().playersById[target!.playerId]!.weaponId).toBe('operator');
    expect(plan()).toBe(true);
    expect(sim.getSnapshot().players).toEqual(before.players);
  });
});

function endFixture(round = 8) {
  const sim = start(round);
  sim.skipBuyPhase();
  const live = sim as unknown as {
    utilitySystem: UtilitySystem;
    players: LivePlayerState[]; droppedWeapons: DroppedWeapon[]; handleUtilityKills(): void;
    spikePlanted: boolean; spikePosition: LivePlayerState['position'] | null;
    finishRound(side: 'A', reason: RoundHistoryEntry['reason']): void; advanceAfterRoundEnd(): void;
  };
  const [victim, survivor] = live.players.filter(p => p.teamSide === 'A');
  for (const p of live.players) p.alive = p === victim || p === survivor;
  const spot = sim.getSnapshot().map.buyBarriers.attackPrepSpots[0]!.position;
  Object.assign(victim!, { weaponId: 'operator', hp: 0, position: { ...spot } });
  Object.assign(survivor!, { weaponId: 'spectre', position: { ...spot }, ultPoints: 0, blindTimer: 0 });
  live.handleUtilityKills();
  expect(live.droppedWeapons.map(d => d.weaponId)).toEqual(['operator']);
  return { sim, live, survivor: survivor! };
}

describe('回合末保枪', () => {
  it('低价队友优先，先真实走入拾取半径；不会穿过实体墙/火区', () => {
    for (const danger of ['无', '火区', '墙'] as const) {
      const { sim, live, survivor } = endFixture();
      const a = survivor.position;
      const b = Array.from({ length: 16 }, (_, i) =>
        ({ x: a.x + 36 * Math.cos(i * Math.PI / 8), y: a.y + 36 * Math.sin(i * Math.PI / 8) }))
        .find(pos => isSegmentWalkable(sim.getSnapshot().map, a, pos))!;
      expect(b).toBeDefined();
      live.droppedWeapons[0]!.position = b;
      live.droppedWeapons[0]!.weaponId = 'phantom';
      const other = live.players.find(p => p.teamSide === 'A' && !p.alive && p.hp > 0)!;
      Object.assign(other, { alive: true, weaponId: 'classic', position: { ...a }, blindTimer: 0 });
      if (danger !== '无') live.utilitySystem.activeUtilities.push({
        id: danger, ownerPlayerId: 'blocking', agentId: 'sage', utilityType: danger === '墙' ? 'wall' : 'molly',
        position: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, endPosition: b,
        remainingSec: 2, totalSec: 3, radius: 5,
      });
      live.finishRound('A', 'ELIMINATION');
      expect(other.weaponId).toBe('classic');
      expect(other.position).toEqual(a);
      expect(sim.getSnapshot().round.roundHistory.at(-1)?.postRoundPickups).toBeUndefined();
      for (let i = 0; i < 16; i++) sim.stepFixedTick();
      expect(other.weaponId).toBe(danger === '无' ? 'phantom' : 'classic');
      if (danger === '无') {
        expect(distance(other.position, b)).toBeCloseTo(28);
        expect(sim.getSnapshot().round.roundHistory.at(-1)?.postRoundPickups).toHaveLength(1);
      } else expect(other.position).toEqual(a);
      expect(survivor.weaponId).toBe('spectre');
    }
  });

  it('最后一次判杀后无需再跑一帧；冥驹进战报和下一局库存，不再付枪钱', () => {
    const { sim, live, survivor } = endFixture();
    live.finishRound('A', 'ELIMINATION');
    expect(survivor.weaponId).toBe('operator');
    expect(live.droppedWeapons.some(d => d.weaponId === 'operator')).toBe(false);
    const snap = sim.getSnapshot();
    expect(snap.round.roundHistory.at(-1)?.savedWeapons?.join()).toContain('保狙');
    expect(snap.commentaryFeed.some(e => e.text.includes('保狙') && e.text.includes('冥驹'))).toBe(true);
    const sniper = live.players.find(p => p.teamSide === 'A' && p.handle === 'ZmjjKK')!;
    expect(sniper.playerId).not.toBe(survivor.playerId);
    live.advanceAfterRoundEnd();
    const next = sim.getSnapshot();
    expect(next.players.filter(p => p.teamSide === 'A' && p.weaponId === 'operator').map(p => p.playerId))
      .toEqual([sniper.playerId]);
    expect(next.playersById[sniper.playerId]!.buyDetail!.weaponSpent).toBe(0);
    const stock = sim.getCoachBoard()!.players;
    expect(stock.find(p => p.playerId === sniper.playerId)!.stock.weaponId).toBe('operator');
    expect(stock.find(p => p.playerId === survivor.playerId)!.stock.weaponId).toBe('classic');
  });

  it.each(['远处', '危险', '换边', '加时'])('%s 不回收，不伪造战报', mode => {
    const { sim, live, survivor } = endFixture(mode === '换边' ? 12 : mode === '加时' ? 25 : 8);
    if (mode === '远处') live.droppedWeapons[0]!.position = { x: 10, y: 10 };
    if (mode === '危险') Object.assign(live.players.find(p => p.teamSide === 'B')!, { alive: true, position: survivor.position });
    live.finishRound('A', 'TIME_EXPIRED');
    sim.fastForwardRound();
    expect(sim.getSnapshot().round.roundHistory.at(-1)?.postRoundPickups).toBeUndefined();
    // Survivor's raw weapon holds through the settlement itself; halftime/OT may reset next opening stock.
    expect(survivor.weaponId).toBe('spectre');
    expect(sim.getSnapshot().round.roundHistory.at(-1)?.savedWeapons).toBeUndefined();
  });

  it('活包危险区内不捡枪，拆除后同一把可安全留到下一局', () => {
    for (const reason of ['ELIMINATION', 'SPIKE_DEFUSED'] as const) {
      const { sim, live, survivor } = endFixture();
      live.spikePlanted = true;
      live.spikePosition = { ...survivor.position };
      live.finishRound('A', reason);
      const settled = sim.getSnapshot();
      expect(survivor.weaponId).toBe(reason === 'SPIKE_DEFUSED' ? 'operator' : 'spectre');
      expect(settled.round.roundHistory.at(-1)?.postRoundPickups?.length ?? 0)
        .toBe(reason === 'SPIKE_DEFUSED' ? 1 : 0);
    }
  });

  it('两人同枪时优先主狙；存档、战术暂停、直播固定步及快进继承同一把枪且不二次加钱', () => {
    const { sim, live, survivor } = endFixture();
    const sniper = live.players.find(p => p.handle === 'ZmjjKK')!;
    Object.assign(sniper, { alive: true, hp: 100, weaponId: 'vandal', position: { ...survivor.position }, ultPoints: 0, blindTimer: 0 });
    const a = sniper.position;
    const point = Array.from({ length: 16 }, (_, i) =>
      ({ x: a.x + 78 * Math.cos(i * Math.PI / 8), y: a.y + 78 * Math.sin(i * Math.PI / 8) }))
      .find(p => isSegmentWalkable(sim.getSnapshot().map, a, p, 1))!;
    const myDrop = live.droppedWeapons[0]!;
    myDrop.position = point;
    myDrop.ownerSide = 'B';
    live.finishRound('A', 'ELIMINATION');
    expect(sim.getSnapshot().round.weaponRecoveryRemainingSec).toBe(5);
    expect(sniper.weaponId).toBe('vandal');
    const settledCredits = sniper.credits;
    sim.step(FIXED_DT);
    expect(distance(sniper.position, a)).toBeGreaterThan(0);
    expect(distance(sniper.position, a)).toBeLessThan(2);
    expect(survivor.position).toEqual(a);
    expect(sim.previewTacticalTimeout('A')).toBe(true);
    const paused = MatchSimulator.restore(JSON.parse(JSON.stringify(sim.exportSessionState(true))));
    const before = paused.getSnapshot();
    expect(before.phase).toBe('TACTICAL_TIMEOUT');
    paused.fastForwardRound();
    expect(paused.getSnapshot()).toEqual(before);
    expect(paused.cancelTacticalTimeout('A')).toBe(true);
    expect(sim.cancelTacticalTimeout('A')).toBe(true);
    expect(paused.getSnapshot().phase).toBe('ROUND_END');
    const through = MatchSimulator.restore(JSON.parse(JSON.stringify(sim.exportSessionState(true))));
    through.fastForwardRound();
    for (let i = 0; i < 70; i++) sim.step(FIXED_DT);
    expect(sniper.weaponId).toBe('operator');
    expect(sniper.credits).toBe(settledCredits);
    const fresh = sim.getSnapshot();
    expect(fresh.teamARounds).toBe(5);
    expect(fresh.round.teamAEconomy?.equipmentValue)
      .toBe(fresh.players.filter(p => p.teamSide === 'A' && p.alive).reduce((sum, p) => sum + getPlayerLoadoutValue(p), 0));
    expect(fresh.round.roundHistory.at(-1)?.postRoundPickups).toEqual([{
      playerId: sniper.playerId, side: 'A', dropId: myDrop.id,
      previousWeaponId: 'vandal', weaponId: 'operator', sourceSide: 'B',
    }]);
    expect(fresh.droppedWeapons.map(d => d.weaponId)).toEqual(['vandal']);
    sim.fastForwardRound();
    paused.fastForwardRound();
    expect(paused.getSnapshot().round.roundHistory).toEqual(sim.getSnapshot().round.roundHistory);
    expect(through.getSnapshot().round.roundHistory).toEqual(sim.getSnapshot().round.roundHistory);
    expect(through.getSnapshot().players).toEqual(sim.getSnapshot().players);
    expect(sim.getSnapshot().playersById[sniper.playerId]!.buyDetail?.weaponSpent).toBe(0);
    expect(sim.getSnapshot().playersById[sniper.playerId]!.weaponId).toBe('operator');
    expect(survivor.weaponId).toBe('spectre');
  });
});
