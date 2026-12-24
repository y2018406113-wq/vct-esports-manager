import { describe, expect, it } from 'vitest';
import { MAPS_BY_ID, TEAMS_BY_ID } from '../data';
import type { ActiveUtilityInstance, LivePlayerState, MapId, TeamSide } from '../types';
import { CombatResolver } from './CombatResolver';
import { planControl } from './DefaultControl';
import { openingRegion } from './OpeningSetup';
import { getTeamIglStats } from './IglModifiers';
import { FIXED_DT, MatchSimulator } from './SimulationLoop';
import { TacticalAI } from './TacticalAI';
import { turnFlashChance, UtilitySystem } from './UtilitySystem';

const teamA = TEAMS_BY_ID.xlg!, teamB = TEAMS_BY_ID.edg!;
function game(mapId: MapId = 'haven') {
  let seed = 132;
  return new MatchSimulator({
    teamA, teamB, matchId: 'default-trade', mapOrder: [mapId, 'bind', 'lotus'], bestOf: 3,
    rng: () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296,
  });
}

function drill(mapId: MapId = 'haven', tempo = true, grade?:number) {
  const { map, players } = game(mapId).getSnapshot();
  for (const p of players) Object.assign(p, { weaponId: 'vandal', utilityCharges: {} });
  const allies = players.filter(p => p.teamSide === 'A');
  const opponents = players.filter(p => p.teamSide === 'B');
  const ai = new TacticalAI(), utilities = new UtilitySystem();
  const plan = ai.initRound({
    map, players, attackingSide: 'A', roundNumber: 4, rng: () => 0.25,
    rosterById: Object.fromEntries([...teamA.roster, ...teamB.roster].map(p => [p.id, p])),
    captains: { A: { ...getTeamIglStats(teamA), reading: grade ?? (tempo ? 80 : 92), calling: grade ?? (tempo ? 92 : 80) },
      B: getTeamIglStats(teamB) },
    overrideTargets: { targetSite: 'A', secondarySite: map.sites.at(-1)!, defaultDurationSec: 10 },
  });
  const step = (roundTimeSec: number, manual = false, timeLeft=80) => ai.step({
    dt: FIXED_DT, map, players, attackingSide: 'A', utilities, phaseTimeRemainingSec: timeLeft,
    roundTimeSec, spikePlanted: false, spikeSite: null, spikePosition: null,
    spikeTimerSec: 0, tacticalMarkers: [], coachOverrides: { A: manual },
  });
  return { ai, utilities, map, players, allies, opponents, plan, step };
}

describe('长枪局默认分线与二次呼叫', () => {
  it.each([
    ['haven', true, '1-3-1'], ['haven', false, '2-1-2'],
    ['bind', true, '2-1-2'], ['lotus', false, '2-1-2'],
  ] as const)('%s 由固定指挥与中路几何选择 %s 档 %s', (map, tempo, shape) => {
    const d = drill(map, tempo);
    const from = d.allies.map(p => p.position);
    const out = d.step(FIXED_DT);
    expect(out.commentaryMessages[0]?.text).toContain(shape);
    expect(d.ai.getIglCall('A', true)).toContain(shape + ' 默认控图');
    const labels = d.allies.map(p => p.intentLabel?.split(' · ')[1]);
    const counts = [...new Set(labels)].map(label => labels.filter(l => l === label).length);
    expect(counts.sort()).toEqual(shape === '1-3-1' ? [1, 1, 3] : [1, 2, 2]);
    const pair = d.allies.filter(p => ['ENTRY', 'SUPPORT'].includes(d.plan.attackerRoles.get(p.playerId)!));
    expect(pair[0]!.intentLabel).toBe(pair[1]!.intentLabel);
    for (let i = 2; i < 45; i++) d.step(i * FIXED_DT);
    expect(d.allies.filter((p, i) => p.position !== from[i]).length).toBeGreaterThanOrEqual(3);
  });

  it('中路节点与守方回防集结点重合时，开局只控中段，不直冲对手后排', () => {
    const d = drill('corrode');
    const plan = (target: 'A' | 'B') => planControl(d.map, d.allies, d.plan.attackerRoles, target, undefined,
      (map, site) => map.siteZones.find(zone => zone.site === site)!.center)!;
    expect(plan('B').shape).toBe('1-3-1');
    const control = plan('A');
    expect(control.shape).toBe('2-1-2');
    const middle = [...control.orders.values()].find(o => o.zone === 'Mid')!;
    expect(middle.zone).toBe('Mid');
    expect(middle.goal).toEqual(d.map.navNodes.find(n => n.id === 'mid-bottom')!.position);
    expect(d.map.retakeNodes.some(node => node.stagingPosition.x === middle.goal.x &&
      node.stagingPosition.y === middle.goal.y)).toBe(false);
  });

  it('仅己方实取首杀后按近期已知压力转弱侧，二次提速，禁止用未侦察的实时站位', () => {
    const d = drill();
    d.step(FIXED_DT);
    const center = (site: string) => d.map.siteZones.find(z => z.site === site)!.center;
    d.ai.recordKnownEnemy('A', d.opponents[0]!.playerId, center('A'), 4);
    d.ai.recordKnownEnemy('A', d.opponents[1]!.playerId, center('C'), 4);
    for (const enemy of d.opponents) enemy.position = center('B');
    d.ai.recordFirstBlood(d.allies[0]!);
    d.opponents[4]!.alive = false;
    const out = d.step(4.1);
    expect(out.commentaryMessages.some(m => m.text.includes('首杀，转点提速 B'))).toBe(true);
    expect(d.plan.targetSite).toBe('B');
    d.step(6);
    expect(d.plan.executeStartSec).toBe(6);
    const lost = drill();
    lost.step(FIXED_DT);
    lost.ai.recordFirstBlood(lost.opponents[0]!);
    lost.step(4);
    lost.step(6);
    expect(lost.plan.executeStartSec).toBeNull();
  });

  it('三人重防触发一次转点；手动指令与手枪局不被默认阵型接管', () => {
    for (const manual of [true, false]) {
      const d = drill();
      d.step(FIXED_DT, manual);
      const a = d.map.siteZones.find(z => z.site === 'A')!.center;
      for (const p of d.opponents.slice(0, 3)) d.ai.recordKnownEnemy('A', p.playerId, a, 4);
      const count = (at: number) => d.step(at, manual).commentaryMessages.filter(m => m.text.includes('避开重防')).length;
      expect(count(4)).toBe(manual ? 0 : 1);
      expect(count(4.1)).toBe(0);
      expect(d.plan.targetSite).toBe(manual ? 'A' : 'C');
    }
    const eco = drill();
    for (const p of eco.allies) p.weaponId = 'classic';
    expect(eco.step(FIXED_DT).commentaryMessages.some(m => m.text.includes('默认控图'))).toBe(false);
  });

  it('分线只占用合法、互斥的屏障位置；短前点先集合，等侦察再推进', () => {
    const d = drill('lotus', false);
    const staged = d.ai.stageAttackers(d.map, d.allies, 'A')!;
    expect(staged.size).toBe(5);
    expect(new Set(staged.values()).size).toBe(5);
    for (const p of d.allies) {
      const spot = staged.get(p.playerId)!;
      expect(d.map.buyBarriers.attackPrepSpots).toContain(spot);
      expect(openingRegion(d.map,true).contains(spot.position)).toBe(true);
      p.position = { ...spot.position };
      p.facingRad = spot.facingRad;
    }
    const forward = d.allies.find(p => staged.get(p.playerId)?.id === 'lotus-atk-prep-2')!;
    // The calibrated barrier is farther back. Test the same short approach after it drops.
    forward.position = { x:720, y:645 };
    d.ai.syncPositionsToCurrent(d.allies);
    const initial = { ...forward.position };
    for (let tick = 1; tick <= 120; tick++) d.step(tick * FIXED_DT);
    expect(forward.position.x).toBeLessThan(initial.x);
    expect(forward.position.y).toBeGreaterThan(initial.y);
    const stagedY = forward.position.y;
    for (let tick = 121; tick <= 320; tick++) d.step(tick * FIXED_DT);
    expect(forward.position.y).toBeLessThan(stagedY);
  });

  it('真实直播回合能看到当前指挥、队员分线意图和战报，而非仅生成计划', () => {
    const sim = game();
    for (let r = 0; r < 11; r++) {
      sim.skipBuyPhase();
      sim.stepFixedTick();
      const snap = sim.getSnapshot();
      if (snap.iglCall?.includes('1-3-1') || snap.iglCall?.includes('2-1-2')) {
        expect(snap.iglCall).toContain(getTeamIglStats(teamA).iglPlayer!.handle);
        expect(snap.commentaryFeed.some(m => m.text.includes('分线探查'))).toBe(true);
        expect(snap.players.some(p => p.intentLabel?.includes('默认控图'))).toBe(true);
        return;
      }
      sim.fastForwardRound();
    }
    throw Error('未触发长枪局控图');
  });
});

const map = MAPS_BY_ID.ascent;
const at = (x: number) => ({ x, y: 565 });
function actor(id: string, teamSide: TeamSide, x: number): LivePlayerState {
  return { playerId: id, handle: id, teamSide, agentId: 'kayo', weaponId: 'vandal', position: at(x),
    facingRad: teamSide === 'A' ? 0 : Math.PI, hp: 100, armor: 50, credits: 0, hasSpike: false,
    alive: true, kills: 0, assists: 0, deaths: 0, maxUltPoints: 8, ultPoints: 0,
    microCommand: 'AUTO', utilityCharges: { Q: 1 } };
}

function trade(age: number, death: number, obscured = false, blind = false) {
  const shooter = actor('trader', 'A', 815);
  const decoy = actor('near', 'B', 840);
  const killer = actor('killer', 'B', 895);
  const resolver = new CombatResolver();
  const smoke: ActiveUtilityInstance = { id: 's', ownerPlayerId: 'x', ownerSide: 'B', agentId: 'omen',
    utilityType: 'smoke', position: at(893), radius: 20, remainingSec: 10, totalSec: 15 };
  resolver.recordExternalDeath({ victimId: 'first', victimSide: 'A', killerId: 'killer',
    killerSide: 'B', position: at(death), timeSec: 4 });
  shooter.blindTimer = blind ? 1.5 : 0;
  const seen: string[] = [];
  const results = resolver.step(0.5, { map, players: [shooter, decoy, killer],
    rosterById: {}, activeUtilities: obscured ? [smoke] : [], droppedWeapons: [],
    roundNumber: 5, roundTimeSec: 4 + age, firstBloodTaken: true, isPlayerMoving: () => false,
    rng: () => 0.99, isPlayerPlantingOrDefusing: id => id !== 'trader' },
  (_, id) => seen.push(id));
  return { shot: results.shots[0], seen };
}

describe('补枪只优先近期身边、真实可见的目标', () => {
  it('两秒内先打击杀者；过期、距离过远、烟内或致盲时不得锁定', () => {
    expect(trade(2, 841).shot?.to).toEqual(at(895));
    expect(trade(2.51, 841).shot?.to).toEqual(at(840));
    expect(trade(1, 550).shot?.to).toEqual(at(840));
    expect(trade(1, 841, true).shot?.to).toEqual(at(840));
    expect(trade(1, 841, true).seen).not.toContain('killer');
    expect(trade(1, 841, false, true)).toMatchObject({ shot: undefined, seen: [] });
  });
});

describe('反清闪与背闪', () => {
  it('仅真实新鲜报点触发防守反清，进攻同步闪与防守反清各消耗一次真实技能', () => {
    const d = drill();
    const zone = d.map.siteZones.find(z => z.site === 'A')!;
    const def = d.opponents[0]!;
    for (const p of [d.allies[0]!, def]) Object.assign(p, { agentId: 'kayo', position: zone.center, utilityCharges: { Q: 1 } });
    d.plan.executeStartSec = 5;
    d.step(6);
    expect(d.utilities.pendingCasts.some(c => c.label === '进点爆弹闪光')).toBe(true);
    expect(d.utilities.pendingCasts.some(c => c.label === '防守反清闪')).toBe(false);
    d.ai.recordKnownEnemy('B', d.allies[0]!.playerId, zone.center, 6.1);
    d.step(6.1);
    d.step(6.2);
    expect(d.utilities.pendingCasts.filter(c => c.label === '防守反清闪')).toHaveLength(1);
    expect(def.utilityCharges?.Q).toBe(0);
  });

  it('同一次随机抽样中高抗压与意识完成背闪，低能力全白；自然背对不消耗随机数', () => {
    const flash = (value: number, facing = 0) => {
      const caster = actor('caster', 'B', 895), target = actor('target', 'A', 815);
      target.facingRad = facing;
      const u = new UtilitySystem();
      expect(u.queueAbilityCast({ caster, slot: 'Q', targetPos: at(840), delaySec: 0.1 })).toBe(true);
      let draws = 0;
      const notes = u.tick(0.15, map, [target, caster], undefined, {
        roster: { target: { ...teamA.roster[0]!, composure: value, gameSense: value } },
        rng: () => { draws++; return 0.3; },
      });
      return { count: notes[0]?.turnedCount, time: target.blindTimer, draws };
    };
    const weak = flash(68), strong = flash(95);
    expect(weak.count).toBe(0);
    expect(weak.time).toBeGreaterThan(1);
    expect(strong.draws).toBe(1);
    expect(strong.count).toBe(1);
    expect(strong.time).toBeCloseTo(Math.min(0.5, weak.time! * 0.25));
    expect(flash(68, Math.PI)).toMatchObject({ count: 1, draws: 0 });
    expect(turnFlashChance({ gameSense: 95, composure: 65 }, 0))
      .toBeGreaterThan(turnFlashChance({ gameSense: 65, composure: 65 }, 0));
  });
});

describe('V3.9 late calls that change the actual movement order', () => {
  function stalled(grade:number, kind:'stack'|'loss'|'smoke') {
    const d=drill('haven',true,grade);
    d.step(FIXED_DT);
    const from=d.plan.targetSite;
    const zone=d.map.siteZones.find(z=>z.site===from)!;
    d.plan.executeStartSec=14;
    for (const [i,p] of d.allies.entries()) {
      p.position={x:zone.center.x+i*12,y:zone.center.y+50};
      p.hasSpike=i===0;
      p.duelAgainst=undefined;
    }
    // A genuine scout, not an unresolved dark middle, makes B a viable alternate.
    if(from!=='B') d.allies[3]!.position={...d.map.siteZones.find(z=>z.site==='B')!.center};
    d.ai.syncPositionsToCurrent(d.allies);
    for (const p of d.opponents.slice(0,kind==='stack'?3:kind==='loss'?2:0))
      d.ai.recordKnownEnemy('A',p.playerId,zone.center,15);
    if (kind==='loss') {
      const victim=d.allies.at(-1)!;
      victim.alive=false;
      d.ai.recordRotationLoss(victim,15);
    }
    if (kind==='smoke') for (let i=0;i<2;i++) d.utilities.activeUtilities.push({
      id:'wall'+i,ownerPlayerId:d.opponents[i]!.playerId,ownerSide:'B',agentId:'omen',utilityType:'smoke',
      position:{x:zone.center.x+i*45,y:zone.center.y},radius:77,totalSec:14,remainingSec:14,
    });
    return {...d,from};
  }
  it.each(['stack','loss','smoke'] as const)('pivots off a confirmed %s and never zigzags back to it',kind=>{
    const d=stalled(98,kind), messages:string[]=[];
    for(let i=0;i<220;i++) messages.push(...d.step(15+i*FIXED_DT).commentaryMessages.map(m=>m.text));
    expect(messages.filter(m=>m.includes('临场转点'))).toHaveLength(1);
    expect(d.plan.targetSite).not.toBe(d.from);
    expect(d.allies[0]!.intentLabel).toContain('随包转点');
    const destination=d.plan.targetSite;
    for(let i=0;i<120;i++) d.step(19+i*FIXED_DT);
    expect(d.plan.targetSite).toBe(destination);
  });
  it('a short actionable window favors good IGLs; coach orders, late clock and an unsafe carrier block pivots',()=>{
    const scenarios = ['strong','weak','manual','late','unsafe'] as const;
    const picked=scenarios.map(kind=>{
      const d=stalled(kind==='weak'?58:98,'stack');
      if(kind==='unsafe') d.allies[0]!.hp=12;
      for(let i=0;i<150;i++) d.step(15+i*FIXED_DT,kind==='manual',kind==='late'?24.9:80);
      return d.plan.targetSite!==d.from;
    });
    expect(picked).toEqual([true,false,false,false,false]);
  });
});
