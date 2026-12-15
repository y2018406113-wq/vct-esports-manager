import { describe, expect, it } from 'vitest';
import { MAPS_BY_ID, TEAMS_BY_ID } from '../data';
import type { ActiveUtilityInstance, LivePlayerState, TeamSide } from '../types';
import { CombatResolver, computeShotModifiers, type CombatStepContext, type ShotVisualEvent } from './CombatResolver';
import { checkLineOfSight, isPointInSmoke, isSegmentWalkable, pointToSegmentDistance } from './Navigation';
import { SmokePhysics, smokeEdgeHold } from './SmokePhysics';
import { FIXED_DT, MatchSimulator } from './SimulationLoop';
import { MAP_UNITS_TO_METERS, SMOKE_COMBAT_CALIBRATION as cfg } from './SimulationCalibration';
import type { TacticalAI } from './TacticalAI';
import type { UtilitySystem } from './UtilitySystem';

const map = MAPS_BY_ID.ascent;
const at = (x: number) => ({ x, y: 565 });
const smoke = (): ActiveUtilityInstance => ({
  id: 's', ownerPlayerId: 'a', agentId: 'omen', utilityType: 'smoke',
  position: at(855), radius: 30, remainingSec: 12, totalSec: 15,
});
function player(id: string, teamSide: TeamSide, x: number, weaponId = 'vandal'): LivePlayerState {
  return {
    playerId: id, handle: id, agentId: 'omen', teamSide, position: at(x),
    weaponId, hp: 100, armor: 50, credits: 1000, alive: true, hasSpike: false,
    kills: 0, deaths: 0, assists: 0, ultPoints: 0, maxUltPoints: 8,
    facingRad: teamSide === 'A' ? 0 : Math.PI, microCommand: 'AUTO', utilityCharges: {},
  };
}
function scene(...players: LivePlayerState[]) {
  const resolver = new CombatResolver();
  const shared = new Set<string>();
  const shots: Array<ShotVisualEvent & { tick: number }> = [];
  const ctx: CombatStepContext = {
    map, players, activeUtilities: [smoke()], droppedWeapons: [], rosterById: {}, firstBloodTaken: false,
    roundNumber: 4, roundTimeSec: 0, rng: () => 0.99, isPlayerMoving: () => false,
    isPlayerPlantingOrDefusing: id => players.some(p => p.playerId === id && p.aiState === 'PLANTING'),
  };
  let tick = 0;
  const step = (count = 1) => {
    for (let i = 0; i < count; i++, tick++) {
      ctx.roundTimeSec = tick * FIXED_DT;
      const frame = resolver.step(FIXED_DT, ctx, (_, id) => shared.add(id));
      for (const shot of frame.shots) shots.push({ ...shot, tick });
    }
  };
  return { resolver, shared, shots, ctx, step };
}

describe('同烟近距：逐个体积与墙体判定', () => {
  it('2.1 米边界双向对称，跨边、不同烟团、烟墙均不豁免，烟散后恢复', () => {
    const left = at(843), right = at(left.x + 2.1 / MAP_UNITS_TO_METERS);
    for (const [a,b] of [[left, right], [right, left]] as const) {
      expect(checkLineOfSight(map, a, b, [smoke()])).toBe('clear');
      expect(checkLineOfSight(map, a, b, [smoke(), { center: a, radius: 5 }])).toBe('smoke');
      expect(checkLineOfSight(map, a, b, [smoke(), { ...smoke(), utilityType: 'wall', radius: 5,
        agentId: 'viper', endPosition: { x: 855, y: 575 } }])).toBe('smoke');
    }
    expect(checkLineOfSight(map, left, at(right.x + 0.01), [smoke()])).toBe('smoke');
    expect(checkLineOfSight(map, at(824), at(826), [smoke()])).toBe('smoke');
    expect(checkLineOfSight(map, at(820), at(890), [smoke()])).toBe('smoke');
    expect(checkLineOfSight(map, at(820), at(890), [{ ...smoke(), remainingSec: 0 }])).toBe('clear');
  });

  it('同烟静态建筑、技能实体墙挡住视线与伤害，与烟幕先后顺序无关', () => {
    expect(checkLineOfSight(map, { x: 515, y: 496 }, { x: 535, y: 496 },
      [{ center: { x: 525, y: 496 }, radius: 30 }])).toBe('wall');
    const wall = { ...smoke(), agentId: 'sage', utilityType: 'wall' as const,
      position: { x: 855, y: 550 }, endPosition: { x: 855, y: 580 }, radius: 4 };
    for (const utilities of [[wall, smoke()], [smoke(), wall]]) {
      const a = player('a', 'A', 845), b = player('b', 'B', 865);
      const { ctx, step, shots } = scene(a, b);
      b.revealedTimer = 1;
      ctx.activeUtilities = utilities;
      ctx.rng = () => 0;
      expect(checkLineOfSight(map, a.position, b.position, utilities)).toBe('wall');
      step(30);
      expect(shots).toEqual([]);
    }
  });

  it('首帧转向、双方正常交火；烟外队友无精确坐标，远距不能依靠陈旧报点追踪', () => {
    const a = player('a', 'A', 843), b = player('b', 'B', 867), c = player('c', 'A', 805);
    a.facingRad = Math.PI; b.facingRad = 0; c.facingRad = 1;
    const { ctx, step, shots, shared } = scene(a, b, c);
    ctx.isEnemyKnownBySide = () => true;
    step();
    expect([a.facingRad, b.facingRad]).toEqual([0, Math.PI]);
    step(20);
    expect(new Set(shots.map(s => s.shooterId))).toEqual(new Set(['a', 'b']));
    expect(c.facingRad).toBe(1);
    expect(shared.size).toBe(0);
    b.position = at(879);
    shots.length = 0;
    step(60);
    expect(shots).toEqual([]);
    ctx.activeUtilities = [];
    step();
    expect(shared).toContain('b');
  });
});

describe('出烟：0.42 秒内仅真实架点者的首发受益', () => {
  it('预架者不被无声的隔烟选手骗掉首发；旧报点也不跟随敌人移动', () => {
    const a = player('a', 'A', 805), b = player('b','B',900);
    a.holdingAngle = b.holdingAngle = true;
    const { shots, ctx, step } = scene(a, b);
    ctx.rng = () => 0;
    step(25);
    expect(shots).toEqual([]);
    ctx.rng = () => 0.99;
    ctx.isEnemyKnownBySide = side => side === 'A';
    ctx.lastKnownPoint = () => ({ x: 896, y: 560 });
    step(22);
    expect(shots[0]).toMatchObject({ shooterId: 'a', to: { x: 896, y: 560 }, hit: false });
  });

  function crossing(previousFacing: number, expires = false) {
    const a = player('a', 'A', 805), b = player('b', 'B', 826);
    a.holdingAngle = true;
    a.facingRad = previousFacing;
    const fx = scene(a, b);
    fx.ctx.rng = () => 0.60;
    fx.step();
    if (expires) fx.ctx.activeUtilities = [];
    a.facingRad = 0; // 模拟移动 AI 本帧的自动转向
    b.position = at(824);
    fx.step(35);
    return fx.shots;
  }

  it('同一随机数，原先架住方向的选手先手且首发更准；临时转头和烟散没有奖励', () => {
    const held = crossing(0), turned = crossing(Math.PI), expired = crossing(0, true);
    const [first, second] = held.filter(s => s.shooterId === 'a');
    const response = (held.find(s => s.shooterId === 'b')!.tick - 1) * FIXED_DT;
    expect(response).toBeGreaterThanOrEqual(0.42);
    expect(response).toBeLessThan(0.42 + FIXED_DT);
    expect((turned.find(s => s.shooterId === 'b')!.tick - 1) * FIXED_DT).toBeLessThan(0.25);
    expect(first!.tick).toBeLessThan(held.find(s => s.shooterId === 'b')!.tick);
    expect(first!.tick).toBeLessThan(turned[0]!.tick);
    expect(first!.hit).toBe(true);
    expect(second!.hit).toBe(false);
    expect(turned[0]!.hit).toBe(false);
    expect(expired[0]!.tick).toBe(turned[0]!.tick);
  });

  it('窗口按回合时间到期；同烟、移动、闪盲、跨回合都无法继承', () => {
    const a = player('a', 'A', 805), b = player('b', 'B', 826);
    a.holdingAngle = true;
    const { ctx } = scene(a, b);
    const physics = new SmokePhysics();
    const tick = (time: number) => {
      ctx.roundTimeSec = time;
      physics.tick(ctx, ctx.players);
      return physics.hasFirstShot('a', 'b');
    };
    const cross = () => {
      physics.reset(); b.position = at(826);
      expect(tick(0)).toBe(false);
      b.position = at(824);
      return tick(0.01);
    };
    expect(cross()).toBe(true);
    expect(tick(0.42)).toBe(true);
    physics.consume('a');
    expect(physics.hasFirstShot('a','b')).toBe(false);
    expect(physics.reacquiring('b','a')).toBe(true);
    expect(physics.reacquiring('b','c')).toBe(false);
    expect(tick(0.431)).toBe(false);
    expect(physics.reacquiring('b','a')).toBe(false);
    expect(cross()).toBe(true);
    physics.reset();
    expect(tick(0.02)).toBe(false);
    ctx.isPlayerMoving = id => id === 'a';
    expect(cross()).toBe(false);
    ctx.isPlayerMoving = () => false;
    a.blindTimer = 1;
    expect(cross()).toBe(false);
    a.blindTimer = 0; a.position = at(828);
    expect(cross()).toBe(false);
  });
});

describe('听声混烟：声区而非实时目标', () => {
  function planting(weapon: string, roll = 0.99) {
    const a = player('a', 'A', 805, weapon), b = player('b', 'B', 864);
    b.hasSpike = true;
    b.aiState = 'PLANTING';
    const fx = scene(a, b);
    fx.ctx.rng = () => roll;
    return { ...fx, a, b };
  }

  it.each(['phantom','ghost','ares','odin'])('%s：真实下包声触发低命中压制，只有消音混烟隐藏弹道', (id) => {
    const { step, shots, shared, a, b } = planting(id);
    step(25);
    expect(shots).toHaveLength(1);
    expect(shots[0]).toMatchObject({ shooterId: 'a', suppression: 'plant', to: at(855), hit: false });
    expect(shots[0]!.to).not.toEqual(b.position);
    expect(!!shots[0]!.hideTracer).toBe(id === 'phantom' || id === 'ghost');
    expect(shared.size).toBe(0);
    const mods = computeShotModifiers({
      shooter: a, target: b, distanceUnits: 59, los: 'smoke', throughSmokeMode: 'sound',
      shooterMoving: false, targetMoving: true, isClutchPlayer: true, isRefragOpportunity: true,
    });
    expect(mods.hitChance).toBe(cfg.soundHitChance);
    expect(mods.hitChance).toBeLessThan(0.06);
    expect(mods.holdingAngleBonus).toBe(false);
  });

  it('无声、仅持包、非指定装备、超声距、烟内听者、烟散、重开局均不触发', () => {
    for (const mode of ['silent','other','range','inside','expiry','reset'] as const) {
      const { a, b, step, shots, ctx, resolver } = planting(mode === 'other' ? 'vandal' : 'odin');
      if (mode === 'silent') b.aiState = 'DEFAULT';
      if (mode === 'inside') a.position = at(830);
      if (mode === 'range') {
        a.position = at(530);
        ctx.map = { ...map, collisionPolygons: [], walkableGrid: undefined };
      }
      if (mode === 'expiry' || mode === 'reset') {
        step();
        b.aiState = 'DEFAULT';
        if (mode === 'reset') resolver.resetRound();
        else ctx.activeUtilities[0]!.remainingSec = 0;
      }
      step(25);
      expect(shots.filter(s => s.suppression), mode).toEqual([]);
    }
  });

  it('听到真实烟内交火，使用旧声区；原目标移开时仍会打空、不隐式跟踪', () => {
    const a = player('a', 'A', 805, 'phantom'), b = player('b', 'B', 864), c = player('c', 'A', 844);
    const { step, shots, ctx, shared } = scene(a,b,c);
    step(14);
    expect(shots.some(s => s.shooterId === 'b')).toBe(true);
    b.position = at(881); c.position = at(830);
    ctx.rng = () => 0;
    step(18);
    expect(shots.find(s => s.shooterId === 'a')).toMatchObject({
      suppression: 'shot', hideTracer: true, hit: false, damage: 0, to: at(855),
    });
    expect(shared.size).toBe(0);
    step(50);
    expect(shots.filter(s => s.shooterId === 'a')).toHaveLength(1);
    expect(b.hp).toBe(100);
  });

  it('命中走原伤害与 $200 击杀结算；无烟的常规可见交火不消隐', () => {
    const { step, a, b, shots } = planting('phantom', 0);
    step(23);
    expect(shots[0]).toMatchObject({ hideTracer: true, hit: true });
    expect(b.alive).toBe(false);
    expect(a.credits).toBe(1200);
    const open = scene(player('a', 'A', 805, 'phantom'), player('b','B',864));
    open.ctx.activeUtilities = [];
    open.step(25);
    expect(open.shots[0]?.hideTracer).toBeUndefined();
  });

  it.each(['phantom','odin'])('%s：实况与回放共用的曳光源不漏消音枪线，保留声音', weapon => {
    const sim = new MatchSimulator({
      teamA: TEAMS_BY_ID.edg!, teamB: TEAMS_BY_ID.xlg!, matchId: 'smoke-tracer',
      bestOf: 3, mapOrder: ['abyss','lotus','bind'], rng: () => 0.99,
    });
    sim.skipBuyPhase();
    const state = sim as unknown as {
      currentMap: typeof map; players: LivePlayerState[]; roundElapsedSec: number;
      utilitySystem: UtilitySystem; tacticalAI: TacticalAI;
    };
    state.currentMap = map;
    state.roundElapsedSec = 10;
    const a = state.players.find(p => p.teamSide === 'A')!, b = state.players.find(p => p.teamSide === 'B')!;
    for (const p of state.players) if (p !== a && p !== b) {p.alive = false; p.hp = 0;}
    Object.assign(a, player(a.playerId, 'A', 805, weapon));
    Object.assign(b, player(b.playerId, 'B', 864), { aiState: 'PLANTING', hasSpike: true });
    state.utilitySystem.activeUtilities.push(smoke());
    // Only freeze movement for this isolated two-player test. Fire, settling and presentation are real ticks.
    state.tacticalAI.step = () => ({ commentaryMessages: [] });
    state.tacticalAI.isPlayerBusyWithSpike = id => id === b.playerId;
    for (let i=0; i<22; i++) sim.stepFixedTick();
    expect(sim.consumeAudioCues().some(c => c.type === 'SHOT' && c.weaponId === weapon)).toBe(true);
    expect(sim.getSnapshot().tracers).toHaveLength(weapon === 'phantom' ? 0 : 1);
  });
});

describe('默认静态架点避烟，不挤占回防通路', () => {
  it('日落 B 三处原始架点都可能落烟；调整后可通行、能看到包点且不占入口或回防路径', () => {
    const sunset = MAPS_BY_ID.sunset;
    const p = player('a', 'A', 805);
    const active = sunset.smokeSpots.filter(s => s.targetSite === 'B').map(s =>
      ({ ...smoke(), id: s.id, position: s.position, radius: s.radius }));
    const holds = sunset.postPlantSpots.filter(s => s.site === 'B');
    expect(holds).toHaveLength(3);
    expect(holds.every(h => isPointInSmoke(h.position, active))).toBe(true);
    const { position, watchPoint } = holds.find(h => h.role === 'anchor')!;
    const dry = smokeEdgeHold(sunset, p, position, watchPoint, active);
    expect(isPointInSmoke(dry, active)).toBe(false);
    expect(isSegmentWalkable(sunset, position, dry, 2)).toBe(true);
    expect(checkLineOfSight(sunset, dry, watchPoint, active)).toBe('clear');
    for (const r of sunset.retakeNodes.filter(r => r.targetSite === 'B')) {
      expect(pointToSegmentDistance(dry, r.stagingPosition, r.entryPosition)).toBeGreaterThanOrEqual(12);
      expect(pointToSegmentDistance(dry, r.entryPosition, watchPoint)).toBeGreaterThanOrEqual(12);
    }
    expect(smokeEdgeHold(sunset, p, position, watchPoint, [])).toBe(position);
    for (const cmd of ['HOLD_ANGLE','AGGRESSIVE_PEEK','FALL_BACK'] as const) {
      p.microCommand = cmd;
      expect(smokeEdgeHold(sunset, p, position, watchPoint, active)).toBe(position);
    }
  });

  it('相邻烟幕重叠时找整个烟团的外缘，不要从一枚烟进另一枚烟', () => {
    const sunset = MAPS_BY_ID.sunset;
    const p = player('a', 'A', 805);
    const active = sunset.smokeSpots.filter(s => s.targetSite === 'B').map(s =>
      ({ ...smoke(), id: s.id, position: s.position, radius: s.radius }));
    const { position, watchPoint } = sunset.postPlantSpots.find(s => s.site === 'B' && s.role === 'crossfire')!;
    const dry = smokeEdgeHold(sunset, p, position, watchPoint, active);
    expect(isPointInSmoke(dry, active)).toBe(false);
    expect(isSegmentWalkable(sunset, position, dry, 2)).toBe(true);
    expect(checkLineOfSight(sunset, dry, watchPoint, active)).toBe('clear');
    expect(smokeEdgeHold(sunset, p, position, watchPoint, active.reverse())).toEqual(dry);
  });

  it('薄边相交不足整条路径的净空，不应沿连锁烟把架点移进另一处阵位', () => {
    const abyss = MAPS_BY_ID.abyss;
    const p = player('a', 'A', 805);
    const active = abyss.smokeSpots.filter(s => s.targetSite === 'B').map(s =>
      ({ ...smoke(), id: s.id, position: s.position, radius: s.radius }));
    const { position, watchPoint } = abyss.postPlantSpots.find(s => s.id === 'abyss-pp-b-choke')!;
    expect(smokeEdgeHold(abyss, p, position, watchPoint, active)).toBe(position);
  });

  it('不同地图复用同一规则，烟边均有危险时不强改原本路径', () => {
    const p = player('a', 'A', 805);
    const origin = at(855);
    const watch = at(805);
    const clear = { ...map, walkableGrid: undefined, collisionPolygons: [], retakeNodes: [] };
    expect(smokeEdgeHold(clear, p, origin, watch, [smoke()])).not.toEqual(origin);
    expect(smokeEdgeHold(clear, p, origin, watch, [smoke(), {
      ...smoke(), utilityType: 'molly', radius: 80,
    }])).toBe(origin);
  });
});
