import { describe, expect, it } from 'vitest';
import { MAPS_BY_ID, TEAMS_BY_ID, WEAPONS, WEAPONS_BY_ID } from '../data';
import { highBox, lowBox } from '../data/maps/helpers';
import type { ActiveUtilityInstance, LivePlayerState, TacticalMapData, TeamSide } from '../types';
import { CombatResolver, computeShotModifiers, getDamageForDistance, MAP_UNITS_TO_METERS, type CombatStepContext } from './CombatResolver';
import { FIXED_DT, MatchSimulator } from './SimulationLoop';
import { TacticalAI } from './TacticalAI';
import { UtilitySystem } from './UtilitySystem';
import { weaponHold } from './WeaponIdentity';

const room: TacticalMapData = { ...MAPS_BY_ID.ascent, collisionPolygons: [], walkableGrid: undefined };
const at = (x: number) => ({ x, y: 300 });
const units = (m: number) => m / MAP_UNITS_TO_METERS;
function actor(id: TeamSide, weaponId: string, x: number): LivePlayerState {
  return {
    playerId: id, handle: id, agentId: 'omen', teamSide: id, position: at(x), weaponId,
    hp: 100, armor: 50, credits: 300, alive: true, hasSpike: false, kills: 0,
    deaths: 0, assists: 0, ultPoints: 0, maxUltPoints: 8, facingRad: id === 'A' ? 0 : Math.PI,
    microCommand: 'AUTO', utilityCharges: {},
  };
}

function duel(id: string, meters: number, rolls: number[] = [0, .99, 0]) {
  const shooter = actor('A', id, 50);
  const target = actor('B', 'classic', 50 + units(meters));
  const ctx: CombatStepContext = {
    map: room, players: [shooter, target], activeUtilities: [], droppedWeapons: [], rosterById: {},
    firstBloodTaken: false, roundNumber: 3, roundTimeSec: 0, rng: () => rolls.shift() ?? .99,
    isPlayerMoving: () => false, isPlayerPlantingOrDefusing: player => player === 'B',
  };
  const resolver = new CombatResolver();
  const step = (dt = .4) => {
    ctx.roundTimeSec += dt;
    return resolver.step(dt, ctx);
  };
  return { shooter, target, ctx, step };
}

function hit(id: string, meters: number, first = true, moving = false) {
  return computeShotModifiers({
    shooter: { ...actor('A', id, 50), holdingAngle: !moving }, target: actor('B','classic', 150),
    settledFirstShot: first, shooterMoving: moving, targetMoving: false,
    distanceUnits: units(meters), los: 'clear', isRefragOpportunity: false, isClutchPlayer: false,
  }).hitChance;
}

describe('装备分化：真实命中、结算和冷却链', () => {
  it.each([2, 30, 74])('莽侠 %im 身体 140：无甲/轻甲必倒，重甲余 10，奖励只给击杀', meters => {
    for (const armor of [0, 25, 50]) {
      const { shooter, target, step } = duel('outlaw', meters);
      target.armor = armor;
      const result = step();
      expect(result.shots[0]).toMatchObject({ headshot: false, damage: 140 });
      expect(target.armor).toBe(0);
      expect(target.hp).toBe(armor === 50 ? 10 : 0);
      expect(shooter.credits).toBe(armor === 50 ? 300 : 500);
    }
  });
  it('狂徒远近均可一击爆重甲，幻影 20m 后退出一击重甲线，追猎 30m 后退出一击轻甲线', () => {
    const head = (id: string, m: number, armor = 50) => {
      const d = duel(id, m, [0, 0, 0]);
      d.target.armor = armor;
      d.step();
      return d.target.hp;
    };
    for (const m of [1, 20, 45, 75]) expect(head('vandal', m)).toBe(0);
    expect(head('phantom', 20)).toBe(0);
    expect(head('phantom', 20.01)).toBe(10);
    expect(head('phantom', 60)).toBe(10);
    expect(head('bandit', 30, 25)).toBe(0);
    expect(head('bandit', 30.1, 25)).toBeGreaterThan(0);
  });
  it('悍狼 2× 首发仅稳定时生效，长距离收益更高；60Hz 节奏慢于幻影、狂徒', () => {
    expect(WEAPONS_BY_ID.warden!.adsZoom).toBe(2);
    expect(hit('warden', 43)).toBeGreaterThan(hit('warden', 12));
    expect(hit('warden', 43)).toBeGreaterThan(hit('vandal', 43));
    expect(hit('warden', 43, false)).toBe(hit('vandal', 43, false));
    expect(hit('vandal', 43, false)).toBeLessThan(hit('vandal', 43, true));
    expect(hit('warden', 43, true, true)).toBe(hit('warden', 43, false, true));
    const cadence = (id: string) => {
      const d = duel(id, 20, []);
      const ticks = [];
      for (let t = 0; t < 60; t++) if (d.step(FIXED_DT).shots.length) ticks.push(t);
      return ticks[1]! - ticks[0]!;
    };
    expect(hit('phantom', 15, false)).toBe(hit('phantom', 15, true));
    expect(hit('phantom', 40, false)).toBeLessThan(hit('phantom', 40, true));
    expect(hit('phantom', 40, false)).toBeLessThan(hit('vandal', 40, false));
    expect(cadence('phantom')).toBeLessThan(cadence('vandal'));
    expect(cadence('vandal')).toBeLessThan(cadence('warden'));
  });
  it('冥驹长架优于贴脸，飞将移动付出的命中代价更小', () => {
    expect(hit('operator', 42)).toBeGreaterThan(hit('operator', 5));
    expect(hit('operator', 42)).toBeGreaterThan(hit('marshal', 42));
    expect(hit('marshal', 25, false, true)).toBeGreaterThan(hit('operator', 25, false, true));
  });
  it.each(['bucky', 'judge', 'shorty'])('%s 近距聚合爆发，远距衰减；同烟近身可交火但不可隔烟锁敌', id => {
    const near = duel(id, 1.5);
    const smoke: ActiveUtilityInstance = { id: 's', ownerPlayerId: 'A', agentId: 'omen', utilityType: 'smoke',
      position: at(60), radius: 55, remainingSec: 10, totalSec: 15 };
    near.ctx.activeUtilities = [smoke];
    const blocked = duel(id, 3.5);
    blocked.ctx.activeUtilities = [smoke];
    expect(blocked.step().shots).toHaveLength(0);
    expect(near.step().shots[0]!.damage).toBeGreaterThanOrEqual(70);
    expect(getDamageForDistance(id, units(5), 'body')).toBeGreaterThan(4 * getDamageForDistance(id, units(25), 'body'));
    expect(hit(id, 5)).toBeGreaterThan(2 * hit(id, 25));
  });
  it.each(['ares', 'odin'])('%s 对可见矮掩体保持压制，实体墙依然完全挡住', id => {
    const shot = (weapon: string, high: boolean) => {
      const d = duel(weapon, 15, [.44, .99, 0]);
      d.ctx.map = { ...room, collisionPolygons: [(high ? highBox : lowBox)('crate', '', '', 195, 270, 210, 340)] };
      return d.step().shots;
    };
    expect(shot(id, false)[0]!.hit).toBe(true);
    expect(shot('vandal', false)[0]!.hit).toBe(false);
    expect(shot(id, true)).toHaveLength(0);
    expect(hit(id, 15, false)).toBeGreaterThan(hit(id, 15, true));
  });
  it('20 件装备均走弹匣冷却，使用相同输入仍有各自独立的伤害/距离/节奏特征', () => {
    const identities = new Set<string>();
    for (const w of WEAPONS) {
      expect(w.reloadSec).toBeGreaterThan(0);
      const bands = [2, 12, 25, 35, 60].map(m => [getDamageForDistance(w.id, units(m), 'body'), hit(w.id, m)]);
      identities.add(JSON.stringify(bands));
      const d = duel(w.id, 12, []);
      for (let shot = 0; shot < w.magazineSize; shot++) expect(d.step(2).shots).toHaveLength(1);
      expect(d.step(1).shots).toHaveLength(0);
      expect(d.step(w.reloadSec!).shots).toHaveLength(1);
    }
    expect(identities.size).toBe(20);
  });
});

describe('装备分化：自动防守和实况入口', () => {
  it('按原观察线做有限调整，优先近烟边/长线，不能越过墙体或覆盖教练指定', () => {
    const hold = { position: at(150), watch: at(430) };
    const anchor = (id: string) => weaponHold(room, actor('A', id, 150), hold, []).x;
    expect(anchor('judge')).toBeGreaterThan(150);
    expect(anchor('bucky')).toBeGreaterThan(150);
    expect(anchor('warden')).toBeLessThan(150);
    expect(anchor('operator')).toBeLessThan(150);
    expect(anchor('vandal')).toBe(150);
    const sm: ActiveUtilityInstance = { id: 's', ownerPlayerId: 'B', agentId: 'omen', utilityType: 'smoke',
      position: at(200), radius: 24, totalSec: 14, remainingSec: 10 };
    const p = actor('A', 'judge', 150);
    expect(weaponHold(room, p, hold, [sm]).x).toBe(170);
    expect(weaponHold({ ...room, collisionPolygons: [highBox('wall','','', 154, 280, 165, 320)] },
      p, hold, []).x).toBe(150);
    p.microCommand = 'HOLD_ANGLE';
    expect(weaponHold(room, p, hold, [sm]).x).toBe(150);
  });
  it('战术 AI 真实行走，换装备调远近而非只变 UI 坐标', () => {
    const map = { ...room, siteZones: room.siteZones.map(z => ({
      ...z, defenseHoldPositions: [{ position: at(150), watch: at(430) }],
    })) };
    const play = (id: string) => {
      const ai = new TacticalAI(), utilities = new UtilitySystem();
      const defender = actor('B', id, 150), players = [actor('A', 'classic', 900), defender];
      ai.initRound({ map, players, rosterById: {}, attackingSide: 'A', roundNumber: 5, rng: () => .5 });
      for (let i = 0; i < 60; i++) ai.step({
        dt: FIXED_DT, map, players, attackingSide: 'A', utilities, phaseTimeRemainingSec: 80,
        roundTimeSec: i * FIXED_DT, spikePlanted: false, spikeSite: null, spikePosition: null,
        spikeTimerSec: 0, tacticalMarkers: [],
      });
      return defender.position.x;
    };
    expect(play('bucky')).toBeGreaterThan(150);
    expect(play('operator')).toBeLessThan(150);
    expect(play('vandal')).toBe(150);
  });
  it('明区近处能听见消音枪，但该声响不能给后续隔烟反击提供坐标', () => {
    const heard = (meters: number) => {
      const open = duel('phantom', meters, []);
      open.target.facingRad = 0; // 起初背对射手
      open.ctx.isPlayerPlantingOrDefusing = () => false;
      return open.step().shots.map(s => s.shooterId);
    };
    expect(heard(25)).toEqual(['A', 'B']);
    expect(heard(35)).toEqual(['A']);
    const blind = (id: string) => {
      const d = duel(id, 12, []);
      d.step();
      d.ctx.activeUtilities.push({ id: 's', ownerPlayerId: 'A', agentId: 'omen', utilityType: 'smoke',
        position: at(120), radius: 24, totalSec: 13, remainingSec: 11 });
      d.target.holdingAngle = true;
      d.ctx.isPlayerPlantingOrDefusing = p => p === 'A';
      return d.step().shots;
    };
    expect(blind('phantom')).toHaveLength(0);
    expect(blind('vandal')).toHaveLength(1);
  });
  it.each(['phantom', 'ghost', 'spectre', 'vandal'])('%s 明视野：消音不向 2D/全息/回放发枪线，命中反馈保留', id => {
    const sim = new MatchSimulator({ matchId: 'visible', teamA: TEAMS_BY_ID.xlg!, teamB: TEAMS_BY_ID.edg!,
      mapOrder: ['ascent','bind','lotus'], bestOf: 3, rng: () => 0 });
    sim.skipBuyPhase();
    const state = sim as unknown as {
      currentMap: TacticalMapData; players: LivePlayerState[]; roundElapsedSec: number; tacticalAI: TacticalAI;
    };
    state.currentMap = room;
    state.roundElapsedSec = 10;
    const a = state.players.find(p => p.teamSide === 'A')!, b = state.players.find(p => p.teamSide === 'B')!;
    for (const p of state.players) if (p !== a && p !== b) { p.alive = false; p.hp = 0; }
    Object.assign(a, actor('A', id, 100), { playerId: a.playerId });
    Object.assign(b, actor('B', 'classic', 165), { playerId: b.playerId });
    state.tacticalAI.step = () => ({ commentaryMessages: [] });
    state.tacticalAI.isPlayerBusyWithSpike = p => p === b.playerId;
    for (let i = 0; i < 19; i++) sim.stepFixedTick();
    expect(sim.consumeAudioCues().some(c => c.type === 'SHOT' && c.weaponId === id)).toBe(true);
    expect(sim.getSnapshot().tracers).toHaveLength(id === 'vandal' ? 1 : 0);
    expect(sim.getSnapshot().damagePopups.length).toBeGreaterThan(0);
  });
});
