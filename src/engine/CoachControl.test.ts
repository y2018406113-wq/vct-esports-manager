import { describe, expect, it } from 'vitest';
import { AGENTS, ALL_MAPS, MAPS_BY_ID, TEAMS_BY_ID } from '../data';
import type { CoachOrder, CoachPose, TeamSide } from '../types';
import { loadoutFrom, openingArea, quoteBuy, type CoachBoard } from './CoachControl';
import { KILL_CREDIT_REWARD, openingInventory } from './EconomyManager';
import { distance, isPointWalkable } from './Navigation';
import { MatchSimulator } from './SimulationLoop';
import { armedUltimate, ultFor } from './ProAbilities';

function start(round = 25, controlledSide: TeamSide = 'A') {
  let seed = 26;
  return new MatchSimulator({
    matchId: 'coach-fixture', teamA: TEAMS_BY_ID.xlg!, teamB: TEAMS_BY_ID.edg!,
    bestOf: 3, mapOrder: ['haven', 'bind', 'lotus'], controlledSide,
    initialScore: { roundNumber: round, teamARounds: Math.floor((round - 1) / 2), teamBRounds: Math.floor(round / 2) },
    rng: () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296),
  });
}

function poseFor(board: CoachBoard): CoachPose {
  const map = MAPS_BY_ID[board.mapId];
  const valid = openingArea(map, board.attacking);
  const spots = board.attacking ? map.buyBarriers.attackPrepSpots : map.buyBarriers.defensePrepSpots;
  const base = spots.find(s => s.zone === 'A')!.position;
  const target = map.navNodes.find(n => n.id === 'a-long')!.position;
  for (let x = base.x - 32; x < base.x + 32; x += 5) {
    for (let y = base.y - 32; y < base.y + 32; y += 5) {
      const pos = { x, y };
      if (valid(pos) && board.players.every(p => distance(p.autoPose.position, pos) > 14)) {
        return { position: pos, facingRad: Math.atan2(target.y - y, target.x - x) };
      }
    }
  }
  throw new Error('A 区找不到可用开局位');
}

function orderFor(board: CoachBoard): CoachOrder {
  const { playerId, agentId } = board.players.find(p => p.handle === 'ZmjjKK') ?? board.players[0]!;
  return { playerId, agentId, pose: poseFor(board), buy: { ...loadoutFrom(), primaryWeaponId: 'operator' } };
}

describe('教练接管：引擎实装而非显示覆盖', () => {
  it.each(['A', 'B'] as const)('%s 方：加时定价、全队改购、存档和开局 240 tick 保持', side => {
    const sim = start(25, side);
    const before = sim.getSnapshot();
    const board = sim.getCoachBoard()!;
    const order = orderFor(board);
    if (side === 'A') expect(order.playerId).toBe('xlg-zmjjkk');
    expect(sim.setCoachPlan({ ...board, orders: [order] })).toBe(true);
    const after = sim.getSnapshot();
    expect(after.playersById[order.playerId]).toMatchObject({
      weaponId: 'operator', armor: 0, maxArmor: 0, sidearmId: 'classic', credits: 300, ...order.pose,
      buyDetail: { startingCredits: 5000, weaponSpent: 4700, creditsSpent: 4700, creditsRemaining: 300 },
    });
    for (const p of before.players.filter(p => p.playerId !== order.playerId))
      expect(after.playersById[p.playerId]).toEqual(p);
    const econ = side === 'A' ? after.round.teamAEconomy! : after.round.teamBEconomy!;
    expect(econ.totalSpent + econ.totalCredits).toBe(25000);
    expect(econ.totalCredits).toBe(after.players.filter(p => p.teamSide === side).reduce((s,p) => s + p.credits, 0));
    expect(sim.setCoachBuyOrder(side, 'ECO')).toBe(true);
    expect(sim.getSnapshot().playersById[order.playerId]).toEqual(after.playersById[order.playerId]);
    const restored = MatchSimulator.restore(JSON.parse(JSON.stringify(sim.exportSessionState(false))));
    expect(restored.getCoachBoard()!.orders).toEqual(sim.getCoachBoard()!.orders);
    restored.skipBuyPhase();
    for (let tick = 1; tick <= 240; tick++) {
      restored.stepFixedTick();
      const p = restored.getSnapshot().playersById[order.playerId]!;
      expect(p.alive).toBe(true);
      expect(p.weaponId).toBe('operator');
      expect(p.position).toEqual(order.pose!.position);
      expect(p.facingRad).toBeCloseTo(order.pose!.facingRad, 9);
      expect(p.holdingAngle).toBe(true);
    }
    for (let i = 0; i < 30; i++) restored.stepFixedTick();
    expect(restored.getSnapshot().playersById[order.playerId]!.intentLabel).not.toContain('开局架枪');
    expect(restored.setCoachPlan({ ...board, orders: [] })).toBe(false);
  });

  it.each(['jett', 'chamber'])('%s 手动主武器跨改购、续赛和架枪结束后仍优先；仅站位不阻止开大', id => {
    const saved = start(8).exportSessionState(false)!;
    const playerId = 'xlg-zmjjkk';
    const max = ultFor(id)!.ultPoints!;
    for (const rows of [saved.players, saved.preBuyBaselineA]) {
      Object.assign(rows.find(p => p.playerId === playerId)!, {
        agentId: id, maxUltPoints: max, ultPoints: max, credits: 5000,
      });
    }
    const sim = MatchSimulator.restore(saved);
    expect(sim.setCoachBuyOrder('A', 'FULL_BUY')).toBe(true);
    const board = sim.getCoachBoard()!;
    const order = orderFor(board);
    expect(sim.setCoachPlan({ ...board, orders: [order] })).toBe(true);
    expect(sim.setCoachBuyOrder('A', 'ECO')).toBe(true);
    const restored = MatchSimulator.restore(JSON.parse(JSON.stringify(sim.exportSessionState(false))));
    restored.skipBuyPhase();
    for (let tick = 0; tick < 250; tick++) restored.stepFixedTick();
    const p = restored.getSnapshot().playersById[playerId]!;
    expect(p).toMatchObject({ credits: 300, weaponId: 'operator', armor: 0, ultPoints: max });
    expect(armedUltimate(p)).toBeUndefined();
    expect(restored.getSnapshot().commentaryFeed.some(e => e.text.includes('ZmjjKK 省下主武器'))).toBe(false);
    expect(sim.setCoachPlan({ ...board, orders: [{ ...order, buy: undefined }] })).toBe(true);
    sim.skipBuyPhase();
    sim.stepFixedTick();
    const auto = sim.getSnapshot().playersById[playerId]!;
    expect(armedUltimate(auto)).toBeDefined();
    expect(auto).toMatchObject({ ultPoints: 0, holdingAngle: true, ...order.pose });
    expect(sim.getSnapshot().commentaryFeed.filter(e => e.text.includes('ZmjjKK 省下主武器'))).toHaveLength(1);
  });

  it('已转交的保枪只归接收者，手动改购不能无偿复制或重复计价', () => {
    const saved = start(8).exportSessionState(false)!;
    const [donor, receiver] = saved.preBuyBaselineA;
    const max = ultFor('jett')!.ultPoints!;
    Object.assign(donor!, { agentId: 'jett', weaponId: 'vandal', alive: true, credits: 5000,
      ultPoints: max, maxUltPoints: max });
    Object.assign(receiver!, { agentId: 'sage', weaponId: 'classic', credits: 300, alive: false });
    for (const p of saved.preBuyBaselineA.slice(2)) p.credits = 5000;
    const sim = MatchSimulator.restore(saved);
    expect(sim.setCoachBuyOrder('A', 'FULL_BUY')).toBe(true);
    const board = sim.getCoachBoard()!;
    expect(board.players[0]!.stock.weaponId).toBe('classic');
    expect(board.players[1]!.stock.weaponId).toBe('vandal');
    const orders = board.players.slice(0, 2).map(({ playerId, agentId }) => ({
      playerId, agentId, buy: { ...loadoutFrom(), primaryWeaponId: 'vandal' },
    }));
    expect(sim.setCoachPlan({ ...board, orders })).toBe(true);
    const { playersById } = sim.getSnapshot();
    expect(playersById[donor!.playerId]).toMatchObject({ weaponId: 'vandal', credits: 2100 });
    expect(playersById[receiver!.playerId]).toMatchObject({ weaponId: 'vandal', credits: 300 });
    expect(saved.preBuyBaselineA[0]!.weaponId).toBe('vandal');
  });

  it('否决对手、错图、错回合、超额、错槽、非整数技能、非法站位且不改变原状态', () => {
    const sim = start();
    const board = sim.getCoachBoard()!;
    const order = orderFor(board);
    const before = sim.getSnapshot();
    const enemy = before.players.find(p => p.teamSide === 'B')!;
    const bad: CoachOrder[] = [
      { ...order, playerId: enemy.playerId, agentId: enemy.agentId },
      { ...order, buy: { ...order.buy!, armorTier: 'LIGHT' } },
      { ...order, buy: { ...order.buy!, sidearmId: 'phantom' } },
      { ...order, buy: { ...order.buy!, primaryWeaponId: 'classic' } },
      { ...order, buy: { ...order.buy!, utilityPurchased: { C: 0.5, Q: 0, E: 0 } } },
      { ...order, buy: { ...order.buy!, utilityPurchased: { C: 0, Q: 0, E: 1 } } },
      { ...order, pose: { position: { x: -10, y: 100 }, facingRad: 0 } },
      { ...order, pose: { position: before.map.defenderSpawn, facingRad: 0 } },
      { ...order, pose: { ...order.pose!, facingRad: NaN } },
    ];
    for (const item of bad) expect(sim.setCoachPlan({ ...board, orders: [item] })).toBe(false);
    expect(sim.setCoachPlan({ ...board, orders: [order, order] })).toBe(false);
    expect(sim.setCoachPlan({ ...board, mapId: 'ascent', orders: [order] })).toBe(false);
    expect(sim.setCoachPlan({ ...board, roundNumber: 27, orders: [order] })).toBe(false);
    expect(sim.getSnapshot()).toEqual(before);
  });

  it('手枪局逐人买副武器、轻甲或技能；重算不重复扣费，同回合战术暂停可撤销', () => {
    const sim = start(1);
    const before = sim.getSnapshot();
    const board = sim.getCoachBoard()!;
    const { playerId, agentId } = board.players.find(p => p.handle === 'ZmjjKK')!;
    const order: CoachOrder = { playerId, agentId, buy: { ...loadoutFrom(), sidearmId: 'ghost',
      utilityPurchased: { C: 1, Q: 0, E: 0 } } };
    expect(sim.setCoachPlan({ ...board, orders: [order] })).toBe(true);
    expect(sim.setCoachPlan({ ...board, orders: [order] })).toBe(true);
    expect(sim.getSnapshot().playersById[playerId]).toMatchObject({
      sidearmId: 'ghost', weaponId: 'ghost', credits: 100, utilityCharges: { C: 1, Q: 0, E: 1 },
    });
    expect(sim.requestTacticalTimeout('A')).toBe(true);
    expect(sim.getCoachBoard()!.next).toBe(false);
    expect(sim.setCoachPlan({ ...board, orders: [{ ...order, buy: { ...loadoutFrom(), armorTier: 'LIGHT' } }] })).toBe(true);
    expect(sim.getSnapshot().playersById[playerId]).toMatchObject({ armor: 25, credits: 400 });
    expect(sim.setCoachPlan({ ...board, orders: [] })).toBe(true);
    expect(sim.getSnapshot().players).toEqual(before.players);
    expect(sim.getSnapshot().phase).toBe('TACTICAL_TIMEOUT');
    expect(KILL_CREDIT_REWARD).toBe(200);
  });

  it('战中战术暂停只预订下一回合，换边后实际应用且不污染当前局', () => {
    const sim = start();
    sim.skipBuyPhase();
    sim.stepFixedTick();
    expect(sim.getCoachBoard()).toBeNull();
    expect(sim.requestTacticalTimeout('A')).toBe(true);
    const before = sim.getSnapshot();
    const board = sim.getCoachBoard()!;
    const order = orderFor(board);
    expect(board).toMatchObject({ attacking: false, next: true, roundNumber: 26 });
    expect(sim.setCoachPlan({ ...board, orders: [order] })).toBe(true);
    expect(sim.getSnapshot()).toEqual(before);
    sim.applyTimeoutBuff('A', 'UTILITY_SYNC');
    sim.fastForwardRound();
    expect(sim.getSnapshot().playersById[order.playerId]).toMatchObject({ ...order.pose, weaponId: 'operator', credits: 300 });
    expect(sim.getSnapshot().round.roundNumber).toBe(26);
  });

  it('预算未结算：过贵预案只放弃超额配装，保留合法站位；下一回合不复用', () => {
    const sim = start(1);
    sim.skipBuyPhase();
    sim.requestTacticalTimeout('A');
    const board = sim.getCoachBoard()!;
    const order = orderFor(board);
    order.buy = { ...order.buy!, armorTier: 'HEAVY', sidearmId: 'sheriff' };
    expect(board.unsettled).toBe(true);
    expect(sim.setCoachPlan({ ...board, orders: [order] })).toBe(true);
    sim.applyTimeoutBuff('A', 'CLUTCH_COMPOSURE');
    sim.fastForwardRound();
    expect(sim.getCoachBoard()!.orders[0]).toMatchObject({ pose: order.pose });
    expect(sim.getCoachBoard()!.orders[0]!.buy).toBeUndefined();
    expect(sim.getSnapshot().playersById[order.playerId]!.credits).toBeGreaterThanOrEqual(0);
    sim.fastForwardRound();
    expect(sim.getCoachBoard()!.orders).toEqual([]);
  });

  it('11 张战术图的攻守区均有可用站位；所有可选点可走，不得越到对方出生区', () => {
    expect(ALL_MAPS).toHaveLength(11);
    for (const map of ALL_MAPS) for (const attacking of [true, false]) {
      const valid = openingArea(map, attacking);
      const prep = attacking ? map.buyBarriers.attackPrepSpots : map.buyBarriers.defensePrepSpots;
      expect(prep.every(s => valid(s.position)), map.name + ' / ' + attacking).toBe(true);
      const enemy = attacking ? map.defenderSpawn : map.attackerSpawn;
      expect(valid(enemy)).toBe(false);
      let n = 0;
      for (let x = 0; x < 1000; x += 15) for (let y = 0; y < 1000; y += 15) {
        if (!valid({ x, y })) continue;
        expect(isPointWalkable(map, { x, y }, 3)).toBe(true);
        n++;
      }
      expect(n, map.name + ' / ' + attacking).toBeGreaterThan(10);
    }
  });

  it('全部特工充能上限、保枪不折现、旧存档缺省和回合重置', () => {
    const sim = start();
    const row = sim.getCoachBoard()!.players[0]!;
    for (const agent of AGENTS) {
      const buy = loadoutFrom();
      for (const ab of agent.abilities) if (ab.slot !== 'X' && ab.cost) buy.utilityPurchased[ab.slot] = ab.charges;
      const quote = quoteBuy({ ...row, agentId: agent.id }, buy);
      expect(quote, agent.id).not.toBeNull();
      expect(quote!.utilitySpent).toBe(agent.abilities.filter(a => a.slot !== 'X').reduce((s, a) => s + a.charges * a.cost, 0));
    }
    const stock = { ...sim.getSnapshot().players[0]!, weaponId: 'vandal', sidearmId: 'ghost', credits: 2200, armor: 17 };
    const p = { ...row, stock: openingInventory(stock, 4) };
    expect(quoteBuy(p, { ...loadoutFrom(), primaryWeaponId: 'vandal', sidearmId: 'ghost',
      armorTier: 'LIGHT', keepArmor: true })!.creditsRemaining).toBe(2200);
    expect(quoteBuy(p, loadoutFrom())!.creditsRemaining).toBe(2200);
    expect(openingInventory(stock, 13)).toMatchObject({ credits: 800, weaponId: 'classic', armor: 0 });
    const old = sim.exportSessionState(false)!;
    expect(old.coachOpening).toBeUndefined();
    const restored = MatchSimulator.restore(old);
    expect(restored.getCoachBoard()!.orders).toEqual([]);
  });
});
