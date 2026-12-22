import { appendReport } from './regenRegistry';
import { REGION_IDS } from '../data/regions';
import { MAPS_BY_ID } from '../data/maps';
import { internationalVenue, mastersEventName } from '../data/eras/internationalVenues';
import { HONOR_KINDS, type AwardPosition, type HonorKind, type HonorPerson, type MatchReport,
  type MapScoreRecord, type Player, type PlayerHonor, type PlayerHonorBook, type PlayerRole, type RegionId,
  type ReportTeam, type ScheduleMatch, type Team } from '../types';
import { clubKey } from './dynasty';
import { registerForMaps } from '../engine/MapLineups';
import { metric, newestReport, reportCombatAwards, reportKey, reportParticipation } from './matchReports';
import { profile } from './playerDevelopment';
import { playerKey, seriesTeam } from './playerRegions';
import type { CareerState } from './useCareerStore';

const positions = ['Duelist','Initiator','Controller','Sentinel'] as const;
const roles: readonly PlayerRole[] = [...positions,'Flex'];
export const HONOR_NAMES: Record<HonorKind,string> = {
  champions:'全球冠军', masters:'大师赛冠军', regional:'赛区冠军', fmvp:'总决赛 FMVP',
  eventMvp:'赛事 MVP', regionMvp:'赛区年度 MVP', firstTeam:'赛区年度一阵', rookie:'年度最佳新秀',
  map30:'单图 30+ 杀', matches100:'生涯百场', kills1000:'生涯千杀', grandSlam:'国际赛大满贯',
};
export const POSITION_NAMES: Record<AwardPosition,string> = {Duelist:'决斗',Initiator:'先锋',Controller:'控场',Sentinel:'哨位'};
export const ANNUAL_KINDS = new Set<HonorKind>(['regionMvp','firstTeam','rookie']);
const emptyBook = (): PlayerHonorBook => ({version:1,players:{},closedYears:[]});
const keyOf = (id:string) => id.split(':p:').at(-1) ?? id;
const numeric = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;
const integer = (v: unknown): v is number => numeric(v) && Number.isSafeInteger(v);
const yearValue = (v: unknown): v is number => integer(v) && v >= 2024 && v <= 9999;
const str = (v: unknown): v is string => typeof v === 'string' && v.length > 0;
const object = (v:unknown): v is Record<string,unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const knownKey = (v:string) => !Object.prototype.hasOwnProperty.call(Object.prototype,v) && v !== 'prototype';
const region = (v:unknown): v is RegionId => REGION_IDS.includes(v as RegionId);
const reportClub = (v:unknown) => object(v) && str(v.id) && str(v.shortName) && str(v.name) && (v.region === undefined || region(v.region));

export function validAwardRoles(v: unknown): v is NonNullable<MatchReport['awardRoles']> {
  return Array.isArray(v) && v.length <= 14 && new Set(v.map(r=>Array.isArray(r) ? r[0] : null)).size === v.length &&
    v.every(r=>Array.isArray(r) && r.length===3 && str(r[0]) && roles.includes(r[1]) && typeof r[2]==='boolean');
}

export function validPlayerHonors(v: unknown): v is PlayerHonorBook {
  return object(v) && v.version===1 && Array.isArray(v.closedYears) && v.closedYears.every(yearValue) &&
    object(v.players) && Object.entries(v.players).every(([id,p])=>knownKey(id) && object(p) && p.id===id &&
      str(p.handle) && yearValue(p.firstYear) && integer(p.matches) && integer(p.kills) && reportClub(p.lastClub) &&
      (p.retirement===undefined || (object(p.retirement) && yearValue(p.retirement.year) && reportClub(p.retirement.club))) &&
      Array.isArray(p.awards) && p.awards.every(a=>object(a) && str(a.id) && str(a.event) && str(a.handle) &&
        HONOR_KINDS.includes(a.kind as HonorKind) && yearValue(a.year) && reportClub(a.club) &&
        (a.region===undefined || region(a.region)) && (a.position===undefined || positions.includes(a.position as AwardPosition)) &&
        (a.acs===undefined || numeric(a.acs)) && (a.value===undefined || numeric(a.value)) &&
        (a.matchId===undefined || str(a.matchId))));
}
const clubOf = (team: Team): ReportTeam => ({id:team.id,shortName:team.shortName,name:team.name,region:team.region});
const liveClub = (r:MatchReport, side:'A'|'B') => side==='A' ? r.teamA : r.teamB;
type Identity = { id:string; handle:string; club:ReportTeam };

function person(book:PlayerHonorBook, p:Identity, year:number) {
  const key = keyOf(p.id);
  const old = Object.prototype.hasOwnProperty.call(book.players,key) ? book.players[key] : undefined;
  const row: HonorPerson = old ? {...old,handle:p.handle,lastClub:p.club}
    : {id:key,handle:p.handle,lastClub:p.club,firstYear:year,matches:0,kills:0,awards:[]};
  if (knownKey(key)) book.players[key]=row;
  return row;
}

function award(row:HonorPerson,p:Identity,year:number,kind:HonorKind,eventId:string,event:string,
  detail: Pick<PlayerHonor,'region'|'position'|'acs'|'value'|'matchId'> = {}) {
  const id=[year,kind,eventId,detail.position??''].join(':');
  if (!row.awards.some(a=>a.id===id)) row.awards=[...row.awards,{
    id,kind,year,event,club:p.club,handle:p.handle,...detail,
  }];
}

function countAppearance(row:HonorPerson,p:Identity,report:MatchReport,kills:number) {
  const before=row.kills;
  row.matches++;
  row.kills+=kills;
  if (row.matches===100) award(row,p,report.year,'matches100','career','职业生涯',{value:100,matchId:report.id});
  if (before<1000 && row.kills>=1000) award(row,p,report.year,'kills1000','career','职业生涯',{value:1000,matchId:report.id});
}

/** Old score-only reports cannot tell us who actually played; only backfill observed
 * appearances and kills. Never award an old title to today's (possibly traded) roster. */
export function readOrInitializeHonors(saved:unknown, reports:Record<string,MatchReport>): PlayerHonorBook {
  if (validPlayerHonors(saved)) return correctSavedFinalAwards(saved,reports);
  const book=emptyBook();
  for (const report of Object.values(reports).sort((a,b)=>a.year-b.year || -newestReport(a,b))) {
    const seen=new Set<string>();
    for (const r of report.players) {
      const key=keyOf(r[0]);
      if (!knownKey(key) || seen.has(key) || r[3]<=0) continue;
      seen.add(key);
      const ref={id:r[0],handle:r[1],club:liveClub(report,r[2])};
      countAppearance(person(book,ref,report.year),ref,report,metric(r,'kills')??0);
    }
  }
  return book;
}

/** Only repair an existing award tied to a retained final with a known winner.
 * Never invent a trophy for unrecorded history or recompute an event-wide MVP. */
function correctSavedFinalAwards(saved:PlayerHonorBook,reports:Record<string,MatchReport>):PlayerHonorBook {
  let updated = saved;
  for (const p of Object.values(saved.players)) for (const a of p.awards) {
    if (a.kind!=='fmvp' || !a.matchId) continue;
    const report=reports[reportKey(a.year,a.matchId)];
    if (!report || report.score[0]===report.score[1]) continue;
    const side=report.score[0]>report.score[1]?'A':'B';
    if (a.club.id!==liveClub(report,side==='A'?'B':'A').id) continue;
    if (updated===saved) updated={...saved,players:{...saved.players}};
    const loser=updated.players[p.id]!;
    updated.players[p.id]={...loser,awards:loser.awards.filter(row=>row.id!==a.id)};
    const id=reportCombatAwards(report)?.mvpPlayerId;
    const best=report.players.find(row=>row[0]===id && row[2]===side);
    if (!best || !knownKey(keyOf(best[0]))) continue;
    const ref={id:best[0],handle:best[1],club:liveClub(report,side)};
    const winner=withIdentity(updated,ref,a.year);
    if (!winner.awards.some(row=>row.id===a.id)) winner.awards=[...winner.awards,{
      ...a, club:ref.club, handle:ref.handle, acs:metric(best,'acsPoints')!/best[3],
    }];
  }
  return updated;
}

type Competition = { key:string; name:string; kind:'champions'|'masters'|'regional'; matches:ScheduleMatch[] };
type StageState = Pick<CareerState,'seasonYear'|'kickoffBrackets'|'stage1Regular'|'stage1Playoffs'|
  'stage2Regular'|'stage2Playoffs'|'mastersSantiago'|'mastersLondon'|'championsShanghai'> & Partial<Pick<CareerState,'historical'>>;
export function matchCompetition(s:StageState,m:ScheduleMatch):Competition|undefined {
  const id=m.tournamentId;
  const r=m.region;
  if (id==='CHAMPIONS_SHANGHAI' || m.stage==='CHAMPIONS_PLAYOFFS') {
    if (!s.championsShanghai) return;
    const name=internationalVenue(s.seasonYear,'CHAMPIONS_SHANGHAI',s.historical?.format==='cups-2027').city;
    return {key:'worlds',name:name+'全球冠军赛',kind:'champions',
      matches:[...s.championsShanghai.gslMatches,...s.championsShanghai.playoffMatches]};
  }
  if (id==='MASTERS_SANTIAGO' || id==='MASTERS_LONDON' || m.stage==='MASTERS_PLAYOFFS') {
    const masters = id==='MASTERS_SANTIAGO' ? s.mastersSantiago : id==='MASTERS_LONDON' ? s.mastersLondon
      : [s.mastersSantiago,s.mastersLondon].find(v=>v?.playoffMatches.some(match=>match.id===m.id));
    if (!masters) return;
    return {key:masters.id,name:s.seasonYear >= 2027 ? mastersEventName(s.seasonYear,masters.id,s.historical?.format==='cups-2027') : masters.nameZh,kind:'masters',matches:[...masters.swissMatches,...masters.playoffMatches]};
  }
  if (!r) return;
  if (id==='KICKOFF' || m.stage==='KICKOFF') {
    const bracket=s.kickoffBrackets?.[r];
    if (bracket) return {key:'kickoff-'+r,name:r+' 启点赛',kind:'regional',matches:bracket};
  }
  if (m.stage==='STAGE_PLAYOFFS' || id==='STAGE_1_PLAYOFFS' || id==='STAGE_2_PLAYOFFS') {
    const second=id==='STAGE_2_PLAYOFFS' || s.stage2Playoffs?.[r]?.some(g=>g.id===m.id);
    const round=second?2:1, bracket=(second?s.stage2Playoffs:s.stage1Playoffs)?.[r];
    if (bracket) return {key:'stage'+round+'-'+r,name:r+(s.historical?.format==='cups-2027'?(second?' Cup 2':' Cup 1'):(second?' 第二赛段':' 第一赛段')),
      kind:'regional',matches:[...(second?s.stage2Regular:s.stage1Regular).filter(g=>g.region===r),...bracket]};
  }
}

type Ballot = Identity & { key:string; rounds:number; matches:number; wins:number; acs:number; diff:number; damage:number;
  first:number; completeTiebreaks:boolean; roles:Partial<Record<PlayerRole,number>>; rookie:boolean };
function countBallots(reports:readonly MatchReport[], seasonTeams?:CareerState['teams']):Ballot[] {
  const tally=new Map<string,Ballot>();
  for (const r of [...reports].sort((a,b)=>-newestReport(a,b))) {
    const fullRounds = r.maps.reduce((n,m)=>n+m[1]+m[2],0);
    if (!fullRounds || r.maps.some(m=>m[3]!=='live' && m[3]!=='quick') || r.score[0]===r.score[1]) continue;
    // Event MVP keeps the all-players evidence rule. A season ballot uses a
    // player's own complete series, even when opponents' counters are missing.
    if (!seasonTeams && !reportCombatAwards(r)) continue;
    const coverage=reportParticipation(r);
    if (r.mapParticipants && !coverage) continue;
    const snapshot=new Map((validAwardRoles(r.awardRoles)?r.awardRoles:[]).map(h=>[h[0],h]));
    const sightings=new Map<string,number>();
    for (const [id] of r.players) sightings.set(keyOf(id),(sightings.get(keyOf(id))??0)+1);
    for (const line of r.players) {
      const [id,handle,side,rounds]=line, key=keyOf(id), rawClub=liveClub(r,side);
      const acs=metric(line,'acsPoints');
      const expected = coverage?.get(id);
      if ((coverage ? expected?.rounds!==rounds || expected.side!==side : rounds!==fullRounds) ||
          acs===undefined || sightings.get(key)!==1 || !knownKey(key)) continue;
      const ballotRegion = rawClub.region ?? seasonTeams?.[rawClub.id]?.region;
      if (seasonTeams && !region(ballotRegion)) continue;
      const club = rawClub.region===ballotRegion ? rawClub : {...rawClub,region:ballotRegion};
      const entry=JSON.stringify([key,seasonTeams?ballotRegion:null]);
      const v:Ballot=tally.get(entry)??{id,handle,key,club,rounds:0,matches:0,wins:0,acs:0,diff:0,damage:0,first:0,
        completeTiebreaks:true,roles:{},rookie:false};
      const roleHint=snapshot.get(id);
      v.id=id;v.handle=handle;v.club=club;
      v.rounds+=rounds;v.matches++;v.acs+=acs;
      v.wins+=Number(side==='A' ? r.score[0]>r.score[1] : r.score[1]>r.score[0]);
      const kills=metric(line,'kills'), deaths=metric(line,'deaths'), damage=metric(line,'damageDealt'), first=metric(line,'firstKills');
      if (kills!==undefined && deaths!==undefined && damage!==undefined && first!==undefined) {
        v.diff+=kills-deaths;v.damage+=damage;v.first+=first;
      } else v.completeTiebreaks=false;
      if (roleHint) {
        v.roles[roleHint[1]]=(v.roles[roleHint[1]]??0)+rounds;
        v.rookie ||= roleHint[2];
      }
      tally.set(entry,v);
    }
  }
  return [...tally.values()];
}

function order(a:Ballot,b:Ballot) {
  return b.acs/b.rounds-a.acs/a.rounds || Number(b.completeTiebreaks)-Number(a.completeTiebreaks)
    || (a.completeTiebreaks ? b.diff-a.diff || b.damage/b.rounds-a.damage/a.rounds || b.first-a.first : 0)
    || a.key.localeCompare(b.key);
}

const ANNUAL_BONUS = {
  champions:{points:24,limit:1}, masters:{points:16,limit:2},
  regional:{points:10,limit:3}, fmvp:{points:6,limit:3},
} as const;

function annualScore(p:Ballot,book:PlayerHonorBook,year:number) {
  const awards = book.players[p.key]?.awards ?? [];
  let score = p.acs / p.rounds + 20 * p.wins / p.matches;
  // Use trophies actually earned in this region and season, never a team's
  // active roster, imported champion history, or a player's current employer.
  for (const [kind,rule] of Object.entries(ANNUAL_BONUS)) {
    const titles = new Set(awards.filter(a=>a.year===year && a.kind===kind && a.club.region===p.club.region).map(a=>a.id));
    score += Math.min(titles.size,rule.limit)*rule.points;
  }
  return score;
}

function withIdentity(book:PlayerHonorBook,p:Identity,year:number) {
  const previous=Object.prototype.hasOwnProperty.call(book.players,keyOf(p.id)) ? book.players[keyOf(p.id)] : undefined;
  // A season/event honor from an earlier club must not rewind last affiliation.
  const current = previous ? {...previous} : person(book,p,year);
  if (knownKey(current.id)) book.players[current.id]=current;
  return current;
}

function annualAwards(state:CareerState,book:PlayerHonorBook) {
  const year=state.seasonYear;
  if (book.closedYears.includes(year)) return book;
  // A promoted custom club participates through the same VCT reports as every
  // other team. The independent Challengers/academy archive is not a VCT ballot.
  const data=countBallots(Object.values(state.matchReports).filter(report=>report.year===year),state.teams);
  const primary=new Map<string,Ballot>();
  for (const p of data.filter(p=>p.matches>=3 && p.rounds>=60).sort((a,b)=>b.rounds-a.rounds || order(a,b))) {
    if (!primary.has(p.key)) primary.set(p.key,p);
  }
  for (const region of REGION_IDS) {
    const eligible=[...primary.values()].filter(p=>p.club.region===region)
      .map(p=>({p,score:annualScore(p,book,year)}))
      .sort((a,b)=>b.score-a.score || order(a.p,b.p)).map(row=>row.p);
    const title=region+' 年度颁奖';
    function give(p:Ballot|undefined,kind:HonorKind,position?:AwardPosition) {
      if (!p) return;
      award(withIdentity(book,p,year),p,year,kind,region,title,{region,position,acs:p.acs/p.rounds});
    }
    give(eligible[0],'regionMvp');
    give(eligible.filter(p=>p.rookie && book.players[p.key]?.firstYear===year).sort(order)[0],'rookie');
    for (const pos of positions) {
      give(eligible.find(p=>[...roles].sort((a,b)=>(p.roles[b]??0)-(p.roles[a]??0))[0]===pos && (p.roles[pos]??0)>0),
        'firstTeam',pos);
    }
  }
  return {...book,closedYears:[...book.closedYears,year]};
}

function mapKills(map:MapScoreRecord,p:Player,side:'A'|'B') {
  const rows=map.playerTotals??map.reportStats?.players;
  if (!rows) return 0;
  const candidates=rows.filter(r=>r.playerId===p.id && (!('teamSide' in r) || r.teamSide===side));
  if (candidates.length!==1) return 0;
  const [line]=candidates;
  return line && line.roundsPlayed===map.teamAScore+map.teamBScore && integer(line.kills) ? line.kills : 0;
}

export function settleMatchHonors(
  previous:CareerState, completed:CareerState, match:ScheduleMatch, ownsTable=false,
): Pick<CareerState,'playerHonors'|'matchReports'> {
  const s=completed, year=s.seasonYear, slot=reportKey(year,match.id);
  const original=s.matchReports[slot];
  if (!original || previous.matchReports[slot]?.awardRoles) {
    return {playerHonors:previous.playerHonors,matchReports:s.matchReports};
  }
  const before=previous.playerHonors??emptyBook();
  let book={...before,players:{...before.players}};
  const frozen=previous.activeLiveMatch?.matchId===match.id?previous.activeLiveMatch:undefined;
  const sides=[['A',frozen?.teamA??previous.teams[original.teamA.id]],['B',frozen?.teamB??previous.teams[original.teamB.id]]] as const;
  const report:MatchReport={...original,awardRoles:[]};
  const performance=new Map(original.players.map(p=>[p[0],p] as const));
  const entrants=new Map<string,{ref:Identity;row:HonorPerson}>();
  const played = reportParticipation(report);
  const bench = played ? previous.youthAcademy.reserves.map(r=>r.player) : [];
  for (const [side,t] of sides) for (const p of t ? played ? registerForMaps(seriesTeam(t,bench)) : t.roster : []) {
    if (played && played.get(p.id)?.side!==side) continue;
    const ref={id:p.id,handle:p.handle,club:liveClub(report,side)};
    if (entrants.has(p.id) || !knownKey(playerKey(p))) continue;
    const bio=profile(p,year);
    report.awardRoles!.push([p.id,p.role,!bio.simulatedAge && bio.age<=21]);
    const row=person(book,ref,year);
    entrants.set(p.id,{ref,row});
    const measured=performance.get(p.id);
    countAppearance(row,ref,report,measured?.[2]===side ? metric(measured,'kills')??0 : 0);
    match.mapResults.forEach((map,i)=>{
      const kills=mapKills(map,p,side);
      if (kills>=30) award(row,ref,year,'map30',match.id+':'+i,MAPS_BY_ID[map.mapId]?.nameZh??'单图',
        {value:kills,matchId:match.id});
    });
  }
  // finishSeries owns the unpublished table produced by withMatchReport.
  // Replacing only awardRoles leaves the handle index and all prior snapshots intact.
  const matchReports=ownsTable && s.matchReports!==previous.matchReports
    ? s.matchReports : appendReport(s.matchReports,slot,report);
  if(matchReports===s.matchReports)matchReports[slot]=report;
  const event=(match.bracketSlot==='GF' || match.stage==='KICKOFF') ? matchCompetition(s,match):undefined;
  const final=match.bracketSlot==='GF' && !!match.winnerId;
  if (event && (final || (event.key.startsWith('kickoff-') &&
      !event.matches.some(m=>m.bracketSlot==='GF') && event.matches.every(m=>m.status==='COMPLETED')))) {
    if (final) {
      for (const {ref,row} of entrants.values()) if (ref.club.id===match.winnerId) {
        award(row,ref,year,event.kind,event.key,event.name,{matchId:match.id});
        if (!row.awards.some(a=>a.kind==='grandSlam') &&
            row.awards.some(a=>a.kind==='champions') && row.awards.some(a=>a.kind==='masters')) {
          award(row,ref,year,'grandSlam','career','全球冠军赛＋大师赛',{matchId:match.id});
        }
      }
      const fmvp=reportCombatAwards(report)?.mvpPlayerId;
      const winner=fmvp&&entrants.get(fmvp), stats=fmvp&&performance.get(fmvp);
      if (winner && stats && winner.ref.club.id===match.winnerId) award(winner.row,winner.ref,year,'fmvp',event.key,event.name,
        {acs:metric(stats,'acsPoints')!/stats[3],matchId:match.id});
    }
    // Event MVP is an aggregate across the event, not the final's FMVP.
    const series=event.matches.flatMap(m=>matchReports[reportKey(year,m.id)]??[]);
    const best=countBallots(series).filter(p=>p.matches>=2 && p.rounds>=30).sort(order)[0];
    if(best) award(withIdentity(book,best,year),best,year,'eventMvp',event.key,event.name,{acs:best.acs/best.rounds,matchId:match.id});
  }
  if (s.phase==='COMPLETED' && previous.phase!=='COMPLETED') book=annualAwards({...s,matchReports},book);
  return {playerHonors:book,matchReports};
}

export const HALL_MIN=8;
export const CLUB_HALL_MIN=6;
const honorPoints: Record<HonorKind,number> = {
  champions:8,masters:5,regional:3,fmvp:3,eventMvp:2,regionMvp:3,firstTeam:1,rookie:1,
  map30:0,matches100:1,kills1000:1,grandSlam:0,
};
export const honorScore = (p:HonorPerson,club?:string) => p.awards
  .filter(a=>club===undefined || clubKey(a.club.id)===club).reduce((sum,a)=>sum+honorPoints[a.kind],0);
export const isHallMember=(p:HonorPerson,club?:string)=>!!p.retirement && honorScore(p,club)>=(club?CLUB_HALL_MIN:HALL_MIN);

export function retireHonoredPlayers(book:PlayerHonorBook|undefined,retired:readonly Player[],year:number,teams:Record<string,Team>) {
  if (!book || !retired.length) return book;
  const players={...book.players};
  for (const p of retired) {
    const key=playerKey(p), row=Object.prototype.hasOwnProperty.call(players,key)?players[key]:undefined;
    if (!row || row.retirement) continue;
    const club=teams[p.teamId];
    players[key]={...row,handle:p.handle,retirement:{year,club:club?clubOf(club):row.lastClub}};
  }
  return {...book,players};
}
