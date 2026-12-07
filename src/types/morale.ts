/**
 * 选手士气 + 队内化学反应（更衣室）数据类型。
 *
 * 全部为普通可序列化字段，挂在 CareerState 上随现有自动存档一起保存；
 * 不改动 Player / Team 基础数据定义，也不改动 IndexedDB 的 keyPath 与槽位结构。
 */

/** 单个选手的士气与状态记录 */
export interface PlayerMoraleState {
  /** 士气 0-100，默认 70 */
  morale: number;
  /** 近期状态值 -10…+10，默认 0，由最近 5 场个人表现滚动派生 */
  form: number;
  /** 最近 5 场每场的 form 变化量（滚动窗口，保留顺序） */
  recentFormDeltas: number[];
  /** 最近 5 场每场是否出场 */
  recentAppearances: boolean[];
  /** 最近 5 场个人表现分（0-100） */
  recentPerformances: number[];
  /** 赛季累计表现分，用于计算本人赛季均值 */
  seasonPerfSum: number;
  /** 赛季出场场次 */
  seasonAppearances: number;
  /** 连续首发场次 */
  consecutiveStarts: number;
  /** 连续未出场（坐板凳）场次 */
  consecutiveBench: number;
}

/** 队伍级更衣室记录 */
export interface TeamMoraleState {
  /** 化学反应 0-100，默认 60，由阵容稳定性与平均士气派生 */
  chemistry: number;
  /** 当前连胜场次 */
  winStreak: number;
  /** 当前连败场次 */
  lossStreak: number;
  /** 上一次出场阵容的稳定标识（首发 id 排序后拼接） */
  lineupKey: string;
  /** 当前阵容连续共同出场场次 */
  lineupMatches: number;
  /** 已结算场次 */
  matchesPlayed: number;
  /** 该队纳入士气系统的选手 id（用于派生化学反应） */
  rosterIds: string[];
}

/** 更衣室动态：单个选手的本场变化 */
export interface LockerRoomChange {
  playerId: string;
  handle: string;
  played: boolean;
  moraleBefore: number;
  moraleAfter: number;
  moraleDelta: number;
  formBefore: number;
  formAfter: number;
  formDelta: number;
  /** 变化原因（中文短句，直接用于 UI） */
  reasons: string[];
}

/** 更衣室动态：本场赛后报告 */
export interface LockerRoomReport {
  matchId: string;
  teamId: string;
  won: boolean;
  chemistryBefore: number;
  chemistryAfter: number;
  changes: LockerRoomChange[];
  generatedAt: string;
}

/** 生涯状态中的独立字段：更衣室（士气 + 化学反应） */
export interface ClubhouseState {
  version: 1;
  players: Record<string, PlayerMoraleState>;
  teams: Record<string, TeamMoraleState>;
  lastReport: LockerRoomReport | null;
}
