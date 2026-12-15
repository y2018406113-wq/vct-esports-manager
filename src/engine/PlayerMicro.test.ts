import { afterEach, describe, expect, it } from 'vitest';
import { MAPS_BY_ID, TEAMS_BY_ID } from '../data';
import { playerStyle, validStyle } from '../data/playerStyle';
import { CONTRACTED_PLAYERS_2026, FREE_AGENTS_2026 } from '../data/teams2026';
import { customDraftOf, templates, type CustomDraft } from '../store/customPlayer';
import { useCareerStore } from '../store/useCareerStore';
import type { DroppedWeapon, LivePlayerState, MicroStyle, Player, TacticalMapData, TeamSide } from '../types';
import { CombatResolver } from './CombatResolver';
import { distance } from './Navigation';
import { PlayerMicro } from './PlayerMicro';
import { FIXED_DT } from './SimulationLoop';
import { TacticalAI } from './TacticalAI';
import { UtilitySystem } from './UtilitySystem';

const low = { aggression: 0, lurk: 0, clutchIQ: 0, discipline: 0 };
const high = { aggression: 100, lurk: 100, clutchIQ: 100, discipline: 100 };
const get = useCareerStore.getState;

describe('赛季画像与自创选手', () => {
  afterEach(() => get().resetStore());

  it('240 首发、1 替补、4 自由人按档案校准；转会改前缀不丢画像，同名自创不继承', () => {
    const all = [...CONTRACTED_PLAYERS_2026, ...FREE_AGENTS_2026];
    const profiles = all.map(playerStyle);
    expect(all).toHaveLength(245);
    expect(profiles.every(validStyle)).toBe(true);
    expect(new Set(profiles.map(p => JSON.stringify(p))).size).toBeGreaterThan(220);
    const star = (handle: string) => all.find(p => p.handle === handle)!;
    const kk = star('ZmjjKK');
    expect(playerStyle(kk).aggression).toBeGreaterThan(playerStyle(star('aspas')).aggression + 12);
    expect(playerStyle(star('nAts')).lurk).toBeGreaterThan(playerStyle(star('Less')).lurk);
    expect(playerStyle(star('Less')).clutchIQ).toBeGreaterThan(80);
    expect(playerStyle(star('Boaster')).discipline).toBeGreaterThan(85);
    expect(playerStyle({ ...kk, id: 'new:p:' + kk.id })).toEqual(playerStyle(kk));
    expect(playerStyle({ ...kk, id: 'hist-2024:edg:p:vlr-3520' })).toEqual(playerStyle(kk));
    expect(playerStyle({ ...kk, id: 'created-copy', customProfile: { birthYear: 2007 } })).not.toEqual(playerStyle(kk));
    expect(playerStyle({ ...kk, id: 'unrated', role: 'Initiator' }).aggression).toBeLessThan(playerStyle(kk).aggression);
  });

  it('首发编辑、校验、存读档和恢复自动不改总评', async () => {
    get().startNewCareer('xlg', 'micro-test');
    const draft: CustomDraft = { ...templates.rookie, handle: 'CustomTop', age: 19, nationality: '中国',
      originRegion: 'CN', role: 'Sentinel', agentPool: ['cypher'], traits: ['lurker'], microStyle: high };
    const own = () => get().teams.xlg!.roster[0]!;
    const added = get().registerCustomPlayer({ draft }, { kind: 'starter', outgoingId: own().id });
    if (!added.ok) throw Error(added.reason);
    const { rating, id } = added.player;
    expect(playerStyle(own())).toEqual(high);
    for (const aggression of [-1, 0.5, 101, Infinity]) {
      expect((await get().editCustomPlayer(id, { ...draft, microStyle: { ...low, aggression } })).ok).toBe(false);
    }
    expect((await get().editCustomPlayer(id, { ...draft, microStyle: low })).ok).toBe(true);
    expect(await get().loadCareerFromSlot('micro-test')).toBe(true);
    expect(customDraftOf(own(), get().seasonYear).microStyle).toEqual(low);
    expect(own().rating).toBe(rating);
    expect((await get().editCustomPlayer(id, { ...draft, microStyle: null })).ok).toBe(true);
    expect(own().customProfile?.microStyle).toBeUndefined();
    expect(playerStyle(own())).toEqual(playerStyle(draft));
    expect(own().rating).toBe(rating);
  });
});

const at = { x: 500, y: 500 };
const open: TacticalMapData = { ...MAPS_BY_ID.abyss, collisionPolygons: [], walkableGrid: undefined };
const real = MAPS_BY_ID.ascent;
const spike = real.siteZones[0]!.plantPoint;
const actor = (id: string, side: TeamSide, x: number): LivePlayerState => ({
  playerId: id, handle: id, agentId: 'cypher', teamSide: side, hp: 100, armor: 0, credits: 0, alive: true,
  kills: 0, deaths: 0, assists: 0, hasSpike: false, weaponId: 'classic', microCommand: 'AUTO',
  position: { x, y: 500 }, facingRad: 0, ultPoints: 0, maxUltPoints: 8, utilityCharges: {},
});

function fixture(style: MicroStyle, planted = false) {
  const p = actor('probe', 'B', 500), ally = actor('ally', 'B', 700), enemy = actor('enemy', 'A', 40);
  const profile: Player = { ...TEAMS_BY_ID.xlg!.roster[0]!, id: 'probe', traits: [],
    customProfile: { birthYear: 2007, microStyle: style } };
  const ai = new TacticalAI(), util = new UtilitySystem(), rosterById = { probe: profile };
  const map = planted ? real : open;
  const players = planted ? [enemy, p] : [enemy, actor('other', 'A', 50), p, ally];
  if (planted) {
    p.position = { ...spike };
    p.weaponId = 'vandal';
    enemy.position = { x: 469, y: 185 };
  }
  const droppedWeapons: DroppedWeapon[] = [];
  const plan = ai.initRound({ map, players, rosterById, roundNumber: 8, attackingSide: 'A',
    overrideTargets: { targetSite: 'A', secondarySite: 'B', defaultDurationSec: 14 } });
  const step = (now = 3, controlled = false, clock = 22) => ai.step({
    dt: FIXED_DT, map, players, roundTimeSec: now, phaseTimeRemainingSec: 70, utilities: util,
    attackingSide: 'A', spikePlanted: planted, spikePosition: planted ? spike : null,
    spikeSite: planted ? 'A' : null, spikeTimerSec: clock, tacticalMarkers: [], droppedWeapons,
    buyTier: { B: 'Eco' }, coachOverrides: { B: controlled },
  });
  return { ai, p, enemy, ally, util, plan, step, droppedWeapons, micro: new PlayerMicro(rosterById) };
}

describe('微操进入实况路径，不改战斗结算', () => {
  it('自动前压实际走得更远；教练接管时不改路也不冒领解说', () => {
    const a = fixture(high), b = fixture(low), c = fixture(high);
    expect(a.step().commentaryMessages.some(m => m.text.includes('probe · 主动前压'))).toBe(true);
    b.step();
    expect(c.step(3, true).commentaryMessages.some(m => m.text.includes('【招牌】'))).toBe(false);
    expect(distance(at, a.p.position)).toBeGreaterThan(distance(at, b.p.position));
    expect(c.p.position).toEqual(b.p.position);
    expect(a.step(3.02).commentaryMessages.some(m => m.text.includes('主动前压'))).toBe(false);
  });
  it('队友先倒只按死亡地点选择短接应或后撤；保留手动架点', () => {
    function run(style: MicroStyle, manual = false) {
      const d = fixture(style);
      if (manual) d.p.microCommand = 'HOLD_ANGLE';
      d.ai.recordFirstBlood(d.enemy, { ...actor('first', 'B', 550), alive: false }, 3);
      d.step(3.1);
      return d.p;
    }
    expect(run(high).position.x).toBeGreaterThan(500);
    expect(run(low).position.x).toBeLessThan(500);
    expect(run(high, true).position).toEqual(at);
  });
  it('烟、闪、人数差分别改变实走速度；不会被重叠烟无限卡住', () => {
    const d = fixture({ ...low, discipline: 99 });
    const ctx = { actor: d.p, allies: [d.p, d.ally], opponents: 2, now: 5, map: open,
      util: d.util, next: { x: 590, y: 500 }, flank: false, opening: false };
    for (const id of ['s1', 's2']) d.util.activeUtilities.push({ id, ownerPlayerId: 'enemy', agentId: 'omen',
      utilityType: 'smoke', position: { x: 550, y: 500 }, radius: 40, totalSec: 10, remainingSec: 10 });
    // An unsupported wait or an active team rotation would only split the pack.
    expect(d.micro.pace(ctx)).toBeUndefined();
    d.ally.position.x = at.x - 65;
    expect(d.micro.pace({ ...ctx, coordinating: true })).toBeUndefined();
    expect(d.micro.pace(ctx)?.factor).toBe(0);
    expect(d.micro.pace({ ...ctx, now: 6 })?.factor).toBe(0);
    expect(d.micro.pace({ ...ctx, now: 7 })).toBeUndefined();
    expect(d.micro.pace({ ...ctx, now: 8, coordinating: true, opponents: 1 })).toBeUndefined();
    d.ally.position.x = 700;
    expect(d.micro.pace({ ...ctx, now: 8, opponents: 1 })).toBeUndefined();
    d.ally.position.x = at.x - 86;
    expect(d.micro.pace({ ...ctx, now: 8, opponents: 1 })?.factor).toBeLessThan(1);
    expect(d.micro.pace({ ...ctx, now: 9, opponents: 1 })).toBeUndefined();
    d.p.blindTimer = 1;
    expect(d.micro.pace({ ...ctx, now: 9 })?.scene).toBe('flash');
    d.step(9);
    expect(d.p.position).toEqual(at);
    const free = fixture(low);
    free.p.blindTimer = 1;
    free.step(9);
    expect(distance(at, free.p.position)).toBeGreaterThan(0);
  });
  it('同一档案的绕后轴独立改变控边和截回防节奏，协同探点取决于补位距离', () => {
    const d = fixture({ ...high, aggression: 70 });
    const ctx = { actor: d.p, allies: [d.p, d.ally], opponents: 2, now: 3, map: open,
      util: d.util, next: { x: 590, y: 500 }, flank: false, opening: true };
    expect(d.micro.pace({ ...ctx, flank: true })?.factor).toBeLessThan(1);
    expect(d.micro.pace({ ...ctx, intercept: true })?.factor).toBeGreaterThan(1);
    expect(d.micro.pace(ctx)?.factor).toBeLessThan(1);
    d.ally.position.x = 530;
    expect(d.micro.pace(ctx)?.factor).toBeGreaterThan(1);
    const basic = fixture({ ...high, lurk: 0 });
    expect(basic.micro.pace({ ...ctx, flank: true })?.scene).not.toBe('flank');
  });
  it('高纪律留更宽的区域伤害安全边距，非额外减伤', () => {
    const leave = (style: MicroStyle) => {
      const d = fixture(style);
      d.util.activeUtilities.push({ id: 'zone', agentId: 'brimstone', ownerPlayerId: 'enemy', ownerSide: 'A',
        utilityType: 'molly', radius: 36, remainingSec: 4, totalSec: 4, position: { ...at } });
      for (let i = 0; i < 50; i++) d.step(3 + i * FIXED_DT);
      return distance(d.p.position, at);
    };
    expect(leave(high)).toBeGreaterThan(leave(low) + 2);
  });
  it('同一真实掩体下 1v1 可假拆或直接拆，时间可达不保枪，已无解才撤', () => {
    const fake = fixture(high, true), stick = fixture(low, true);
    expect(fake.step().fakeDefuseTriggered?.defuserId).toBe('probe');
    expect(stick.step().fakeDefuseTriggered).toBeUndefined();
    expect(stick.plan.fakeDefuseState.phase).toBe('STICKING_DEFUSE');
    const urgent = fixture(high, true);
    urgent.step(3, false, 7.1);
    expect(urgent.p.aiState).toBe('DEFUSING');
    const late = fixture(high, true);
    late.step(3, false, 6.9);
    expect(late.p.aiState).toBe('SAVE');
  });
  it('守包选手听到真实拆包声即应对，不被既有切角拖住', () => {
    const localSpike = { x: 550, y: 448 };
    const arena = { ...open, collisionPolygons: [{
      id: 'box', kind: 'box' as const, label: '箱', blocksSight: true, blocksVision: true, blocksBullets: true,
      points: [{ x: 535, y: 459 }, { x: 555, y: 459 }, { x: 555, y: 476 }, { x: 535, y: 476 }],
    }] };
    const ai = new TacticalAI(), utilities = new UtilitySystem();
    const solo = actor('solo', 'A', 500);
    const other = [actor('left', 'B', 400), actor('right', 'B', 600)];
    other.forEach(p => { p.microCommand = 'HOLD_ANGLE'; });
    const def = { ...actor('defuser', 'B', 550), position: localSpike };
    const players = [solo, ...other, def];
    const rosterById = { solo: { ...TEAMS_BY_ID.xlg!.roster[0]!, id: 'solo',
      customProfile: { birthYear: 2007, microStyle: high } } };
    const plan = ai.initRound({ map: arena, players, rosterById, attackingSide: 'A', roundNumber: 8 });
    players.forEach(p => { p.hasSpike = false; });
    const step = (now: number) => ai.step({ dt: FIXED_DT, map: arena, players, attackingSide: 'A',
      roundTimeSec: now, phaseTimeRemainingSec: 55, spikePlanted: true, spikeTimerSec: 24,
      spikeSite: 'A', spikePosition: localSpike, utilities, tacticalMarkers: [],
    });
    expect(step(40).defuseStarted).toBe(true);
    expect(solo.intentLabel).toContain('切角');
    expect(plan.defuseTapAlert.listeners).toEqual(['solo']);
    step(plan.defuseTapAlert.reactAtSec + 0.01);
    expect(solo.intentLabel).toContain('听到拆包');
  });
  it('经济局走到真实拾取范围才换枪，不能隔烟或从远处瞬移拿枪', () => {
    const drop: DroppedWeapon = { id: 'eco', weaponId: 'vandal', ownerSide: 'A', droppedAtRound: 8,
      position: { x: 550, y: 500 } };
    const d = fixture(high), resolver = new CombatResolver();
    d.droppedWeapons.push(drop);
    const pickup = () => resolver.processWeaponPickups([d.p], d.droppedWeapons, () => false,
      { map: open, cleanup: false, utilities: [] });
    expect(pickup()).toEqual([]);
    for (let i = 0; i < 28 && d.droppedWeapons.length; i++) {
      d.step(4 + i * FIXED_DT);
      pickup();
    }
    expect(d.p.weaponId).toBe('vandal');
    expect(d.droppedWeapons).toEqual([]);
    const denied = fixture(high);
    const ctx = { actor: denied.p, allies: [denied.p, denied.ally], map: open, util: denied.util, drops: [drop], now: 4 };
    expect(denied.micro.detour({ ...ctx, tier: 'Full' })).toBeUndefined();
    let sweeps = 0;
    const inDuel = () => { sweeps++; return true; };
    expect(denied.micro.detour({ ...ctx, tier: 'Eco', drops: [{ ...drop, ownerSide: 'B' }], inDuel })).toBeUndefined();
    expect(sweeps).toBe(0);
    // The next legal pickup still gets its normal duel check, after the same 0.2s rescan cooldown.
    expect(denied.micro.detour({ ...ctx, now: 4.1, tier: 'Eco', inDuel })).toBeUndefined();
    expect(sweeps).toBe(0);
    expect(denied.micro.detour({ ...ctx, now: 4.3, tier: 'Eco', inDuel })).toBeUndefined();
    expect(sweeps).toBe(1);
    denied.util.activeUtilities.push({ id: 's', agentId: 'omen', ownerPlayerId: 'enemy',
      utilityType: 'smoke', radius: 12, remainingSec: 4, totalSec: 4, position: { x: 530, y: 500 } });
    expect(denied.micro.detour({ ...ctx, tier: 'Eco', now: 5 })).toBeUndefined();
    denied.util.activeUtilities.length = 0;
    expect(denied.micro.detour({ ...ctx, tier: 'Eco', now: 6 })?.goal).toEqual(drop.position);
  });
});
