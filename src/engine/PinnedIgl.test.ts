import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { TeamRosterSidebar } from '../components/broadcast/TeamRosterSidebar';
import { carryDynastyRosters, moveDynastyPlayer } from '../store/dynasty';
import { MAPS_BY_ID, TEAMS_BY_ID } from '../data';
import { loadCareerSnapshot, saveCareerSnapshot } from '../store/storage';
import { useCareerStore } from '../store/useCareerStore';
import type { Team } from '../types';
import { KILL_CREDIT_REWARD } from './EconomyManager';
import { iglBuyOrder } from './IglCalls';
import { getTeamIgl, getTeamIglStats, pinTeamIgl } from './IglModifiers';
import { MatchSimulator } from './SimulationLoop';
import { TacticalAI } from './TacticalAI';
import { UtilitySystem } from './UtilitySystem';

const get = useCareerStore.getState;
const xlg = TEAMS_BY_ID.xlg!;
const edg = TEAMS_BY_ID.edg!;
const captain = xlg.roster.find(p => !p.isIgl)!;
const home = { ...xlg, designatedIglId: captain.id };
const away = { ...edg, designatedIglId: edg.roster.find(p => !p.isIgl)!.id };
function start(teamA = home, roundNumber = 1) {
  let seed = 26;
  return new MatchSimulator({
    teamA, teamB: away, matchId: 'test-igl', mapOrder: ['haven', 'bind', 'lotus'],
    bestOf: 3, controlledSide: 'A',
    initialScore: { roundNumber, teamARounds: Math.floor((roundNumber - 1) / 2), teamBRounds: Math.floor(roundNumber / 2) },
    rng: () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296,
  });
}

describe('固定指挥 / 存档、真实回合与交接', () => {
  it('旧档按原指挥初始化，重选存档后不顶回，替换其他队员不换人，指挥离队才提示递补', async () => {
    get().startNewCareer('xlg', 'pinned-old-source');
    await get().saveCurrentCareer();
    const old = structuredClone((await loadCareerSnapshot('pinned-old-source'))!);
    old.slotId = 'pinned-old-copy';
    for (const team of Object.values(old.teams)) delete team.designatedIglId;
    await saveCareerSnapshot(old);
    expect(await get().loadCareerFromSlot(old.slotId)).toBe(true);
    const own = () => get().teams.xlg!;
    expect(own().designatedIglId).toBe(xlg.roster.find(p => p.isIgl)!.id);
    expect(Object.values(get().teams).every(t => t.roster.some(p => p.id === t.designatedIglId))).toBe(true);
    expect(get().designateIgl('unknown')).toBe(false);
    expect(get().designateIgl(captain.id)).toBe(true);
    expect(own().roster).toEqual(old.teams.xlg!.roster);
    await get().saveCurrentCareer();
    expect(await get().loadCareerFromSlot(old.slotId)).toBe(true);
    expect(getTeamIgl(own())?.id).toBe(captain.id);
    const other = own().roster.find(p => !p.isIgl && p.id !== captain.id)!;
    expect(get().tradeDynastyStarter(other.id, 'edg', edg.roster[0]!.id)).toBe(true);
    expect(get().iglNotice).toBeUndefined();
    expect(getTeamIgl(own())?.id).toBe(captain.id);
    expect(get().tradeDynastyStarter(captain.id, 'edg', edg.roster[1]!.id)).toBe(true);
    expect(get().iglNotice).toContain('顺位接任');
    expect(own().designatedIglId).not.toBe(captain.id);
    expect(own().roster.some(p => p.id === own().designatedIglId)).toBe(true);
    expect(old.teams.xlg!.designatedIglId).toBeUndefined();
  });

  it('下放至第六人时递补，不改源数据，首发打乱顺序也不重新选举', () => {
    const team = pinTeamIgl({ ...home, roster: [...home.roster].reverse() });
    expect(team.designatedIglId).toBe(captain.id);
    const swapped = pinTeamIgl({ ...home,
      roster: [...home.roster.filter(p => p.id !== captain.id), edg.roster[0]!, captain] });
    expect(swapped.designatedIglId).not.toBe(captain.id);
    expect(home.designatedIglId).toBe(captain.id);
  });

  it('历史赛季跨年保留本人，即使赛季前缀和选手 ID 变了', () => {
    const annual = { ...xlg, id: 'hist-2027:xlg' };
    const next = carryDynastyRosters({ xlg: home }, { [annual.id]: annual }, annual.id)[annual.id]!;
    expect(next.designatedIglId).toBe(moveDynastyPlayer(captain, annual.id).id);
    expect(getTeamIgl(next)?.handle).toBe(captain.handle);
  });

  it('实况两侧阵营标注与选手卡均只认一位锁定指挥', () => {
    const snap = start().getSnapshot();
    for (const side of ['A', 'B'] as const) {
      const team = side === 'A' ? snap.teamA : snap.teamB;
      const html = renderToStaticMarkup(createElement(TeamRosterSidebar, {
        team, side, players: snap.players.filter(p => p.teamSide === side),
        attackingSide: 'A', povPlayerId: null, onSelectPov: () => {},
      }));
      expect(html).toContain('👑 ' + getTeamIgl(team)!.handle);
      expect(html.match(/data-igl="true"/g)).toHaveLength(1);
      expect(html).toContain('data-testid="roster-player-' + team.designatedIglId + '" data-igl="true"');
    }
  });

  it('双方固定进局，手动覆盖经读档仍生效，换边后的下一回合交回', () => {
    const sim = start(home, 12);
    expect(sim.getSnapshot().iglCall).toContain(captain.handle + ' 呼叫');
    sim.setTeamTactic('A', 'EXECUTE_A');
    const restored = MatchSimulator.restore(JSON.parse(JSON.stringify(sim.exportSessionState(true))));
    expect(restored.getSnapshot().iglCall).toContain('教练接管');
    expect(restored.getSnapshot().teamTactic).toBe('EXECUTE_A');
    restored.fastForwardRound();
    const next = restored.getSnapshot();
    expect(next.round.roundNumber).toBe(13);
    expect(next.round.attackingSide).toBe('B');
    expect(next.iglCall).toContain(captain.handle + ' 呼叫');
    expect(next.teamA.designatedIglId).toBe(captain.id);
    expect(next.teamB.designatedIglId).toBe(away.designatedIglId);
    expect(next.teamTactic).toBe('DEFAULT');
  });

  it('白板只接管当前回合，下一回合重新启用指挥', () => {
    const sim = start();
    const board = sim.getWhiteboard()!;
    const { playerId, agentId } = board.players[0]!;
    const way = MAPS_BY_ID.haven.navNodes.find(n => n.id === 'a-long')!.position;
    expect(sim.setWhiteboard({ ...board, orders: [{ playerId, agentId, route: [way], marks: [] }] })).toBeNull();
    sim.skipBuyPhase();
    sim.stepFixedTick();
    expect(sim.getSnapshot().iglCall).toContain('教练接管');
    sim.fastForwardRound();
    expect(sim.getSnapshot().iglCall).toContain(captain.handle + ' 呼叫');
  });
});

// Identical live lineups; only the callers' reading and timing vary.
function drill(value: number, lost = false) {
  const { players, map } = start().getSnapshot();
  const ai = new TacticalAI(), utilities = new UtilitySystem();
  const stats = (team: Team) => ({ ...getTeamIglStats(team), reading: value, calling: value });
  const plan = ai.initRound({
    map, players, attackingSide: 'A', roundNumber: 6, rng: () => 0.5,
    rosterById: Object.fromEntries([...home.roster, ...away.roster].map(p => [p.id, p])),
    captains: { A: stats(home), B: stats(away) },
    overrideTargets: { targetSite: 'A', secondarySite: 'C', defaultDurationSec: 10 },
  });
  const center = map.siteZones.find(z => z.site === 'A')!.center;
  if (lost) players.find(p => p.playerId === captain.id)!.alive = false;
  const step = (roundTimeSec: number, manual = false) => ai.step({
    dt: 1 / 60, map, players, attackingSide: 'A', utilities,
    phaseTimeRemainingSec: 80, roundTimeSec, spikePlanted: false, spikeSite: null,
    spikePosition: null, spikeTimerSec: 0, tacticalMarkers: [], coachOverrides: { A: manual },
  });
  return { ai, plan, center, step, players };
}

describe('固定指挥 / 实战响应', () => {
  it('只根据三名存活者的近期情报转点，强者能赶上更多窗口，手动战术不可被擅改', () => {
    const rotate = (skill: number, at: number, count = 3, manual = false) => {
      const { ai, plan, center, step } = drill(skill);
      for (const p of edg.roster.slice(0, count)) ai.recordKnownEnemy('A', p.id, center, at);
      step(at, manual);
      if (plan.targetSite === 'C') expect(ai.getIglCall('A', true)).toContain('避开重防');
      return plan.targetSite === 'C';
    };
    const sweep = (skill: number) => [5, 6, 7, 8, 9].filter(t => rotate(skill, t)).length;
    expect(sweep(96)).toBeGreaterThan(sweep(64));
    expect(rotate(96, 6, 2)).toBe(false);
    expect(rotate(96, 6, 3, true)).toBe(false);
  });

  it('前点有真实情报时，高阅读更早进入协同回防状态，未发现敌人时不泄露进攻目标', () => {
    const rotate = (value: number, seen: boolean) => {
      const { ai, center, step, players } = drill(value);
      if (seen) ai.recordKnownEnemy('B', captain.id, center, 5);
      step(5);
      step(5.25);
      return players.some(p => p.teamSide === 'B' && p.intentLabel?.includes('收到情报'));
    };
    expect(rotate(96, true)).toBe(true);
    expect(rotate(64, true)).toBe(false);
    expect(rotate(96, false)).toBe(false);
  });

  it('爆弹、首进、补枪窗口随评分缩短；早亡后同队余下回合协同回落', () => {
    const execute = (value: number, lost = false) => {
      const { plan, step, players, center } = drill(value, lost);
      const scout = players.find(p => p.teamSide === 'A' && p.playerId !== captain.id)!;
      plan.executeStartSec = 3;
      let flash = -1, entry = -1;
      for (let tick = 0; tick <= 120; tick++) {
        scout.position = { ...center };
        step(3 + tick / 60);
        if (flash < 0 && plan.executeFlashThrown) flash = tick;
        if (entry < 0 && plan.executeEntryLaunched) entry = tick;
        if (plan.executeTradeLaunched) return { flash, entry, trade: tick };
      }
      throw new Error('no trade');
    };
    const high = execute(96), low = execute(64), lost = execute(96, true);
    expect(high.flash).toBeGreaterThan(0);
    expect(high.entry).toBeGreaterThan(high.flash);
    expect(high.entry - high.flash).toBeLessThan(low.entry - low.flash);
    expect(high.trade - high.entry).toBeLessThan(low.trade - low.entry);
    expect(high.trade).toBeLessThan(lost.trade);
  });

  it('边际强起与控经济受指挥风格影响，但尊重手动购买、关键局与 $200 奖励', () => {
    const { players } = drill(95);
    const params = { players: players.slice(0, 5).map(p => ({ ...p, credits: 2800, weaponId: 'classic' })),
      roundNumber: 7, ownScore: 2, oppScore: 4, lossStreak: 1, wonPreviousRound: false };
    const tempo = { ...getTeamIglStats(home), calling: 95, reading: 80 };
    expect(iglBuyOrder(tempo, params)).toBe('FORCE_BUY');
    expect(iglBuyOrder(tempo, { ...params, players: params.players.map(
      p => ({ ...p, alive: false, weaponId: 'vandal' })) })).toBe('FORCE_BUY');
    expect(iglBuyOrder(tempo, { ...params, overrideOrder: 'ECO' })).toBe('ECO');
    expect(iglBuyOrder(tempo, { ...params, roundNumber: 12 })).toBe('AUTO');
    expect(iglBuyOrder({ ...tempo, calling: 80, reading: 95 }, { ...params,
      players: params.players.map(p => ({ ...p, credits: 3100 })), ownScore: 4, oppScore: 2 })).toBe('HALF_BUY');
    expect(KILL_CREDIT_REWARD).toBe(200);
  });
});
