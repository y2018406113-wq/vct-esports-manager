import { createSeededRng } from '../engine/SeededRng';
import type { Player, Team, ScheduleMatch } from '../types';
import type { ClubPressure, DepartureReason, DepartureRequest, TransferBook } from '../types/transfer';
import { clubKey } from './dynasty';
import { createDefaultTeamMorale, getPlayerMorale, recomputeTeamChemistry } from './moraleSystem';
import { playerKey, registeredPlayers } from './playerRegions';
import { transferWindow } from './transferWindow';
import { reportKey, reportParticipation } from './matchReports';
import type { CareerState } from './useCareerStore';

export const departureReasons = {
  bench: '连续坐替补，希望争取上场时间',
  slump: '球队长期低迷，希望换个环境',
  expiry: '合同进入最后一年，无意续约',
};

export function requestFor(book: TransferBook, p: Player) {
  const request = book.requests?.[playerKey(p)];
  return request?.club === clubKey(p.teamId) ? request : undefined;
}

/** Rebuilding clubs can also initiate a sale without the player asking to leave. */
export function isListed(s: CareerState, club: Team, player: Player) {
  return !!requestFor(s.transferMarket, player)?.listed ||
    (club.aiClub?.recap?.listed === playerKey(player) && transferWindow(s).offseason);
}

type Pool = Pick<CareerState,'teams'> & Partial<Pick<CareerState,'youthAcademy'|'seasonYear'>>;

/** Never let an old request follow a player to a new team, free agency or a renewed deal. */
export function currentRequests(pool: Pool, book: TransferBook, saved = book.requests) {
  if (!saved || typeof saved !== 'object') return;
  const requests: Record<string,DepartureRequest> = {};
  const reserves = pool.youthAcademy?.reserves.map(r=>r.player);
  for (const team of Object.values(pool.teams)) {
    for (const p of registeredPlayers(team,reserves)) {
      const key = playerKey(p), entry = saved[key], c = book.contracts[key];
      if (!entry || !c || c.renewal || entry.club !== clubKey(team.id) || p.emergencyCallUp ||
          typeof entry.listed !== 'boolean' || typeof entry.reason !== 'string' || !Object.prototype.hasOwnProperty.call(departureReasons,entry.reason) ||
          !Number.isSafeInteger(entry.year) || entry.year < 2024 || entry.year > (pool.seasonYear ?? 9999) ||
          (entry.reason === 'expiry' && pool.seasonYear && c.expiresAfter !== pool.seasonYear)) continue;
      requests[key] = entry;
    }
  }
  return Object.keys(requests).length ? requests : undefined;
}

export function restorePressure(pool: Pool, saved: TransferBook['pressure']) {
  if (!saved) return;
  const pressure: Record<string,ClubPressure> = {};
  const reserves = pool.youthAcademy?.reserves.map(r=>r.player);
  for (const team of Object.values(pool.teams)) {
    const id = clubKey(team.id), row = saved[id];
    if (!row || typeof row.lastFixture !== 'string' || typeof row.results !== 'string' ||
        !/^[WL]{1,6}$/.test(row.results)) continue;
    const bench: Record<string,number> = {};
    for (const p of registeredPlayers(team,reserves)) {
      const key = playerKey(p), count = row.bench?.[key];
      if (count && Number.isSafeInteger(count) && count > 0) bench[key] = Math.min(count,12);
    }
    pressure[id] = {lastFixture:row.lastFixture,results:row.results,bench};
  }
  return Object.keys(pressure).length ? pressure : undefined;
}

function withPenalty(clubhouse: CareerState['clubhouse'], team: Team, p: Player, match: ScheduleMatch) {
  const before = getPlayerMorale(clubhouse, p.id);
  const morale = Math.max(0, Math.round((before.morale - 5) * 10) / 10);
  const players = {...clubhouse.players, [p.id]:{...before,morale}};
  const teams = clubhouse.teams[team.id] ? clubhouse.teams :
    {...clubhouse.teams,[team.id]:createDefaultTeamMorale(team.roster.map(q=>q.id))};
  const next = recomputeTeamChemistry({...clubhouse,players,teams},team.id);
  const report = next.lastReport;
  if (report?.matchId === match.id && report.teamId === team.id) {
    next.lastReport = {...report, chemistryAfter:next.teams[team.id]!.chemistry,
      changes:report.changes.map(row=>row.playerId !== p.id ? row : {...row,
        moraleAfter:morale, moraleDelta:Math.round((morale-row.moraleBefore)*10)/10,
        reasons:[...row.reasons,'转会申请未获挂牌']})};
  }
  return next;
}

/** Evaluated once per completed official series; never consumes the match RNG or mutates base ratings. */
export function afterSeriesRequests(s: CareerState, match: ScheduleMatch): Partial<CareerState> {
  if (!s.userTeamId || match.status !== 'COMPLETED' || !match.winnerId) return {};
  const book = s.transferMarket;
  let requests = book.requests;
  const pressure = {...book.pressure};
  let clubhouse = s.clubhouse;
  const reserves = s.youthAcademy.reserves.map(r=>r.player);
  const loaned = [book.loan?.outgoingId,book.loan?.targetId].map(id=>id?.split(':p:').at(-1));
  const report=s.matchReports[reportKey(s.seasonYear,match.id)];
  const played=report && reportParticipation(report);
  for (const teamId of [match.teamAId,match.teamBId]) {
    const team = teamId && s.teams[teamId];
    if (!team) continue;
    const club = clubKey(team.id), previous = pressure[club];
    if (previous?.lastFixture === match.id) continue;
    const results = ((previous?.results ?? '') + (match.winnerId === team.id ? 'W':'L')).slice(-6);
    const slump = results.length === 6 && results.replace(/W/g,'').length >= 5;
    const bench: Record<string,number> = {};
    pressure[club] = {lastFixture:match.id,results,bench};
    const roster = registeredPlayers(team,reserves);
    // Limit the impact of a losing streak to one new request per series and two active per club.
    let vacancy = roster.filter(p=>requestFor(book,p)).length < 2;
    for (const p of roster) {
      const key = playerKey(p), contract = book.contracts[key];
      if (!contract || contract.renewal || p.emergencyCallUp || loaned.includes(key)) continue;
      const tookPart = played ? played.has(p.id) : team.roster.some(q=>q.id===p.id);
      const gamesOut = tookPart ? 0 : Math.min(12,(previous?.bench[key] ?? 0)+1);
      if (gamesOut) bench[key] = gamesOut;
      const rng = createSeededRng(['departure',s.seasonYear,club,key,match.id].join(':'));
      const old = requestFor(book,p);
      if (old?.listed) continue;
      let reason: DepartureReason | undefined = old?.reason;
      if (!reason) {
        if (!vacancy || s.phase === 'COMPLETED') continue;
        // A single bad result cannot trigger a demand; check expiring deals only once a season.
        if (gamesOut >= 4 && rng() < (contract.promise === 'rotation' ? .14 : .28)) reason = 'bench';
        else if (slump && rng() < .06) reason = 'slump';
        else if (results.length === 4 && contract.expiresAfter === s.seasonYear && rng() < .09) reason = 'expiry';
        if (!reason) continue;
        vacancy = false;
      }
      const listed = team.id !== s.userTeamId && rng() < (old ? .24 : .65);
      if (old && !listed) {
        if (!(played && tookPart && old.reason==='bench')) clubhouse = withPenalty(clubhouse,team,p,match);
      } else requests = {...requests,[key]:{club,reason,listed,year:old?.year ?? s.seasonYear}};
    }
  }
  return {transferMarket:{...book,pressure,requests},clubhouse};
}

/** The grassroots club alone has market registrations in a Challengers fixture. */
export function grassrootsRequests(s: CareerState, patch: Partial<CareerState>) {
  const g = s.grassroots;
  if (!g || g.tier !== 'challengers' || !patch.challengers || patch.challengers.year !== s.seasonYear ||
      !s.challengers || patch.challengers === s.challengers) return {};
  const played = s.challengers.regions[g.region].fixtures;
  const fresh = patch.challengers.regions[g.region].fixtures.filter(m => m.status==='COMPLETED' &&
    [m.teamAId,m.teamBId].includes(g.teamId) && !played.some(p=>p.id===m.id && p.status==='COMPLETED'));
  const changes: Partial<CareerState> = {};
  for (const match of fresh) Object.assign(changes,afterSeriesRequests({...s,...patch,...changes},match));
  return changes;
}
