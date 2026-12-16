import { describe, expect, it, vi } from 'vitest';
import { MAPS_BY_ID, TEAMS_BY_ID, WEAPONS, WEAPONS_BY_ID } from '../data';
import type { CoachBuyOrder, LivePlayerState, Player, PlayerTraitId } from '../types';
import { loadoutFrom } from './CoachControl';
import { CombatResolver, MAP_UNITS_TO_METERS, computeShotModifiers, getDamageForDistance } from './CombatResolver';
import { KILL_CREDIT_REWARD, SIDEARM_WEAPON_IDS, executeTeamBuyPhase, openingInventory } from './EconomyManager';
import { MatchSimulator } from './SimulationLoop';

const newIds = ['bucky', 'ares', 'outlaw', 'warden', 'bandit', 'shorty', 'frenzy'] as const;
const start = (roundNumber = 1) => new MatchSimulator({
  matchId: 'test-weapons-2026', teamA: TEAMS_BY_ID.xlg!, teamB: TEAMS_BY_ID.edg!,
  bestOf: 3, mapOrder: ['ascent', 'haven', 'bind'], rng: () => 0.5,
  initialScore: { roundNumber, teamARounds: Math.floor((roundNumber - 1) / 2), teamBRounds: Math.floor(roundNumber / 2) },
});

describe('2026 经理模式购买目录 / 真实战斗', () => {
  it('恰有 20 枪（不含刀/技能），旧 ID 不变，完整 6 副/14 主及用户指定参数', () => {
    expect(WEAPONS).toHaveLength(20);
    expect(new Set(WEAPONS.map(w => w.id)).size).toBe(20);
    expect(WEAPONS.filter(w => !newIds.some(id => id === w.id)).map(w => w.id)).toEqual([
      'classic', 'ghost', 'sheriff', 'stinger', 'spectre', 'judge', 'bulldog', 'guardian',
      'phantom', 'vandal', 'marshal', 'operator', 'odin',
    ]);
    expect([...SIDEARM_WEAPON_IDS]).toEqual(['classic', 'shorty', 'frenzy', 'ghost', 'bandit', 'sheriff']);
    expect(WEAPONS.filter(w => w.category !== 'Sidearm')).toHaveLength(14);
    expect(WEAPONS_BY_ID.bucky).toMatchObject({ nameZh: '雄鹿', category: 'Shotgun', cost: 850 });
    expect(WEAPONS_BY_ID.ares).toMatchObject({ nameZh: '战神', category: 'Heavy', cost: 1600 });
    expect(WEAPONS_BY_ID.outlaw).toMatchObject({ nameZh: '莽侠', category: 'Sniper', cost: 2400, magazineSize: 2 });
    expect(WEAPONS_BY_ID.warden).toMatchObject({ nameZh: '悍狼', category: 'Rifle',
      cost: 2900, magazineSize: 18, adsZoom: 2, fireRate: 7, wallPenetration: 'High' });
    expect(WEAPONS_BY_ID.bandit).toMatchObject({ nameZh: '追猎', category: 'Sidearm', cost: 600, magazineSize: 8 });
    for (const w of WEAPONS) expect(w.killReward).toBe(KILL_CREDIT_REWARD);
    expect(KILL_CREDIT_REWARD).toBe(200);
    for (const far of [0, 12, 35, 75]) {
      expect(getDamageForDistance('warden', far / MAP_UNITS_TO_METERS, 'body')).toBe(50);
      expect(getDamageForDistance('warden', far / MAP_UNITS_TO_METERS, 'head')).toBe(200);
      expect(getDamageForDistance('outlaw', far / MAP_UNITS_TO_METERS, 'body')).toBe(140);
      expect(getDamageForDistance('outlaw', far / MAP_UNITS_TO_METERS, 'head')).toBe(238);
    }
  });

  it.each([...newIds.map(id => [id, 25] as const),
    ['shorty', 1] as const, ['frenzy', 13] as const, ['bandit', 13] as const,
  ])('%s 通过教练报价真实购买（R%d），重复确认不叠扣，续赛和保枪保留稳定 ID', (id, roundNumber) => {
    const sim = start(roundNumber);
    const board = sim.getCoachBoard()!;
    const p = board.players[0]!;
    const primary = !SIDEARM_WEAPON_IDS.has(id);
    const plan = { ...board, orders: [{ playerId: p.playerId, agentId: p.agentId, buy: {
      ...loadoutFrom(), primaryWeaponId: primary ? id : null, sidearmId: primary ? 'classic' : id,
    } }] };
    expect(sim.setCoachPlan(plan)).toBe(true);
    expect(sim.setCoachPlan(plan)).toBe(true);
    const restored = MatchSimulator.restore(JSON.parse(JSON.stringify(sim.exportSessionState(false))));
    restored.skipBuyPhase();
    const actor = restored.getSnapshot().playersById[p.playerId]!;
    expect(actor).toMatchObject({
      weaponId: id, sidearmId: primary ? 'classic' : id,
      credits: (roundNumber >= 25 ? 5000 : 800) - WEAPONS_BY_ID[id]!.cost,
    });
    expect(openingInventory(actor, 5)).toMatchObject({ weaponId: id, sidearmId: actor.sidearmId });
  });

  it.each([
    ['shorty', 'cypher', 1850, 83, 90, 'HALF_BUY', []],
    ['frenzy', 'jett', 1970, 77, 80, 'HALF_BUY', []],
    ['bandit', 'jett', 2120, 90, 80, 'HALF_BUY', []],
    ['bucky', 'cypher', 900, 83, 80, 'FORCE_BUY', []],
    ['ares', 'omen', 2000, 83, 90, 'FORCE_BUY', []],
    ['outlaw', 'jett', 2850, 92, 80, 'FORCE_BUY', ['operator_ace']],
    ['warden', 'sova', 4200, 86, 80, 'FULL_BUY', []],
  ] as const)('AI 在合法经济条件实际购入 %s', (id, agentId, credits, aim, utility, order, traits) => {
    const actor = start().getSnapshot().players[0]!;
    Object.assign(actor, { credits, agentId, alive: false, weaponId: 'classic', armor: 0, ultPoints: 0 });
    const profile: Player = { ...TEAMS_BY_ID.xlg!.roster[0]!, aim, utility, traits: [...traits] as PlayerTraitId[] };
    const { players } = executeTeamBuyPhase({
      side: 'A', players: [actor], rosterById: { [actor.playerId]: profile }, roundNumber: 5,
      ownScore: 2, oppScore: 2, wonPreviousRound: false, lossStreak: 1, rng: () => id === 'warden' ? .002 : .5,
      attacking:false, mapId:'abyss', overrideOrder: order as CoachBuyOrder,
    });
    expect(players[0]).toMatchObject({ weaponId: id, buyDetail: { weaponSpent: WEAPONS_BY_ID[id]!.cost } });
    expect(players[0]!.credits).toBeGreaterThanOrEqual(0);
    if (order === 'HALF_BUY') expect(players[0]!.credits).toBeGreaterThanOrEqual(1500);
  });

  it('狙击倾向使用本回合购枪种子，不消耗全局随机数', () => {
    const actor = { ...start().getSnapshot().players[0]!, agentId: 'cypher', alive: false,
      credits: 6000, weaponId: 'classic', armor: 0, ultPoints: 0 };
    const profile: Player = { ...TEAMS_BY_ID.xlg!.roster[0]!, aim: 87, traits: ['operator_ace'] };
    const nativeRandom = vi.spyOn(Math, 'random').mockReturnValue(.99);
    try {
      const buy = (roll: number) => executeTeamBuyPhase({
        side: 'A', players: [actor], rosterById: { [actor.playerId]: profile }, roundNumber: 5,
        ownScore: 2, oppScore: 2, wonPreviousRound: false, lossStreak: 1, rng: () => roll, overrideOrder: 'FULL_BUY',
      }).players[0]!.weaponId;
      expect(buy(0)).toBe('operator');
      expect(buy(.99)).toBe('vandal');
      expect(nativeRandom).not.toHaveBeenCalled();
    } finally {
      nativeRandom.mockRestore();
    }
  });

  it('悍狼只在稳定首发获得命中优势，非首发或移动不加成', () => {
    const [p, target] = start().getSnapshot().players;
    const shot = (weaponId: string, settledFirstShot: boolean, shooterMoving: boolean) => computeShotModifiers({
      shooter: { ...p!, weaponId }, target: target!, settledFirstShot, shooterMoving,
      targetMoving: false, distanceUnits: 300, los: 'clear', isRefragOpportunity: false, isClutchPlayer: false,
    }).hitChance;
    expect(shot('warden', true, false)).toBeGreaterThan(shot('vandal', true, false));
    expect(shot('warden', true, false)).toBeGreaterThan(shot('phantom', true, false));
    expect(shot('warden', false, false)).toBe(shot('vandal', false, false));
    expect(shot('warden', true, true)).toBe(shot('warden', false, true));
  });

  it('追猎实际结算轻甲：约 30m 内头部击杀，超过界线不一枪击杀', () => {
    const killAt = (meters: number) => {
      const p = start().getSnapshot().players;
      const shooter = p[0]!, victim = p[5]!;
      Object.assign(shooter, { weaponId: 'bandit', position: { x: 100, y: 300 }, facingRad: 0 });
      Object.assign(victim, { hp: 100, armor: 25, position: { x: 100 + meters / MAP_UNITS_TO_METERS, y: 300 } });
      const step = new CombatResolver().step(.5, shotContext(shooter, victim, staticRoom, 1, () => .001));
      return { victim, step };
    };
    expect(killAt(29.99).step.kills).toHaveLength(1);
    const far = killAt(30.01);
    expect(far.step.kills).toHaveLength(0);
    expect(far.victim.hp).toBe(13);
  });

  it('莽侠实际只能连发两次，装填完成前不产生第三发', () => {
    const p = start().getSnapshot().players;
    const shooter = p[0]!, victim = p[5]!;
    Object.assign(shooter, { weaponId: 'outlaw', position: { x: 100, y: 300 }, facingRad: 0 });
    victim.position = { x: 350, y: 300 };
    const combat = new CombatResolver();
    const shots: number[] = [];
    for (let i = 0; i < 100; i++) {
      const now = i * .05;
      if (combat.step(.05, shotContext(shooter, victim, staticRoom, now, () => .99)).shots.length) shots.push(now);
    }
    expect(shots).toHaveLength(4);
    expect(shots[1]! - shots[0]!).toBeCloseTo(.4);
    expect(shots[2]! - shots[1]!).toBeGreaterThanOrEqual(3.8 - 1e-8);
  });
});

const staticRoom = { ...MAPS_BY_ID.ascent, collisionPolygons: [], walkableGrid: undefined };
function shotContext(shooter: LivePlayerState, victim: LivePlayerState, map: typeof staticRoom, time: number, rng: () => number) {
  return {
    map, players: [shooter, victim], rosterById: {}, activeUtilities: [], droppedWeapons: [],
    roundNumber: 1, roundTimeSec: time, firstBloodTaken: false, rng,
    isPlayerMoving: () => false, isPlayerPlantingOrDefusing: (id: string) => id !== shooter.playerId,
  };
}
