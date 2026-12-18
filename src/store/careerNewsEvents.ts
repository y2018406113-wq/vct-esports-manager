import type { FinanceEntry, MatchReport, PlayerHonorBook, ScheduleMatch, Team } from '../types';
import type { TransferCommand, TransferNews } from '../types/transfer';
import { departureReasons, requestFor } from './departureRequests';
import { clubKey } from './dynasty';
import { playerKey, registeredPlayers } from './playerRegions';
import { reportKey, sameTeamInReport } from './matchReports';
import { isHallMember, validPlayerHonors } from './playerHonors';
import { SPONSORS } from './seasonSponsor';
import type { YouthPlayer } from './youthAcademy';
import { addLeagueNews, type LeagueNewsEvent, type LeagueNewsItem } from './leagueNews';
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
const awardSourceId=(id:string,awardId:string) => 'award:'+shortKey(id+':'+awardId);

/** Refresh only news about the specific FMVP entries corrected from match evidence. */
export function reconcileFinalsNews(news:LeagueNewsItem[], before:PlayerHonorBook|undefined, after:PlayerHonorBook):LeagueNewsItem[] {
  if (before===after || !validPlayerHonors(before) || !news.length) return news;
  const finals=Object.values(after.players).flatMap(p=>p.awards.filter(a=>a.kind==='fmvp').map(a=>[a.id,{p,a}] as const));
  const byAward=new Map(finals);
  const changes=new Map(Object.values(before.players).flatMap(p=>p.awards.filter(a=>a.kind==='fmvp' &&
    !after.players[p.id]?.awards.some(row=>row.id===a.id)).map(a=>[awardSourceId(p.id,a.id),byAward.get(a.id)] as const)));
  if (!changes.size) return news;
  const result=new Map<string,LeagueNewsItem>();
  for (const article of news) {
    if (article.kind!=='honor' || !changes.has(article.source.id)) {
      if (!result.has(article.id)) result.set(article.id,article);
      continue;
    }
    const replacement=changes.get(article.source.id);
    if (!replacement) continue;
    const {p,a}=replacement;
    const fixed=addLeagueNews([],{
      seasonYear:article.seasonYear,phase:article.source.phase,week:article.source.week,
      sourceId:awardSourceId(p.id,a.id),kind:'honor',award:'总决赛 FMVP',event:a.event,
      team:a.club,player:a.handle,acs:a.acs,
    })[0];
    if (fixed && !result.has(fixed.id)) result.set(fixed.id,fixed);
  }
  return [...result.values()];
}

export function departureNewsEvents(state: CareerState, next: Partial<CareerState>): LeagueNewsEvent[] {
  const book = next.transferMarket ?? state.transferMarket;
  const rebuild = next.phase === 'COMPLETED' && state.phase !== 'COMPLETED';
  if (!rebuild && book.requests === state.transferMarket.requests) return [];
  const report: LeagueNewsEvent[] = [];
  const academy = (next.youthAcademy ?? state.youthAcademy).reserves.map(r=>r.player);
  for (const team of Object.values(next.teams ?? state.teams)) {
    const club = teamCard(team);
    for (const p of registeredPlayers(team,academy)) {
      const key = playerKey(p), request = requestFor(book,p);
      const before = requestFor(state.transferMarket,p);
      const sale = rebuild && team.aiClub?.recap?.listed === key && !before?.listed;
      const newRequest = request && (!before || (request.listed && !before.listed));
      if (!sale && !newRequest) continue;
      const listed = sale || !!request?.listed;
      const reason = request ? departureReasons[request.reason] : '管理层启动阵容重建';
      report.push({...context(state,'request:'+shortKey(team.id+':'+key)+':'+(listed?'sale':'ask')),
        kind:'transfer-rumor',player:p.handle,club,reason,listed});
    }
  }
  return report;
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
  if(state.userTeamId&&(report.story?.elimination||report.story?.alumni?.length)){
    const mine=clubKey(state.userTeamId),a=clubKey(report.teamA.id),b=clubKey(report.teamB.id);
    if(a===mine||b===mine){
      const ours=a===mine?report.teamA:report.teamB,foe=a===mine?report.teamB:report.teamA;
      const peer=clubKey(foe.id),rows=Object.values(state.matchReports).filter(r=>r.id!==report.id||r.year!==report.year)
        .filter(r=>{const h=clubKey(r.teamA.id),k=clubKey(r.teamB.id);return (h===mine&&k===peer)||(k===mine&&h===peer);});
      const decided=rows.filter(r=>r.score[0]!==r.score[1]);
      const meetings=decided.length+1,finals=rows.filter(r=>r.story?.final&&
        (r.competition==='masters'||r.competition==='champions')).length;
      const world=report.competition==='masters'||report.competition==='champions';
      const veterans=report.story?.alumni??[];
      if((meetings>=4&&report.story?.elimination)||veterans.length||(world&&report.story?.final&&finals)){
        const score=report.score.join(':');
        result.push({...context(state,match.id),kind:'rivalry',teams:[ours,foe],
          headline:veterans.length?`${veterans.join('、')} 与老东家 ${ours.shortName} 重逢`:`${ours.shortName} 与 ${foe.shortName} 再续赛场恩怨`,
          evidence:`${report.teamA.shortName} ${score} ${report.teamB.shortName}。队史有据的第 ${meetings} 次交锋；${report.story?.final?'本场是已记录决赛。':report.story?.elimination?'本场为已记录淘汰战。':'本场档案记录了功勋旧将出场。'}`});
      }
      if(report.story?.final&&match.winnerId===ours.id&&world){
        const otherTitles=state.championshipHistory.some(h=>[h.championTeamId,h.mastersSantiagoChampionId,h.mastersLondonChampionId]
          .some(id=>typeof id==='string'&&clubKey(id)===mine))||Object.values(state.matchReports).some(r=>
            (r.id!==report.id||r.year!==report.year)&&r.story?.final&&(r.competition==='masters'||r.competition==='champions')&&
            clubKey(r.score[0]>r.score[1]?r.teamA.id:r.teamB.id)===mine);
        const academy=report.competition==='champions'?(report.story.academy??[]):[];
        result.push({...context(state,match.id),kind:'chronicle',teams:[ours],
          headline:!otherTitles?`${ours.shortName} 夺得队史首座已记录国际冠军`:academy.length?`${academy.map(x=>x[1]).join('、')} 从青训走到世界冠军`:
            `${ours.shortName} 为王朝编年史添上一座国际奖杯`,
          evidence:`${report.teamA.shortName} ${report.score.join(':')} ${report.teamB.shortName}。此里程碑来自正式赛决赛，详情可在编年史核对。`});
      }
    }
  }
  const book = next.playerHonors;
  if (!book || (match.bracketSlot!=='GF' && next.phase!=='COMPLETED')) return result;
  const year = state.seasonYear;
  const annual = next.phase === 'COMPLETED' && book.closedYears.includes(year) && !state.playerHonors?.closedYears.includes(year);
  const categories = { fmvp:'总决赛 FMVP', eventMvp:'赛事 MVP', regionMvp:'赛区年度 MVP', rookie:'年度最佳新秀', firstTeam:'年度最佳阵容' } as const;
  for (const person of Object.values(book.players)) for(const award of person.awards) {
    if (award.year !== year || !(award.kind in categories)) continue;
    const annualAward = award.kind === 'regionMvp' || award.kind === 'rookie' || award.kind === 'firstTeam';
    if (annualAward ? !annual : award.matchId !== match.id) continue;
    if (award.kind === 'fmvp' && award.club.id !== match.winnerId) continue;
    if (award.kind === 'firstTeam' && clubKey(award.club.id) !== clubKey(state.userTeamId ?? '')) continue;
    result.push({...context(state,awardSourceId(person.id,award.id)),kind:'honor',team:award.club,player:award.handle,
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
