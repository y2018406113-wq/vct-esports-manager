import type {
  ClubhouseState,
  LockerRoomChange,
  LockerRoomReport,
  PlayerMoraleState,
  PlayerTraitId,
  TeamMoraleState,
} from '../types';

/**
 * 选手士气 + 队内化学反应的赛后结算规则（纯函数，不依赖 store）。
 *
 * 所有数值集中在这里，便于平衡性调参与单元测试。
 * 规则只产生「有界修正」所需的状态，不触碰引擎数值与选手基础评分。
 */

export const MORALE_RULES = {
  defaultMorale: 70,
  defaultForm: 0,
  defaultChemistry: 60,
  moraleMin: 0,
  moraleMax: 100,
  formMin: -10,
  formMax: 10,
  /** form 滚动窗口：最近 5 场 */
  formWindow: 5,

  /** 获胜全队出场选手 +3，落败 -3 */
  winMoraleDelta: 3,
  lossMoraleDelta: -3,
  /** 连胜/连败阈值与额外奖惩 */
  streakThreshold: 3,
  winStreakBonus: 2,
  lossStreakPenalty: -2,

  /** 连续未出场达到该场次后，每场扣士气 */
  benchThreshold: 2,
  benchMoraleDelta: -2,
  /** 核心选手（rating 队内前 5）不满更快 */
  benchCoreMoraleDelta: -3,
  coreTopN: 5,

  /** big_game：季后赛/国际赛获胜的 morale 收益 ×1.5 */
  bigGameWinMultiplier: 1.5,
  /** clutch_master：打满决胜图 / 加时获胜额外 +2 */
  clutchDeciderBonus: 2,
  /** streaky：form 波动幅度 ×1.5 */
  streakyFormMultiplier: 1.5,
  /** slow_starter：赛季前 3 场 form 变化减半 */
  slowStarterMatches: 3,
  slowStarterFormMultiplier: 0.5,

  /** form 单场变化封顶 ±3 */
  formDeltaCap: 3,
  /** 表现分每偏离赛季均值 1 分对应的 form 变化 */
  formDeltaPerPoint: 0.15,
  /** 个人表现分基准（净击杀/回合为 0 时的分值） */
  performanceBaseline: 60,

  /** 每周向 70 回归 10% */
  weeklyRegressionRate: 0.1,
  weeklyRegressionBaseline: 70,
  maxRegressionSteps: 12,

  /** 化学反应：阵容稳定性（每多共同出场一场 +3，封顶 +15）+ 平均士气偏离 ×0.5 */
  chemistryStabilityPerMatch: 3,
  chemistryStabilityCap: 15,
  chemistryMoraleWeight: 0.5,

  /** 预警阈值 */
  lowMoraleThreshold: 40,
  transferUnrestThreshold: 25,
} as const;

export interface MoraleRosterMember {
  id: string;
  handle: string;
  rating: number;
  traits: PlayerTraitId[];
}

export interface MoraleMatchPerformance {
  playerId: string;
  kills: number;
  deaths: number;
  /** Own observed rounds for a short series stint; fixed-five matches use the series total. */
  rounds?: number;
}

export interface MoraleMatchInput {
  matchId: string;
  teamId: string;
  /** 该队注册名单（用于判定谁坐板凳、谁是核心） */
  roster: MoraleRosterMember[];
  /** 本场实际出场选手 id */
  playedPlayerIds: string[];
  won: boolean;
  /** 季后赛 / 国际赛（Masters、Champions 阶段） */
  isPlayoffOrInternational: boolean;
  /** 系列赛打满决胜图 */
  wentToDecider: boolean;
  /** 任意一图进入加时 */
  hadOvertime: boolean;
  /** 系列赛总回合数 */
  rounds: number;
  /** 本场个人表现（缺省则不更新 form） */
  performances: MoraleMatchPerformance[];
  /** 报告时间戳（测试可注入） */
  now?: string;
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function toFiniteNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function pushWindow<T>(list: T[], value: T): T[] {
  const next = [...list, value];
  return next.length > MORALE_RULES.formWindow
    ? next.slice(next.length - MORALE_RULES.formWindow)
    : next;
}

export function createDefaultPlayerMorale(): PlayerMoraleState {
  return {
    morale: MORALE_RULES.defaultMorale,
    form: MORALE_RULES.defaultForm,
    recentFormDeltas: [],
    recentAppearances: [],
    recentPerformances: [],
    seasonPerfSum: 0,
    seasonAppearances: 0,
    consecutiveStarts: 0,
    consecutiveBench: 0,
  };
}

export function createDefaultTeamMorale(rosterIds: string[] = []): TeamMoraleState {
  return {
    chemistry: MORALE_RULES.defaultChemistry,
    winStreak: 0,
    lossStreak: 0,
    lineupKey: '',
    lineupMatches: 0,
    matchesPlayed: 0,
    rosterIds: [...rosterIds],
  };
}

export function createEmptyClubhouse(): ClubhouseState {
  return {
    version: 1,
    players: {},
    teams: {},
    lastReport: null,
  };
}

/** 为指定队伍建立初始更衣室记录（默认士气 70 / 状态 0 / 化学反应 60） */
export function createClubhouseForRoster(
  teamId: string,
  roster: MoraleRosterMember[],
): ClubhouseState {
  const players: Record<string, PlayerMoraleState> = {};
  for (const member of roster) {
    players[member.id] = createDefaultPlayerMorale();
  }
  return {
    version: 1,
    players,
    teams: {
      [teamId]: createDefaultTeamMorale(roster.map((m) => m.id)),
    },
    lastReport: null,
  };
}

function normalizePlayerMorale(raw: unknown): PlayerMoraleState {
  const base = createDefaultPlayerMorale();
  if (!raw || typeof raw !== 'object') return base;
  const r = raw as Partial<PlayerMoraleState>;
  const recentFormDeltas = Array.isArray(r.recentFormDeltas)
    ? r.recentFormDeltas
        .filter((v): v is number => typeof v === 'number' && Number.isFinite(v))
        .slice(-MORALE_RULES.formWindow)
    : [];
  const recentAppearances = Array.isArray(r.recentAppearances)
    ? r.recentAppearances.filter((v): v is boolean => typeof v === 'boolean').slice(
        -MORALE_RULES.formWindow,
      )
    : [];
  const recentPerformances = Array.isArray(r.recentPerformances)
    ? r.recentPerformances
        .filter((v): v is number => typeof v === 'number' && Number.isFinite(v))
        .slice(-MORALE_RULES.formWindow)
    : [];

  return {
    morale: clamp(
      toFiniteNumber(r.morale, MORALE_RULES.defaultMorale),
      MORALE_RULES.moraleMin,
      MORALE_RULES.moraleMax,
    ),
    form: clamp(
      toFiniteNumber(r.form, MORALE_RULES.defaultForm),
      MORALE_RULES.formMin,
      MORALE_RULES.formMax,
    ),
    recentFormDeltas,
    recentAppearances,
    recentPerformances,
    seasonPerfSum: toFiniteNumber(r.seasonPerfSum, 0),
    seasonAppearances: Math.max(0, Math.trunc(toFiniteNumber(r.seasonAppearances, 0))),
    consecutiveStarts: Math.max(0, Math.trunc(toFiniteNumber(r.consecutiveStarts, 0))),
    consecutiveBench: Math.max(0, Math.trunc(toFiniteNumber(r.consecutiveBench, 0))),
  };
}

function normalizeTeamMorale(raw: unknown): TeamMoraleState {
  const base = createDefaultTeamMorale();
  if (!raw || typeof raw !== 'object') return base;
  const r = raw as Partial<TeamMoraleState>;
  return {
    chemistry: clamp(
      toFiniteNumber(r.chemistry, MORALE_RULES.defaultChemistry),
      MORALE_RULES.moraleMin,
      MORALE_RULES.moraleMax,
    ),
    winStreak: Math.max(0, Math.trunc(toFiniteNumber(r.winStreak, 0))),
    lossStreak: Math.max(0, Math.trunc(toFiniteNumber(r.lossStreak, 0))),
    lineupKey: typeof r.lineupKey === 'string' ? r.lineupKey : '',
    lineupMatches: Math.max(0, Math.trunc(toFiniteNumber(r.lineupMatches, 0))),
    matchesPlayed: Math.max(0, Math.trunc(toFiniteNumber(r.matchesPlayed, 0))),
    rosterIds: Array.isArray(r.rosterIds)
      ? r.rosterIds.filter((v): v is string => typeof v === 'string')
      : [],
  };
}

/**
 * 老存档兼容：字段缺失 / 结构异常时一律回落到默认值，绝不抛错。
 */
export function normalizeClubhouseState(raw: unknown): ClubhouseState {
  if (!raw || typeof raw !== 'object') return createEmptyClubhouse();
  const r = raw as Partial<ClubhouseState>;

  const players: Record<string, PlayerMoraleState> = {};
  if (r.players && typeof r.players === 'object') {
    for (const [playerId, value] of Object.entries(r.players)) {
      players[playerId] = normalizePlayerMorale(value);
    }
  }

  const teams: Record<string, TeamMoraleState> = {};
  if (r.teams && typeof r.teams === 'object') {
    for (const [teamId, value] of Object.entries(r.teams)) {
      teams[teamId] = normalizeTeamMorale(value);
    }
  }

  const lastReport =
    r.lastReport && typeof r.lastReport === 'object' && Array.isArray(r.lastReport.changes)
      ? (r.lastReport as LockerRoomReport)
      : null;

  return { version: 1, players, teams, lastReport };
}

export function getPlayerMorale(
  clubhouse: ClubhouseState,
  playerId: string,
): PlayerMoraleState {
  return clubhouse.players[playerId] ?? createDefaultPlayerMorale();
}

export function getTeamMorale(clubhouse: ClubhouseState, teamId: string): TeamMoraleState {
  return clubhouse.teams[teamId] ?? createDefaultTeamMorale();
}

/**
 * 个人表现分（0-100）：以「净击杀 / 回合」为核心。
 * 表现分只用于和本人赛季均值比较，不进入引擎数值。
 */
export function computeMatchPerformance(
  kills: number,
  deaths: number,
  rounds: number,
): number {
  const safeRounds = Math.max(1, rounds);
  const netPerRound = (kills - deaths) / safeRounds;
  return clamp(
    round1(MORALE_RULES.performanceBaseline + netPerRound * 100),
    0,
    100,
  );
}

/** 化学反应派生：阵容稳定性 + 平均士气（不设独立涨跌逻辑） */
export function deriveTeamChemistry(lineupMatches: number, avgMorale: number): number {
  const stability = clamp(
    (Math.max(0, lineupMatches) - 1) * MORALE_RULES.chemistryStabilityPerMatch,
    0,
    MORALE_RULES.chemistryStabilityCap,
  );
  const moraleShift =
    (avgMorale - MORALE_RULES.weeklyRegressionBaseline) *
    MORALE_RULES.chemistryMoraleWeight;
  return clamp(
    Math.round(MORALE_RULES.defaultChemistry + stability + moraleShift),
    MORALE_RULES.moraleMin,
    MORALE_RULES.moraleMax,
  );
}

export function computeAverageMorale(
  clubhouse: ClubhouseState,
  playerIds: string[],
): number {
  if (playerIds.length === 0) return MORALE_RULES.defaultMorale;
  let sum = 0;
  for (const id of playerIds) {
    sum += getPlayerMorale(clubhouse, id).morale;
  }
  return sum / playerIds.length;
}

/** 重新派生某队化学反应（用于周回归之后刷新） */
export function recomputeTeamChemistry(
  clubhouse: ClubhouseState,
  teamId: string,
): ClubhouseState {
  const team = clubhouse.teams[teamId];
  if (!team) return clubhouse;
  const avgMorale = computeAverageMorale(clubhouse, team.rosterIds);
  return {
    ...clubhouse,
    teams: {
      ...clubhouse.teams,
      [teamId]: {
        ...team,
        chemistry: deriveTeamChemistry(team.lineupMatches, avgMorale),
      },
    },
  };
}

function resolveCorePlayerIds(roster: MoraleRosterMember[]): Set<string> {
  const sorted = [...roster].sort((a, b) => b.rating - a.rating);
  return new Set(sorted.slice(0, MORALE_RULES.coreTopN).map((m) => m.id));
}

/**
 * 赛后统一结算：胜负 / 连胜连败 / 板凳 / 特质联动 / form 滚动 / 化学反应派生。
 * 返回新的 clubhouse 状态与本场更衣室报告（纯函数，不修改入参）。
 */
export function applyMoraleAfterMatch(
  clubhouse: ClubhouseState,
  input: MoraleMatchInput,
): { clubhouse: ClubhouseState; report: LockerRoomReport } {
  const prevTeam = clubhouse.teams[input.teamId] ?? createDefaultTeamMorale();
  const nextTeam: TeamMoraleState = { ...prevTeam };
  nextTeam.matchesPlayed = prevTeam.matchesPlayed + 1;
  nextTeam.rosterIds = input.roster.map((m) => m.id);

  if (input.won) {
    nextTeam.winStreak = prevTeam.winStreak + 1;
    nextTeam.lossStreak = 0;
  } else {
    nextTeam.lossStreak = prevTeam.lossStreak + 1;
    nextTeam.winStreak = 0;
  }

  const lineupKey = [...input.playedPlayerIds].sort().join('|');
  nextTeam.lineupMatches =
    prevTeam.lineupKey !== '' && lineupKey === prevTeam.lineupKey
      ? prevTeam.lineupMatches + 1
      : 1;
  nextTeam.lineupKey = lineupKey;

  const baseDelta = input.won ? MORALE_RULES.winMoraleDelta : MORALE_RULES.lossMoraleDelta;
  let streakDelta = 0;
  if (input.won && nextTeam.winStreak >= MORALE_RULES.streakThreshold) {
    streakDelta = MORALE_RULES.winStreakBonus;
  } else if (!input.won && nextTeam.lossStreak >= MORALE_RULES.streakThreshold) {
    streakDelta = MORALE_RULES.lossStreakPenalty;
  }

  const coreIds = resolveCorePlayerIds(input.roster);
  const playedSet = new Set(input.playedPlayerIds);
  const perfById = new Map(input.performances.map((p) => [p.playerId, p]));
  const nextPlayers: Record<string, PlayerMoraleState> = { ...clubhouse.players };
  const changes: LockerRoomChange[] = [];

  for (const member of input.roster) {
    const prev = clubhouse.players[member.id] ?? createDefaultPlayerMorale();
    const next: PlayerMoraleState = {
      ...prev,
      recentFormDeltas: [...prev.recentFormDeltas],
      recentAppearances: [...prev.recentAppearances],
      recentPerformances: [...prev.recentPerformances],
    };
    const reasons: string[] = [];
    const traits = member.traits ?? [];
    const played = playedSet.has(member.id);
    let moraleDelta = 0;
    let formDelta = 0;

    if (played) {
      let gain = baseDelta + streakDelta;
      if (
        input.won &&
        traits.includes('big_game') &&
        input.isPlayoffOrInternational
      ) {
        gain *= MORALE_RULES.bigGameWinMultiplier;
        reasons.push('大心脏：大赛获胜收益 ×1.5');
      }
      moraleDelta += gain;
      reasons.push(input.won ? '本场获胜，士气提升' : '本场失利，士气受挫');
      if (streakDelta > 0) {
        reasons.push(`${nextTeam.winStreak} 连胜，士气高涨`);
      } else if (streakDelta < 0) {
        reasons.push(`${nextTeam.lossStreak} 连败，士气低迷`);
      }

      if (
        input.won &&
        traits.includes('clutch_master') &&
        (input.wentToDecider || input.hadOvertime)
      ) {
        moraleDelta += MORALE_RULES.clutchDeciderBonus;
        reasons.push('残局大师：决胜图/加时取胜额外加成');
      }

      next.consecutiveStarts = prev.consecutiveStarts + 1;
      next.consecutiveBench = 0;
      next.recentAppearances = pushWindow(prev.recentAppearances, true);

      const perf = perfById.get(member.id);
      if (perf) {
        const score = computeMatchPerformance(perf.kills, perf.deaths, perf.rounds ?? input.rounds);
        const baseline =
          prev.seasonAppearances > 0 ? prev.seasonPerfSum / prev.seasonAppearances : null;

        if (baseline !== null) {
          let raw = (score - baseline) * MORALE_RULES.formDeltaPerPoint;
          raw = clamp(raw, -MORALE_RULES.formDeltaCap, MORALE_RULES.formDeltaCap);
          if (
            traits.includes('slow_starter') &&
            prev.seasonAppearances < MORALE_RULES.slowStarterMatches
          ) {
            raw *= MORALE_RULES.slowStarterFormMultiplier;
            reasons.push('慢热型：赛季前 3 场状态变化减半');
          }
          if (traits.includes('streaky')) {
            raw *= MORALE_RULES.streakyFormMultiplier;
            reasons.push('状态飘忽：状态波动 ×1.5');
          }
          formDelta = round1(raw);
          reasons.push(
            formDelta >= 0
              ? '本场表现高于赛季均值，状态上升'
              : '本场表现低于赛季均值，状态下滑',
          );
        } else {
          reasons.push('赛季首秀，暂无均值基准');
        }

        next.seasonPerfSum = prev.seasonPerfSum + score;
        next.seasonAppearances = prev.seasonAppearances + 1;
        next.recentPerformances = pushWindow(prev.recentPerformances, score);
        next.recentFormDeltas = pushWindow(prev.recentFormDeltas, formDelta);
        next.form = clamp(
          round1(next.recentFormDeltas.reduce((sum, v) => sum + v, 0)),
          MORALE_RULES.formMin,
          MORALE_RULES.formMax,
        );
      }
    } else {
      next.consecutiveBench = prev.consecutiveBench + 1;
      next.consecutiveStarts = 0;
      next.recentAppearances = pushWindow(prev.recentAppearances, false);

      if (next.consecutiveBench >= MORALE_RULES.benchThreshold) {
        const isCore = coreIds.has(member.id);
        moraleDelta = isCore
          ? MORALE_RULES.benchCoreMoraleDelta
          : MORALE_RULES.benchMoraleDelta;
        reasons.push(
          isCore
            ? `核心选手连续 ${next.consecutiveBench} 场未出场，情绪低落`
            : `连续 ${next.consecutiveBench} 场未出场，情绪低落`,
        );
      }
    }

    if (input.won && prev.morale < 30) {
      moraleDelta = Math.max(0, moraleDelta) + 6;
      reasons.push('低谷止跌：赢球后加速回暖');
    }
    next.morale = clamp(
      round1(prev.morale + moraleDelta),
      MORALE_RULES.moraleMin,
      MORALE_RULES.moraleMax,
    );
    nextPlayers[member.id] = next;

    changes.push({
      playerId: member.id,
      handle: member.handle,
      played,
      moraleBefore: prev.morale,
      moraleAfter: next.morale,
      moraleDelta: round1(next.morale - prev.morale),
      formBefore: prev.form,
      formAfter: next.form,
      formDelta: round1(next.form - prev.form),
      reasons,
    });
  }

  const avgMorale = computeAverageMorale(
    { ...clubhouse, players: nextPlayers },
    nextTeam.rosterIds,
  );
  nextTeam.chemistry = deriveTeamChemistry(nextTeam.lineupMatches, avgMorale);

  const report: LockerRoomReport = {
    matchId: input.matchId,
    teamId: input.teamId,
    won: input.won,
    chemistryBefore: prevTeam.chemistry,
    chemistryAfter: nextTeam.chemistry,
    changes,
    generatedAt: input.now ?? new Date().toISOString(),
  };

  return {
    clubhouse: {
      version: 1,
      players: nextPlayers,
      teams: { ...clubhouse.teams, [input.teamId]: nextTeam },
      lastReport: report,
    },
    report,
  };
}

/**
 * 每周（currentWeek 推进时）士气向 70 回归 10%，避免单调累积到顶/到底。
 */
export function applyWeeklyMoraleRegression(
  clubhouse: ClubhouseState,
  weeks = 1,
): ClubhouseState {
  const steps = Math.min(Math.max(0, Math.trunc(weeks)), MORALE_RULES.maxRegressionSteps);
  if (steps === 0) return clubhouse;

  const players: Record<string, PlayerMoraleState> = {};
  for (const [playerId, state] of Object.entries(clubhouse.players)) {
    let morale = state.morale;
    for (let i = 0; i < steps; i += 1) {
      morale +=
        (MORALE_RULES.weeklyRegressionBaseline - morale) *
        MORALE_RULES.weeklyRegressionRate;
    }
    players[playerId] = {
      ...state,
      morale: clamp(
        round1(morale),
        MORALE_RULES.moraleMin,
        MORALE_RULES.moraleMax,
      ),
    };
  }

  let next: ClubhouseState = { ...clubhouse, players };
  for (const teamId of Object.keys(next.teams)) {
    next = recomputeTeamChemistry(next, teamId);
  }
  return next;
}

/** 新赛季：保留士气，清理赛季内滚动数据与连胜/阵容稳定性 */
export const TITLE_MORALE = {
  regionalTitle: { boost: 20, floor: 65, label: '赛区夺冠' },
  mastersTitle: { boost: 30, floor: 80, label: '大师赛夺冠' },
  championsTitle: { boost: 40, floor: 85, label: '全球冠军赛夺冠' },
} as const;

export function celebrateTitle(room: ClubhouseState, previous: ClubhouseState, teamId: string,
  roster: readonly MoraleRosterMember[], title: keyof typeof TITLE_MORALE): ClubhouseState {
  const {boost, floor, label} = TITLE_MORALE[title];
  const players = {...room.players};
  const report = room.lastReport;
  const changes = new Map(report?.changes.map(c=>[c.playerId,c]));
  for (const member of roster) {
    const current = getPlayerMorale(room, member.id);
    const before = getPlayerMorale(previous, member.id);
    const morale = round1(Math.min(100, Math.max(floor, before.morale + boost, current.morale + boost)));
    players[member.id] = {...current, morale};
    const old = changes.get(member.id);
    changes.set(member.id, {
      handle:member.handle, playerId:member.id, played:old?.played ?? false,
      moraleBefore:before.morale, moraleAfter:morale, moraleDelta:round1(morale-before.morale),
      formBefore:before.form, formAfter:current.form, formDelta:round1(current.form-before.form),
      reasons:[...old?.reasons ?? [], label+'：全队士气回升'],
    });
  }
  const next = recomputeTeamChemistry({...room,players},teamId);
  return report?.teamId===teamId ? {...next,lastReport:{...report,changes:[...changes.values()],
    chemistryAfter:getTeamMorale(next,teamId).chemistry}} : next;
}

export function resetClubhouseForNewSeason(clubhouse: ClubhouseState): ClubhouseState {
  const players: Record<string, PlayerMoraleState> = {};
  for (const [playerId, state] of Object.entries(clubhouse.players)) {
    players[playerId] = {
      ...state,
      morale: Math.max(55, state.morale),
      form: MORALE_RULES.defaultForm,
      recentFormDeltas: [],
      recentAppearances: [],
      recentPerformances: [],
      seasonPerfSum: 0,
      seasonAppearances: 0,
      consecutiveStarts: 0,
      consecutiveBench: 0,
    };
  }

  const teams: Record<string, TeamMoraleState> = {};
  for (const [teamId, team] of Object.entries(clubhouse.teams)) {
    teams[teamId] = {
      ...team,
      winStreak: 0,
      lossStreak: 0,
      lineupKey: '',
      lineupMatches: 0,
      matchesPlayed: 0,
    };
  }

  return { version: 1, players, teams, lastReport: null };
}

/** 取本场变化最大的 N 人（按 |士气变化| + |状态变化| 排序） */
export function pickTopLockerRoomChanges(
  report: LockerRoomReport | null,
  count = 3,
): LockerRoomChange[] {
  if (!report) return [];
  return [...report.changes]
    .filter((c) => c.moraleDelta !== 0 || c.formDelta !== 0)
    .sort((a, b) => {
      const scoreA = Math.abs(a.moraleDelta) + Math.abs(a.formDelta);
      const scoreB = Math.abs(b.moraleDelta) + Math.abs(b.formDelta);
      if (scoreB !== scoreA) return scoreB - scoreA;
      return b.moraleDelta - a.moraleDelta;
    })
    .slice(0, count);
}
