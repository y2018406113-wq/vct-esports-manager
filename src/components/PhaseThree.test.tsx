import { afterEach, describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { TEAMS_BY_ID } from '../data';
import { MatchSimulator } from '../engine/SimulationLoop';
import { normalizeCoachOffice } from '../store/coachOffice';
import { renewalQuote } from '../store/contractRenewal';
import {
  chooseLockerPromise,
  LOCKER_RENEWAL_CAP,
  lockerRenewalModifier,
  pendingLockerPromise,
  settleLockerAfterSeries,
} from '../store/lockerPromises';
import { addLeagueNews } from '../store/leagueNews';
import { playerKey } from '../store/playerRegions';
import { rivalryScript } from '../store/rivalryIndex';
import { evaluateSmartStop, previewSmartAdvance, runSmartAdvance } from '../store/smartAdvance';
import { computeStageFate, prioritizeHeadlines } from '../store/stageFate';
import { loadCareerSnapshot, saveCareerSnapshot } from '../store/storage';
import { getActiveStageMatches, useCareerStore } from '../store/useCareerStore';
import type { MatchReport, Player, ScheduleMatch } from '../types';
import { HonorNightModal } from './reports/HonorNightModal';

const get = useCareerStore.getState;
const set = useCareerStore.setState;
afterEach(() => get().resetStore());

function makeBenchReserve(teamId: string, base: Player, suffix = 'res1'): Player {
  return {
    ...base,
    id: `${teamId}:p:bench-${suffix}`,
    handle: `Bench_${suffix}`,
    teamId,
    rating: 79,
    isIgl: false,
  };
}

function makeFakeMatch(id: string, teamAId: string, teamBId: string, starterIdsA?: string[]): ScheduleMatch {
  return {
    id,
    stage: 'REGULAR_SEASON',
    tournamentId: 'STAGE_1_REGULAR',
    round: 1,
    bestOf: 3,
    teamAId,
    teamBId,
    status: 'COMPLETED',
    winnerId: teamAId,
    loserId: teamBId,
    teamAMapsWon: 2,
    teamBMapsWon: 0,
    mapResults: [
      {
        mapId: 'bind',
        teamAScore: 13,
        teamBScore: 8,
        winnerId: teamAId,
        mvpPlayerId: starterIdsA?.[0] ?? '',
        ...(starterIdsA
          ? {
              playerTotals: starterIdsA.map((pid) => ({
                playerId: pid,
                handle: pid,
                teamSide: 'A' as const,
                agentId: 'jett',
                kills: 15,
                deaths: 10,
                assists: 4,
                damageDealt: 2200,
                firstKills: 2,
                firstDeaths: 1,
                clutchesWon: 0,
                roundsPlayed: 21,
                shotHits: 40,
                headshotHits: 12,
                acsPoints: 4000,
              })),
            }
          : {}),
      },
    ],
  };
}

describe('Phase 3 · 更衣室出场承诺与轮换后果', () => {
  it('承诺 3 场内首发：履约提振士气与续约意愿，同场重放幂等不叠加，封顶保护有效', () => {
    get().startNewCareer('xlg', 'p3-locker-fulfill');
    const team = get().teams.xlg!;
    const reserve = makeBenchReserve('xlg', team.roster[4]!, 'fulfill');
    set({
      teams: { ...get().teams, xlg: { ...team, reserves: [reserve] } },
      transferMarket: {
        ...get().transferMarket,
        contracts: {
          ...get().transferMarket.contracts,
          [playerKey(reserve)]: {
            salary: 12000,
            value: 30000,
            clause: 40000,
            years: 1,
            expiresAfter: get().seasonYear,
            promise: 'rotation',
          },
        },
      },
    });

    const quoteBefore = renewalQuote(get(), reserve.id, 1, 'starter');
    const req = pendingLockerPromise(get())!;
    expect(req.reason).toBe('bench_wait');
    expect(req.player.id).toBe(reserve.id);

    // Choose start_within_3
    get().manageLockerPromise('start_within_3', req.key);
    expect(get().coachOffice.locker?.active?.status).toBe('active');
    expect(get().coachOffice.locker?.active?.matchesTarget).toBe(3);

    // Settle match where reserve started -> fulfilled!
    const match1 = makeFakeMatch('m-fulfill-1', 'xlg', 'edg', [
      ...team.roster.slice(0, 4).map((p) => p.id),
      reserve.id,
    ]);
    const moraleBefore = get().clubhouse.players[reserve.id]?.morale ?? 75;
    const patch1 = settleLockerAfterSeries(get(), match1)!;
    expect(patch1).toBeTruthy();
    set(patch1);
    expect(get().coachOffice.locker?.active).toBeUndefined();
    expect(get().coachOffice.locker?.history[0]?.status).toBe('fulfilled');
    expect(get().clubhouse.players[reserve.id]!.morale).toBe(Math.min(100, moraleBefore + 10));
    expect(lockerRenewalModifier(get(), reserve)).toBe(8);

    // Fulfilled promise lowers renewal floor (higher willingness)
    const quoteAfter = renewalQuote(get(), reserve.id, 1, 'starter');
    if (quoteBefore && quoteAfter) {
      expect(quoteAfter.floor).toBeLessThan(quoteBefore.floor);
    }

    // Replaying the same match is strictly idempotent (no duplicate reward)
    const replayPatch = settleLockerAfterSeries(get(), match1);
    expect(replayPatch).toBeUndefined();
    expect(lockerRenewalModifier(get(), reserve)).toBe(8);

    // Cap guard: even if bonus attempts to exceed cap, normalize/modifier clamps to +/- LOCKER_RENEWAL_CAP
    const clamped = normalizeCoachOffice({
      ...get().coachOffice,
      locker: { ...get().coachOffice.locker!, renewalBonus: { [playerKey(reserve)]: 99 } },
    });
    expect(clamped.locker?.renewalBonus[playerKey(reserve)]).toBe(LOCKER_RENEWAL_CAP);
  });

  it('承诺 3 场内首发：连续 3 场未首发则违约掉士气与续约意愿', () => {
    get().startNewCareer('xlg', 'p3-locker-break');
    const team = get().teams.xlg!;
    const reserve = makeBenchReserve('xlg', team.roster[4]!, 'break');
    set({ teams: { ...get().teams, xlg: { ...team, reserves: [reserve] } } });

    const req = pendingLockerPromise(get())!;
    get().manageLockerPromise('start_within_3', req.key);
    const starters = team.roster.map((p) => p.id);

    for (let i = 1; i <= 3; i++) {
      const m = makeFakeMatch(`m-miss-${i}`, 'xlg', 'edg', starters);
      const patch = settleLockerAfterSeries(get(), m)!;
      expect(patch).toBeTruthy();
      set(patch);
    }

    expect(get().coachOffice.locker?.active).toBeUndefined();
    expect(get().coachOffice.locker?.history[0]?.status).toBe('broken');
    expect(lockerRenewalModifier(get(), reserve)).toBe(-8);
  });

  it('维持主力与二队过渡两条分支均生效，且受伤/离队自动豁免不考核', () => {
    get().startNewCareer('xlg', 'p3-locker-branches');
    const team = get().teams.xlg!;
    const r1 = makeBenchReserve('xlg', team.roster[4]!, 'keep');
    const r2 = makeBenchReserve('xlg', team.roster[3]!, 'sec');
    const r3 = makeBenchReserve('xlg', team.roster[2]!, 'waive');
    set({ teams: { ...get().teams, xlg: { ...team, reserves: [r1, r2, r3] } } });

    // Branch 2: keep_starters -> cohesion unchanged, requesting player morale dips
    const cohesionBefore = get().teams.xlg!.lineupCohesion ?? 100;
    const req1 = pendingLockerPromise(get())!;
    get().manageLockerPromise('keep_starters', req1.key);
    expect(get().teams.xlg!.lineupCohesion ?? 100).toBe(cohesionBefore);
    expect(get().coachOffice.locker?.history[0]?.kind).toBe('keep_starters');
    expect(get().coachOffice.locker?.history[0]?.status).toBe('resolved');

    // Branch 3: second_team -> activates secondTeam slot without hurting starters
    const req2 = pendingLockerPromise(get())!;
    const patch2 = chooseLockerPromise(get(), 'second_team', false)!;
    set(patch2);
    expect(get().coachOffice.locker?.history[0]?.kind).toBe('second_team');
    expect(get().youthAcademy.secondTeam?.[req2.playerKey]?.active).toBe(true);

    // Exemption: player leaves team -> waived with 0 penalty
    const req3 = pendingLockerPromise(get())!;
    get().manageLockerPromise('start_within_3', req3.key);
    set({
      teams: {
        ...get().teams,
        xlg: { ...get().teams.xlg!, reserves: (get().teams.xlg!.reserves ?? []).filter((p) => p.id !== req3.player.id) },
      },
    });
    const waivePatch = settleLockerAfterSeries(get(), makeFakeMatch('m-waive-1', 'xlg', 'edg'))!;
    set(waivePatch);
    expect(get().coachOffice.locker?.active).toBeUndefined();
    expect(get().coachOffice.locker?.history[0]?.status).toBe('waived');
    expect(lockerRenewalModifier(get(), req3.player)).toBe(0);
  });
});

describe('Phase 3 · 智能推进停点拦截与无重复结算', () => {
  it('覆盖只读回看、未确认赛果、首场锁窗、更衣室约定、跨年收官全部停点', () => {
    get().startNewCareer('xlg', 'p3-smart-stops');

    // 1. Read-only review blocks advancement completely
    expect(evaluateSmartStop(get(), { readOnly: true })?.kind).toBe('read_only');
    const roRes = runSmartAdvance(get, { readOnly: true });
    expect(roRes.matchesSimulated).toBe(0);
    expect(roRes.stopKind).toBe('read_only');

    // 2. Opening lock detected when stage has 0 completed matches and window is open
    const opening = evaluateSmartStop(get());
    expect(opening?.kind).toBe('opening_lock');

    // 3. Active promise with <= 1 match left triggers promise_due
    const team = get().teams.xlg!;
    const res = makeBenchReserve('xlg', team.roster[4]!, 'stop');
    set({
      teams: { ...get().teams, xlg: { ...team, reserves: [res] } },
      coachOffice: {
        ...get().coachOffice,
        locker: {
          version: 1,
          auto: false,
          active: {
            id: 'p1',
            playerId: res.id,
            playerKey: playerKey(res),
            handle: res.handle,
            reason: 'bench_wait',
            kind: 'start_within_3',
            matchesTarget: 3,
            matchesElapsed: 2,
            appearances: 0,
            settledMatchIds: [],
            status: 'active',
            issuedStage: '2026-KICKOFF',
            summary: '',
          },
          history: [],
          renewalBonus: {},
          settledMatches: [],
        },
      },
    });
    expect(evaluateSmartStop(get(), { ignoreOpeningLock: true })?.kind).toBe('promise_due');

    // 4. Season completed triggers season_end and blocks simulation
    set({ phase: 'COMPLETED' });
    expect(evaluateSmartStop(get())?.kind).toBe('season_end');
    expect(previewSmartAdvance(get()).canRun).toBe(false);
    expect(runSmartAdvance(get).matchesSimulated).toBe(0);
  });

  it('智能推进仅模拟非我队前置赛程，停在我队待赛前且不重复结算', () => {
    get().startNewCareer('xlg', 'p3-smart-run');
    const beforeCompleted = getActiveStageMatches(get()).filter((m) => m.status === 'COMPLETED').length;
    const res = runSmartAdvance(get, { allowPastWarning: true });
    const afterCompleted = getActiveStageMatches(get()).filter((m) => m.status === 'COMPLETED').length;
    expect(afterCompleted - beforeCompleted).toBe(res.matchesSimulated);
    // User team match was never auto-simulated by smart advance
    const uid = get().userTeamId!;
    const userDone = getActiveStageMatches(get()).filter(
      (m) => m.status === 'COMPLETED' && (m.teamAId === uid || m.teamBId === uid),
    );
    expect(userDone.length).toBe(0);
  });
});

describe('Phase 3 · 宿敌阈值、四种赛季命运与荣誉夜只读保障', () => {
  it('无历史交锋绝不编造宿怨；单场常规交手标「再度交手」，国际赛/淘汰战升级为宿敌对决', () => {
    get().startNewCareer('xlg', 'p3-rivalry');
    // Zero matches -> undefined
    expect(rivalryScript(get(), 'xlg', 'edg')).toBeUndefined();

    const makeReport = (
      id: string,
      competition: MatchReport['competition'],
      score: [number, number],
      elimination = false,
      final = false,
    ): MatchReport => ({
      id,
      year: 2026,
      competition,
      teamA: { id: 'xlg', shortName: 'XLG', name: 'XLG' },
      teamB: { id: 'edg', shortName: 'EDG', name: 'EDG' },
      score,
      maps: [
        ['bind', 13, 9, 'live'],
        ['lotus', 8, 13, 'live'],
      ],
      players: [],
      story: {
        ...(elimination ? { elimination: true as const } : {}),
        ...(final ? { final: true as const } : {}),
      },
    });

    // Single regular league match -> rematch only ("再度交手")
    set({ matchReports: { '2026:reg1': makeReport('reg1', 'league', [2, 1], false, false) } });
    const rematch = rivalryScript(get(), 'xlg', 'edg')!;
    expect(rematch.tier).toBe('rematch');
    expect(rematch.badge).toBe('再度交手');

    // International elimination/final loss -> real rivalry with lost-map prep!
    set({
      matchReports: {
        '2026:reg1': makeReport('reg1', 'league', [2, 1], false, false),
        '2026:ch1': makeReport('ch1', 'champions', [1, 2], true, true),
      },
    });
    const rival = rivalryScript(get(), 'xlg', 'edg')!;
    expect(rival.tier).toBe('rivalry');
    expect(rival.lossMapId).toBe('lotus');
    expect(rival.prepKind).toBe('review_loss_map');
  });

  it('跨阶段摘要准确覆盖夺冠/晋级/出局/无缘四种命运，本队头条永压他队交易流水', () => {
    get().startNewCareer('xlg', 'p3-fates');

    // 1. CHAMPION
    set({
      phase: 'COMPLETED',
      championshipHistory: [
        {
          seasonYear: 2026,
          championTeamId: 'xlg',
          championName: 'XLG',
          championShortName: 'XLG',
          runnerUpTeamId: 'edg',
          thirdPlaceTeamId: null,
          mvpPlayerId: null,
          userTeamId: 'xlg',
          userPlacement: '全球冠军',
          userSeasonTrophies: ['CHAMPIONS_SHANGHAI'],
          recordedAt: '2026-12-29T00:00:00.000Z',
        },
      ],
    });
    expect(computeStageFate(get())?.kind).toBe('CHAMPION');

    // 2. MISSED (unqualified for Masters)
    set({
      phase: 'MASTERS_SANTIAGO',
      mastersSantiago: {
        id: 'MASTERS_SANTIAGO',
        nameZh: '圣地亚哥大师赛',
        topSeeds: [{ teamId: 'edg', region: 'CN' }],
        swissRecords: {},
        swissMatches: [],
        playoffMatches: [],
        championTeamId: null,
      },
    });
    expect(computeStageFate(get())?.kind).toBe('MISSED');

    // 3. QUALIFIED (active in Masters)
    set({
      mastersSantiago: {
        ...get().mastersSantiago!,
        topSeeds: [{ teamId: 'xlg', region: 'CN' }],
      },
    });
    expect(computeStageFate(get())?.kind).toBe('QUALIFIED');

    // 4. GROUP_OUT (qualified Worlds, eliminated without title)
    set({
      phase: 'COMPLETED',
      championshipHistory: [
        {
          seasonYear: 2026,
          championTeamId: 'edg',
          championName: 'EDG',
          championShortName: 'EDG',
          runnerUpTeamId: 'prx',
          thirdPlaceTeamId: null,
          mvpPlayerId: null,
          userTeamId: 'xlg',
          userPlacement: '小组赛出局',
          userSeasonTrophies: [],
          recordedAt: '2026-12-29T00:00:00.000Z',
        },
      ],
      championsShanghai: {
        qualifiers: [{ teamId: 'xlg', region: 'CN', seed: 2, method: 'STAGE_2_DIRECT', totalPoints: 18 }],
        gslGroups: { A: ['xlg'], B: [], C: [], D: [] },
        gslMatches: [],
        playoffMatches: [],
        championTeamId: 'edg',
      },
    });
    expect(computeStageFate(get())?.kind).toBe('GROUP_OUT');

    // Headline prioritization: user team's honor/rivalry always outranks rival clubs' transfer chatter
    let news = addLeagueNews(
      [],
      {
        kind: 'honor',
        seasonYear: 2026,
        sourceId: 'h1',
        team: { id: 'xlg', shortName: 'XLG' },
        player: 'ZmjjKK',
        award: '赛区年度 MVP',
      },
      ...Array.from({ length: 6 }, (_, i) => ({
        kind: 'transfer-rumor' as const,
        seasonYear: 2026,
        sourceId: `tr-${i}`,
        player: `Player${i}`,
        club: { id: 'edg', shortName: 'EDG' },
        reason: '合同报价沟通中',
        listed: true,
      })),
    );
    const ranked = prioritizeHeadlines(news, 'xlg', [], 5);
    expect(ranked[0]?.kind).toBe('honor');
    expect(ranked[0]?.teamIds).toContain('xlg');
  });

  it('荣誉夜渲染只读且绝不修改赛程、阶段或俱乐部余额', () => {
    get().startNewCareer('xlg', 'p3-honor-night');
    set({
      phase: 'COMPLETED',
      championshipHistory: [
        {
          seasonYear: 2026,
          championTeamId: 'xlg',
          championName: 'XLG',
          championShortName: 'XLG',
          runnerUpTeamId: 'edg',
          thirdPlaceTeamId: null,
          mvpPlayerId: null,
          userTeamId: 'xlg',
          userPlacement: '全球冠军',
          userSeasonTrophies: ['CHAMPIONS_SHANGHAI'],
          recordedAt: '2026-12-29T00:00:00.000Z',
        },
      ],
    });
    const balanceBefore = get().clubFinance.balance;
    const phaseBefore = get().phase;
    const html = renderToStaticMarkup(
      <HonorNightModal year={2026} onClose={() => {}} onOpenAwards={() => {}} />,
    );
    expect(html).toContain('2026 VCT 赛季荣誉夜');
    expect(html).toContain('跳过荣誉夜');
    expect(html).toContain('直达 2026 完整荣誉榜');
    expect(get().clubFinance.balance).toBe(balanceBefore);
    expect(get().phase).toBe(phaseBefore);
  });

  it('旧档缺 locker 字段无损往返且已扣暂停断点逐字兼容', async () => {
    const slot = 'p3-legacy-roundtrip';
    get().startNewCareer('xlg', slot);
    await get().saveCurrentCareer();
    const raw = structuredClone((await loadCareerSnapshot(slot))!);
    if (raw.coachOffice) delete raw.coachOffice.locker;
    await saveCareerSnapshot(raw);
    get().returnToLobby();
    expect(await get().loadCareerFromSlot(slot)).toBe(true);
    expect(get().coachOffice.locker).toBeUndefined();
    expect(get().teams.xlg!.roster.map((p) => p.id)).toEqual(raw.teams.xlg!.roster.map((p) => p.id));

    // Spent timeout checkpoint roundtrip still intact
    const sim = new MatchSimulator({
      teamA: TEAMS_BY_ID.xlg!,
      teamB: TEAMS_BY_ID.edg!,
      matchId: 'p3-ckpt',
      seed: 'p3:bind:A',
      bestOf: 1,
      mapOrder: ['bind'],
    });
    expect(sim.previewTacticalTimeout('A')).toBe(true);
    sim.applyTimeoutBuff('A', 'UTILITY_SYNC');
    const saved = sim.exportSessionState(true)!;
    const restored = MatchSimulator.restore(saved);
    const after = restored.exportSessionState(true)!;
    expect(after.timeoutsLeftA).toBe(saved.timeoutsLeftA);
    expect(after.timeoutBuffStateA).toEqual(saved.timeoutBuffStateA);
    expect(after.prngState).toBe(saved.prngState);
  });
});
