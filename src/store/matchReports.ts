import { MAPS_BY_ID } from '../data/maps';
import { chooseCombatAwards } from '../engine/CombatScore';
import type {
  CombatAwards, CombatPlayerTotals, MapReportPlayer, MapScoreRecord, MatchReport, ReportMetric, ReportPlayer, ReportSource, ReportTeam,
  ScheduleMatch, SerializedLiveMatchState, Team, TeamSide,
} from '../types';
import { REPORT_METRICS } from '../types/report';
import { playerKey } from './playerRegions';
import type { CareerState } from './useCareerStore';

type SourceSchedule = Pick<CareerState, 'seasonYear' | 'teams' | 'userTeamId' | 'matchReports' |
  'kickoffBrackets' | 'mastersSantiago' | 'stage1Regular' | 'stage1Playoffs' | 'mastersLondon' |
  'stage2Regular' | 'stage2Playoffs' | 'championsShanghai' | 'regularSchedule' | 'playoffsBracket' | 'phase'>;
type FrozenSeries = Pick<SerializedLiveMatchState, 'teamA' | 'teamB' | 'priorMapsTotals'>;

export const reportKey = (year: number, matchId: string) => year + ':' + matchId;
export const measured = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 10_000_000;

function toTeam(id: string, team: Team | undefined): ReportTeam {
  return team ? { id, shortName: team.shortName, name: team.name, region: team.region } : { id, shortName: id, name: id };
}

function mapInputs(map: MapScoreRecord) {
  const rounds = map.teamAScore + map.teamBScore;
  // Live maps share the exact combat ledger used by the post-match summary.
  // Never supplement an incomplete live counter with a different evidence stream.
  const live = Array.isArray(map.playerTotals);
  const recorded = live ? undefined : map.reportStats;
  const read = <T extends MapReportPlayer>(input: T[] | undefined) => {
    const rows = new Map<string, T>(), dup = new Set<string>();
    for (const p of Array.isArray(input) ? input : []) {
      if (!p || typeof p.playerId !== 'string' || !Number.isInteger(p.roundsPlayed) ||
          p.roundsPlayed <= 0 || p.roundsPlayed > rounds) continue;
      if (rows.has(p.playerId)) dup.add(p.playerId);
      rows.set(p.playerId, p);
    }
    for (const id of dup) rows.delete(id);
    return rows;
  };
  const canonical = read(map.playerTotals), fallback = read(recorded?.players);
  const source: ReportSource | undefined = canonical.size ? 'live'
    : fallback.size && (recorded?.source === 'live' || recorded?.source === 'quick') ? recorded.source : undefined;
  return {
    source, rounds,
    row(playerId: string, side: TeamSide): MapReportPlayer | undefined {
      if (!source) return;
      if (!live) return fallback.get(playerId);
      const real = canonical.get(playerId);
      if (real?.teamSide !== side) return;
      const row: MapReportPlayer = { playerId, roundsPlayed: real.roundsPlayed };
      const complete = real.acsRounds === real.roundsPlayed && real.roundsPlayed === rounds;
      const keys = complete ? REPORT_METRICS : ['kills', 'deaths', 'assists', 'firstKills'] as const;
      for (const key of keys) {
        const value = real[key];
        if (measured(value)) row[key] = value;
      }
      return row;
    },
  };
}

export function createMatchReport(
  state: Pick<CareerState, 'seasonYear' | 'teams' | 'userTeamId'>, match: ScheduleMatch,
  evidence?: readonly MapScoreRecord[], frozen?: FrozenSeries,
  scoreOnly: MatchReport['scoreOnly'] = 'legacy',
): MatchReport | undefined {
  if (match.status !== 'COMPLETED' || !match.teamAId || !match.teamBId) return;
  const teamA = frozen?.teamA ?? state.teams[match.teamAId], teamB = frozen?.teamB ?? state.teams[match.teamBId];
  const sourceMaps = (evidence ?? match.mapResults).map(mapInputs);
  const report: MatchReport = {
    id: match.id, year: state.seasonYear, at: match.completedAt,
    teamA: toTeam(match.teamAId, teamA), teamB: toTeam(match.teamBId, teamB),
    userTeamId: state.userTeamId ?? undefined, score: [match.teamAMapsWon, match.teamBMapsWon],
    maps: match.mapResults.map((m, i) => [
      match.historicalMapPoolId === null || !Object.hasOwn(MAPS_BY_ID, m.mapId) ? null : m.mapId,
      m.teamAScore, m.teamBScore, evidence ? sourceMaps[i]?.source : undefined,
    ]),
    players: [], scoreOnly,
  };
  // Scores and historic MVP identifiers do not imply a roster or combat events.
  if (!evidence) return report;
  const lineup = [['A', teamA], ['B', teamB]] as const;
  for (const [side, team] of lineup) for (const p of team?.roster ?? []) {
    const samples = sourceMaps.flatMap(map => {
      const row = map.row(p.id, side);
      return row ? [row] : [];
    });
    if (!samples.length) continue;
    const rounds = samples.reduce((sum, p) => sum + p.roundsPlayed, 0);
    const totals = REPORT_METRICS.map(key => samples.every(sample => measured(sample[key]))
      ? samples.reduce((sum, p) => sum + p[key]!, 0) : null);
    // Subjects are bound to the actual starting lineup. Missing fields stay null.
    if (measured(totals[5]) && (!measured(totals[4]) || totals[5] > totals[4])) totals[5] = null;
    report.players.push([p.id, p.handle, side, rounds, ...totals]);
  }
  if (!report.players.length && Array.isArray(frozen?.priorMapsTotals)) {
    // Completed old 2D checkpoints can contain genuine series totals but no per-map telemetry.
    // Do not allocate their totals to maps, invent shot counters, or use the old nominal damage as ADR.
    const rounds = report.maps.reduce((n, m) => n + m[1] + m[2], 0);
    for (const [side, team] of lineup) for (const p of team?.roster ?? []) {
      const t = frozen.priorMapsTotals.find(x => x.playerId === p.id && x.teamSide === side);
      if (!t || !Number.isInteger(t.roundsPlayed) || t.roundsPlayed <= 0 || t.roundsPlayed > rounds) continue;
      const values = [t.kills, t.deaths, t.assists, null, null, null, t.firstKills].map(x => measured(x) ? x : null);
      if (values.some(x => x !== null)) report.players.push([p.id, p.handle, side, t.roundsPlayed, ...values]);
    }
    if (report.players.length) report.recoveredLive = true;
  }
  if (report.players.length) delete report.scoreOnly;
  return report;
}

export function withMatchReport(state: SourceSchedule, match: ScheduleMatch, evidence?: readonly MapScoreRecord[],
  frozen?: FrozenSeries, scoreOnly: MatchReport['scoreOnly'] = 'simulated') {
  const report = createMatchReport(state, match, evidence, frozen, scoreOnly);
  if (!report) return state.matchReports ?? {};
  return { ...state.matchReports, [reportKey(report.year, report.id)]: report };
}

function schedules(state: SourceSchedule): ScheduleMatch[][] {
  return [
    ...Object.values(state.kickoffBrackets ?? {}),
    state.mastersSantiago?.swissMatches ?? [], state.mastersSantiago?.playoffMatches ?? [],
    state.stage1Regular, ...Object.values(state.stage1Playoffs ?? {}),
    state.mastersLondon?.swissMatches ?? [], state.mastersLondon?.playoffMatches ?? [],
    state.stage2Regular, ...Object.values(state.stage2Playoffs ?? {}),
    state.championsShanghai?.gslMatches ?? [], state.championsShanghai?.playoffMatches ?? [],
    state.phase === 'REGULAR_SEASON' ? state.regularSchedule : [], state.playoffsBracket,
  ];
}

/** Schedule aliases are not extra matches. Preserve legacy score-only reports on year rollover. */
export function allMatchReports(state: SourceSchedule): Record<string, MatchReport> {
  const all = { ...state.matchReports };
  for (const ms of schedules(state)) for (const match of ms) {
    if (match.status !== 'COMPLETED') continue;
    const key = reportKey(state.seasonYear, match.id);
    if (Object.hasOwn(all, key)) continue;
    const report = createMatchReport(state, match);
    if (report) all[key] = report;
  }
  return all;
}

export function readMatchReports(saved: unknown): Record<string, MatchReport> {
  if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return {};
  const all: Record<string, MatchReport> = {};
  for (const row of Object.values(saved) as MatchReport[]) {
    if (!row || typeof row.id !== 'string' || !Number.isInteger(row.year) || row.year < 2024 ||
        !Array.isArray(row.score) || row.score.length !== 2 || !row.score.every(measured) ||
        !Array.isArray(row.maps) || !row.teamA || !row.teamB) continue;
    if (![row.teamA, row.teamB].every(t => typeof t.id === 'string' &&
      typeof t.name === 'string' && typeof t.shortName === 'string')) continue;
    const maps = row.maps.filter(m => Array.isArray(m) && measured(m[1]) && measured(m[2]))
      .map(([id, a, b, source]): MatchReport['maps'][number] => [
        id && Object.hasOwn(MAPS_BY_ID, id) ? id : null, a, b,
        source === 'live' || source === 'quick' ? source : undefined,
      ]);
    const rounds = maps.reduce((acc, m) => acc + m[1] + m[2], 0);
    const ids = new Set<string>(), dup = new Set<string>();
    const players = (Array.isArray(row.players) ? row.players : []).flatMap((p): ReportPlayer[] => {
      if (!Array.isArray(p) || typeof p[0] !== 'string' || typeof p[1] !== 'string' ||
          (p[2] !== 'A' && p[2] !== 'B') || !Number.isInteger(p[3]) || p[3] <= 0 || p[3] > rounds) return [];
      if (ids.has(p[0])) dup.add(p[0]);
      ids.add(p[0]);
      return [[p[0], p[1], p[2], p[3], ...p.slice(4, 13).map(v => measured(v) ? v : null)]];
    }).filter(p => !dup.has(p[0]));
    all[reportKey(row.year, row.id)] = { ...row, at: typeof row.at === 'string' ? row.at : undefined, maps, players };
  }
  return all;
}

export function newestReport(a: MatchReport, b: MatchReport) {
  return (b.at ?? '').localeCompare(a.at ?? '') || b.id.localeCompare(a.id);
}

export function sameTeamInReport(report: MatchReport, teamId: string | null | undefined) {
  return report.teamA.id === teamId || report.teamB.id === teamId;
}

export const reportSources = (report: MatchReport) => new Set<ReportSource>([
  ...(report.recoveredLive ? ['live'] as const : []),
  ...report.maps.flatMap(m => m[3] ? [m[3]] : []),
]);

export const metric = (player: ReportPlayer, key: ReportMetric): number | undefined => {
  const v = player[4 + REPORT_METRICS.indexOf(key)];
  return measured(v) ? v : undefined;
};

export function reportCombatAwards(report: MatchReport): CombatAwards | null {
  const rounds = report.maps.reduce((n, m) => n + m[1] + m[2], 0);
  if (!rounds || report.maps.some(m => !m[3]) || report.score[0] === report.score[1] ||
      report.players.filter(p => p[2] === 'A').length !== 5 ||
      report.players.filter(p => p[2] === 'B').length !== 5 ||
      new Set(report.players.map(p => p[0])).size !== report.players.length) return null;
  const totals: CombatPlayerTotals[] = [];
  for (const row of report.players) {
    const [playerId, handle, teamSide, roundsPlayed] = row;
    const acsPoints = metric(row, 'acsPoints'), kills = metric(row, 'kills'), deaths = metric(row, 'deaths');
    const damageDealt = metric(row, 'damageDealt'), firstKills = metric(row, 'firstKills');
    if (roundsPlayed !== rounds || acsPoints === undefined || kills === undefined ||
        deaths === undefined || damageDealt === undefined || firstKills === undefined) return null;
    totals.push({ playerId, handle, teamSide, roundsPlayed, acsRounds: roundsPlayed, acsPoints, kills,
      deaths, damageDealt, firstKills, agentId: '', assists: 0, clutchesWon: 0 });
  }
  return chooseCombatAwards(totals, report.score[0] > report.score[1] ? 'A' : 'B');
}

export interface RankedPlayer {
  id: string;
  handle: string;
  team: ReportTeam;
  matches: number;
  rounds: number;
  sources: Set<ReportSource>;
  acs?: number;
  adr?: number;
  kd?: number;
  k: number;
  d: number;
  fk?: number;
  mvp?: number;
  acsRounds: number;
  adrRounds: number;
  kdRounds: number;
  fkRounds: number;
  mvpEligible: number;
}

export type LeaderStat = 'acs' | 'kd' | 'adr' | 'fk' | 'mvp';

export function seasonLeaderboard(reports: readonly MatchReport[], year: number, currentTeams?: Record<string, Team>): RankedPlayer[] {
  const current = new Map(Object.values(currentTeams ?? {}).flatMap(team =>
    team.roster.map(p => [playerKey(p), { team: toTeam(team.id, team), alias: p.customProfile && p.handle }] as const)));
  const byPlayer = new Map<string, RankedPlayer & { acsSum: number; adrSum: number }>();
  const seen = new Set<string>();
  // Sorting a copy leaves the archive untouched and retains latest historical affiliation.
  for (const report of reports.filter(r => r.year === year).sort(newestReport)) {
    const key = reportKey(report.year, report.id);
    if (seen.has(key)) continue;
    seen.add(key);
    const awards = reportCombatAwards(report);
    const participants = new Set<string>();
    const sources = reportSources(report);
    for (const p of report.players) {
      const [id, handle, side, rounds] = p;
      if (!Number.isInteger(rounds) || rounds <= 0) continue;
      const key = id.split(':p:').at(-1) ?? id;
      if (participants.has(key)) continue;
      participants.add(key);
      const registered = current.get(key);
      const team = registered?.team ?? (side === 'A' ? report.teamA : report.teamB);
      let row = byPlayer.get(key);
      if (!row) {
        row = {
          id: key, handle: registered?.alias ?? handle, team, matches: 0, rounds: 0, sources: new Set(),
          acsSum: 0, adrSum: 0, acsRounds: 0, adrRounds: 0, kdRounds: 0, fkRounds: 0,
          mvpEligible: 0, k: 0, d: 0,
        };
        byPlayer.set(key, row);
      }
      row.matches++;
      row.rounds += rounds;
      for (const source of sources) row.sources.add(source);
      const acs = metric(p, 'acsPoints'), damage = metric(p, 'damageDealt'), first = metric(p, 'firstKills');
      const kills = metric(p, 'kills'), deaths = metric(p, 'deaths');
      if (acs !== undefined) { row.acsSum += acs; row.acsRounds += rounds; }
      if (damage !== undefined) { row.adrSum += damage; row.adrRounds += rounds; }
      if (kills !== undefined && deaths !== undefined) {
        row.k += kills; row.d += deaths; row.kdRounds += rounds;
      }
      if (first !== undefined) { row.fk = (row.fk ?? 0) + first; row.fkRounds += rounds; }
      if (awards) {
        row.mvp = (row.mvp ?? 0) + Number(awards.mvpPlayerId === id);
        row.mvpEligible++;
      }
    }
  }
  return [...byPlayer.values()].map(({ acsSum, adrSum, ...row }) => ({
    ...row,
    acs: row.acsRounds ? acsSum / row.acsRounds : undefined,
    adr: row.adrRounds ? adrSum / row.adrRounds : undefined,
    kd: row.kdRounds && row.d ? row.k / row.d : row.k > 0 ? Infinity : undefined,
  }));
}

export function rankPlayers(rows: RankedPlayer[], field: LeaderStat) {
  return [...rows].sort((a, b) => {
    const x = a[field] ?? -Infinity, y = b[field] ?? -Infinity;
    return (x === y ? 0 : x > y ? -1 : 1) || b.rounds - a.rounds || a.id.localeCompare(b.id);
  });
}
