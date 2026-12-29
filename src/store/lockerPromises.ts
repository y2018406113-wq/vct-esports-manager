import type { Player, ScheduleMatch, Team } from '../types';
import { contractYearsLeft, renewalRoster } from './contractRenewal';
import { getPlayerMorale, recomputeTeamChemistry } from './moraleSystem';
import { playerKey } from './playerRegions';
import { contractOf } from './transferEngine';
import { secondTeamStart } from './secondTeam';
import { officeLog, type CoachOffice } from './coachOffice';
import type { CareerState } from './useCareerStore';

export type LockerPromiseChoice = 'start_within_3' | 'keep_starters' | 'second_team';
export type LockerPromiseReason = 'bench_wait' | 'contract_proof';
export type LockerPromiseStatus = 'active' | 'fulfilled' | 'broken' | 'waived' | 'resolved';

export interface AppearancePromise {
  id: string;
  playerId: string;
  playerKey: string;
  handle: string;
  reason: LockerPromiseReason;
  kind: LockerPromiseChoice;
  matchesTarget: number;
  matchesElapsed: number;
  appearances: number;
  settledMatchIds: string[];
  status: LockerPromiseStatus;
  issuedStage: string;
  summary: string;
}

export interface LockerPromiseState {
  version: 1;
  auto: boolean;
  active?: AppearancePromise;
  history: AppearancePromise[];
  /** Capped [-12, +12] renewal willingness/price modifier per playerKey. */
  renewalBonus: Record<string, number>;
  /** Match keys already settled for strict idempotency. */
  settledMatches: string[];
}

export const LOCKER_RENEWAL_CAP = 12;
const MAX_HISTORY = 12;
const MAX_SETTLED = 60;

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
const validChoice = (v: unknown): v is LockerPromiseChoice =>
  v === 'start_within_3' || v === 'keep_starters' || v === 'second_team';
const validReason = (v: unknown): v is LockerPromiseReason =>
  v === 'bench_wait' || v === 'contract_proof';
const validStatus = (v: unknown): v is LockerPromiseStatus =>
  v === 'active' || v === 'fulfilled' || v === 'broken' || v === 'waived' || v === 'resolved';

function normalizePromise(raw: unknown): AppearancePromise | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const r = raw as Partial<AppearancePromise>;
  if (
    typeof r.id !== 'string' || !r.id || r.id.length > 160 ||
    typeof r.playerId !== 'string' || !r.playerId || r.playerId.length > 160 ||
    typeof r.playerKey !== 'string' || !r.playerKey || r.playerKey.length > 160 ||
    typeof r.handle !== 'string' || !r.handle || r.handle.length > 80 ||
    !validReason(r.reason) || !validChoice(r.kind) || !validStatus(r.status) ||
    typeof r.issuedStage !== 'string' || r.issuedStage.length > 80 ||
    !Number.isInteger(r.matchesTarget) || (r.matchesTarget as number) < 0 || (r.matchesTarget as number) > 5 ||
    !Number.isInteger(r.matchesElapsed) || (r.matchesElapsed as number) < 0 || (r.matchesElapsed as number) > 10 ||
    !Number.isInteger(r.appearances) || (r.appearances as number) < 0 || (r.appearances as number) > 10
  ) {
    return undefined;
  }
  const settledMatchIds = Array.isArray(r.settledMatchIds)
    ? r.settledMatchIds.filter((x): x is string => typeof x === 'string' && x.length <= 160).slice(0, 10)
    : [];
  return {
    id: r.id,
    playerId: r.playerId,
    playerKey: r.playerKey,
    handle: r.handle,
    reason: r.reason,
    kind: r.kind,
    matchesTarget: r.matchesTarget as number,
    matchesElapsed: r.matchesElapsed as number,
    appearances: r.appearances as number,
    settledMatchIds,
    status: r.status,
    issuedStage: r.issuedStage,
    summary: typeof r.summary === 'string' ? r.summary.slice(0, 240) : '',
  };
}

/** Optional versioned field: legacy saves without locker remain undefined. */
export function normalizeLockerState(raw: unknown): LockerPromiseState | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const r = raw as Partial<LockerPromiseState>;
  if (r.version !== 1) return undefined;
  const active = normalizePromise(r.active);
  const history = Array.isArray(r.history)
    ? r.history.slice(0, MAX_HISTORY).flatMap((item) => {
        const parsed = normalizePromise(item);
        return parsed ? [parsed] : [];
      })
    : [];
  const renewalBonus: Record<string, number> = {};
  if (r.renewalBonus && typeof r.renewalBonus === 'object' && !Array.isArray(r.renewalBonus)) {
    for (const [k, v] of Object.entries(r.renewalBonus).slice(0, 80)) {
      if (typeof k === 'string' && k.length <= 160 && typeof v === 'number' && Number.isFinite(v)) {
        const clamped = clamp(Math.round(v), -LOCKER_RENEWAL_CAP, LOCKER_RENEWAL_CAP);
        if (clamped !== 0) renewalBonus[k] = clamped;
      }
    }
  }
  const settledMatches = Array.isArray(r.settledMatches)
    ? r.settledMatches.filter((x): x is string => typeof x === 'string' && x.length <= 160).slice(-MAX_SETTLED)
    : [];
  return {
    version: 1,
    auto: r.auto === true,
    ...(active && active.status === 'active' ? { active } : {}),
    history,
    renewalBonus,
    settledMatches,
  };
}

export function lockerRenewalModifier(s: Pick<CareerState, 'coachOffice'>, p: Player): number {
  const raw = s.coachOffice?.locker?.renewalBonus?.[playerKey(p)];
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return 0;
  return clamp(Math.round(raw), -LOCKER_RENEWAL_CAP, LOCKER_RENEWAL_CAP);
}

function emptyLocker(auto = false): LockerPromiseState {
  return { version: 1, auto, history: [], renewalBonus: {}, settledMatches: [] };
}

function teamBenchPlayers(s: CareerState, team: Team): Player[] {
  const starterKeys = new Set(team.roster.map((p) => playerKey(p)));
  const candidates: Player[] = [];
  const seen = new Set<string>();
  const add = (p: Player) => {
    const k = playerKey(p);
    if (starterKeys.has(k) || seen.has(k) || p.emergencyCallUp) return;
    seen.add(k);
    candidates.push(p);
  };
  for (const p of team.reserves ?? []) add(p);
  for (const slot of s.youthAcademy?.reserves ?? []) {
    if (slot.player.teamId === team.id) add(slot.player);
  }
  return candidates;
}

function hasRemainingOfficialMatches(s: CareerState, teamId: string): boolean {
  if (s.phase === 'LOBBY' || s.phase === 'COMPLETED' || s.phase === 'OFFSEASON' || s.historical?.dynasty?.offseason) {
    return false;
  }
  const lists: Array<readonly ScheduleMatch[] | undefined> = [
    s.stage1Regular,
    s.stage2Regular,
    s.regularSchedule,
    s.kickoffBrackets ? Object.values(s.kickoffBrackets).flat() : undefined,
    s.stage1Playoffs ? Object.values(s.stage1Playoffs).flat() : undefined,
    s.stage2Playoffs ? Object.values(s.stage2Playoffs).flat() : undefined,
    s.mastersSantiago ? [...s.mastersSantiago.swissMatches, ...s.mastersSantiago.playoffMatches] : undefined,
    s.mastersLondon ? [...s.mastersLondon.swissMatches, ...s.mastersLondon.playoffMatches] : undefined,
    s.championsShanghai ? [...s.championsShanghai.gslMatches, ...s.championsShanghai.playoffMatches] : undefined,
  ];
  for (const list of lists) {
    if (!list) continue;
    for (const m of list) {
      if (m.status === 'PENDING' && (m.teamAId === teamId || m.teamBId === teamId)) return true;
    }
  }
  // Early stages still have future stages in the same season unless already in Champions/Completed.
  return s.phase !== 'CHAMPIONS_SHANGHAI';
}

export interface PendingLockerRequest {
  key: string;
  stage: string;
  team: Team;
  player: Player;
  playerKey: string;
  reason: LockerPromiseReason;
  headline: string;
  detail: string;
  canSecondTeam: boolean;
}

/**
 * Only surfaces a genuine rotation/appearance request for eligible bench players
 * or expiring-contract players who have not yet been addressed in this stage.
 */
export function pendingLockerPromise(s: CareerState): PendingLockerRequest | undefined {
  const team = s.userTeamId ? s.teams[s.userTeamId] : undefined;
  if (!team || !s.activeSlotId || team.roster.length !== 5) return undefined;
  if (!hasRemainingOfficialMatches(s, team.id)) return undefined;
  const locker = s.coachOffice?.locker;
  if (locker?.active && locker.active.status === 'active') return undefined;

  const stage = `${s.seasonYear}-${s.phase}`;
  const addressed = new Set(
    (locker?.history ?? [])
      .filter((h) => h.issuedStage === stage)
      .map((h) => h.playerKey),
  );

  // Priority 1: eligible bench reserve waiting for official game time
  const bench = teamBenchPlayers(s, team)
    .filter((p) => {
      const k = playerKey(p);
      const inSecond = s.youthAcademy?.secondTeam?.[k]?.active === true;
      return !inSecond && !addressed.has(k);
    })
    .sort((a, b) => b.rating - a.rating || a.id.localeCompare(b.id));

  if (bench.length > 0) {
    const p = bench[0]!;
    const pk = playerKey(p);
    return {
      key: JSON.stringify([s.activeSlotId, s.careerId, stage, 'bench_wait', pk]),
      stage,
      team,
      player: p,
      playerKey: pk,
      reason: 'bench_wait',
      headline: `替补 ${p.handle} 请求正式赛出场机会`,
      detail: `${p.handle}（OVR ${p.rating}）近期未获正赛首发，希望在未来 3 场正式赛中至少获得 1 次首发机会；若换上首发将按既有规则影响阵容协同。`,
      canSecondTeam: true,
    };
  }

  // Priority 2: expiring-contract non-IGL player asking for a commitment to prove value
  const expiring = renewalRoster(s, team)
    .filter((p) => {
      if (p.emergencyCallUp || p.id === team.designatedIglId) return false;
      const k = playerKey(p);
      if (addressed.has(k)) return false;
      const c = contractOf(s.transferMarket, p);
      return !c.renewal && contractYearsLeft(c, s.seasonYear) <= 1;
    })
    .sort((a, b) => a.rating - b.rating || a.id.localeCompare(b.id));

  if (expiring.length > 0) {
    const p = expiring[0]!;
    const pk = playerKey(p);
    return {
      key: JSON.stringify([s.activeSlotId, s.careerId, stage, 'contract_proof', pk]),
      stage,
      team,
      player: p,
      playerKey: pk,
      reason: 'contract_proof',
      headline: `合同临期 · ${p.handle} 要求明确队内定位`,
      detail: `${p.handle} 合同进入最后一年，希望未来 3 场正式赛稳固首发证明价值，以决定续约态度。`,
      canSecondTeam: !team.roster.some((r) => playerKey(r) === pk),
    };
  }

  return undefined;
}

export function chooseLockerPromise(
  s: CareerState,
  choice: LockerPromiseChoice,
  auto = false,
): Partial<CareerState> | undefined {
  const req = pendingLockerPromise(s);
  if (!req) return undefined;
  const prevLocker = s.coachOffice?.locker ?? emptyLocker(auto);
  const { team, player, playerKey: pk, stage, reason } = req;
  const id = `${stage}:${pk}:${prevLocker.history.length}`;
  const players = { ...s.clubhouse.players };
  const prevMorale = getPlayerMorale(s.clubhouse, player.id);

  if (choice === 'start_within_3') {
    const nextMorale = clamp(prevMorale.morale + 2, 0, 100);
    players[player.id] = { ...prevMorale, morale: nextMorale };
    const summary = `${auto ? '秘书托管' : '出场约定'} · 承诺 ${player.handle} 未来 3 场正式赛至少首发 1 次（兑现大幅提振士气与续约意愿，违约反噬）。`;
    const active: AppearancePromise = {
      id,
      playerId: player.id,
      playerKey: pk,
      handle: player.handle,
      reason,
      kind: 'start_within_3',
      matchesTarget: 3,
      matchesElapsed: 0,
      appearances: 0,
      settledMatchIds: [],
      status: 'active',
      issuedStage: stage,
      summary,
    };
    const nextLocker: LockerPromiseState = { ...prevLocker, auto, active };
    return {
      clubhouse: recomputeTeamChemistry({ ...s.clubhouse, players }, team.id),
      coachOffice: officeLog({ ...s.coachOffice, locker: nextLocker }, summary),
    };
  }

  if (choice === 'keep_starters') {
    // Keep current starter cohesion untouched; starters gain +1 morale, requesting player dips -6 and -4 renewal mood.
    for (const starter of team.roster) {
      if (starter.id === player.id) continue;
      const m = getPlayerMorale(s.clubhouse, starter.id);
      players[starter.id] = { ...m, morale: clamp(m.morale + 1, 0, 100) };
    }
    players[player.id] = { ...prevMorale, morale: clamp(prevMorale.morale - 6, 25, 100) };
    const prevBonus = prevLocker.renewalBonus[pk] ?? 0;
    const nextBonus = clamp(prevBonus - 4, -LOCKER_RENEWAL_CAP, LOCKER_RENEWAL_CAP);
    const summary = `${auto ? '秘书托管' : '轮换抉择'} · 明确维持当前主力阵容，保住 100% 现有协同，${player.handle} 短期士气 -6。`;
    const record: AppearancePromise = {
      id,
      playerId: player.id,
      playerKey: pk,
      handle: player.handle,
      reason,
      kind: 'keep_starters',
      matchesTarget: 0,
      matchesElapsed: 0,
      appearances: 0,
      settledMatchIds: [],
      status: 'resolved',
      issuedStage: stage,
      summary,
    };
    const nextLocker: LockerPromiseState = {
      ...prevLocker,
      auto,
      history: [record, ...prevLocker.history].slice(0, MAX_HISTORY),
      renewalBonus: { ...prevLocker.renewalBonus, [pk]: nextBonus },
    };
    return {
      clubhouse: recomputeTeamChemistry({ ...s.clubhouse, players }, team.id),
      coachOffice: officeLog({ ...s.coachOffice, locker: nextLocker }, summary),
    };
  }

  // 'second_team': low-conflict steady transition into second team / conditioning without breaking starter cohesion.
  players[player.id] = { ...prevMorale, morale: clamp(prevMorale.morale + 1, 0, 100) };
  const summary = `${auto ? '秘书托管' : '轮换抉择'} · 安排 ${player.handle} 在二队/次级对抗保持手感，主力协同不受冲击。`;
  const record: AppearancePromise = {
    id,
    playerId: player.id,
    playerKey: pk,
    handle: player.handle,
    reason,
    kind: 'second_team',
    matchesTarget: 0,
    matchesElapsed: 0,
    appearances: 0,
    settledMatchIds: [],
    status: 'resolved',
    issuedStage: stage,
    summary,
  };
  const nextLocker: LockerPromiseState = {
    ...prevLocker,
    auto,
    history: [record, ...prevLocker.history].slice(0, MAX_HISTORY),
  };
  const nextSecond = { ...(s.youthAcademy.secondTeam ?? {}) };
  if (req.canSecondTeam) {
    const existing = nextSecond[pk];
    nextSecond[pk] = existing ? { ...existing, active: true } : secondTeamStart(team.id, s.seasonYear);
  }
  return {
    clubhouse: recomputeTeamChemistry({ ...s.clubhouse, players }, team.id),
    youthAcademy: req.canSecondTeam ? { ...s.youthAcademy, secondTeam: nextSecond } : s.youthAcademy,
    coachOffice: officeLog({ ...s.coachOffice, locker: nextLocker }, summary),
  };
}

function playerStartedMatch(match: ScheduleMatch, team: Team, target: AppearancePromise, side: 'A' | 'B'): boolean {
  // Prefer actual per-map participants/totals when recorded, else fall back to current starting roster.
  for (const mr of match.mapResults) {
    if (mr.playerTotals) {
      const hit = mr.playerTotals.some(
        (pt) => pt.teamSide === side && (pt.playerId === target.playerId || pt.playerId.split(':p:').pop() === target.playerKey),
      );
      if (hit) return true;
    }
  }
  return team.roster.some((p) => p.id === target.playerId || playerKey(p) === target.playerKey);
}

function isPlayerStillAvailable(s: CareerState, team: Team, target: AppearancePromise): boolean {
  const retired = Boolean(s.playerHonors?.players[target.playerKey]?.retirement);
  if (retired) return false;
  const all = [
    ...team.roster,
    ...(team.reserves ?? []),
    ...s.youthAcademy.reserves.filter((r) => r.player.teamId === team.id).map((r) => r.player),
    ...s.youthAcademy.players.filter((p) => p.teamId === team.id),
  ];
  const found = all.find((p) => p.id === target.playerId || playerKey(p) === target.playerKey);
  if (!found) return false;
  // Support optional injury flag if present on a player snapshot.
  const maybeInjured = (found as Player & { injured?: boolean; injuryDays?: number });
  if (maybeInjured.injured === true || (typeof maybeInjured.injuryDays === 'number' && maybeInjured.injuryDays > 0)) {
    return false;
  }
  return true;
}

/**
 * Idempotent post-series settlement for locker room appearance promises.
 * Called inside finishSeries() so there is only ONE canonical settlement path.
 */
export function settleLockerAfterSeries(
  state: CareerState,
  match: ScheduleMatch,
): Pick<CareerState, 'coachOffice' | 'clubhouse'> | undefined {
  const locker = state.coachOffice?.locker;
  const team = state.userTeamId ? state.teams[state.userTeamId] : undefined;
  if (!team) return undefined;

  // Auto-handle pending request if secretary auto mode is enabled
  if (locker?.auto && !locker.active) {
    const req = pendingLockerPromise(state);
    if (req) {
      const autoChoice: LockerPromiseChoice = req.canSecondTeam ? 'second_team' : 'keep_starters';
      const autoPatch = chooseLockerPromise(state, autoChoice, true);
      if (autoPatch?.coachOffice && autoPatch.clubhouse) {
        return { coachOffice: autoPatch.coachOffice, clubhouse: autoPatch.clubhouse };
      }
    }
  }

  const active = locker?.active;
  if (!locker || !active || active.status !== 'active') return undefined;

  const matchKey = `${state.seasonYear}:${match.id}`;
  if (active.settledMatchIds.includes(matchKey) || locker.settledMatches.includes(matchKey)) {
    return undefined;
  }

  // Exemption: player left club, retired, or injured
  if (!isPlayerStillAvailable(state, team, active)) {
    const summary = `出场约定豁免 · ${active.handle} 已离队/伤停/退役，本项约定自动转为不考核。`;
    const waived: AppearancePromise = { ...active, status: 'waived', summary };
    const nextLocker: LockerPromiseState = {
      ...locker,
      active: undefined,
      history: [waived, ...locker.history].slice(0, MAX_HISTORY),
      settledMatches: [...locker.settledMatches, matchKey].slice(-MAX_SETTLED),
    };
    return {
      clubhouse: state.clubhouse,
      coachOffice: officeLog({ ...state.coachOffice, locker: nextLocker }, summary),
    };
  }

  // Only count official matches involving userTeam
  const side: 'A' | 'B' | null =
    match.teamAId === team.id ? 'A' : match.teamBId === team.id ? 'B' : null;
  if (!side) {
    // If the season ended without any more user matches, smoothly waive!
    if (!hasRemainingOfficialMatches(state, team.id)) {
      const summary = `出场约定豁免 · 赛季已无剩余正式赛，${active.handle} 的约定转为不考核。`;
      const waived: AppearancePromise = { ...active, status: 'waived', summary };
      const nextLocker: LockerPromiseState = {
        ...locker,
        active: undefined,
        history: [waived, ...locker.history].slice(0, MAX_HISTORY),
      };
      return {
        clubhouse: state.clubhouse,
        coachOffice: officeLog({ ...state.coachOffice, locker: nextLocker }, summary),
      };
    }
    return undefined;
  }

  const started = playerStartedMatch(match, team, active, side);
  const matchesElapsed = active.matchesElapsed + 1;
  const appearances = active.appearances + (started ? 1 : 0);
  const settledMatchIds = [...active.settledMatchIds, matchKey];
  const nextSettled = [...locker.settledMatches, matchKey].slice(-MAX_SETTLED);

  const players = { ...state.clubhouse.players };
  const prevMorale = getPlayerMorale(state.clubhouse, active.playerId);

  if (appearances >= 1) {
    // Fulfilled!
    const nextMorale = clamp(prevMorale.morale + 10, 0, 100);
    players[active.playerId] = { ...prevMorale, morale: nextMorale };
    const prevBonus = locker.renewalBonus[active.playerKey] ?? 0;
    const nextBonus = clamp(prevBonus + 8, -LOCKER_RENEWAL_CAP, LOCKER_RENEWAL_CAP);
    const summary = `出场约定履约 · ${active.handle} 在第 ${matchesElapsed}/${active.matchesTarget} 场正式赛获得首发，士气 +10、续约意愿明显提升（封顶 ±${LOCKER_RENEWAL_CAP}%）。`;
    const fulfilled: AppearancePromise = {
      ...active,
      matchesElapsed,
      appearances,
      settledMatchIds,
      status: 'fulfilled',
      summary,
    };
    const nextLocker: LockerPromiseState = {
      ...locker,
      active: undefined,
      history: [fulfilled, ...locker.history].slice(0, MAX_HISTORY),
      renewalBonus: { ...locker.renewalBonus, [active.playerKey]: nextBonus },
      settledMatches: nextSettled,
    };
    return {
      clubhouse: recomputeTeamChemistry({ ...state.clubhouse, players }, team.id),
      coachOffice: officeLog({ ...state.coachOffice, locker: nextLocker }, summary),
    };
  }

  if (matchesElapsed >= active.matchesTarget) {
    // Broken!
    const nextMorale = clamp(prevMorale.morale - 10, 25, 100);
    players[active.playerId] = { ...prevMorale, morale: nextMorale };
    const prevBonus = locker.renewalBonus[active.playerKey] ?? 0;
    const nextBonus = clamp(prevBonus - 8, -LOCKER_RENEWAL_CAP, LOCKER_RENEWAL_CAP);
    const summary = `出场约定违约 · 连续 ${active.matchesTarget} 场正式赛未安排 ${active.handle} 首发，士气 -10、续约意愿下降（封顶 ±${LOCKER_RENEWAL_CAP}%）。`;
    const broken: AppearancePromise = {
      ...active,
      matchesElapsed,
      appearances,
      settledMatchIds,
      status: 'broken',
      summary,
    };
    const nextLocker: LockerPromiseState = {
      ...locker,
      active: undefined,
      history: [broken, ...locker.history].slice(0, MAX_HISTORY),
      renewalBonus: { ...locker.renewalBonus, [active.playerKey]: nextBonus },
      settledMatches: nextSettled,
    };
    return {
      clubhouse: recomputeTeamChemistry({ ...state.clubhouse, players }, team.id),
      coachOffice: officeLog({ ...state.coachOffice, locker: nextLocker }, summary),
    };
  }

  // Still in progress; waive if no remaining matches in season
  if (!hasRemainingOfficialMatches(state, team.id)) {
    const summary = `出场约定豁免 · 赛季已无剩余正式赛，${active.handle} 的约定转为不考核。`;
    const waived: AppearancePromise = {
      ...active,
      matchesElapsed,
      appearances,
      settledMatchIds,
      status: 'waived',
      summary,
    };
    const nextLocker: LockerPromiseState = {
      ...locker,
      active: undefined,
      history: [waived, ...locker.history].slice(0, MAX_HISTORY),
      settledMatches: nextSettled,
    };
    return {
      clubhouse: state.clubhouse,
      coachOffice: officeLog({ ...state.coachOffice, locker: nextLocker }, summary),
    };
  }

  const updatedActive: AppearancePromise = {
    ...active,
    matchesElapsed,
    appearances,
    settledMatchIds,
    summary: `出场约定进行中 · ${active.handle} 已等待 ${matchesElapsed}/${active.matchesTarget} 场，还剩 ${active.matchesTarget - matchesElapsed} 场需首发 1 次。`,
  };
  const nextLocker: LockerPromiseState = {
    ...locker,
    active: updatedActive,
    settledMatches: nextSettled,
  };
  return {
    clubhouse: state.clubhouse,
    coachOffice: { ...state.coachOffice, locker: nextLocker } as CoachOffice,
  };
}
