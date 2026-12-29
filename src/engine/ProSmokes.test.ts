import { describe, expect, it } from 'vitest';
import { ALL_MAPS, MAPS_BY_ID, TEAMS_BY_ID } from '../data';
import type { LivePlayerState, SiteId, TacticalMapData, TacticalPlaybook, TeamSide } from '../types';
import { checkLineOfSight, distance, findPath, isPointWalkable } from './Navigation';
import { MatchSimulator } from './SimulationLoop';
import { loadoutFrom } from './CoachControl';
import { armedUltimate, ultFor } from './ProAbilities';
import { TacticalAI } from './TacticalAI';
import { UtilitySystem } from './UtilitySystem';

const sites = ALL_MAPS.flatMap(map => map.sites.map(site => ({ map, site })));
const hasMid = (map: TacticalMapData) => !['bind', 'lotus'].includes(map.id);

function split(map: TacticalMapData, site: SiteId): TacticalPlaybook {
  return {
    id: 'split', name: '夹击', side: 'Attack', mapId: map.id, targetSite: site,
    teamTactic: `EXECUTE_${site}`, paceStyle: 'DEFAULT_SPLIT', description: '', waypoints: [], preferredAgents: [],
  };
}

function setup(map: TacticalMapData, site: SiteId) {
  const ai = new TacticalAI();
  const utilities = new UtilitySystem();
  const controller = (side: TeamSide): LivePlayerState => ({
    playerId: side, handle: side, teamSide: side, agentId: 'omen', hp: 100, armor: 0, credits: 0,
    alive: true, kills: 0, deaths: 0, assists: 0, weaponId: 'classic', hasSpike: false,
    ultPoints: 0, maxUltPoints: 7, position: { ...(side === 'A' ? map.attackerSpawn : map.defenderSpawn) },
    facingRad: 0, microCommand: 'AUTO', utilityCharges: { E: 2, Q: 1 },
  });
  const atk = controller('A'), def = controller('B');
  const players = [atk, def];
  const plan = ai.initRound({
    map, players, attackingSide: 'A', rosterById: {}, roundNumber: 3,
    overrideTargets: { targetSite: site, secondarySite: site === 'A' ? 'B' : 'A', defaultDurationSec: 7 },
  });
  const step = (roundTimeSec: number, planted = false) => ai.step({
    players, map, utilities, attackingSide: 'A', dt: 1 / 60, phaseTimeRemainingSec: 70,
    roundTimeSec, tacticalMarkers: [], spikePlanted: planted, spikeSite: planted ? site : null,
    spikePosition: planted ? map.siteZones.find(z => z.site === site)!.plantPoint : null, spikeTimerSec: 27,
  });
  return { ai, utilities, players, atk, def, plan, step };
}

describe('2D 游戏内烟位校验', () => {
  it.each(ALL_MAPS)('$id: 落点合法，实线由通视变遮挡，己方主路线与安包点不受影响', map => {
    const nodes = new Map(map.navNodes.map(n => [n.id, n.position]));
    const spots = map.smokeSpots;
    expect(new Set(spots.map(s => s.id)).size).toBe(spots.length);
    expect(spots.filter(s => s.purpose === 'mid')).toHaveLength(hasMid(map) ? 1 : 0);
    for (const spot of spots) {
      expect(isPointWalkable(map, spot.position, 4), spot.id).toBe(true);
      const [from, to] = spot.sightline.map(id => nodes.get(id)!);
      expect(distance(from!, to!), spot.id).toBeGreaterThan(50);
      expect(checkLineOfSight(map, from!, to!), spot.id).toBe('clear');
      expect(checkLineOfSight(map, from!, to!, [spot]), spot.id).toBe('smoke');
      expect(checkLineOfSight(map, to!, from!, [spot]), spot.id).toBe('smoke');
      for (const zone of map.siteZones) {
        expect(distance(zone.plantPoint, spot.position), spot.id).toBeGreaterThan(spot.radius);
        expect(distance(zone.center, spot.position), spot.id).toBeGreaterThan(spot.radius);
      }
      if (spot.targetSite === 'Mid') continue;
      const site = map.siteZones.find(z => z.site === spot.targetSite)!;
      const spawn = spot.side === 'Attack' ? map.attackerSpawn : map.defenderSpawn;
      const route = findPath(map, spawn, site.plantPoint, { margin: 2, snapToWalkable: true });
      expect(route.length, spot.id).toBeGreaterThan(1);
      for (let i = 1; i < route.length; i++) {
        expect(checkLineOfSight(map, route[i - 1]!, route[i]!, [spot]), spot.id).not.toBe('smoke');
      }
    }
  });

  it.each(sites)('$map.id / $site: 实际封警家及过点、防守拖延、回防仅切包一次', ({ map, site }) => {
    const { ai, players, utilities, step, def } = setup(map, site);
    const spots = map.smokeSpots.filter(s => s.targetSite === site);
    const spot = (purpose: string) => spots.find(s => s.purpose === purpose)!;
    ai.setTeamTactic('A', `EXECUTE_${site}`, map, players, 'A', 0, false);
    step(0);
    const tick = () => utilities.tick(.3, map, players).filter(e => e.kind === 'SMOKE_DEPLOYED');
    expect(tick().map(e => e.position)).toEqual([spot('ct').position, spot('cross').position]);
    step(1);
    expect(tick().map(e => e.position)).toEqual([spot('delay').position]);
    utilities.activeUtilities = []; // 模拟先前烟已过期
    def.utilityCharges!.E = 2;
    step(30, true);
    step(31, true);
    expect(tick().map(e => e.position)).toEqual([spot('retake').position]);
    step(32, true);
    expect(tick()).toHaveLength(0);
    expect(def.utilityCharges!.E).toBe(1);
  });

  it.each(sites)('$map.id / $site: 夹击先封中路，非中路地图仍封本点两条线', ({ map, site }) => {
    const { ai, players, utilities, step } = setup(map, site);
    ai.applyPlaybook('A', split(map, site), map, players, 'A', 0, false);
    const forecast = ai.buildTelestratorRoutes(map, 'A', false, null)
      .filter(r => r.kind === 'smoke_arc').map(r => r.points.at(-1));
    step(0);
    const smokes = utilities.pendingCasts.map(s => s.targetPos);
    const purposes = smokes.map(p => map.smokeSpots.find(s => distance(s.position, p) === 0)?.purpose);
    expect(purposes).toEqual(hasMid(map) ? ['mid', 'ct'] : ['ct', 'cross']);
    expect(smokes).toEqual(forecast);
  });

  it('假打只在副点用一颗，转点保留主点警家烟；解说只报已排队的烟', () => {
    const map = MAPS_BY_ID.ascent;
    const { ai, players, utilities, step } = setup(map, 'B');
    ai.setTeamTactic('A', 'FAKE_ROTATE', map, players, 'A', 0, false);
    step(.4);
    expect(utilities.pendingCasts[0]?.label).toContain('假打诱敌烟 · A');
    const result = step(3.3);
    expect(utilities.pendingCasts.filter(c => c.ownerSide === 'A').map(c => c.targetPos))
      .toEqual(map.smokeSpots.filter(s => s.purpose === 'ct').map(s => s.position));
    expect(result.commentaryMessages.some(m => m.text.includes('B 市场过点烟'))).toBe(false);
  });

  it('副入口有报点时优先反封该入口；守方不会拿进攻烟或回防烟兜底', () => {
    const map = MAPS_BY_ID.bind;
    const { ai, players, utilities, step } = setup(map, 'B');
    ai.setTeamTactic('A', 'EXECUTE_B', map, players, 'A', 0, false);
    const side = map.smokeSpots.find(s => s.id === 'bind-smk-b-garden')!;
    ai.recordKnownEnemy('B', 'A', side.position, 0);
    step(.1);
    expect(utilities.pendingCasts.find(c => c.ownerSide === 'B')?.targetPos).toEqual(side.position);
    const noDelay = { ...map, smokeSpots: map.smokeSpots.filter(s => s.purpose !== 'delay') };
    expect(utilities.selectSmokePositions(noDelay, 'Defense', 'B')).toEqual([]);
    expect(utilities.selectSmokePositions(map, 'Attack', 'Mid')).toEqual([]);
  });

  it('蝰蛇只消耗 Q 瘴云；沉默或保枪的控场不出烟', () => {
    const map = MAPS_BY_ID.haven;
    const { ai, players, utilities, step, atk } = setup(map, 'C');
    atk.agentId = 'viper';
    ai.setTeamTactic('A', 'EXECUTE_C', map, players, 'A', 0, false);
    step(0);
    expect(utilities.pendingCasts.map(c => c.abilityId)).toEqual(['viper-poisoncloud']);
    expect(atk.utilityCharges).toEqual({ E: 2, Q: 0 });
    const muted = setup(map, 'B');
    muted.atk.silencedTimer = 3;
    muted.ai.setTeamTactic('A', 'EXECUTE_B', map, muted.players, 'A', 0, false);
    muted.step(0);
    expect(muted.utilities.pendingCasts).toHaveLength(0);
    expect(muted.plan.executeSmokesThrown).toBe(false);
    const save = setup(map, 'B');
    save.ai.setTeamTactic('A', 'SAVE', map, save.players, 'A', 0, false);
    save.step(8);
    expect(save.utilities.pendingCasts).toHaveLength(0);
  });

  it('己方架包视线、脚下和待生效/已生效的烟不得重复覆盖', () => {
    const map = MAPS_BY_ID.ascent;
    const { atk, utilities, players } = setup(map, 'A');
    const spot = map.smokeSpots.find(s => s.id === 'ascent-smk-a-heaven')!;
    const cast = () => utilities.queueControllerSmoke({
      map, casters: [atk], allies: [atk], spot, objective: map.siteZones[0]!.plantPoint,
    });
    atk.position = { ...spot.position };
    expect(cast()).toBeUndefined();
    atk.position = { x: 233, y: 84 };
    expect(isPointWalkable(map, atk.position, 4)).toBe(true);
    expect(distance(atk.position, spot.position)).toBeGreaterThan(spot.radius);
    expect(checkLineOfSight(map, atk.position, map.siteZones[0]!.plantPoint)).toBe('clear');
    expect(checkLineOfSight(map, atk.position, map.siteZones[0]!.plantPoint, [spot])).toBe('smoke');
    expect(cast()).toBeUndefined();
    atk.position = { ...map.attackerSpawn };
    expect(cast()).toBe(atk);
    expect(cast()).toBeUndefined();
    utilities.tick(.3, map, players);
    expect(cast()).toBeUndefined();
    expect(atk.utilityCharges!.E).toBe(1);
  });

  it('前压抢信息先断中路；爆弹时不重复补中烟，也不堵夹击口', () => {
    const map = MAPS_BY_ID.sunset;
    const { ai, players, utilities, step } = setup(map, 'B');
    ai.setTeamTactic('A', 'AGGRO_INFO', map, players, 'A', 0, false);
    step(3.2);
    expect(utilities.tick(.3, map, players).map(e => e.label)).toEqual(['中路 高坡封视野']);
    step(7.2);
    expect(utilities.tick(.3, map, players).map(e => e.label)).toEqual(['B 奶茶店警家烟']);
  });

  it('多控场时跳过无充能队员，不把其余角色或终极技能当烟', () => {
    const map = MAPS_BY_ID.lotus;
    const { atk, utilities } = setup(map, 'C');
    atk.utilityCharges = {};
    const jett = { ...atk, playerId: 'entry', agentId: 'jett', utilityCharges: { C: 2 } };
    const brim = { ...atk, playerId: 'cover', agentId: 'brimstone', utilityCharges: { E: 2 } };
    const allies = [atk, jett, brim];
    const spot = map.smokeSpots.find(s => s.id === 'lotus-smk-c-hall')!;
    const caster = utilities.queueControllerSmoke({
      map, spot, allies, casters: allies, objective: map.siteZones.find(z => z.site === 'C')!.plantPoint,
    });
    expect(caster).toBe(brim);
    expect(jett.utilityCharges.C).toBe(2);
    expect(brim.utilityCharges.E).toBe(1);
  });

  function gameOn(map: TacticalMapData, overtime = false) {
    const teamA = TEAMS_BY_ID.xlg!;
    const teamAAgents = Object.fromEntries(teamA.roster.map((p, i) =>
      [p.id, ['omen', 'jett', 'sova', 'killjoy', 'kayo'][i]!]));
    return new MatchSimulator({
      matchId: 'p3-smoke', teamA, teamB: TEAMS_BY_ID.nova!, bestOf: 3,
      mapOrder: [map.id], mapDrafts: [{ mapId: map.id, startingAttackSide: 'A', teamAAgents }],
      buyPhaseDurationSec: 3, rng: () => .12,
      initialScore: overtime ? { roundNumber: 25, teamARounds: 12, teamBRounds: 12 } : undefined,
    });
  }

  function firstSmokes(game: MatchSimulator) {
    game.skipBuyPhase();
    const deployed = () => game.getSnapshot().activeUtilities.filter(u => u.ownerSide === 'A' && u.utilityType === 'smoke');
    game.stepFixedTick();
    expect(deployed()).toHaveLength(0);
    // V6 等待双人就位，最迟 7 秒开烟。仍检查首次落烟的准确数量和位置。
    for (let i = 1; i < 7 * 60 + 20; i++) {
      game.stepFixedTick();
      if (deployed().length) break;
    }
    return deployed();
  }

  it.each(sites)('$map.id / $site: 真实选人、购买、教练下令后 2D 快照与锚点一致', ({ map, site }) => {
    const sim = gameOn(map);
    sim.setTeamTactic('A', `EXECUTE_${site}`);
    const actual = firstSmokes(sim);
    expect(actual).toHaveLength(2);
    expect(actual.map(s => s.position)).toEqual(map.smokeSpots
      .filter(s => s.targetSite === site && s.side === 'Attack').map(s => s.position));
  });

  it.each([true, false])('裂变峡谷加时续赛：夹中封烟、逐人经济和捷风开大共存（手动主武器 %s）', manual => {
    const map = MAPS_BY_ID.fracture;
    const saved = gameOn(map, true).exportSessionState(false)!;
    const max = ultFor('jett')!.ultPoints!;
    const actor = saved.players.find(p => p.teamSide === 'A' && p.agentId === 'jett')!;
    for (const rows of [saved.players, saved.preBuyBaselineA]) {
      Object.assign(rows.find(p => p.playerId === actor.playerId)!, { maxUltPoints: max, ultPoints: max });
    }
    const sim = MatchSimulator.restore(saved);
    sim.applyPlaybook('A', split(map, 'B'));
    const board = sim.getCoachBoard()!;
    const buy = { ...loadoutFrom(), armorTier: 'LIGHT' as const, primaryWeaponId: manual ? 'vandal' : null };
    expect(sim.setCoachPlan({ ...board, orders: [{ playerId: actor.playerId, agentId: 'jett', buy }] })).toBe(true);
    const restored = MatchSimulator.restore(JSON.parse(JSON.stringify(sim.exportSessionState(true))));
    const smokes = firstSmokes(restored);
    expect(smokes.map(s => s.label)).toEqual(['中路 东口封视野', 'B 警家连廊烟']);
    const p = restored.getSnapshot().playersById[actor.playerId]!;
    expect(p.credits).toBe(5000 - 400 - (manual ? 2900 : 0));
    expect(p.ultPoints).toBe(manual ? max : 0);
    expect(Boolean(armedUltimate(p))).toBe(!manual);
    if (manual) expect(p.weaponId).toBe('vandal');
  });

  it('买枪时存档保留夹击意图；旧断点无字段按原普通爆弹恢复', () => {
    const map = MAPS_BY_ID.ascent;
    const sim = gameOn(map);
    sim.applyPlaybook('A', split(map, 'B'));
    const data = JSON.parse(JSON.stringify(sim.exportSessionState(true)));
    expect(data.splitThroughMid).toBe(true);
    const labels = () => firstSmokes(MatchSimulator.restore(data)).map(s => s.label);
    expect(labels()).toEqual(['中路 市场下坡封视野', 'B 警家烟']);
    delete data.splitThroughMid;
    expect(labels()).toEqual(['B 警家烟', 'B 市场过点烟']);
  });
});
