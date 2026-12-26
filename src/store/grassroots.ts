import { officialTactics } from './tacticalGrowth';
import { proRegenId, reservedProIds } from '../data/proRegenIds';
import { REGIONS_BY_ID } from '../data/regions';
import { MAP_IDS } from '../data/maps';
import { localSimulationNationality, withPlayerResidency } from '../data/residency';
import { createSeededRng, fixtureSeed, seedWord } from '../engine/SeededRng';
import type { FinanceEntry, MapScoreRecord, Player, RegionId, ScheduleMatch, Team } from '../types';
import type { ChallengersState } from '../types/challengers';
import { academyAfterSeries, grassrootsFoundingStipend, type YouthPlayer } from './youthAcademy';
import { customAcademyAfterSeries } from './customAcademyProgress';
import { studyAfterOfficialSeries } from './agentStudy';
import { cohesionAfterSeries } from './lineupCohesion';
import { masteryAfterSeries, refreshScrimQuota } from './scrims';
import { computeRegionStandings, simulateSeriesResult } from './tournamentEngine';
import { buildChallengersRetentionFixture, challengersMapPool } from './challengers';
import { appendReport } from './regenRegistry';
import { reportKey } from './matchReports';
import { contractOf, teamSales } from './transferEngine';
import type { CareerState } from './useCareerStore';

export const GRASSROOTS_OPENING_FUNDS=72_000;
export type GrassrootsStartInput={region:RegionId;name:string;shortName:string;primaryColor:string;secondaryColor:string};
export type GrassrootsEvent={year:number;kind:'ascended'|'extended'|'retained'|'relegated';detail:string};
export interface GrassrootsCareer {
  teamId:string;
  region:RegionId;
  tier:'challengers'|'vct';
  foundedYear:number;
  seat?:{enteredYear:number;expiresAfter:number;displacedTeam:Team};
  retention?:{fixture:ScheduleMatch;rival:Team};
  history:GrassrootsEvent[];
}

const colour=(s:string)=>/^#[0-9a-f]{6}$/i.test(s);
const roles=['Controller','Initiator','Sentinel','Duelist','Flex'] as const;
const agents=[['omen','brimstone','viper'],['sova','fade','kayo'],['cypher','killjoy','vyse'],
  ['jett','raze','neon'],['sage','omen','skye']];



export function grassrootsNameError(config:GrassrootsStartInput) {
  const name=config.name.trim(), short=config.shortName.trim();
  if (!Object.prototype.hasOwnProperty.call(REGIONS_BY_ID,config.region)) return '请选择有效的四赛区之一。';
  if (!name || [...name].length>24 || /[\p{C}<>]/u.test(name)) return '请输入 1–24 字的俱乐部名称。';
  if (!/^[\p{L}\p{N}][\p{L}\p{N}.-]{1,7}$/u.test(short)) return '简称使用 2–8 个字母、汉字或数字，可含连字符。';
  if (!colour(config.primaryColor)||!colour(config.secondaryColor)) return '主色和副色都须为有效颜色。';
  return '';
}

/** This local squad never borrows real players from another registration. */
export function buildGrassrootsSquad(config:GrassrootsStartInput, year=2026) {
  if (grassrootsNameError(config)) return;
  const {region,primaryColor,secondaryColor}=config;
  const name=config.name.trim(),shortName=config.shortName.trim();
  const id='grassroots-'+region.toLowerCase()+'-'+seedWord(JSON.stringify([region,name,shortName])).toString(36);
  const rng=createSeededRng(JSON.stringify([id,year,'founding']));
  const salaries=[5900,5700,5600,4000,3800] as const;
  const origins:('低薪自由人'|'本队青训')[]=[];
  const used=reservedProIds();
  const roster=roles.map((role,i):Player=>{
    // Raise the floor without raising the ceiling of a free starting squad.
    const junior=i>=3, rating=junior?76+Math.floor(rng()*5):75+Math.floor(rng()*3);
    const birthYear=year-(junior?16+Math.floor(rng()*3):24+Math.floor(rng()*4));
    const potential=junior?89+Math.floor(rng()*6):Math.max(80,rating+4);
    const key='founding-'+id+'-'+(i+1);
    const player:Player=withPlayerResidency({id:id+':p:'+key,teamId:id,role,handle:proRegenId(region,key,used).handle,
      name:junior?'本区青训新秀（模拟）':'本区低薪自由选手（模拟）',originRegion:region,
      nationality:localSimulationNationality[region],rating,aim:rating,gameSense:rating,clutch:rating,
      utility:rating,composure:rating,isIgl:i===1,agentPool:[...agents[i]!],traits:[],
      marketValue:junior?48_000:45_000,development:{birthYear,potential,simulatedAge:true}});
    origins.push(junior?'本队青训':'低薪自由人');
    if (!junior) return player;
    const youth:YouthPlayer['youth']={birthplace:region,birthYear,potential,salary:grassrootsFoundingStipend(salaries[i]!),initialRating:rating,
      xp:0,lastBonus:0,homegrownClub:id};
    return {...player,youth} as YouthPlayer;
  });
  const team:Team={id,region,name,shortName,group:'Omega',primaryColor,secondaryColor,budget:GRASSROOTS_OPENING_FUNDS,
    attackRating:75,defenseRating:75,roster,designatedIglId:roster[1]!.id,mapMastery:{
      ...Object.fromEntries(MAP_IDS.map(id=>[id,72])),abyss:72,bind:72,corrode:72,haven:72,lotus:72,summit:72,sunset:72,ascent:72,
    }};
  return {team,wages:salaries,origins};
}

export type GrassrootsFoundingSnapshot = NonNullable<ReturnType<typeof buildGrassrootsSquad>>;

export const grassrootsEntry=(team:Team)=>({team,kind:'grassroots' as const});

export function recordGrassrootsEvent(g:GrassrootsCareer, event:GrassrootsEvent):GrassrootsCareer {
  return {...g,history:[...g.history,event].slice(-24)};
}

/** Only the fictional delegated mode can replace a non-partner field slot. */
export function admitGrassroots(g:GrassrootsCareer,teams:Record<string,Team>,year:number) {
  const home=teams[g.teamId];
  if (!home || g.tier!=='challengers') return;
  const eligible=Object.values(teams).filter(t=>t.id!==home.id && t.region===g.region && !t.isPartner);
  const mean=(team:Team)=>team.roster.reduce((n,p)=>n+p.rating,0)/Math.max(1,team.roster.length);
  const guest=eligible.sort((a,b)=>mean(a)-mean(b)||a.id.localeCompare(b.id))[0];
  if (!guest || Object.values(teams).filter(t=>t.region===g.region).length!==13) return;
  const {[guest.id]:ignored,...field}=teams;
  void ignored;
  field[home.id]={...home,group:guest.group};
  return {teams:field,grassroots:recordGrassrootsEvent({...g,tier:'vct',seat:{
    enteredYear:year,expiresAfter:year+1,displacedTeam:guest,
  },retention:undefined},{year,kind:'ascended',detail:'晋升赛夺冠 · 临时替代 '+guest.shortName+' 的模拟访客席位'})};
}

export function demoteGrassroots(g:GrassrootsCareer,teams:Record<string,Team>,year:number,reason:string) {
  const guest=g.seat?.displacedTeam;
  if (!guest || !teams[g.teamId] || teams[guest.id]) return;
  return {teams:{...teams,[guest.id]:guest},grassroots:recordGrassrootsEvent(
    {...g,tier:'challengers',seat:undefined,retention:undefined},{year,kind:'relegated',detail:reason})};
}

export function grassrootsPremierDecision(s:CareerState) {
  const g=s.grassroots,seat=g?.seat;
  if (!g||g.tier!=='vct'||!seat||s.phase!=='COMPLETED'||!s.userTeamId) return;
  const international=[s.mastersSantiago,s.mastersLondon].some(m=>m &&
    (m.topSeeds.some(q=>q.teamId===g.teamId)||Object.prototype.hasOwnProperty.call(m.swissRecords,g.teamId)||
      [...m.swissMatches,...m.playoffMatches].some(row=>row.teamAId===g.teamId||row.teamBId===g.teamId)))
    || !!s.championsShanghai?.qualifiers.some(q=>q.teamId===g.teamId);
  const regular=[...s.stage1Regular,...s.stage2Regular];
  const table=computeRegionStandings(g.region,s.teams,regular,{qualifyCountPerGroup:0,includeCrossGroup:true});
  const placement=table.find(row=>row.teamId===g.teamId);
  const rank=placement?.played ? placement.rank : undefined;
  if (g.retention?.fixture.status==='COMPLETED') return g.retention.fixture.winnerId===g.teamId
    ? {type:'retain' as const,expiresAfter:Math.max(seat.expiresAfter,s.seasonYear+1),reason:'赢下保级 BO3，保留模拟席位'}
    : {type:'demote' as const,reason:'保级 BO3 '+g.retention.fixture.teamAMapsWon+':'+
      g.retention.fixture.teamBMapsWon+' 负于 '+g.retention.rival.shortName};
  if (g.retention || rank===table.length) return {type:'retention' as const,rank};
  if (international) return {type:'extend' as const,expiresAfter:Math.max(seat.expiresAfter,s.seasonYear+2),reason:'获得国际赛资格，续期两年'};
  if (rank!==undefined&&rank<=6) return {type:'retain' as const,expiresAfter:Math.max(seat.expiresAfter,s.seasonYear+1),reason:'联赛总排名前六，达到模拟保级线'};
  if (s.seasonYear>=seat.expiresAfter) return {type:'demote' as const,reason:'两年考核期结束，未达到模拟保级线'};
  return {type:'retain' as const,expiresAfter:seat.expiresAfter,reason:'首个考核赛季结束，剩余席位有效期不变'};
}

export function buildRetention(year:number,home:Team,rival:Team) {
  return {rival,fixture:{...buildChallengersRetentionFixture(year,home,rival),bestOf:3 as const}};
}

export function finishRetention(g:GrassrootsCareer,home:Team,year:number, maps?:readonly MapScoreRecord[]) {
  const contest=g.retention;
  if (!contest || contest.fixture.status!=='PENDING' || contest.fixture.teamAId!==home.id ||
    contest.fixture.teamBId!==contest.rival.id) return;
  const seed=fixtureSeed(year,contest.fixture.id,home.id,contest.rival.id);
  let result;
  if (maps) {
    if (maps.length<2||maps.length>3||new Set(maps.map(m=>m.mapId)).size!==maps.length ||
        maps.slice(0,-1).every(m=>m.winnerId===maps[0]!.winnerId) && maps.length===3) return;
    const pool=challengersMapPool(year);
    if (maps.some(m=>{
      const hi=Math.max(m.teamAScore,m.teamBScore),lo=Math.min(m.teamAScore,m.teamBScore);
      const winner=m.teamAScore>m.teamBScore?home.id:contest.rival.id;
      return !pool.includes(m.mapId)||!Number.isInteger(hi)||!Number.isInteger(lo)||lo<0||
        hi<13||(hi>13?hi-lo!==2:lo>11)||m.winnerId!==winner;
    })) return;
    const a=maps.filter(m=>m.winnerId===home.id).length,b=maps.length-a;
    if (a!==2&&b!==2) return;
    result={winnerId:a>b?home.id:contest.rival.id,loserId:a>b?contest.rival.id:home.id,teamAMapsWon:a,teamBMapsWon:b,mapResults:[...maps]};
  } else result=simulateSeriesResult(home,contest.rival,3,undefined,{seed,reportSeed:seed,mapPool:challengersMapPool(year)});
  return {...g,retention:{...contest,fixture:{...contest.fixture,...result,status:'COMPLETED' as const}}};
}

export function afterChallengersResult(s:CareerState,next:ChallengersState):Partial<CareerState> {
  const g=s.grassroots;
  if (!g||g.tier!=='challengers') return {challengers:next};
  const old=s.challengers?.regions[g.region], league=next.regions[g.region];
  let draft={...s,challengers:next};
  let games=0;
  for (const match of league.fixtures) {
    if (match.status!=='COMPLETED'||(match.teamAId!==g.teamId&&match.teamBId!==g.teamId) ||
      old?.fixtures.some(row=>row.id===match.id&&row.status==='COMPLETED')) continue;
    const report=Object.values(league.reports).find(row=>row.id===match.id);
    if(report){
      const key=reportKey(report.year,report.id);
      if(!draft.matchReports[key]){
        // Preserve only the managed club's scoreline once; the active
        // Challengers shelf remains the source of any detailed player data.
        const {review:_review,players:_p,awardRoles:_awards,mapParticipants:_lineup,...header}=report;
        draft={...draft,matchReports:appendReport(draft.matchReports,key,{...header,players:[],scoreOnly:'legacy',
          story:{event:'CHALLENGERS',...(match.bracketSlot==='GF'?{final:true,elimination:true}:{})}})};
      }
    }
    const teams={...cohesionAfterSeries(masteryAfterSeries(draft.teams,match,s.careerDifficulty),match)};
    teams[g.teamId]=officialTactics(teams[g.teamId]!,s.seasonYear,match,false,match.tierSlot==='GF'&&match.winnerId===g.teamId?.35:0);
    const progress=academyAfterSeries({...draft,teams},report,s.seasonYear);
    draft={...draft,...progress,teams:customAcademyAfterSeries(progress.teams??teams,report)};
    draft={...draft,...studyAfterOfficialSeries(draft,match)};
    games++;
  }
  const clubFinance=league.phase==='complete'?settleGrassrootsFinance(draft):draft.clubFinance;
  return games ? {challengers:next,teams:draft.teams,youthAcademy:draft.youthAcademy,clubFinance,
    ...(draft.matchReports!==s.matchReports?{matchReports:draft.matchReports}:{}),
    ...(draft.playerPatches!==s.playerPatches?{playerPatches:draft.playerPatches}:{}),
    currentWeek:Math.max(s.currentWeek,...league.fixtures.filter(row=>row.status==='COMPLETED').map(row=>row.round)),
    scrimQuota:refreshScrimQuota(s.scrimQuota)} : {...(clubFinance!==s.clubFinance?{clubFinance}:{}),challengers:next};
}

export function settleGrassrootsFinance(s:CareerState) {
  const g=s.grassroots, home=g&&s.teams[g.teamId], league=g&&s.challengers?.regions[g.region];
  const f=s.clubFinance;
  if (!g || g.tier!=='challengers' || !home || !league || league.phase!=='complete') return f;
  const date=new Date().toISOString(), seasonYear=s.seasonYear, prefix='challengers:'+seasonYear+':'+home.id+':';
  if (f.ledger.some(row=>row.id===prefix+'share')) return f;
  const played=league.fixtures.filter(m=>m.status==='COMPLETED'&&(m.teamAId===home.id||m.teamBId===home.id));
  const wins=played.filter(m=>m.winnerId===home.id).length;
  // Regional travel and extra playoff dates are real costs. Participation
  // funding means reaching more rounds isn't a net punishment for modest clubs.
  const appearance=900*Math.min(16,played.length);
  // Cover the founding annual payroll on a modest season; wins still matter,
  // and extra recruiting/training can consume the renewal reserve.
  const share=27_000+Math.min(wins,12)*1600;
  const prize=(league.championId===home.id?10_000:0)+(league.ascensionWinnerId===home.id?22_000:0);
  const wages=teamSales(s,home).reduce((n,p)=>{
    const c=contractOf(s.transferMarket,p);
    return n+((c.prepaidThrough??0)>=seasonYear || p.emergencyCallUp ? 0 : c.salary);
  },0);
  const wagesPaid=Math.min(wages,Math.max(0,f.balance+share+appearance+prize-8000));
  const upkeep=Math.min(6_000,Math.max(0,f.balance+share+appearance+prize-wagesPaid-8000));
  const ledger:FinanceEntry[]=[{id:prefix+'share',date,seasonYear,category:'SPONSOR',kind:'leagueShare',amount:share,
    note:'次级联赛年度基础分成 · '+wins+' 胜'}];
  if (appearance) ledger.push({id:prefix+'appearance',date,seasonYear,category:'SPONSOR',kind:'leagueShare',amount:appearance,
    note:'次级联赛出场补贴 · '+Math.min(16,played.length)+' 场'});
  if (prize) ledger.push({id:prefix+'prize',date,seasonYear,category:'PRIZE',kind:'regionalTitle',amount:prize,
    note:'次级联赛／晋升赛赛季奖金'});
  if (wagesPaid) ledger.push({id:prefix+'salary',date,seasonYear,category:'SALARY',kind:'squadSalary',amount:-wagesPaid,
    note:'次级联赛年终薪资（已预付合约不重复结算）'});
  if (upkeep) ledger.push({id:prefix+'upkeep',date,seasonYear,category:'UPKEEP',kind:'upkeep',amount:-upkeep,note:'次级联赛年度维护费'});
  return {...f,balance:f.balance+share+appearance+prize-wagesPaid-upkeep,prizeMoneyEarned:f.prizeMoneyEarned+prize,
    ledger:[...f.ledger,...ledger]};
}
