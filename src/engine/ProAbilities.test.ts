import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { PovFocusCard } from '../components/broadcast/PovFocusCard';
import { TeamRosterSidebar } from '../components/broadcast/TeamRosterSidebar';
import { AGENTS, AGENTS_BY_ID, MAPS_BY_ID, TEAMS_BY_ID } from '../data';
import type { LivePlayerState, TacticalMapData } from '../types';
import { CombatResolver } from './CombatResolver';
import { executeTeamBuyPhase, KILL_CREDIT_REWARD } from './EconomyManager';
import { HighlightRecorder } from './HighlightRecorder';
import { checkLineOfSight, distance, isPointWalkable } from './Navigation';
import { armedUltimate, PRO_KITS, ultFor } from './ProAbilities';
import { FIXED_DT, MatchSimulator } from './SimulationLoop';
import { TacticalAI } from './TacticalAI';
import { UtilitySystem } from './UtilitySystem';

// 隔离小场景使用真实寻路/判定器，清空地图障碍以固定相对位置。整图平衡仍走原七图测试。
const map: TacticalMapData = {
  ...MAPS_BY_ID.abyss, walkableGrid: undefined, collisionPolygons: [],
  siteZones: MAPS_BY_ID.abyss.siteZones.map(z => ({ ...z, center: { x: 530, y: 500 } })),
};
function unit(id: string, agentId: string, x: number, teamSide: 'A' | 'B' = 'A'): LivePlayerState {
  const maxUltPoints = ultFor(agentId)!.ultPoints!;
  return {
    playerId: id, handle: id, teamSide, agentId, alive: true, hp: 100, armor: 0, credits: 5000,
    weaponId: 'classic', hasSpike: false, facingRad: teamSide === 'A' ? 0 : Math.PI,
    microCommand: 'AUTO', position: { x, y: 500 }, kills: 0, deaths: 0, assists: 0,
    ultPoints: 0, maxUltPoints, utilityCharges: { C: 0, Q: 0, E: 0 },
  };
}

function scene(id: string) {
  const actor = unit('leader', id, 450);
  const friend = unit('support', 'jett', 480);
  const enemy = unit('opponent', 'jett', 530, 'B');
  const body = unit('fallen', 'jett', 510, 'B');
  const players = [actor, friend, enemy, body];
  const ai = new TacticalAI();
  const util = new UtilitySystem();
  const plan = ai.initRound({ map, players, rosterById: {}, attackingSide: 'A', roundNumber: 8, rng: () => 0,
    overrideTargets: { targetSite: 'A', secondarySite: 'B', defaultDurationSec: 0 } });
  actor.ultPoints = actor.maxUltPoints;
  body.alive = false;
  body.hp = 0;
  const step = (time = 12) => ai.step({
    map, players, attackingSide: 'A', utilities: util, tacticalMarkers: [], dt: FIXED_DT,
    roundTimeSec: time, phaseTimeRemainingSec: 88, spikePlanted: false,
    spikePosition: null, spikeSite: null, spikeTimerSec: 45,
  });
  return { actor, friend, enemy, body, players, step, ai, util, plan };
}

describe('P2 全目录：真实决策、花点和效果', () => {
  it('30 个稳定 ID 一一对应；技能点数读原表', () => {
    expect(AGENTS).toHaveLength(30);
    expect(Object.keys(PRO_KITS).sort()).toEqual(AGENTS.map(a => a.id).sort());
    expect(KILL_CREDIT_REWARD).toBe(200);
  });

  it.each(AGENTS)('$id · X 由战术 AI 发起，并改变实际场上状态', ({ id }) => {
    const { actor, friend, enemy, players, step, util } = scene(id);
    if (id === 'sova') enemy.revealedTimer = 0.1;
    if (id === 'sage') Object.assign(friend, { alive: false, hp: 0, deaths: 1 });
    if (id === 'clove') Object.assign(actor, { alive: false, hp: 0, deaths: 1 });
    const before = { ...actor.position };
    expect(actor.maxUltPoints).toBeGreaterThan(0);
    step();
    expect(actor.ultPoints).toBe(0);
    expect(util.canCastAbility(actor, 'X')).toBe(false);
    util.tick(0.4, map, players);
    util.tick(0.35, map, players);
    switch (id) {
      case 'jett': case 'chamber': case 'neon': expect(armedUltimate(actor)).toBeTruthy(); break;
      case 'raze': case 'sova': case 'brimstone': case 'tejo': case 'fade':
        expect(enemy.hp).toBeLessThan(100); break;
      case 'sage': expect([friend.alive, friend.hp, friend.deaths]).toEqual([true, 100, 1]); break;
      case 'clove': expect([actor.alive, actor.hp]).toEqual([true, 70]); break;
      case 'iso': expect(enemy.duelAgainst).toBe(actor.playerId); break;
      case 'phoenix':
        actor.hp = 0;
        expect(util.returnToMark(actor)).toBe(true);
        expect(actor.hp).toBe(100);
        expect(util.returnToMark(actor)).toBe(false);
        break;
      case 'reyna': case 'veto': expect(actor.utilityHaste).toBeGreaterThan(0); break;
      case 'omen': expect(distance(before, actor.position)).toBeGreaterThan(30); break;
      case 'vyse': expect(enemy.disarmedSec).toBeGreaterThan(0); break;
      case 'cypher': case 'skye': case 'yoru': expect(enemy.revealedTimer).toBeGreaterThan(0); break;
      case 'killjoy':
        for (let i = 0; i < 90; i++) util.tick(0.1, map, players);
        expect(enemy.silencedTimer).toBeGreaterThan(0);
        break;
      case 'kayo': expect(enemy.silencedTimer).toBeGreaterThan(0); break;
      case 'astra': case 'viper':
        expect(checkLineOfSight(map, actor.position, enemy.position, util.activeUtilities)).toBe('smoke');
        break;
      case 'waylay': case 'hush': case 'harbor': case 'gekko': case 'deadlock': case 'miks': case 'breach':
        expect(enemy.utilitySlow).toBeGreaterThan(0); break;
      default: throw new Error('未核验的特工 ' + id);
    }
  });

  it.each(AGENTS)('$id · 经理模式核心技能有实际结算、遵守沉默和次数', ({ id }) => {
    const { actor, enemy, players, step, ai, util } = scene(id);
    actor.ultPoints = 0;
    actor.utilityCharges = { E: 1 };
    actor.hp = 40;
    actor.silencedTimer = 1;
    expect(util.canCastAbility(actor, 'E')).toBe(false);
    actor.silencedTimer = 0;
    const core = AGENTS_BY_ID[id]!.abilities.find(a => a.slot === 'E')!;
    if (id === 'chamber' || id === 'jett') {
      actor.microCommand = 'AGGRESSIVE_PEEK';
      step();
      const old = { ...actor.position };
      expect(ai.afterOpeningShot(map, actor, enemy.position, util, 12)).toBeTruthy();
      expect(distance(old, actor.position)).toBeGreaterThan(20);
      expect(isPointWalkable(map, actor.position, 1)).toBe(true);
    } else {
      const target = id === 'sage' ? actor : enemy;
      expect(util.queueAbilityCast({ caster: actor, slot: 'E', targetPos: target.position })).toBe(true);
      util.tick(0.5, map, players);
      switch (core.utilityType) {
        case 'flash': expect(enemy.blindTimer).toBeGreaterThan(0); break;
        case 'suppress': expect(enemy.silencedTimer).toBeGreaterThan(0); break;
        case 'heal': expect(actor.hp).toBeGreaterThan(40); break;
        case 'recon': expect(enemy.revealedTimer).toBeGreaterThan(0); break;
        case 'molly': expect(enemy.hp).toBeLessThan(100); break;
        case 'mobility': expect(actor.utilityHaste).toBeGreaterThan(0); break;
        case 'shield': expect(actor.focusShieldSec).toBeGreaterThan(0); break;
        case 'trap': expect((enemy.utilitySlow ?? 0) + (enemy.revealedTimer ?? 0)).toBeGreaterThan(0); break;
        case 'wall': case 'smoke':
          expect(checkLineOfSight(map, actor.position, enemy.position, util.activeUtilities)).toBe('smoke');
          break;
        default: throw new Error('未核验的核心技能 ' + core.id);
      }
    }
    expect(actor.utilityCharges.E).toBe(0);
    expect(util.canCastAbility(actor, 'E')).toBe(false);
  });
});

function battle(agent: string, ready = true, rolls = 0) {
  const sim = new MatchSimulator({
    matchId: 'p2-ability-test', teamA: TEAMS_BY_ID.xlg!, teamB: TEAMS_BY_ID.edg!,
    bestOf: 3, mapOrder: ['abyss', 'bind', 'lotus'], rng: () => rolls,
    initialScore: { teamARounds: 4, teamBRounds: 3, roundNumber: 8 },
  });
  // 只改这个临时实例的战场布置，所有伤害/生命/回合结果均从正式 stepFixedTick 获取。
  const state = sim as unknown as { currentMap: TacticalMapData; players: LivePlayerState[]; roundElapsedSec: number };
  state.currentMap = { ...map };
  const actor = state.players.find(p => p.teamSide === 'A')!;
  const friend = state.players.filter(p => p.teamSide === 'A')[1]!;
  const enemy = state.players.find(p => p.teamSide === 'B')!;
  for (const p of state.players) {
    const id = p.playerId;
    Object.assign(p, unit(id, p === actor ? agent : 'jett', p === actor ? 450 : p === enemy ? 530 : 405, p.teamSide));
    p.alive = p === actor || p === enemy;
    if (!p.alive) { p.hp = 0; p.deaths = 1; }
    if (p !== actor && p !== friend) p.position.y = p.alive ? 500 : 850;
  }
  actor.ultPoints = ready ? actor.maxUltPoints : 0;
  actor.utilityCharges = { E: 1 };
  enemy.microCommand = 'HOLD_ANGLE';
  enemy.weaponId = 'vandal';
  sim.skipBuyPhase();
  state.roundElapsedSec = 10;
  const recorder = new HighlightRecorder();
  recorder.observe(sim.getSnapshot());
  const advance = (ticks: number) => {
    for (let i = 0; i < ticks; i++) {
      sim.stepFixedTick();
      const snap = sim.getSnapshot();
      recorder.observe(snap);
      if (snap.phase === 'ROUND_END') break;
    }
    return sim.getSnapshot();
  };
  return { actor, friend, enemy, state, advance, recorder };
}

describe('P2 经济与战术事件串接', () => {
  it.each(['尚博勒', 'chamber', 'jett'])('%s 开大不买主武器、转交上轮保枪、购买账单守恒', id => {
    const p = unit('a', id === 'jett' ? 'jett' : 'chamber', 400);
    p.agentId = id;
    p.ultPoints = p.maxUltPoints;
    const mate = unit('b', 'sage', 510);
    mate.credits = 300;
    const buy = () => executeTeamBuyPhase({ players: [p, mate], rosterById: {}, roundNumber: 8, side: 'A',
      ownScore: 4, oppScore: 3, lossStreak: 0, wonPreviousRound: false, overrideOrder: 'FULL_BUY' });
    const result = buy();
    const receipt = result.players[0]!.buyDetail!;
    expect(receipt.primaryWeaponId).toBeNull();
    expect(receipt.weaponSpent).toBe(0);
    expect(receipt.armorAmount).toBe(50);
    expect(receipt.utilitySpent).toBeGreaterThan(0);
    expect(receipt.creditsRemaining + receipt.armorSpent + receipt.utilitySpent).toBe(5000);
    expect(result.economy.totalCredits + result.economy.totalSpent).toBe(5300);
    p.weaponId = 'vandal';
    expect(buy().players.map(a => a.weaponId)).toEqual(['classic', 'vandal']);
    p.weaponId = 'classic';
    p.ultPoints -= 1;
    expect(buy().players[0]!.buyDetail!.weaponSpent).toBeGreaterThan(0);
  });

  it.each(['chamber', 'jett'])('%s 首次射击即使打空也同帧撤离，枪线保留原点', id => {
    const { actor, advance } = battle(id, true, 0.999);
    expect(armedUltimate(actor)).toBeTruthy();
    const snap = advance(20);
    expect(actor.utilityCharges!.E).toBe(0);
    expect(snap.tracers.length).toBeGreaterThan(0);
    expect(distance(snap.tracers[0]!.from, actor.position)).toBeGreaterThan(20);
    expect(actor.ultimateAmmo).toBe(4);
    expect(actor.weaponId).toBe('classic');
    expect(snap.abilityHighlights?.some(e => e.playerId === actor.playerId && e.label.includes(id === 'jett' ? '逐风' : '锚点'))).toBe(true);
  });

  it.each(['chamber', 'jett'])('%s 真实大招击杀，不生成可拾取大招，战报与高光只记一次', id => {
    const { actor, enemy, advance, recorder } = battle(id);
    enemy.blindTimer = 1; // 只固定先手，仍要穿过真实命中、满血结算和经济路径。
    const snap = advance(45);
    expect(snap.lastRoundBanner?.winnerSide).toBe('A');
    expect(snap.killFeed[0]?.abilityId).toBe(ultFor(id)!.id);
    expect(snap.commentaryFeed.some(e => e.text.includes(ultFor(id)!.nameZh) && e.category === 'KILL')).toBe(true);
    expect(actor.ultimateAmmo).toBe(id === 'jett' ? 5 : 4);
    expect(actor.credits).toBe(5000 + 200 + 3000);
    expect(snap.droppedWeapons.map(w => w.weaponId)).toEqual(['vandal']);
    expect(recorder.getHighlights()).toHaveLength(1);
    expect(recorder.getHighlights()[0]!.tags.join('')).toContain(ultFor(id)!.nameZh);
  });

  it.each(['jett', 'chamber', 'neon'])('%s 临时攻击模式同步显示在观战卡、队列，沉默或耗尽时回退', id => {
    const { actor, step } = scene(id);
    step();
    const skill = ultFor(id)!.nameZh;
    if (id === 'jett') expect(skill).toBe('飓刃');
    const render = () => [
      renderToStaticMarkup(createElement(PovFocusCard, {
        player: actor, team: TEAMS_BY_ID.xlg!, attackingSide: 'A', manualOverride: false,
        onResetAutoDirector: () => {},
      })),
      renderToStaticMarkup(createElement(TeamRosterSidebar, {
        team: TEAMS_BY_ID.xlg!, players: [actor], side: 'A', attackingSide: 'A', povPlayerId: null,
        onSelectPov: () => {},
      })),
    ];
    for (const html of render()) expect(html).toContain(skill);
    actor.silencedTimer = 1;
    for (const html of render()) expect(html).not.toContain(skill);
    actor.silencedTimer = 0;
    actor.ultimateSec = 0;
    for (const html of render()) expect(html).not.toContain(skill);
  });

  it('技能结算受墙体约束：落点后的掩体阻隔清角伤害，捷风指向齐射不能穿墙或重复装备', () => {
    const blocked: TacticalMapData = { ...map, collisionPolygons: [{
      id: 'cover', label: 'cover', kind: 'wall', blocksBullets: true, blocksSight: true, blocksVision: true,
      points: [{ x: 505, y: 0 }, { x: 509, y: 0 }, { x: 509, y: 950 }, { x: 505, y: 950 }],
    }] };
    for (const id of ['raze', 'jett']) {
      const { actor, enemy, players, util } = scene(id);
      const targetPos = id === 'raze' ? { x: 500, y: 500 } : enemy.position;
      expect(util.queueAbilityCast({ caster: actor, slot: 'X', targetPos, overrideRadius: 72 })).toBe(true);
      util.tick(1, blocked, players);
      expect(enemy.hp).toBe(100);
      expect(armedUltimate(actor)).toBeUndefined();
      expect(actor.ultPoints).toBe(0);
    }
  });

  it('贤者复活前摇中阵亡则失败，成功时不能复制掉落的武器和爆能器', () => {
    for (const survives of [true, false]) {
      const { actor, friend, step, players, util } = scene('sage');
      Object.assign(friend, { alive: false, hp: 0, deaths: 1, weaponId: 'vandal', hasSpike: true });
      step();
      expect(actor.ultPoints).toBe(0);
      actor.alive = survives;
      const result = util.tick(0.8, map, players);
      expect(result.some(n => n.kind === 'REVIVED')).toBe(survives);
      expect(friend.alive).toBe(survives);
      if (survives) expect([friend.weaponId, friend.hasSpike, friend.deaths]).toEqual(['classic', false, 1]);
    }
  });

  it('雷兹清角：收到落点警告会让位；不让位则真实淘汰、计费，有独立技能高光', () => {
    const { step, enemy, util } = scene('raze');
    const before = { ...enemy.position };
    const out = step();
    expect(util.pendingCasts.some(c => c.utilityType === 'blast')).toBe(true);
    expect(distance(before, enemy.position)).toBeGreaterThan(0);
    expect(out.commentaryMessages.some(e => e.text.includes('撤离晚安焰火'))).toBe(true);
    const live = battle('raze', true, 0.999);
    const snap = live.advance(52);
    expect(snap.lastRoundBanner?.winnerSide).toBe('A');
    expect(snap.killFeed[0]?.abilityId).toBe('raze-showstopper');
    expect(live.enemy.ultPoints).toBe(1);
    expect(live.actor.credits).toBe(8200);
    expect(live.recorder.getHighlights()[0]?.tags).toContain('晚安焰火击杀');
  });

  it('霓虹开大不再停步对枪：防守主动拉开，首杀续能后可连杀两人', () => {
    const { actor, enemy, step, util, players, body } = scene('neon');
    const pos = { ...actor.position };
    step();
    expect(distance(pos, actor.position)).toBeGreaterThan(FIXED_DT * 62);
    expect(enemy.intentLabel).toContain('拉开距离');
    actor.ultimateSec = 1;
    body.alive = true;
    enemy.hp = body.hp = 10;
    const combat = new CombatResolver();
    const kills = [];
    for (let i = 0; i < 30; i++) {
      const result = combat.step(FIXED_DT, {
        players, rosterById: {}, map, roundNumber: 8, roundTimeSec: i * FIXED_DT, firstBloodTaken: false,
        activeUtilities: util.activeUtilities, droppedWeapons: [], rng: () => 0,
        isPlayerMoving: () => true, isPlayerPlantingOrDefusing: id => id !== actor.playerId,
      });
      kills.push(...result.kills);
    }
    expect(kills.map(k => k.event.abilityId)).toEqual(['neon-overdrive', 'neon-overdrive']);
    expect(actor.ultimateSec).toBeGreaterThan(1);
    expect(actor.credits).toBe(5400);
  });

  it('贤者交火恢复期不抬血，停火后先队友，只有自己受伤则自疗', () => {
    const { actor, friend, util, players, step } = scene('sage');
    actor.ultPoints = 0;
    actor.hp = 35;
    friend.hp = 50;
    actor.utilityCharges = { E: 1 };
    actor.damageRecoverySec = friend.damageRecoverySec = 1;
    step();
    expect(actor.utilityCharges.E).toBe(1);
    util.tick(1, map, players);
    step(13);
    const healed = util.tick(0.4, map, players);
    expect(healed.some(n => n.kind === 'HEALED')).toBe(true);
    expect([actor.hp, friend.hp]).toEqual([35, 100]);
    actor.utilityCharges.E = 1;
    step(16);
    util.tick(0.4, map, players);
    expect(actor.hp).toBe(60);
  });

  it('贤者与对照同一局面：复活使 1v1 变 2v1，翻转赢家；不是写一行解说', () => {
    for (const ready of [false, true]) {
      const { actor, enemy, friend, advance, state, recorder } = battle('sage', ready);
      actor.hp = 1;
      actor.utilityCharges = {};
      friend.microCommand = 'HOLD_ANGLE';
      enemy.hp = 95;
      state.currentMap.collisionPolygons = [{
        id: 'cover', label: 'cover', kind: 'wall', blocksBullets: true, blocksSight: true, blocksVision: true,
        points: [{ x: 492, y: 0 }, { x: 499, y: 0 }, { x: 499, y: 950 }, { x: 492, y: 950 }],
      }];
      const snap = advance(45);
      expect(friend.alive).toBe(ready);
      expect(friend.deaths).toBe(1);
      expect(snap.players.filter(p => p.alive && p.teamSide === 'A')).toHaveLength(ready ? 2 : 1);
      expect(snap.commentaryFeed.some(e => e.text.includes('复活 ' + friend.handle))).toBe(ready);
      state.currentMap.collisionPolygons = [];
      const end = advance(220);
      expect(end.lastRoundBanner?.winnerSide).toBe(ready ? 'A' : 'B');
      if (ready) {
        expect(recorder.getHighlights().some(c => c.heroPlayerId === actor.playerId &&
          c.tags.some(t => t.includes('复活')))).toBe(true);
      }
    }
  });
});
