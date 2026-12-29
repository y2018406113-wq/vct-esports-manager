import type { CareerPhase, ScheduleMatch, StandingRow } from '../types';
import { expiringPlayers } from './contractRenewal';
import { pendingLockerPromise } from './lockerPromises';
import { lineupNotice, transferWindow } from './transferWindow';
import { getActiveStageMatches, type CareerState, type CareerStore } from './useCareerStore';

export type SmartStopKind =
  | 'read_only'
  | 'live_pending'
  | 'season_end'
  | 'lineup_shortage'
  | 'opening_lock'
  | 'contract_due'
  | 'promise_due'
  | 'elimination_or_final'
  | 'user_match_ready'
  | 'not_qualified'
  | 'stage_complete';

export interface SmartStop {
  kind: SmartStopKind;
  blocking: boolean;
  title: string;
  detail: string;
  matchId?: string;
  opponentName?: string;
}

export interface SmartAdvancePreview {
  stopNow: SmartStop | null;
  willSimulateCount: number;
  nextStopTitle: string;
  nextStopDetail: string;
  missedNotice: string;
  canRun: boolean;
}

export interface SmartAdvanceSummary {
  mode: 'smart' | 'stage';
  matchesSimulated: number;
  userMatches: Array<{ matchId: string; opponent: string; won: boolean; score: string }>;
  stopKind: SmartStopKind;
  stopTitle: string;
  stopDetail: string;
  rankBefore?: number;
  rankAfter?: number;
  phaseBefore: CareerPhase;
  phaseAfter: CareerPhase;
}

function userPendingMatches(s: CareerState): ScheduleMatch[] {
  const uid = s.userTeamId;
  if (!uid) return [];
  return getActiveStageMatches(s)
    .filter((m) => m.status === 'PENDING' && m.teamAId && m.teamBId && (m.teamAId === uid || m.teamBId === uid))
    .sort((a, b) => a.round - b.round);
}

function opponentOf(s: CareerState, m: ScheduleMatch): string {
  const otherId = m.teamAId === s.userTeamId ? m.teamBId : m.teamAId;
  return (otherId && s.teams[otherId]?.shortName) || otherId || '待定对手';
}

function isHighStakesMatch(s: CareerState, m: ScheduleMatch): boolean {
  if (m.bracketSlot === 'GF' || m.bracketSlot === 'UB_F' || m.bracketSlot === 'LB_F' || m.bracketSlot === 'GSL_DEC' || m.bracketSlot === 'GSL_ELIM') {
    return true;
  }
  if (
    s.phase === 'STAGE_1_PLAYOFFS' ||
    s.phase === 'STAGE_2_PLAYOFFS' ||
    s.phase === 'MASTERS_SANTIAGO' ||
    s.phase === 'MASTERS_LONDON' ||
    s.phase === 'CHAMPIONS_SHANGHAI'
  ) {
    return m.stage === 'PLAYOFFS' || Boolean(m.bracketSlot && m.bracketSlot.startsWith('LB_'));
  }
  // Regular season final week or near cutoff is a qualification decider
  if (s.phase === 'STAGE_1_REGULAR' || s.phase === 'STAGE_2_REGULAR') {
    const all = getActiveStageMatches(s);
    const maxRound = all.reduce((mx, row) => Math.max(mx, row.round), 1);
    return m.round >= maxRound;
  }
  return false;
}

function userParticipatesInPhase(s: CareerState): boolean {
  const uid = s.userTeamId;
  if (!uid) return false;
  if (s.phase === 'MASTERS_SANTIAGO' && s.mastersSantiago) {
    return (
      s.mastersSantiago.topSeeds.some((q) => q.teamId === uid) ||
      Boolean(s.mastersSantiago.swissRecords[uid])
    );
  }
  if (s.phase === 'MASTERS_LONDON' && s.mastersLondon) {
    return (
      s.mastersLondon.topSeeds.some((q) => q.teamId === uid) ||
      Boolean(s.mastersLondon.swissRecords[uid])
    );
  }
  if (s.phase === 'CHAMPIONS_SHANGHAI' && s.championsShanghai) {
    return s.championsShanghai.qualifiers.some((q) => q.teamId === uid);
  }
  const matches = getActiveStageMatches(s);
  return matches.some((m) => m.teamAId === uid || m.teamBId === uid);
}

/**
 * Pure read-only stop inspector. Never mutates store or RNG.
 */
export function evaluateSmartStop(
  s: CareerState,
  opts: { readOnly?: boolean; ignoreOpeningLock?: boolean; ignoreUserMatch?: boolean } = {},
): SmartStop | null {
  if (opts.readOnly) {
    return {
      kind: 'read_only',
      blocking: true,
      title: '只读回看模式',
      detail: '当前正在查看历史阶段或非活跃赛程，智能推进已安全拦截，不会改动存档。',
    };
  }
  if (s.activeLiveMatch || s.activeChallengersMatch) {
    return {
      kind: 'live_pending',
      blocking: true,
      title: '存在未确认赛果',
      detail: '当前有进行中或待确认复盘的实况比赛，请先结算本场再推进赛程。',
    };
  }
  if (s.phase === 'COMPLETED' || s.phase === 'OFFSEASON' || s.historical?.dynasty?.offseason) {
    return {
      kind: 'season_end',
      blocking: true,
      title: '跨年 / 休赛期停点',
      detail: '本赛季正赛已收官，请先查看赛季荣誉夜、处理到期合同并手动开启下赛季。',
    };
  }
  const lineupErr = lineupNotice(s);
  if (lineupErr) {
    return {
      kind: 'lineup_shortage',
      blocking: true,
      title: '首发阵容未满编',
      detail: lineupErr,
    };
  }

  const team = s.userTeamId ? s.teams[s.userTeamId] : undefined;
  const activeMatches = getActiveStageMatches(s);
  const completedInStage = activeMatches.filter((m) => m.status === 'COMPLETED').length;
  const pendingAll = activeMatches.filter((m) => m.status === 'PENDING' && m.teamAId && m.teamBId);
  const pendingUser = userPendingMatches(s);

  // Opening lock warning: before first match of a stage while transfer window is still open
  if (!opts.ignoreOpeningLock && completedInStage === 0 && pendingAll.length > 0 && transferWindow(s).open) {
    return {
      kind: 'opening_lock',
      blocking: false,
      title: '首场开打 · 赛程锁窗提醒',
      detail: '本阶段尚未开打且转会窗开放中；推进首场比赛将锁定名单，建议先核对首发与转会。',
    };
  }

  // Locker room appearance promise check (pending or <= 1 match left to fulfill)
  const activePromise = s.coachOffice?.locker?.active;
  if (activePromise && activePromise.status === 'active' && activePromise.matchesTarget - activePromise.matchesElapsed <= 1) {
    return {
      kind: 'promise_due',
      blocking: false,
      title: `更衣室约定考核 · ${activePromise.handle}`,
      detail: `承诺 ${activePromise.handle} 3 场内首发仅剩最后 1 场，请决定是否轮换上场。`,
    };
  }
  if (!s.coachOffice?.locker?.auto && pendingLockerPromise(s)) {
    const req = pendingLockerPromise(s)!;
    return {
      kind: 'promise_due',
      blocking: false,
      title: '更衣室出场约定待决',
      detail: `${req.headline}，请前往教练组决定轮换策略或开启秘书托管。`,
    };
  }

  // Contract expiration notice
  if (team) {
    const due = expiringPlayers(s, team);
    if (due.length > 0 && (s.phase === 'STAGE_2_REGULAR' || s.phase === 'STAGE_2_PLAYOFFS' || s.phase === 'CHAMPIONS_SHANGHAI')) {
      return {
        kind: 'contract_due',
        blocking: false,
        title: `${due.length} 份合同临期`,
        detail: `${due.map((p) => p.handle).join('、')} 合同进入最后一年，请先确认续约安排。`,
      };
    }
  }

  // User team did not qualify for current international tournament
  if (!userParticipatesInPhase(s) && pendingAll.length > 0) {
    return {
      kind: 'not_qualified',
      blocking: false,
      title: '本队未参赛 · 可直接快进',
      detail: '本队未获得本阶段参赛席位，可推进至下一有效阶段或旁观焦点对决。',
    };
  }

  if (pendingAll.length === 0) {
    return {
      kind: 'stage_complete',
      blocking: false,
      title: '当前阶段赛程已完赛',
      detail: '本阶段对阵已全部结算，可切换至下一阶段或季后赛。',
    };
  }

  // Next user match is ready right now
  const nextUser = pendingUser[0];
  if (!opts.ignoreUserMatch && nextUser) {
    const minRound = pendingAll.reduce((mn, m) => Math.min(mn, m.round), nextUser.round);
    if (nextUser.round <= minRound) {
      const foe = opponentOf(s, nextUser);
      if (isHighStakesMatch(s, nextUser)) {
        return {
          kind: 'elimination_or_final',
          blocking: false,
          title: `关键生死战 · vs ${foe}`,
          detail: `即将迎来晋级/淘汰关键轮对阵 ${foe}（BO${nextUser.bestOf}），建议亲临 BP 或实况执教。`,
          matchId: nextUser.id,
          opponentName: foe,
        };
      }
      return {
        kind: 'user_match_ready',
        blocking: false,
        title: `我队下一战就绪 · vs ${foe}`,
        detail: `第 ${nextUser.round} 轮对阵 ${foe}（BO${nextUser.bestOf}）已就绪，可进入 BP 执教或单场模拟。`,
        matchId: nextUser.id,
        opponentName: foe,
      };
    }
  }

  return null;
}

/**
 * Preview where "推进到下一件要我决定的事" will stop and how many non-user matches it will skip.
 */
export function previewSmartAdvance(s: CareerState, opts: { readOnly?: boolean } = {}): SmartAdvancePreview {
  const stopNow = evaluateSmartStop(s, { readOnly: opts.readOnly });
  if (stopNow?.blocking) {
    return {
      stopNow,
      willSimulateCount: 0,
      nextStopTitle: stopNow.title,
      nextStopDetail: stopNow.detail,
      missedNotice: '当前停点已拦截，不会自动结算任何对局。',
      canRun: false,
    };
  }

  const matches = getActiveStageMatches(s);
  const pendingReady = matches
    .filter((m) => m.status === 'PENDING' && m.teamAId && m.teamBId)
    .sort((a, b) => a.round - b.round);

  if (pendingReady.length === 0) {
    return {
      stopNow: stopNow ?? { kind: 'stage_complete', blocking: false, title: '当前阶段已完赛', detail: '请进入下一阶段。' },
      willSimulateCount: 0,
      nextStopTitle: '当前阶段已完赛',
      nextStopDetail: '没有待模拟的赛程。',
      missedNotice: '',
      canRun: false,
    };
  }

  const nextUser = userPendingMatches(s)[0];
  if (!nextUser) {
    const count = pendingReady.length;
    return {
      stopNow,
      willSimulateCount: count,
      nextStopTitle: userParticipatesInPhase(s) ? '本队轮空 / 等待下轮对阵' : '本队未参赛 · 推进本轮',
      nextStopDetail: `将自动模拟其他队伍的 ${Math.min(count, 8)} 场待赛对局，直至我队下一战落位或阶段推进。`,
      missedNotice: '可能错过：他队焦点战实时观赛与手动录入比分。',
      canRun: true,
    };
  }

  const beforeUser = pendingReady.filter(
    (m) => m.id !== nextUser.id && m.teamAId !== s.userTeamId && m.teamBId !== s.userTeamId && m.round <= nextUser.round,
  ).length;
  const foe = opponentOf(s, nextUser);
  const highStakes = isHighStakesMatch(s, nextUser);

  if (stopNow && (stopNow.kind === 'opening_lock' || stopNow.kind === 'promise_due' || stopNow.kind === 'contract_due')) {
    return {
      stopNow,
      willSimulateCount: beforeUser,
      nextStopTitle: stopNow.title,
      nextStopDetail: stopNow.detail,
      missedNotice: beforeUser > 0 ? `若忽略提醒直接推进，将自动模拟 ${beforeUser} 场他队对局并在 vs ${foe} 前停住。` : '建议先处理提醒事项再开赛。',
      canRun: beforeUser > 0,
    };
  }

  if (beforeUser === 0) {
    return {
      stopNow,
      willSimulateCount: 0,
      nextStopTitle: highStakes ? `关键战已就绪 · vs ${foe}` : `我队下一战已就绪 · vs ${foe}`,
      nextStopDetail: `当前已停在我队对阵 ${foe}（第 ${nextUser.round} 轮 · BO${nextUser.bestOf}），可直接进入 BP/观赛或点击单场模拟。`,
      missedNotice: '不会跳过任何我队比赛。',
      canRun: false,
    };
  }

  return {
    stopNow: null,
    willSimulateCount: beforeUser,
    nextStopTitle: highStakes ? `关键生死战 · vs ${foe}` : `我队对阵 ${foe}（第 ${nextUser.round} 轮）`,
    nextStopDetail: `将自动模拟前置 ${beforeUser} 场他队比赛，并在我队 vs ${foe} 开打前安全停住。`,
    missedNotice: '可能错过：期间他队对局的旁观与手动录入；绝不自动跳过我队比赛、续约或更衣室考核。',
    canRun: true,
  };
}

function userRankInStandings(rows: StandingRow[], userTeamId: string | null): number | undefined {
  if (!userTeamId) return undefined;
  return rows.find((r) => r.teamId === userTeamId)?.rank;
}

/**
 * Executes smart advance using ONLY existing store.simulateMatch() — zero parallel settlement path.
 * Never simulates a user team match unless the user explicitly chooses stage fast-forward.
 */
export function runSmartAdvance(
  getStore: () => CareerStore,
  opts: { readOnly?: boolean; allowPastWarning?: boolean; stageStandings?: () => StandingRow[] } = {},
): SmartAdvanceSummary {
  const initial = getStore();
  const phaseBefore = initial.phase;
  const rankBefore = opts.stageStandings ? userRankInStandings(opts.stageStandings(), initial.userTeamId) : undefined;

  const firstStop = evaluateSmartStop(initial, {
    readOnly: opts.readOnly,
    ignoreOpeningLock: opts.allowPastWarning,
  });
  if (firstStop && (firstStop.blocking || !opts.allowPastWarning)) {
    return {
      mode: 'smart',
      matchesSimulated: 0,
      userMatches: [],
      stopKind: firstStop.kind,
      stopTitle: firstStop.title,
      stopDetail: firstStop.detail,
      rankBefore,
      rankAfter: rankBefore,
      phaseBefore,
      phaseAfter: initial.phase,
    };
  }

  let simulated = 0;
  const maxSteps = 24;
  for (let i = 0; i < maxSteps; i++) {
    const s = getStore();
    if (s.phase !== phaseBefore) break;
    const stop = evaluateSmartStop(s, { readOnly: opts.readOnly, ignoreOpeningLock: true });
    if (stop && stop.kind !== 'not_qualified') {
      break;
    }
    const pendingNonUser = getActiveStageMatches(s)
      .filter((m) => m.status === 'PENDING' && m.teamAId && m.teamBId && m.teamAId !== s.userTeamId && m.teamBId !== s.userTeamId)
      .sort((a, b) => a.round - b.round);
    const nextMatch = pendingNonUser[0];
    if (!nextMatch) break;
    const res = s.simulateMatch(nextMatch.id);
    if (!res) break;
    simulated += 1;
  }

  const after = getStore();
  const endStop = evaluateSmartStop(after, { readOnly: opts.readOnly, ignoreOpeningLock: true }) ?? {
    kind: 'stage_complete' as const,
    blocking: false,
    title: '推进完成',
    detail: simulated > 0 ? `已自动完成 ${simulated} 场他队赛程。` : '当前已处于下一决策节点。',
  };
  const rankAfter = opts.stageStandings ? userRankInStandings(opts.stageStandings(), after.userTeamId) : undefined;

  return {
    mode: 'smart',
    matchesSimulated: simulated,
    userMatches: [],
    stopKind: endStop.kind,
    stopTitle: endStop.title,
    stopDetail: endStop.detail,
    rankBefore,
    rankAfter,
    phaseBefore,
    phaseAfter: after.phase,
  };
}

/**
 * Runs explicit whole-stage fast-forward via canonical simulateAllRegularSeason(),
 * returning a crisp summary card of what happened to the user's team.
 */
export function runStageFastForward(
  getStore: () => CareerStore,
  opts: { readOnly?: boolean; stageStandings?: () => StandingRow[] } = {},
): SmartAdvanceSummary {
  const before = getStore();
  const phaseBefore = before.phase;
  const rankBefore = opts.stageStandings ? userRankInStandings(opts.stageStandings(), before.userTeamId) : undefined;
  const stop = evaluateSmartStop(before, { readOnly: opts.readOnly });
  if (stop?.blocking) {
    return {
      mode: 'stage',
      matchesSimulated: 0,
      userMatches: [],
      stopKind: stop.kind,
      stopTitle: stop.title,
      stopDetail: stop.detail,
      rankBefore,
      rankAfter: rankBefore,
      phaseBefore,
      phaseAfter: before.phase,
    };
  }

  const priorCompleted = new Set(
    getActiveStageMatches(before)
      .filter((m) => m.status === 'COMPLETED')
      .map((m) => m.id),
  );
  const stageBeforeMatches = getActiveStageMatches(before);

  before.simulateAllRegularSeason();

  const after = getStore();
  const listAfter =
    phaseBefore === 'STAGE_2_REGULAR'
      ? after.stage2Regular
      : phaseBefore === 'STAGE_1_REGULAR'
        ? after.stage1Regular
        : getActiveStageMatches(after);

  const newlyDone = listAfter.filter((m) => m.status === 'COMPLETED' && !priorCompleted.has(m.id));
  const uid = after.userTeamId;
  const userMatches = newlyDone
    .filter((m) => uid && (m.teamAId === uid || m.teamBId === uid))
    .map((m) => {
      const isA = m.teamAId === uid;
      const foeId = isA ? m.teamBId : m.teamAId;
      const foe = (foeId && after.teams[foeId]?.shortName) || foeId || '对手';
      const ours = isA ? m.teamAMapsWon : m.teamBMapsWon;
      const theirs = isA ? m.teamBMapsWon : m.teamAMapsWon;
      return {
        matchId: m.id,
        opponent: foe,
        won: m.winnerId === uid,
        score: `${ours}:${theirs}`,
      };
    });

  const rankAfter = opts.stageStandings ? userRankInStandings(opts.stageStandings(), uid) : undefined;
  const wins = userMatches.filter((m) => m.won).length;
  const losses = userMatches.length - wins;
  return {
    mode: 'stage',
    matchesSimulated: newlyDone.length || Math.max(0, stageBeforeMatches.filter((m) => m.status === 'PENDING').length),
    userMatches,
    stopKind: 'stage_complete',
    stopTitle: '整段快算完成',
    stopDetail: userMatches.length
      ? `本阶段我队共快算 ${userMatches.length} 场（${wins} 胜 ${losses} 负），全赛区结算 ${newlyDone.length} 场。`
      : `全赛区共结算 ${newlyDone.length} 场。`,
    rankBefore,
    rankAfter,
    phaseBefore,
    phaseAfter: after.phase,
  };
}
