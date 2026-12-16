import type { FinanceEntry, MatchReport, ScheduleMatch, Team } from '../types';
import type { TransferCommand, TransferNews } from '../types/transfer';
import { clubKey } from './dynasty';
import { playerKey } from './playerRegions';
import { reportKey, sameTeamInReport } from './matchReports';
import { isHallMember } from './playerHonors';
import { SPONSORS } from './seasonSponsor';
import type { YouthPlayer } from './youthAcademy';
import type { LeagueNewsEvent } from './leagueNews';
import type { CareerState } from './useCareerStore';

function context(state: CareerState, sourceId: string, seasonYear = state.seasonYear) {
  return { sourceId, seasonYear, phase: state.phase, week: state.currentWeek };
}
function teamCard(team: Team) { return { id: team.id, shortName: team.shortName }; }

// Existing transfer receipts have a bounded rolling list. A deterministic
// receipt key avoids replaying old headlines on read/load or a finance refresh.
function transferKey(row: TransferNews) {
  return JSON.stringify([row.year, row.window, row.kind, row.clubs, row.players, row.headline]);
}
function shortKey(s: string) {
  let hash = 2166136261;
  for (let i = 0; i < s.length; i++) hash = Math.imul(hash ^ s.charCodeAt(i), 16777619);
  return (hash >>> 0).toString(36);
}

export function transferNewsEvents(state: CareerState, next: Partial<CareerState>): LeagueNewsEvent[] {
  const before = state.transferMarket.news, after = next.transferMarket?.news;
  if (!after?.length || before === after) return [];
  const old = new Set((before ?? []).map(transferKey));
  const fresh = after.filter(row => !old.has(transferKey(row))).reverse();
  if (!fresh.length) return [];
  const clubs = new Map(Object.values(next.teams ?? state.teams).map(t => [clubKey(t.id), t]));
  const players = new Map([...Object.values(state.teams), ...Object.values(next.teams ?? {})]
    .flatMap(t => [...t.roster, ...(t.reserves ?? [])]).concat(state.freeAgents, next.freeAgents ?? [])
    .map(p => [playerKey(p), p]));
  const result: LeagueNewsEvent[] = [];
  for (const row of fresh) {
    const involved = row.clubs.flatMap(key => { const t = clubs.get(key); return t ? [teamCard(t)] : []; });
    const known = row.players.flatMap(key => { const p = players.get(key); return p ? [p] : []; });
    const userInvolved = row.clubs.includes(clubKey(state.userTeamId ?? ''));
    // Routine low-rated AI moves stay in the transfer desk's dedicated log.
    if (!involved.length || !known.length || (!row.operation && !userInvolved && !known.some(p => p.rating >= 88))) continue;
    result.push({ ...context(state, 'market:' + shortKey(transferKey(row)), row.year), kind:'transfer-official',
      players: known.map(p => p.handle), teams: involved, headline: row.headline, mode: row.kind, ...(row.operation==='expiry' ? {release:true} : {}) });
  }
  return result;
}

export function negotiationRumor(state: CareerState, command: TransferCommand, message: string): LeagueNewsEvent | undefined {
  const talk = state.transferMarket.talk;
  const owner = state.userTeamId ? state.teams[state.userTeamId] : undefined;
  if (!owner) return;
  if (command.type === 'reply' && command.action === 'reject') {
    const bid = state.transferMarket.inbox.find(b => b.id === command.id);
    const buyer = bid && state.teams[bid.buyerId];
    const target = bid && [...owner.roster, ...(owner.reserves ?? [])].find(p => p.id === bid.playerId);
    if (buyer && target && target.rating >= 88 && bid.cash >= target.rating * 1500) {
      return {...context(state,'rumor:'+shortKey(bid.id)),kind:'transfer-rumor',player:target.handle,
        buyer:teamCard(buyer),seller:teamCard(owner),reason:'俱乐部已明确拒绝报价',offer:bid.cash};
    }
    return;
  }
  if (!talk || (command.type !== 'club' && command.type !== 'personal') || command.id !== talk.id) return;
  const reason = ['母队非卖品溢价','队内同位置竞争激烈','近期战绩吸引力不足'].filter(x => message.includes(x)).join('、');
  if (!reason) return;
  const seller = talk.sellerId ? state.teams[talk.sellerId] : undefined;
  const target = (seller ? [...seller.roster, ...(seller.reserves ?? [])] : state.freeAgents).find(p => p.id === talk.targetId);
  if (!target) return;
  const fee = command.type === 'club' ? command.cash : talk.cash;
  return {...context(state, 'rumor:'+shortKey(talk.id+':'+reason)), kind:'transfer-rumor', player:target.handle,
    buyer:teamCard(owner), seller:seller && teamCard(seller), reason, ...(fee>0 ? {offer:fee} : {}) };
}

export function sponsorNewsEvents(state: CareerState, next: Partial<CareerState>): LeagueNewsEvent[] {
  const ledger = next.clubFinance?.ledger;
  const owner = state.userTeamId ? state.teams[state.userTeamId] : undefined;
  if (!owner || !ledger || ledger.length <= state.clubFinance.ledger.length) return [];
  const kinds: Partial<Record<NonNullable<FinanceEntry['kind']>, 'sponsor-signed' | 'sponsor-bonus' | 'sponsor-penalty'>> =
    {sponsorBase:'sponsor-signed',sponsorBonus:'sponsor-bonus',sponsorPenalty:'sponsor-penalty'};
  return ledger.slice(state.clubFinance.ledger.length).flatMap((row): LeagueNewsEvent[] => {
    const kind = row.kind && kinds[row.kind];
    const sponsor = kind && SPONSORS.find(p => row.note.includes(' · '+p.name+' · '));
    return kind && sponsor ? [{...context(state,'ledger:'+row.id,row.seasonYear),kind,team:teamCard(owner),
      sponsor:sponsor.name,goal:sponsor.goal,amount:row.amount}] : [];
  });
}

export function youthNewsEvent(state: CareerState, player: YouthPlayer): LeagueNewsEvent | undefined {
  const owner = state.userTeamId ? state.teams[state.userTeamId] : undefined;
  if (!owner) return;
  const birthYear = player.youth.birthYear;
  const potential = player.youth.potential;
  return {...context(state,'academy:'+playerKey(player)), kind:'youth-promoted', team:teamCard(owner),
    player:player.handle, rating:player.rating, potential, age:birthYear ? state.seasonYear-birthYear : undefined, seat:'starter' };
}

const average = (team?: Team) => team?.roster.length ? team.roster.reduce((n,p)=>n+p.rating,0)/team.roster.length : undefined;
export function resultNewsEvents(state: CareerState, next: Partial<CareerState>, match: ScheduleMatch, report: MatchReport | undefined,
  stageMatches: readonly ScheduleMatch[]): LeagueNewsEvent[] {
  if (!report || !match.winnerId || match.status!=='COMPLETED') return [];
  const frozen = state.activeLiveMatch?.matchId === match.id ? state.activeLiveMatch : undefined;
  const a = frozen?.teamA ?? state.teams[report.teamA.id], b = frozen?.teamB ?? state.teams[report.teamB.id];
  const last = stageMatches.filter(m => m.status==='COMPLETED' && (m.teamAId===match.winnerId || m.teamBId===match.winnerId))
    .sort((x,y)=>(x.completedAt??'').localeCompare(y.completedAt??'') || x.round-y.round || x.id.localeCompare(y.id))
    .slice(-10).flatMap(m => {
      const r = state.matchReports[reportKey(state.seasonYear,m.id)];
      return r ? [r] : [];
    });
  const result: LeagueNewsEvent[] = [{...context(state,match.id), kind:'result', report, history:last,
    publishBase: sameTeamInReport(report,state.userTeamId) || match.bracketSlot==='GF',
    ratings:[average(a),average(b)], cohesion:[a?.lineupCohesion,b?.lineupCohesion]}];
  const book = next.playerHonors;
  if (!book || (match.bracketSlot!=='GF' && next.phase!=='COMPLETED')) return result;
  const year = state.seasonYear;
  const annual = next.phase === 'COMPLETED' && book.closedYears.includes(year) && !state.playerHonors?.closedYears.includes(year);
  const categories = { fmvp:'总决赛 FMVP', eventMvp:'赛事 MVP', regionMvp:'赛区年度 MVP', rookie:'年度最佳新秀', firstTeam:'年度最佳阵容' } as const;
  for (const person of Object.values(book.players)) for(const award of person.awards) {
    if (award.year !== year || !(award.kind in categories)) continue;
    const annualAward = award.kind === 'regionMvp' || award.kind === 'rookie' || award.kind === 'firstTeam';
    if (annualAward ? !annual : award.matchId !== match.id) continue;
    if (award.kind === 'firstTeam' && clubKey(award.club.id) !== clubKey(state.userTeamId ?? '')) continue;
    result.push({...context(state,'award:'+shortKey(person.id+':'+award.id)),kind:'honor',team:award.club,player:award.handle,
      award:categories[award.kind as keyof typeof categories],event:award.event,acs:award.acs});
  }
  return result;
}

export function hallNewsEvents(state: CareerState, next: Partial<CareerState>): LeagueNewsEvent[] {
  if (!next.playerHonors || next.seasonYear === undefined || next.seasonYear <= state.seasonYear) return [];
  return Object.values(next.playerHonors.players).flatMap((person): LeagueNewsEvent[] =>
    person.retirement?.year === state.seasonYear && isHallMember(person) && !state.playerHonors?.players[person.id]?.retirement
      ? [{...context(state,'hof:'+person.id),kind:'hall-of-fame',team:person.retirement.club,
          player:person.handle,award:'联盟名人堂'}] : []);
}
