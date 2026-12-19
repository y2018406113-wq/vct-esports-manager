import { describe, expect, it } from 'vitest';
import { MAPS_BY_ID, TEAMS_BY_ID } from '../data';
import type { LivePlayerState, Point2D, TacticalPlaybook, WhiteboardOrder } from '../types';
import { loadoutFrom } from './CoachControl';
import { checkLineOfSight, distance, isPointWalkable, isSegmentWalkable, pointInPolygon } from './Navigation';
import { MatchSimulator } from './SimulationLoop';
import type { TacticalAI } from './TacticalAI';
import { adaptWhiteboardPlaybook, resolveWhiteboardOrder, whiteboardPlaybooks } from './TacticalWhiteboard';
import type { UtilitySystem } from './UtilitySystem';

const map = MAPS_BY_ID.haven;
const node = (id: string) => map.navNodes.find(n => n.id === id)!.position;
const start = () => {
  let seed = 26;
  return new MatchSimulator({
    matchId: 'whiteboard-regression', teamA: TEAMS_BY_ID.xlg!, teamB: TEAMS_BY_ID.edg!,
    mapOrder: ['haven', 'bind', 'lotus'], bestOf: 3, controlledSide: 'A',
    initialScore: { roundNumber: 25, teamARounds: 12, teamBRounds: 12 },
    rng: () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296,
  });
};
const cloneResume = (sim: MatchSimulator) => MatchSimulator.restore(JSON.parse(JSON.stringify(sim.exportSessionState(false))));
const step = (sim: MatchSimulator, count: number) => {
  for (let i = 0; i < count; i++) sim.stepFixedTick();
};
const blank = (p: { playerId: string; agentId: string }): WhiteboardOrder =>
  ({ playerId: p.playerId, agentId: p.agentId, route: [], marks: [] });

function fixture() {
  const saved = start().exportSessionState(false)!;
  const agents = ['viper', 'kayo', 'sova', 'sage', 'jett'];
  const positions = [node('a-lobby'), { x: 685, y: 385 }, node('a-garden'), node('mid-window'), node('atk-spawn')];
  for (const list of [saved.players, saved.preBuyBaselineA, saved.preBuyBaselineB]) {
    list.filter(p => p.teamSide === 'A').forEach((p, i) => Object.assign(p, {
      agentId: agents[i], position: positions[i], microCommand: 'AUTO', weaponId: 'classic', maxUltPoints: 0, ultPoints: 0,
    }));
    for (const p of list.filter(p => p.teamSide === 'B')) {
      Object.assign(p, {
        position: { ...node('c-site') }, microCommand: 'HOLD_ANGLE', weaponId: 'classic',
        maxUltPoints: 0, ultPoints: 0,
      });
    }
  }
  return MatchSimulator.restore(saved);
}

function prepare(sim: MatchSimulator, orders: WhiteboardOrder[]) {
  expect(sim.setWhiteboard({ ...sim.getWhiteboard()!, orders })).toBeNull();
}

const internals = (sim: MatchSimulator) =>
  sim as unknown as { players: LivePlayerState[]; utilitySystem: UtilitySystem; tacticalAI: TacticalAI };

describe('战术画板 / 真实 2D 对局', () => {
  it('手绘爆弹打进 B 空点后在原地完成下包，不走下一段或追远敌', () => {
    const sim = fixture();
    const state = internals(sim);
    const carrier = state.players.find(p => p.teamSide === 'A' && p.hasSpike)!;
    const zone = map.siteZones.find(s => s.site === 'B')!;
    const entry = node('b-site'), next = node('mid-courtyard');
    carrier.position = { ...node('b-front') };
    expect(pointInPolygon(carrier.position, zone.plantPolygon)).toBe(false);
    expect(pointInPolygon(entry, zone.plantPolygon)).toBe(true);
    expect(distance(entry, zone.plantPoint)).toBeGreaterThan(26);
    const defender = state.players.find(p => p.teamSide === 'B')!;
    expect(defender.position).toEqual(node('c-site'));
    prepare(sim, [{ ...blank(carrier), route: [entry, next] }]);
    sim.skipBuyPhase();
    for (let i = 0; i < 60 && !pointInPolygon(carrier.position, zone.plantPolygon); i++) sim.stepFixedTick();
    expect(pointInPolygon(carrier.position, zone.plantPolygon)).toBe(true);
    const settled = { ...carrier.position };
    // A genuine point-blank contest still takes priority over the plant.
    expect(checkLineOfSight(map, settled, entry)).toBe('clear');
    defender.position = { ...entry };
    step(sim, 1);
    expect(sim.getSnapshot().round.plantingPlayerId).toBeNull();
    expect(carrier.intentLabel).toBe('画板遇敌 · 停步自卫');
    // A distant enemy can be seen through the entrance, but isn't contesting this plant.
    const remote = node('mid-window');
    expect(distance(settled, remote)).toBeGreaterThan(112);
    expect(checkLineOfSight(map, settled, remote)).toBe('clear');
    Object.assign(defender, { position: { ...remote }, weaponId: 'shorty', facingRad: 0 });
    step(sim, 1);
    expect(sim.getSnapshot().round.plantingPlayerId).toBe(carrier.playerId);
    expect(sim.getSnapshot().round.plantingProgress).toBeGreaterThan(0);
    expect(carrier.position).toEqual(settled);
    for (let i = 0; i < 241 && !sim.getSnapshot().round.spikePlanted; i++) sim.stepFixedTick();
    expect(sim.getSnapshot()).toMatchObject({
      phase: 'POST_PLANT', round: { spikePlanted: true, spikeSite: 'B', spikePosition: settled },
    });
    expect(carrier.position).toEqual(settled);
    expect(carrier.hasSpike).toBe(false);
  });

  it('三段路线在真实 Haven 绕过墙体，逐点到达并保持终点扇区，随后交还 AI', () => {
    const sim = fixture();
    const board = sim.getWhiteboard()!;
    const p = board.players[0]!;
    const order: WhiteboardOrder = {
      ...blank(p), route: [node('a-long-entry'), node('a-long'), node('a-long-choke')], watch: node('a-site'),
    };
    const compiled = resolveWhiteboardOrder(map, true, p, order);
    expect(typeof compiled).toBe('object');
    if (typeof compiled === 'string') throw new Error(compiled);
    expect(compiled.legs.some(path => path.length > 2)).toBe(true);
    for (const path of compiled.legs) for (let i = 1; i < path.length; i++)
      expect(isSegmentWalkable(map, path[i - 1]!, path[i]!, 1)).toBe(true);

    prepare(sim, [order]);
    const resumed = cloneResume(sim);
    expect(resumed.getWhiteboard()!.orders).toEqual([order]);
    resumed.skipBuyPhase();
    let last = p.position;
    const reached: Point2D[] = [];
    let held = 0;
    for (let tick = 0; tick < 780; tick++) {
      resumed.stepFixedTick();
      const actor = resumed.getSnapshot().playersById[p.playerId]!;
      expect(actor.alive).toBe(true);
      expect(isPointWalkable(map, actor.position, 1)).toBe(true);
      expect(isSegmentWalkable(map, last, actor.position, 1)).toBe(true);
      expect(distance(last, actor.position)).toBeLessThan(4);
      last = actor.position;
      if (order.route[reached.length] && distance(last, order.route[reached.length]!) < .01) reached.push(last);
      if (actor.intentLabel === '画板终点 · 扇区架枪') {
        expect(last).toEqual(order.route.at(-1));
        expect(actor.facingRad).toBeCloseTo(Math.atan2(order.watch!.y - last.y, order.watch!.x - last.x), 8);
        expect(actor.holdingAngle).toBe(true);
        held++;
      } else if (held) break;
    }
    expect(reached).toEqual(order.route);
    expect(held).toBeGreaterThanOrEqual(240);
    expect(resumed.getSnapshot().playersById[p.playerId]!.intentLabel).not.toContain('画板');
    expect(resumed.getSnapshot().commentaryFeed.filter(e => e.text.includes(p.handle + ' · 按画板到达'))).toHaveLength(3);
  });

  it('有敌人进入视线时停步实射，不吃路线点，脱离后实际走回原目标', () => {
    const sim = fixture();
    const p = sim.getWhiteboard()!.players[1]!;
    const dest = node('a-lobby');
    const coach = sim.getCoachBoard()!;
    expect(sim.setCoachPlan({ ...coach, orders: [{ playerId: p.playerId, agentId: p.agentId, buy: loadoutFrom() }] })).toBe(true);
    const landing = node('a-long-entry');
    prepare(sim, [{ ...blank(p), route: [dest], watch: landing,
      marks: [{ slot: 'E', after: 1, point: landing, snap: false }],
    }]);
    sim.skipBuyPhase();
    step(sim, 8);
    const state = internals(sim);
    const actor = state.players.find(row => row.playerId === p.playerId)!;
    const enemy = state.players.find(row => row.teamSide === 'B')!;
    const at = { ...actor.position };
    const threat = dest;
    expect(checkLineOfSight(map, at, threat)).toBe('clear');
    Object.assign(enemy, { position: { ...threat }, hp: 100, armor: 50, facingRad: Math.PI / 2 });
    step(sim, 3);
    expect(actor.position).toEqual(at);
    expect(actor.intentLabel).toBe('画板遇敌 · 停步自卫');
    expect(actor.facingRad).toBeCloseTo(Math.atan2(threat.y - at.y, threat.x - at.x), 8);
    step(sim, 14);
    expect(sim.getSnapshot().tracers.some(t => distance(t.from, at) < .01 && distance(t.to, threat) < .01)).toBe(true);
    expect(actor.utilityCharges?.E).toBe(1);
    expect(sim.getSnapshot().commentaryFeed.some(e => e.text.includes(p.handle + ' · 按画板到达'))).toBe(false);
    enemy.position = { ...node('c-site') };
    step(sim, 130);
    const final = sim.getSnapshot().playersById[p.playerId]!;
    expect(final.position).toEqual(dest);
    expect(final.intentLabel).toBe('画板终点 · 扇区架枪');
    expect(final.utilityCharges?.E).toBe(0);
    expect(sim.getSnapshot().activeUtilities.some(u => u.ownerPlayerId === p.playerId &&
      u.utilityType === 'suppress' && distance(u.position, landing) < .01)).toBe(true);
    // 模拟撤身锚点已改变实际位置，交还给和技能位移相同的寻路入口。
    actor.position = { ...p.position };
    state.tacticalAI.syncPositionsToCurrent([actor]);
    step(sim, 1);
    expect(actor.intentLabel).toBe('画板自卫后 · 返回终点');
    step(sim, 80);
    expect(sim.getSnapshot().playersById[p.playerId]).toMatchObject({
      position: dest, intentLabel: '画板终点 · 扇区架枪', utilityCharges: { E: 0 },
    });
  });

  it('寒冰屏障临时挡路时按实际宽度等待，消失后走完原段，没有穿过去', () => {
    const sim = fixture();
    const p = sim.getWhiteboard()!.players[3]!;
    const dest = node('mid-courtyard');
    prepare(sim, [{ ...blank(p), route: [dest], watch: node('b-front') }]);
    const state = internals(sim);
    const caster = state.players.find(row => row.teamSide === 'B')!;
    Object.assign(caster, { agentId: 'sage', utilityCharges: { C: 1 } });
    expect(state.utilitySystem.queueAbilityCast({
      caster, slot: 'C', targetPos: { x: 640, y: 480 }, endPos: { x: 640, y: 540 }, delaySec: 0,
      overrideDurationSec: 4,
    })).toBe(true);
    sim.skipBuyPhase();
    step(sim, 120);
    expect(sim.getSnapshot().playersById[p.playerId]).toMatchObject({
      position: p.position, intentLabel: '画板受阻 · 等待屏障消失',
    });
    step(sim, 230);
    expect(sim.getSnapshot().playersById[p.playerId]).toMatchObject({
      position: dest, intentLabel: '画板终点 · 扇区架枪',
    });
  });

  it('按真实已购 Q/签名 E 生效：吸附烟切视线，画点闪真实致盲，侦察揭示，无额外扣费', () => {
    const sim = fixture();
    const [smoker, flasher, scout] = sim.getWhiteboard()!.players;
    const coach = sim.getCoachBoard()!;
    expect(sim.setCoachPlan({ ...coach, orders: [smoker!, flasher!, scout!].map((p, i) => ({
      playerId: p.playerId, agentId: p.agentId,
      buy: { ...loadoutFrom(), utilityPurchased: { C: 0, Q: i < 2 ? 1 : 0, E: 0 } },
    })) })).toBe(true);
    const smoke = map.smokeSpots.find(s => s.id === 'haven-smk-a-ct')!;
    const drawn = { x: smoke.position.x + 5, y: smoke.position.y };
    const flash = { x: 358, y: 198 };
    const recon = node('a-site-south');
    const order: WhiteboardOrder[] = [
      { ...blank(smoker!), marks: [{ slot: 'Q', point: drawn, after: 0, snap: true }] },
      { ...blank(flasher!), route: [node('a-lobby')], marks: [{ slot: 'Q', point: flash, after: 1, snap: false }] },
      { ...blank(scout!), marks: [{ slot: 'E', point: { x: recon.x + 4, y: recon.y }, after: 0, snap: true }] },
    ];
    const board = sim.getWhiteboard()!;
    prepare(sim, order);
    expect(sim.getWhiteboard()!.orders[0]!.marks[0]!.point).toEqual(drawn);
    expect(sim.getWhiteboard()!.players.slice(0, 3).map(p => p.utilityCharges)).toEqual(
      board.players.slice(0, 3).map(p => p.utilityCharges),
    );
    sim.setTeamTactic('A', 'EXECUTE_A'); // Economy already bought the single Q; default flash may not steal it.
    const state = internals(sim);
    const target = state.players.find(p => p.teamSide === 'B')!;
    target.position = { x: recon.x + 12, y: recon.y + 6 };
    sim.skipBuyPhase();
    step(sim, 18);
    const smokes = sim.getSnapshot().activeUtilities.filter(u => u.ownerPlayerId === smoker!.playerId && u.utilityType === 'smoke');
    expect(smokes.map(s => s.position)).toEqual([smoke.position]);
    const [a, b] = smoke.sightline.map(id => node(id));
    expect(checkLineOfSight(map, a!, b!)).toBe('clear');
    expect(checkLineOfSight(map, a!, b!, smokes)).toBe('smoke');
    step(sim, 36);
    expect(state.players.find(p => p.playerId === flasher!.playerId)!.utilityCharges?.Q).toBe(1);
    expect(target.revealedTimer).toBeGreaterThan(0);
    expect(sim.getSnapshot().activeUtilities.filter(u => u.ownerPlayerId === scout!.playerId && u.utilityType === 'recon')
      .map(u => u.position)).toEqual([recon]);
    step(sim, 55);
    const snap = sim.getSnapshot();
    expect(target.blindTimer).toBeGreaterThan(0);
    expect(snap.activeUtilities.filter(u => u.ownerPlayerId === flasher!.playerId && u.utilityType === 'flash')
      .map(u => u.position)).toEqual([flash]);
    for (const [p, slot] of [[smoker!, 'Q'], [flasher!, 'Q'], [scout!, 'E']] as const) {
      expect(snap.playersById[p.playerId]!.utilityCharges?.[slot]).toBe(0);
      expect(snap.playersById[p.playerId]!.credits).toBe(5000 - (slot === 'Q' ? (p === smoker ? 200 : 250) : 0));
    }
    expect(snap.commentaryFeed.filter(e => e.text.includes('已生效') &&
      /瘴云|闪光\/驱动|寻敌箭/.test(e.text))).toHaveLength(3);
  });

  it('只有真实库存的一发可结算，超计划金额不凭空购买，重复点或错误槽整批拒绝', () => {
    const sim = fixture();
    const board = sim.getWhiteboard()!;
    const flasher = board.players[1]!;
    const row = { ...blank(flasher), marks: [
      { slot: 'Q' as const, point: node('a-lobby'), snap: false, after: 0 },
      { slot: 'Q' as const, point: node('a-garden'), snap: false, after: 0 },
    ] };
    const coach = sim.getCoachBoard()!;
    expect(sim.setCoachPlan({ ...coach, orders: [{ playerId: flasher.playerId, agentId: flasher.agentId,
      buy: { ...loadoutFrom(), utilityPurchased: { C: 0, Q: 1, E: 0 } },
    }] })).toBe(true);
    prepare(sim, [row]);
    const enemy = sim.getSnapshot().players.find(p => p.teamSide === 'B')!;
    const bad: WhiteboardOrder[] = [
      { ...row, playerId: enemy.playerId, agentId: enemy.agentId },
      { ...row, marks: [row.marks[0]!, row.marks[0]!] },
      { ...row, marks: [{ ...row.marks[0]!, slot: 'C' }] },
      { ...row, marks: [{ ...row.marks[0]!, after: 1 }] },
      { ...row, route: [{ x: -1, y: 400 }] },
      { ...row, route: [node('a-lobby'), node('a-garden'), node('a-long'), node('a-site')] },
    ];
    for (const invalid of bad) expect(sim.setWhiteboard({ ...board, orders: [invalid] })).toBeTypeOf('string');
    expect(sim.getWhiteboard()!.orders).toEqual([row]);
    sim.skipBuyPhase();
    step(sim, 55);
    const live = sim.getSnapshot();
    expect(live.activeUtilities.filter(u => u.ownerPlayerId === flasher.playerId && u.utilityType === 'flash')
      .map(u => u.position)).toEqual([row.marks[0]!.point]);
    expect(live.playersById[flasher.playerId]).toMatchObject({ utilityCharges: { Q: 0 }, credits: 4750 });
    expect(live.commentaryFeed.filter(e => e.text.includes('库存不足，跳过画板标记'))).toHaveLength(1);
  });

  it('买枪期本轮可编辑；战中暂停编辑下一轮，重开断点不改变目标轮次，且旧档无需迁移', () => {
    const old = start().exportSessionState(false)!;
    expect(old.whiteboard).toBeUndefined();
    expect(old.queuedWhiteboard).toBeUndefined();
    const sim = MatchSimulator.restore(JSON.parse(JSON.stringify(old)));
    expect(sim.getWhiteboard()!.orders).toEqual([]);
    expect(sim.requestTacticalTimeout('A')).toBe(true);
    const buy = sim.getWhiteboard()!;
    expect(buy).toMatchObject({ next: false, roundNumber: 25, attacking: true });
    // Release the buy preview. A confirmed three-round order locks a second timeout.
    expect(sim.cancelTacticalTimeout('A')).toBe(true);
    expect(sim.getSnapshot().timeout.teamATimeoutsLeft).toBe(3);
    sim.skipBuyPhase();
    step(sim, 15);
    expect(sim.getWhiteboard()).toBeNull();
    expect(sim.setWhiteboard({ ...buy, orders: [] })).toBeTypeOf('string');
    expect(sim.requestTacticalTimeout('A')).toBe(true);
    const next = sim.getWhiteboard()!;
    expect(next).toMatchObject({ next: true, roundNumber: 26, attacking: false });
    const p = next.players[0]!;
    const dest = distance(p.position, node('a-site-south')) < 6 ? node('a-tower') : node('a-site-south');
    const order = { ...blank(p), route: [dest], watch: node('a-long') };
    const paused = sim.getSnapshot();
    prepare(sim, [order]);
    expect(sim.getSnapshot()).toEqual(paused);
    const resumed = cloneResume(cloneResume(sim));
    expect(resumed.getWhiteboard()).toMatchObject({ next: true, roundNumber: 26, orders: [order] });
    resumed.applyTimeoutBuff('A', 'ANTI_ECO_PROTOCOL');
    expect(resumed.getWhiteboard()).toMatchObject({ next: false, roundNumber: 25, orders: [] });
    resumed.fastForwardRound();
    expect(resumed.getWhiteboard()).toMatchObject({ next: false, roundNumber: 26, orders: [order] });
    resumed.fastForwardRound();
    expect(resumed.exportSessionState(false)?.whiteboard).toBeUndefined();
  });

  it('具名战术本只套用本图同侧，兼容旧只含团队指令的条目，更换特工不借用旧技能', () => {
    const sim = fixture();
    const board = sim.getWhiteboard()!;
    const p = board.players[0]!;
    const order = { ...blank(p), route: [node('a-long-entry')],
      marks: [{ slot: 'Q' as const, point: node('a-site-south'), after: 1, snap: false }] };
    const old: TacticalPlaybook = { id: 'legacy', name: '普通 A', mapId: 'haven', side: 'Attack',
      targetSite: 'A', description: '', waypoints: [], preferredAgents: [] };
    const preset = { ...old, id: 'painted', name: 'A 长道预演', targetSite: undefined, whiteboard: [order] };
    const saved: TacticalPlaybook[] = JSON.parse(JSON.stringify([old, preset,
      { ...preset, side: 'Defense', id: 'def' }, { ...preset, mapId: 'bind', id: 'bind' }]));
    expect(whiteboardPlaybooks(saved, board).map(row => row.id)).toEqual(['painted']);
    expect(adaptWhiteboardPlaybook(preset, { ...board, players: [{ ...p, agentId: 'sage' }] })).toEqual({
      orders: [{ ...order, agentId: 'sage', marks: [] }], skipped: [p.handle + ' 的原特工道具'],
    });
    expect(sim.applyPlaybook('B', preset)).toBeTypeOf('string');
    expect(sim.applyPlaybook('A', saved[2]!)).toBeTypeOf('string');
    expect(sim.applyPlaybook('A', saved[3]!)).toBeTypeOf('string');
    expect(sim.applyPlaybook('A', saved[0]!)).toBeNull();
    expect(sim.getSnapshot().teamTactic).toBe('EXECUTE_A');
    expect(sim.applyPlaybook('A', saved[1]!)).toBeNull();
    expect(sim.getWhiteboard()!.orders).toEqual([order]);
    expect(cloneResume(sim).getWhiteboard()!.orders).toEqual([order]);
  });
});
