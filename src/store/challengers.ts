import { officialTactics } from './tacticalGrowth';
import type { CareerDifficulty } from '../data/careerDifficulty';
import { seasonMapMastery } from './mapMasteryForm';
import { careerRegenIds } from './regenRegistry';
import { ALL_MAP_IDS, MAP_IDS } from '../data/maps';
import { REGION_IDS } from '../data/regions';
import { createSeededRng, fixtureSeed } from '../engine/SeededRng';
import type { MapId, MapScoreRecord, RegionId, ReportTeam, Team } from '../types';
import type {
  ChallengersArchive, ChallengersEntry, ChallengersFixture, ChallengersLeague, ChallengersStage, ChallengersStanding, ChallengersState,
} from '../types/challengers';
import { cohesionAfterSeries } from './lineupCohesion';
import { createMatchReport, measured, seasonLeaderboard, seasonTeamLeaderboard } from './matchReports';
import { rookie } from './playerDevelopment';
import { importCount, playerKey } from './playerRegions';
import { masteryAfterSeries } from './scrims';
import { simulateSeriesResult } from './tournamentEngine';
import { playedAgentEvidence } from './agentStudy';


const CLUBS: Record<RegionId, readonly (readonly [string,string])[]> = {
  CN: [['NRST','北辰信号'],['CLDV','云脉竞技'],['DUSK','暮线电竞'],['GLIM','荧野战队'],['JDRF','玉潮竞技'],['LITE','微光社'],['ORBT','星轨工坊'],['SBRG','山桥电竞']],
  Pacific: [['REEF','Reef Circuit'],['MIST','Mistral Wave'],['ATOL','Atoll Five'],['KOEL','Koel Syndicate'],['GLSS','Tidal Glass'],['TXLT','Twilight Current'],['COVE','Lantern Cove'],['ISL7','Island Seven']],
  Americas: [['PLSM','Plasma Union'],['ARCH','Boreal Arch'],['CMET','Comet Yard'],['SOLA','Sol Array'],['EMBR','Ember Rail'],['BNDR','Border Echo'],['MESA','Mesa Divide'],['OCOT','Ocotillo Five']],
  EMEA: [['MRDN','Meridian Club'],['VRTE','Vertebra'],['WAVE','Soundwave Five'],['NVSK','Novask'],['LYRA','Lyra Union'],['DUNE','Dune Meridian'],['SNWD','Snowdrift'],['ARCA','Arcadia Atlas']],
};
const COLORS = ['#8961EB','#3AAD97','#C64B4B','#C17F2B','#477DC3','#B16F9F','#267A99','#6469CC'];
const ROLES = ['Duelist','Initiator','Controller','Sentinel','Flex'] as const;
const TIER2_CLUB_COUNT = 8;
const MAX_TEAMS = 12;
const HISTORY_LIMIT = 4;
const YEAR_MIN = 2024;
const YEAR_MAX = 9999;
const sortId = (a:string,b:string) => a < b ? -1 : a > b ? 1 : 0;
const registered = (t:Team) => [...t.roster,...(t.reserves??[])];

export const CHALLENGERS_FORMAT = '本作架空次级联赛 · 历史晋升赛灵感';
export const CHALLENGERS_RULES = '单循环 BO3，前四进季后赛。同胜场依次比较组内交手、净胜图、净胜回合。';
export const canEnterAscension = (entry:ChallengersEntry | undefined):boolean =>
  !!entry && !entry.parentClubId && (entry.kind==='independent'||entry.kind==='grassroots');
const validYear = (y:unknown):y is number => typeof y==='number' && Number.isInteger(y) && y>=YEAR_MIN && y<=YEAR_MAX;

function legalEntry(e:ChallengersEntry, region:RegionId) {
  const t=e.team;
  return t.region===region && !!t.id && t.roster.length===5 && (t.reserves?.length??0)<=2 &&
    (e.kind==='academy' ? isId(e.parentClubId) && e.parentClubId!==t.id :
      canEnterAscension(e) && !t.id.startsWith('academy-')) &&
    registered(t).every(p=>p.teamId===t.id && isId(p.id) && Array.isArray(p.agentPool) && p.agentPool.length>0) &&
    new Set(registered(t).map(playerKey)).size===registered(t).length && importCount(t)<=2;
}

/** Active competitive rotation. Regional competitions share the same map set in a given year. */
export function challengersMapPool(year:number):MapId[] {
  if (year<=2026) return [...MAP_IDS];
  const offset=(year-2026)*4%ALL_MAP_IDS.length;
  return [...ALL_MAP_IDS.slice(offset),...ALL_MAP_IDS.slice(0,offset)].slice(0,7);
}

function independentTeam(year:number,region:RegionId,index:number, used:Set<string>, former?:ChallengersEntry):ChallengersEntry {
  if (former?.kind==='independent' && legalEntry(former,region)) return former;
  const [shortName,name]=CLUBS[region][index]!;
  const code=region.toLowerCase(), id='challengers-'+code+'-'+shortName.toLowerCase();
  const rng=createSeededRng('regional-contenders:'+year+':'+id);
  const roll=(n:number)=>Math.floor(rng()*n);
  const team:Team = {
    id,name,shortName,region,group:index%2?'Omega':'Alpha',primaryColor:COLORS[index]!,secondaryColor:'#E2E8F0',
    budget:92000+roll(48001),attackRating:70+roll(11),defenseRating:70+roll(11),
    mapMastery:{abyss:72,bind:72,corrode:72,haven:72,lotus:72,summit:72,sunset:72,ascent:72},
    roster:[],
  };
  for (const map of ALL_MAP_IDS) team.mapMastery[map]=67+roll(13);
  team.roster=ROLES.map((role,seat)=>{
    const prospect=rookie(team,role,year,seat+1,used);
    // Club-specific skills favor different identities without seeding an automatic title winner.
    const strength=(index<3?5:index<6?2:0)+roll(4);
    const rating=prospect.rating+strength;
    const isIgl=role==='Initiator';
    return {...prospect,rating,aim:prospect.aim+strength,
      gameSense:prospect.gameSense+strength,utility:prospect.utility+strength,
      clutch:prospect.clutch+strength,composure:prospect.composure+strength,
      ...(isIgl?{isIgl,iglReading:rating+2,iglCalling:rating+1}:{}),
      development:{...prospect.development!,potential:Math.max(rating+1,prospect.development!.potential)}};
  });
  team.designatedIglId=team.roster[1]!.id;
  return {team,kind:'independent'};
}

function fixture(year:number,region:RegionId,tierStage:ChallengersStage,round:number,seats:string,
  teamAId:string,teamBId:string,tierSlot?:ChallengersFixture['tierSlot']):ChallengersFixture {
  return {
    id:['challengers',year,region,tierStage,round,seats].join(':'),
    year,region,tierStage,...(tierSlot?{tierSlot}:{}),round,
    stage:tierStage==='regular'?'REGULAR_SEASON':'PLAYOFFS',bestOf:tierSlot==='GF'||tierSlot==='LF'?5:3,
    teamAId,teamBId,status:'PENDING',teamAMapsWon:0,teamBMapsWon:0,winnerId:null,mapResults:[],
  };
}

/** Circle pairing: each pair meets once, one at most per round; odd fields have one bye. */
function regularFixtures(year:number,region:RegionId,ids:string[]) {
  const order:(string|null)[]=[...ids].sort(sortId);
  if (order.length%2) order.push(null);
  const out:ChallengersFixture[]=[];
  for (let r=1;r<order.length;r++) {
    for(let i=0;i<order.length/2;i++){
      const a=order[i],b=order[order.length-1-i];
      if(!a||!b) continue;
      const flip=i===0?r%2===0:i%2===1;
      out.push(fixture(year,region,'regular',r,String(i+1),flip?b:a,flip?a:b));
    }
    order.splice(1,0,order.pop()!);
  }
  return out;
}

function summary(team?:Team):ReportTeam|undefined {
  return team ? {id:team.id,name:team.name,shortName:team.shortName,region:team.region} : undefined;
}
function archive(state:ChallengersState):ChallengersArchive {
  const regions=Object.fromEntries(REGION_IDS.map(region=>{
    const league=state.regions[region];
    return [region,{played:Object.keys(league.reports).length,standings:challengersStandings(league),
      champion:summary(league.entries[league.championId??'']?.team),
      ascensionWinner:summary(league.entries[league.ascensionWinnerId??'']?.team)}];
  })) as ChallengersArchive['regions'];
  return { year:state.year,regions };
}

/** Pure, deterministic, save-local. Real Tier 1 clubs/reports are never rewritten. */
export function createChallengers(year:number,extras:readonly ChallengersEntry[]=[],previous?:ChallengersState, used=careerRegenIds({challengers:previous,teams:Object.fromEntries(extras.map(e=>[e.team.id,e.team]))}),level?:CareerDifficulty):ChallengersState {
  if(!validYear(year)) throw new RangeError('无效的次级联赛赛季年份');
  if(previous?.year===year) return extras.reduce(putChallengersEntry,previous);
  const knownPlayers=new Set<string>(), knownTeams=new Set<string>();
  const unique=(entry:ChallengersEntry)=>{
    const team=entry.team, keys=registered(team).map(playerKey);
    if(knownTeams.has(team.id)||keys.some(p=>knownPlayers.has(p))) return false;
    knownTeams.add(team.id);
    for(const p of keys) knownPlayers.add(p);
    return true;
  };
  const regions=Object.fromEntries(REGION_IDS.map(region=>{
    const custom=extras.filter(e=>e.team.region===region && e.kind!=='independent' && legalEntry(e,region))
      .slice(0,4).filter(unique);
    const competitorIds=CLUBS[region].map(([code])=>'challengers-'+region.toLowerCase()+'-'+code.toLowerCase());
    const ai=competitorIds.flatMap((id,i)=>{
      const former=previous?.regions[region].entries[id];
      const original=independentTeam(year,region,i,used,former);
      if(level && former) original.team=seasonMapMastery(original.team,level,former.team);
      if(unique(original)) return [original];
      // A promoted/poached alumnus may now be registered for a human club.
      const replacement=independentTeam(year,region,i,used);
      return unique(replacement)?[replacement]:[];
    });
    const entries=Object.fromEntries([...custom,...ai.slice(0,TIER2_CLUB_COUNT-custom.length)].map(e=>[e.team.id,e]));
    const league:ChallengersLeague={year,region,mapPool:challengersMapPool(year),entries,
      fixtures:regularFixtures(year,region,Object.keys(entries)),reports:{},phase:'regular'};
    return [region,league];
  })) as ChallengersState['regions'];
  const history=previous && previous.year<year ? [archive(previous),...previous.history].slice(0,HISTORY_LIMIT):[];
  return {schema:1,year,regions,history};
}

function replaceLeague(s:ChallengersState,league:ChallengersLeague) {
  return {...s,regions:{...s.regions,[league.region]:league}};
}

export function getChallengersEntry(s:ChallengersState,teamId:string):ChallengersEntry|undefined {
  for(const region of REGION_IDS){
    const league=s.regions[region];
    if(Object.prototype.hasOwnProperty.call(league.entries,teamId)) return league.entries[teamId];
  }
}
export function getChallengersFixture(s:ChallengersState,matchId:string) {
  for(const region of REGION_IDS) {
    const league=s.regions[region], fixture=league.fixtures.find(f=>f.id===matchId);
    if(fixture) return {league,fixture};
  }
}
export function nextChallengersFixture(s:ChallengersState,teamId:string):ChallengersFixture|undefined {
  const entry=getChallengersEntry(s,teamId);
  return entry && s.regions[entry.team.region].fixtures.find(m=>m.status==='PENDING' &&
    (m.teamAId===teamId||m.teamBId===teamId));
}

/** Schedule membership is locked after first play. Registered roster edits affect the next
 * match, never a frozen session's evidence or an archived report's team/player identity. */
export function putChallengersEntry(s:ChallengersState,entry:ChallengersEntry):ChallengersState {
  const t=entry.team, league=s.regions[t.region];
  if(!league||!legalEntry(entry,t.region)) return s;
  const old=getChallengersEntry(s,t.id);
  if(old && (old.team.region!==t.region||old.kind!==entry.kind||old.parentClubId!==entry.parentClubId)) return s;
  if(!old && (league.phase!=='regular'||league.fixtures.some(f=>f.status==='COMPLETED')||
    Object.keys(league.entries).length>=MAX_TEAMS)) return s;
  const identities=new Set(registered(t).map(playerKey));
  if(Object.values(s.regions).some(l=>Object.values(l.entries).some(e=>e.team.id!==t.id &&
    registered(e.team).some(p=>identities.has(playerKey(p)))))) return s;
  if(old===entry) return s;
  const entries={...league.entries,[t.id]:entry};
  return replaceLeague(s,{...league,entries,
    fixtures:old?league.fixtures:regularFixtures(s.year,t.region,Object.keys(entries))});
}

export function challengersStandings(league:ChallengersLeague):ChallengersStanding[] {
  const rows=Object.fromEntries(Object.keys(league.entries).map(teamId=>[teamId,
    {teamId,rank:0,played:0,wins:0,losses:0,mapDiff:0,roundDiff:0,headToHeadWins:0}]));
  const regular=league.fixtures.filter(f=>f.status==='COMPLETED'&&f.tierStage==='regular');
  for(const f of regular){
    const a=rows[f.teamAId??''],b=rows[f.teamBId??''];
    if(!a||!b||!f.winnerId) continue;
    const won=f.winnerId===a.teamId;
    const mapDiff=f.teamAMapsWon-f.teamBMapsWon, roundDiff=f.mapResults.reduce((n,m)=>n+m.teamAScore-m.teamBScore,0);
    a.played++; b.played++; a.wins+=Number(won);b.wins+=Number(!won);
    a.losses+=Number(!won);b.losses+=Number(won);
    a.mapDiff+=mapDiff;b.mapDiff-=mapDiff;a.roundDiff+=roundDiff;b.roundDiff-=roundDiff;
  }
  for(const f of regular){
    const a=rows[f.teamAId??''],b=rows[f.teamBId??''], winner=rows[f.winnerId??''];
    if(a&&b&&winner&&a.wins===b.wins) winner.headToHeadWins++;
  }
  return Object.values(rows).sort((a,b)=>b.wins-a.wins||b.headToHeadWins-a.headToHeadWins||
    b.mapDiff-a.mapDiff||b.roundDiff-a.roundDiff||sortId(a.teamId,b.teamId)).map((r,i)=>({...r,rank:i+1}));
}

const nextRound=(l:ChallengersLeague)=>1+(l.fixtures.at(-1)?.round??0);
type Slot=NonNullable<ChallengersFixture['tierSlot']>;
/** A drawn V3.5/3.6 bracket must retain its original fixture IDs, seeds and checkpoints. */
export const legacyChallengersBracket=(l:ChallengersLeague)=>
  l.fixtures.some(f=>f.tierStage==='playoffs'&&f.tierSlot==='SF1');
function seedElimination(l:ChallengersLeague,tier:'playoffs'|'ascension',ids:string[],legacy:boolean) {
  const round=nextRound(l), make=(a:string,b:string,slot:NonNullable<ChallengersFixture['tierSlot']>)=>
    fixture(l.year,l.region,tier,round,slot,a,b,slot);
  if(ids.length>=4) return [make(ids[0]!,ids[3]!,legacy?'SF1':'U1'),make(ids[1]!,ids[2]!,legacy?'SF2':'U2')];
  if(ids.length===3) return [make(ids[1]!,ids[2]!,'SF2')];
  if(ids.length===2) return [make(ids[0]!,ids[1]!,'GF')];
  return [];
}
function afterResult(l:ChallengersLeague,legacy=legacyChallengersBracket(l)):ChallengersLeague {
  if(l.phase==='complete'||l.fixtures.some(f=>f.status==='PENDING')) return l;
  const table=challengersStandings(l);
  if(l.phase==='regular') return {...l,phase:'playoffs',
    fixtures:[...l.fixtures,...seedElimination(l,'playoffs',table.slice(0,4).map(r=>r.teamId),legacy)]};
  const stage=l.phase, current=l.fixtures.filter(f=>f.tierStage===stage);
  const get=(slot:Slot)=>current.find(f=>f.tierSlot===slot);
  const draw=(slot:Slot,a:string,b:string)=>fixture(l.year,l.region,stage,nextRound(l),slot,a,b,slot);
  const final=get('GF');
  if(!final) {
    const u1=get('U1'),u2=get('U2'),uf=get('UF'),l1=get('L1'),lf=get('LF');
    // No synthetic TBD fixtures in persistence: materialize each round only when both
    // feeder games are settled. The lower finalist pays an extra series; no GF reset.
    if(u1&&u2) {
      if(!uf) return {...l,fixtures:[...l.fixtures,
        draw('UF',u1.winnerId!,u2.winnerId!),draw('L1',u1.loserId!,u2.loserId!)]};
      if(!lf) return {...l,fixtures:[...l.fixtures,draw('LF',uf.loserId!,l1!.winnerId!)]};
      return {...l,fixtures:[...l.fixtures,draw('GF',uf.winnerId!,lf.winnerId!)]};
    }
    const a=get('SF1')?.winnerId ?? l.ascensionQualifierIds?.[0], b=get('SF2')?.winnerId;
    return a&&b ? {...l,fixtures:[...l.fixtures,draw('GF',a,b)]} : {...l,phase:'complete'};
  }
  if(l.phase==='ascension') {
    const winner=final.winnerId??'';
    return {...l,phase:'complete',...(canEnterAscension(l.entries[winner])?{ascensionWinnerId:winner}:{})};
  }
  // Apply the playoff placement order first. Academies keep their result/title;
  // forfeited promotion slots go to the next eligible regular-season finisher.
  const championId=final.winnerId??undefined;
  const ranked=[final.winnerId,final.loserId,get('LF')?.loserId,get('L1')?.loserId,
    ...table.map(r=>r.teamId)].filter((id):id is string=>!!id);
  const keys=[...new Set(ranked)].filter(id=>canEnterAscension(l.entries[id])).slice(0,4);
  const ascension=seedElimination(l,'ascension',keys,legacy);
  return {...l,championId,ascensionQualifierIds:keys,
    phase:ascension.length?'ascension':'complete',fixtures:[...l.fixtures,...ascension]};
}

export type ChallengersEvidenceSource = 'live' | 'simulated' | 'quick' | 'mixed';
type ResultOptions = { teams?:readonly [Team,Team]; level?:CareerDifficulty; bansBySide?:import('../types').SeriesMapBans };
const isCount=(value:unknown,max=1_000_000):value is number =>
  typeof value==='number' && Number.isSafeInteger(value) && value>=0 && value<=max;
const isId=(value:unknown):value is string => typeof value==='string' && value.length>0 && value.length<=250;
const allMaps=new Set<MapId>(ALL_MAP_IDS);
function validMapVictory(a:number,b:number) {
  const win=Math.max(a,b), lose=Math.min(a,b);
  // The existing 60-round quick simulator uses one tiebreak round at 30:30.
  return win===13&&lose<=11 || win>=14&&win-lose===2 || win===31&&lose===30;
}
function compatibleMap(m:MapScoreRecord,pool:readonly MapId[]) {
  return !!m && pool.includes(m.mapId) && isCount(m.teamAScore,128)&&isCount(m.teamBScore,128) &&
    validMapVictory(m.teamAScore,m.teamBScore);
}

/** Ingest accepted, complete map evidence exactly once. Reject partial series, fabricated
 * score-only rows, wrong map, duplicate map, undeclared mixed telemetry and mismatched lineups. */
export function recordChallengersResult(s:ChallengersState,matchId:string,mapResults:readonly MapScoreRecord[],
  source:ChallengersEvidenceSource,options?:ResultOptions):ChallengersState {
  const hit=getChallengersFixture(s,matchId);
  if(!hit) return s;
  const {league,fixture:f}=hit;
  if(f.status!=='PENDING'||f.tierStage!==league.phase||league.reports[matchId]||
    (source!=='live'&&source!=='simulated'&&source!=='quick'&&source!=='mixed')||!Array.isArray(mapResults)||
    !f.teamAId||!f.teamBId||mapResults.length>f.bestOf) return s;
  const ea=league.entries[f.teamAId], eb=league.entries[f.teamBId];
  if(!ea||!eb||f.tierStage==='ascension'&&(!canEnterAscension(ea)||!canEnterAscension(eb))) return s;
  const teams=options?.teams??[ea.team,eb.team] as const, [a,b]=teams;
  if(a.id!==f.teamAId||b.id!==f.teamBId||!legalEntry({...ea,team:a},f.region)||!legalEntry({...eb,team:b},f.region)||
    new Set([...registered(a),...registered(b)].map(playerKey)).size!==registered(a).length+registered(b).length) return s;
  const expected=(m:MapScoreRecord)=>source==='quick'||(source==='mixed'&&!m.playerTotals)?'quick':'live';
  const pool=league.mapPool, clinch=Math.ceil(f.bestOf/2), ids=new Set<MapId>();
  let aw=0,bw=0;
  for(const m of mapResults){
    if(aw>=clinch||bw>=clinch||!compatibleMap(m,pool)||ids.has(m.mapId)) return s;
    const aWon=m.teamAScore>m.teamBScore;
    if(m.winnerId!==(aWon?a.id:b.id)) return s;
    const rows=m.playerTotals ?? m.reportStats?.players;
    if(!Array.isArray(rows)||rows.length!==10 ||
      (m.playerTotals?'live':m.reportStats?.source)!==expected(m)) return s;
    ids.add(m.mapId); if(aWon) aw++; else bw++;
  }
  if(Math.max(aw,bw)!==clinch) return s;
  const winnerId=aw>bw?a.id:b.id, loserId=aw>bw?b.id:a.id;
  const done:ChallengersFixture={...f,status:'COMPLETED',teamAMapsWon:aw,teamBMapsWon:bw,winnerId,loserId,
    mapResults:mapResults.slice(),...(options?.bansBySide?{bansBySide:options.bansBySide}:{})};
  const report=createMatchReport({seasonYear:s.year,teams:{[a.id]:a,[b.id]:b},userTeamId:null},done,mapResults);
  if(!report||report.scoreOnly||report.players.length!==10||report.players.some(p=>p[3]!==mapResults.reduce((n,m)=>n+m.teamAScore+m.teamBScore,0))||
    report.maps.some((m,i)=>m[3]!==expected(mapResults[i]!))) return s;
  // Store combat totals once, in the compact report. Fixtures retain authoritative map scores.
  done.mapResults=mapResults.map(map=>{
    const {mapId,teamAScore,teamBScore,winnerId,mvpPlayerId,startingAttackTeamId,
      half1Score,half2Score,overtimeScore,attackerRoundsWon,defenderRoundsWon,coachNote}=map;
    const trainingAgents=playedAgentEvidence(map);
    return {mapId,teamAScore,teamBScore,winnerId,mvpPlayerId,startingAttackTeamId,
      half1Score,half2Score,overtimeScore,attackerRoundsWon,defenderRoundsWon,coachNote,
      ...(trainingAgents?{trainingAgents}:{})};
  });
  const ordered={ [ea.team.id]:ea.team,[eb.team.id]:eb.team };
  // Do not train lineups which were substituted after the snapshot.
  const same=(now:Team,frozen:Team)=>now.roster.every((p,i)=>p.id===frozen.roster[i]?.id);
  const grown=cohesionAfterSeries(masteryAfterSeries(ordered,done,options?.level),done);
  const develop=(entry:ChallengersEntry,frozen:Team)=>{
    const team=same(entry.team,frozen)?grown[entry.team.id]!:entry.team;
    return officialTactics(team,s.year,done,entry.kind==='independent',done.tierSlot==='GF'&&done.winnerId===team.id?.35:0);
  };
  const entries={...league.entries,[a.id]:{...ea,team:develop(ea,a)},[b.id]:{...eb,team:develop(eb,b)}};
  return replaceLeague(s,afterResult({...league,entries,fixtures:league.fixtures.map(m=>m===f?done:m),
    reports:{...league.reports,[matchId]:report}}));
}

export function simulateChallengersFixture(s:ChallengersState,matchId:string,level?:CareerDifficulty):ChallengersState {
  const hit=getChallengersFixture(s,matchId);
  if(!hit) return s;
  const {league,fixture:f}=hit;
  if(f.status!=='PENDING'||!f.teamAId||!f.teamBId) return s;
  const a=league.entries[f.teamAId]?.team,b=league.entries[f.teamBId]?.team;
  if(!a||!b) return s;
  const seed=fixtureSeed(s.year,f.id,a.id,b.id);
  const captureTrainingAgents=[league.entries[a.id]?.kind,league.entries[b.id]?.kind].some(k=>k==='grassroots'||k==='academy');
  const result=simulateSeriesResult(a,b,f.bestOf,undefined,{seed,reportSeed:seed,mapPool:league.mapPool,captureTrainingAgents});
  return recordChallengersResult(s,matchId,result.mapResults,'quick',{level,bansBySide:result.bansBySide});
}

/** Settle one region's earliest pending round only. A skipped human/paused series stays pending. */
export function simulateChallengersRound(s:ChallengersState,region:RegionId,
  options?:{skipTeamIds?:readonly string[];level?:CareerDifficulty}):ChallengersState {
  const unfinished=s.regions[region]?.fixtures.filter(f=>f.status==='PENDING')??[];
  const round=unfinished[0]?.round, skip=new Set(options?.skipTeamIds);
  return unfinished.filter(f=>f.round===round&&!skip.has(f.teamAId??'')&&!skip.has(f.teamBId??''))
    .reduce((next,f)=>simulateChallengersFixture(next,f.id,options?.level),s);
}

export function buildChallengersRetentionFixture(year:number,promoted:Team,challenger:Team):ChallengersFixture {
  if(promoted.region!==challenger.region||promoted.id===challenger.id)
    throw new Error('升降级赛必须由同赛区两支不同俱乐部参加。');
  return {...fixture(year,promoted.region,'ascension',1,'retention',promoted.id,challenger.id,'GF'),bestOf:3 as const};
}

/** Game performance index, not VLR/Riot rating. Never assign numbers to missing samples. */
const performance=(acs:number,kpr:number,dpr:number)=>
  Math.max(0,Math.min(2.5,1+(acs-200)/360+.35*(kpr-dpr)));

export function challengersPlayerStats(l:ChallengersLeague,year=l.year) {
  const teams=Object.fromEntries(Object.entries(l.entries).map(([id,e])=>[id,e.team]));
  const ratings=new Map(Object.values(teams).flatMap(t=>registered(t).map(p=>[playerKey(p),p.rating] as const)));
  return seasonLeaderboard(Object.values(l.reports),year,teams).map(p=>({...p,ovr:ratings.get(p.id),
    performance:p.acs!==undefined&&p.acsRounds===p.kdRounds&&p.kdRounds>0
      ? performance(p.acs,p.k/p.kdRounds,p.d/p.kdRounds):undefined}));
}
export function challengersTeamStats(l:ChallengersLeague,year=l.year) {
  return seasonTeamLeaderboard(Object.values(l.reports),year);
}

const isRecord=(x:unknown):x is Record<string,unknown>=>!!x&&typeof x==='object'&&!Array.isArray(x);
const phases:readonly string[]=['regular','playoffs','ascension','complete'];

/** Structural import guard. Never silently install malformed schedules or locked results. */
export function validChallengersState(value:unknown,validTeam?:(v:unknown)=>boolean):value is ChallengersState {
  if(!isRecord(value)||value.schema!==1||!validYear(value.year)||!isRecord(value.regions)||
    Object.keys(value.regions).length!==REGION_IDS.length||!Array.isArray(value.history)||value.history.length>HISTORY_LIMIT) return false;
  const year=value.year, seenTeams=new Set<string>(),seenPlayers=new Set<string>();
  if(!value.history.every(a=>isRecord(a)&&validYear(a.year)&&a.year<year&&isRecord(a.regions)&&
    REGION_IDS.every(r=>{const x=(a.regions as Record<string,unknown>)[r];return isRecord(x)&&isCount(x.played,100)&&
      Array.isArray(x.standings)&&x.standings.length<=MAX_TEAMS;}))) return false;
  for(const id of REGION_IDS){
    const l=value.regions[id];
    if(!isRecord(l)||l.year!==year||l.region!==id||!phases.includes(String(l.phase))||!isRecord(l.entries)||
      Object.keys(l.entries).length<4||Object.keys(l.entries).length>MAX_TEAMS||
      !Array.isArray(l.mapPool)||l.mapPool.length!==7||new Set(l.mapPool).size!==7||l.mapPool.some(m=>!allMaps.has(m))||
      !Array.isArray(l.fixtures)||l.fixtures.length>80||!isRecord(l.reports)) return false;
    const entries=l.entries as ChallengersLeague['entries'], pool=l.mapPool as MapId[];
    for(const [key,raw] of Object.entries(entries)){
      if(!isId(key)||seenTeams.has(key)||!isRecord(raw)||!isRecord(raw.team)||raw.team.id!==key||
        !Array.isArray(raw.team.roster)||raw.team.roster.some(p=>!isRecord(p))||
        (raw.team.reserves!==undefined&&(!Array.isArray(raw.team.reserves)||raw.team.reserves.some(p=>!isRecord(p))))||
        (validTeam&&!validTeam(raw.team))||!legalEntry(raw,id)) return false;
      const ps=registered(raw.team).map(playerKey);
      if(ps.some(p=>seenPlayers.has(p))) return false;
      for(const p of ps) seenPlayers.add(p);
      seenTeams.add(key);
    }
    if(l.championId!==undefined&&(!isId(l.championId)||!Object.prototype.hasOwnProperty.call(entries,l.championId))) return false;
    if(l.ascensionWinnerId!==undefined&&(!isId(l.ascensionWinnerId)||l.phase!=='complete'||
      !canEnterAscension(entries[l.ascensionWinnerId]))) return false;
    if(l.ascensionQualifierIds!==undefined&&(!Array.isArray(l.ascensionQualifierIds)||l.ascensionQualifierIds.length>4||
      new Set(l.ascensionQualifierIds).size!==l.ascensionQualifierIds.length||
      l.ascensionQualifierIds.some(p=>!isId(p)||!canEnterAscension(entries[p])))) return false;
    const matchIds=new Set<string>(), completed=new Set<string>();
    for(const f of l.fixtures){
      if(!isRecord(f)||!isId(f.id)||matchIds.has(f.id)||f.year!==year||f.region!==id||!isCount(f.round,25)||!f.round||
        !isId(f.teamAId)||!isId(f.teamBId)||f.teamAId===f.teamBId||!Object.prototype.hasOwnProperty.call(entries,f.teamAId)||!Object.prototype.hasOwnProperty.call(entries,f.teamBId)||
        (f.tierStage!=='regular'&&f.tierStage!=='playoffs'&&f.tierStage!=='ascension')||
        (f.bestOf!==3&&f.bestOf!==5)||!Array.isArray(f.mapResults)||f.mapResults.length>f.bestOf||
        f.mapResults.some(m=>!isRecord(m)||!compatibleMap(m as unknown as MapScoreRecord,pool))) return false;
      if(f.tierStage==='ascension'&&(!canEnterAscension(entries[f.teamAId])||!canEnterAscension(entries[f.teamBId]))) return false;
      matchIds.add(f.id);
      if(f.status==='PENDING'){
        if(f.winnerId!==null||f.mapResults.length||f.teamAMapsWon!==0||f.teamBMapsWon!==0) return false;
      }else if(f.status==='COMPLETED'){
        if(f.winnerId!==f.teamAId&&f.winnerId!==f.teamBId) return false;
        const aw=f.mapResults.filter(m=>m.winnerId===f.teamAId).length,bw=f.mapResults.length-aw;
        if(f.teamAMapsWon!==aw||f.teamBMapsWon!==bw||Math.max(aw,bw)!==Math.ceil(f.bestOf/2)||
          f.winnerId!==(aw>bw?f.teamAId:f.teamBId)||f.loserId!==(aw>bw?f.teamBId:f.teamAId)) return false;
        const report=l.reports[f.id];
        if(!validSavedReport(report,year,f.id,f.teamAId,f.teamBId,f.mapResults,aw,bw)) return false;
        completed.add(f.id);
      }else return false;
    }
    if(Object.keys(l.reports).length!==completed.size||!validTimeline(l as unknown as ChallengersLeague)) return false;
  }
  return true;
}

/** Re-derive only bracket slots, never re-simulate matches at restore/import. */
function validTimeline(saved:ChallengersLeague) {
  const legacy=legacyChallengersBracket(saved);
  let expected:ChallengersLeague={...saved,phase:'regular',championId:undefined,
    ascensionQualifierIds:undefined,ascensionWinnerId:undefined,
    fixtures:regularFixtures(saved.year,saved.region,Object.keys(saved.entries))};
  for(const [index,played] of saved.fixtures.entries()){
    const slot=expected.fixtures[index];
    if(!slot||slot.id!==played.id||slot.stage!==played.stage||slot.tierSlot!==played.tierSlot||
      slot.tierStage!==played.tierStage||slot.round!==played.round||slot.bestOf!==played.bestOf||
      slot.teamAId!==played.teamAId||slot.teamBId!==played.teamBId) return false;
    if(played.status==='COMPLETED'){
      expected.fixtures[index]=played;
      expected=afterResult(expected,legacy);
    }
  }
  return expected.fixtures.length===saved.fixtures.length&&expected.phase===saved.phase&&
    expected.championId===saved.championId&&expected.ascensionWinnerId===saved.ascensionWinnerId&&
    JSON.stringify(expected.ascensionQualifierIds)===JSON.stringify(saved.ascensionQualifierIds);
}

function validSavedReport(value:unknown,year:number,id:string,a:string,b:string,maps:MapScoreRecord[],aw:number,bw:number) {
  if(!isRecord(value)||value.id!==id||value.year!==year||value.scoreOnly!==undefined||
    !isRecord(value.teamA)||value.teamA.id!==a||!isId(value.teamA.shortName)||!isRecord(value.teamB)||value.teamB.id!==b||
    !isId(value.teamB.shortName)||!Array.isArray(value.score)||value.score.length!==2||value.score[0]!==aw||value.score[1]!==bw||
    !Array.isArray(value.maps)||value.maps.length!==maps.length||!Array.isArray(value.players)||value.players.length!==10) return false;
  const played=maps.reduce((n,m)=>n+m.teamAScore+m.teamBScore,0);
  return value.maps.every((m,i)=>Array.isArray(m)&&m.length===4&&m[0]===maps[i]?.mapId&&
    m[1]===maps[i]?.teamAScore&&m[2]===maps[i]?.teamBScore&&(m[3]==='quick'||m[3]==='live'))&&
    value.players.filter(row=>Array.isArray(row)&&row[2]==='A').length===5&&
    new Set(value.players.map(row=>Array.isArray(row)?row[0]:null)).size===10&&value.players.every(p=>Array.isArray(p)&&
      p.length===14&&isId(p[0])&&isId(p[1])&&(p[2]==='A'||p[2]==='B')&&p[3]===played&&
      p.slice(4).every(v=>v===null||measured(v)));
}
