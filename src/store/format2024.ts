import { createSeededRng } from '../engine/SeededRng';
import { REGION_IDS } from '../data';
import { historicalMastersRule } from '../data/eras/historicalTournamentRules';
import type { ChampionshipPointsRow, HistoricalCareerMeta, MatchStageKind, MastersTournamentState, RegionId, ScheduleMatch, SeasonGroup, Team, TournamentStageId } from '../types';
import { computeGroupStandings, computeRegionStandings, extractBracketTopPlacements, getMatchLoserId, type PointsComputationInput } from './tournamentEngine';

export const isCircuit2024 = (meta: HistoricalCareerMeta | null | undefined) => meta?.year === 2024 && meta.editionVersion.endsWith(':circuit-v1');
const id = (suffix: string) => 'hist-2024:' + suffix;
const allDone = (a: ScheduleMatch[]) => a.length > 0 && a.every(m => m.status === 'COMPLETED');
const byRegion = <T,>(f:(region:RegionId)=>T) => Object.fromEntries(REGION_IDS.map(r=>[r,f(r)])) as Record<RegionId,T>;
const winner = (m?: ScheduleMatch) => m?.status === 'COMPLETED' ? m.winnerId : null;
export const shuffled = <T,>(list: readonly T[], rng = createSeededRng('draw:' + JSON.stringify(list))): T[] => {
  const a = [...list];
  for (let i=a.length-1;i>0;i--) { const j=Math.floor(rng()*(i+1)); [a[i],a[j]]=[a[j]!,a[i]!]; }
  return a;
};

function match(key:string, stage:MatchStageKind, tournamentId:TournamentStageId, round:number,
    a:string|null=null,b:string|null=null, bracketSlot?: ScheduleMatch['bracketSlot'], bestOf:3|5=3):ScheduleMatch {
  const bracketSide = bracketSlot?.startsWith('UB_') ? 'UPPER' : bracketSlot?.startsWith('LB_') ? 'LOWER' : bracketSlot==='GF' ? 'FINAL' : undefined;
  return {id:id(key),stage,tournamentId,round,bracketSlot,bracketSide,bestOf,teamAId:a,teamBId:b,status:'PENDING',
    teamAMapsWon:0,teamBMapsWon:0,winnerId:null,loserId:null,mapResults:[]};
}

// Actual published group openers; Group C's third item is the bye seed.
// Riot event brackets, and for CN the publicly recorded schedule (VLR event 1926).
const OPENERS:Record<RegionId,string[][]>={
  CN:[['te','tyloo','fpx','nova'],['jdg','tec','drg','ag'],['blg','wolves','edg']],
  Pacific:[['t1','bleed','zeta','ge'],['drx','dfm','ts','talon'],['gen','rrq','prx']],
  Americas:[['nrg','fur','c9','mibr'],['loud','sen','lev','100t'],['kru','g2','eg']],
  EMEA:[['fut','th','gx','kc'],['navi','bbl','tl','koi'],['vit','m8','fnc']],
};

export function kickoff2024(teams: Record<string,Team>) {
  return byRegion(region=>OPENERS[region].flatMap((clubs,i)=>{
    if(clubs.some(c=>teams[id(c)]?.region!==region)) throw new Error('Invalid VCT 2024 Kickoff registration');
    const [a,b,c,d]=clubs.map(id);
    const m=(key:string,round:number,x?:string|null,y?:string|null)=>({...match(`ko-${region}-${i}-${key}`,'KICKOFF','KICKOFF',round,x,y),region});
    return d ? [m('open1',1,a,b),m('open2',1,c,d),m('winner',2),m('elim',2),m('decider',3)] :
      [m('open1',1,a,b),m('winner',2,c),m('decider',3)];
  }));
}

export function advanceKickoff2024(region:RegionId, matches:ScheduleMatch[]):ScheduleMatch[] {
  const xs=matches.map(m=>({...m}));
  const lookup=(name:string)=>xs.find(m=>m.id===id(`ko-${region}-${name}`));
  for(let i=0;i<3;i++) {
    const a=lookup(`${i}-open1`), b=lookup(`${i}-open2`), top=lookup(`${i}-winner`)!, elim=lookup(`${i}-elim`), dec=lookup(`${i}-decider`)!;
    if(b) {
      if(top.status==='PENDING') { top.teamAId=winner(a); top.teamBId=winner(b); }
      if(elim?.status==='PENDING') { elim.teamAId=getMatchLoserId(a); elim.teamBId=getMatchLoserId(b); }
    } else if(top.status==='PENDING') top.teamBId=winner(a);
    if(dec.status==='PENDING') { dec.teamAId=getMatchLoserId(top); dec.teamBId=getMatchLoserId(b ? undefined : a) ?? winner(elim); }
  }
  const seed=(key:string,round:number,a?:string|null,b?:string|null,slot?:ScheduleMatch['bracketSlot'],bestOf:3|5=3)=>
    ({...match(`ko-${region}-${key}`,'KICKOFF','KICKOFF',round,a,b,slot,bestOf),region});
  const seconds=[0,1,2].map(i=>winner(lookup(`${i}-decider`)));
  if(seconds.every(Boolean) && !lookup('playin0')) {
    const [a,b,c]=seconds;
    xs.push(seed('playin0',4,a,b),seed('playin1',5,b,c),seed('playin2',6,a,c));
  }
  const pin=[0,1,2].map(i=>lookup(`playin${i}`)).filter((m):m is ScheduleMatch=>Boolean(m));
  if(pin.length===3 && allDone(pin) && !lookup('semi0')) {
    const second=seconds as string[];
    const top=rank(second,pin)[0]!;
    const draw = createSeededRng(JSON.stringify(['kickoff', region, second, top]));
    const drawn=shuffled([0,1,2].filter(i=>second[i]!==top), draw);
    const firsts=[0,1,2].map(i=>winner(lookup(`${i}-winner`))!);
    xs.push(seed('semi0',7,firsts[drawn[0]!],top,'UB_SF1'),
      seed('semi1',7,firsts[second.indexOf(top)],firsts[drawn[1]!],'UB_SF2'),
      seed('final',8,null,null,'GF',5));
  }
  const gf=lookup('final');
  if(gf?.status==='PENDING') { gf.teamAId=winner(lookup('semi0')); gf.teamBId=winner(lookup('semi1')); }
  return xs;
}

const stat=(team:string,matches:ScheduleMatch[])=>matches.reduce((s,m)=>{
  if(m.status!=='COMPLETED' || (m.teamAId!==team && m.teamBId!==team)) return s;
  const sign=m.teamAId===team?1:-1;
  s[0]+=Number(m.winnerId===team);
  s[1]+=sign*(m.teamAMapsWon-m.teamBMapsWon);
  s[2]+=sign*m.mapResults.reduce((d,x)=>d+x.teamAScore-x.teamBScore,0);
  return s;
},[0,0,0] as [number,number,number]);
const cmp=(a:number[],b:number[])=>b[0]!-a[0]! || b[1]!-a[1]! || b[2]!-a[2]!;
function rank(ids:string[], fixtures:ScheduleMatch[]) {
  const stats = new Map(ids.map(t=>[t,stat(t,fixtures)]));
  const wins = (t:string)=>stats.get(t)![0];
  const groups = [...new Set(ids.map(wins))].sort((a,b)=>b-a);
  return groups.flatMap(w=>{
    const tied=ids.filter(t=>wins(t)===w);
    const h2h=fixtures.filter(m=>tied.includes(m.teamAId ?? '')&&tied.includes(m.teamBId ?? ''));
    return tied.sort((a,b)=>cmp(stat(a,h2h),stat(b,h2h))||cmp(stats.get(a)!,stats.get(b)!)||a.localeCompare(b));
  });
}

type RegularStage = 'STAGE_1_REGULAR' | 'STAGE_2_REGULAR';

function regularResults(teams: Record<string, Team>, region: RegionId, schedule: ScheduleMatch[], stage: RegularStage) {
  const seen = new Set<string>();
  return schedule.filter(match => {
    const { teamAId, teamBId, winnerId, teamAMapsWon, teamBMapsWon } = match;
    if (match.status !== 'COMPLETED' || match.stage !== 'REGULAR_SEASON' ||
        (match.tournamentId && match.tournamentId !== stage) || !match.id.startsWith(id('')) || seen.has(match.id) ||
        match.region !== region || !teamAId || !teamBId || teamAId === teamBId ||
        teams[teamAId]?.region !== region || teams[teamBId]?.region !== region) return false;
    const needed = Math.ceil(match.bestOf / 2);
    const scoreWinner = teamAMapsWon === needed && teamBMapsWon < needed ? teamAId
      : teamBMapsWon === needed && teamAMapsWon < needed ? teamBId : null;
    if (!scoreWinner || winnerId !== scoreWinner || Math.min(teamAMapsWon, teamBMapsWon) < 0) return false;
    seen.add(match.id);
    return true;
  });
}

function stage2Qualification(teams: Record<string, Team>, region: RegionId, stage1: ScheduleMatch[], stage2: ScheduleMatch[]) {
  const games = [
    ...regularResults(teams, region, stage1, 'STAGE_1_REGULAR'),
    ...regularResults(teams, region, stage2, 'STAGE_2_REGULAR'),
  ];
  const ids = Object.values(teams).filter(team => team.region === region).map(team => team.id);
  return { games, ranked: rank(ids, games) };
}

export function cumulativeStandings2024(teams: Record<string, Team>, region: RegionId,
  stage1: ScheduleMatch[], stage2: ScheduleMatch[], bracket?: ScheduleMatch[]) {
  const { games, ranked } = stage2Qualification(teams, region, stage1, stage2);
  const rows = computeRegionStandings(region, teams, games, { includeCrossGroup: true });
  const rowsById = new Map(rows.map(row => [row.teamId, row]));
  const entrants = new Set(bracket?.flatMap(match => [match.teamAId, match.teamBId]));
  return ranked.map((teamId, i) => ({
    ...rowsById.get(teamId)!, rank: i + 1,
    qualified: bracket ? entrants.has(teamId) : games.length > 0 && i < 6,
  }));
}

export function build2024FourTeamBracket(stage:MatchStageKind, tournamentId:TournamentStageId, tag:string,
  seed1:string,seed2:string,opening?: readonly [string,string,string,string], year = 2024):ScheduleMatch[] {
  const make=(slot:NonNullable<ScheduleMatch['bracketSlot']>,r:number,a?:string|null,b?:string|null,best:3|5=3)=>
    ({...match(`${tag}-${slot.toLowerCase()}`,stage,tournamentId,r,a,b,slot,best),
      id:`hist-${year}:${tag}-${slot.toLowerCase()}`});
  const r=opening?1:0;
  return [
    ...(opening?[make('UB_QF1',1,opening[0],opening[1]),make('UB_QF2',1,opening[2],opening[3])]:[]),
    make('UB_SF1',1+r,seed1,opening?null:seed2),
    make('UB_SF2',1+r,opening?seed2:null),
    make('UB_F',2+r),make('LB_SF',2+r),make('LB_F',3+r,null,null,5),make('GF',4+r,null,null,5),
  ];
}

export function advance2024FourTeamBracket(bracket:ScheduleMatch[]) {
  const xs=bracket.map(m=>({...m}));
  const find=(slot:ScheduleMatch['bracketSlot'])=>xs.find(m=>m.bracketSlot===slot);
  const w=(slot:ScheduleMatch['bracketSlot'])=>winner(find(slot)), l=(slot:ScheduleMatch['bracketSlot'])=>getMatchLoserId(find(slot));
  const set=(slot:ScheduleMatch['bracketSlot'],a:string|null,b:string|null)=>{
    const m=find(slot); if(m?.status==='PENDING') {m.teamAId=a;m.teamBId=b;}
  };
  if(find('UB_QF1')) {
    set('UB_SF1',find('UB_SF1')!.teamAId,w('UB_QF1'));
    set('UB_SF2',find('UB_SF2')!.teamAId,w('UB_QF2'));
  }
  set('UB_F',w('UB_SF1'),w('UB_SF2'));
  set('LB_SF',l('UB_SF1'),l('UB_SF2'));
  set('LB_F',l('UB_F'),w('LB_SF'));
  set('GF',w('UB_F'),w('LB_F'));
  return xs;
}

export function make2024Playoffs(teams:Record<string,Team>,s1:ScheduleMatch[],s2?:ScheduleMatch[]) {
  return byRegion(region=>{
    const stage=s2?'STAGE_2_PLAYOFFS':'STAGE_1_PLAYOFFS';
    let seed1:string,seed2:string, opening:[string,string,string,string];
    if(s2) {
      const [one,two,three,four,five,six]=stage2Qualification(teams, region, s1, s2).ranked;
      seed1=one!; seed2=two!; opening=[four!,five!,three!,six!];
    } else {
      const first = regularResults(teams, region, s1, 'STAGE_1_REGULAR');
      const ids=Object.values(teams).filter(t=>t.region===region).map(t=>t.id);
      const group=(g:string)=>rank(ids.filter(t=>teams[t]?.group===g),first);
      const [a,b]=[group('Alpha'),group('Omega')];
      seed1=a[0]!; seed2=b[0]!;
      const primary=[a.slice(0,3),b.slice(0,3)];
      const overflow=[a.slice(3),b.slice(3)];
      const other=primary.map((p,i)=>p.filter(t=>stat(t,first)[0]>=2).concat(overflow[1-i]!.filter(t=>stat(t,first)[0]>=2)).concat(p).filter((t,j,arr)=>arr.indexOf(t)===j).slice(0,3));
      opening=[other[0]![1]!,other[0]![2]!,other[1]![1]!,other[1]![2]!];
      if(new Set([seed1,seed2,...opening]).size!==6) opening=[a[1]!,a[2]!,b[1]!,b[2]!];
    }
    if(![seed1,seed2,...opening].every(Boolean)) throw new Error('2024 playoff seeding unavailable');
    return build2024FourTeamBracket('STAGE_PLAYOFFS',stage,`${stage.toLowerCase()}-${region}`,seed1,seed2,opening).map(m=>({...m,region}));
  });
}

export function makeEightTeamMasters(qualifiers:Record<RegionId,[string,string]>, year: 2024 | 2025):MastersTournamentState {
  const rule = historicalMastersRule(year, 'MASTERS_SANTIAGO')!;
  // One advancing draw for both pots; resetting the seed at each retry can loop forever.
  const draw = createSeededRng(JSON.stringify([year, ...REGION_IDS.map(r => qualifiers[r])]));
  const home = shuffled(REGION_IDS, draw);
  let away = shuffled(REGION_IDS, draw);
  for (let i = 0; i < 32 && away.some((region, j) => region === home[j]); i++) {
    away = shuffled(REGION_IDS, draw);
  }
  if (away.some((region, j) => region === home[j])) away = [...home.slice(1), home[0]!];
  const swissRecords:MastersTournamentState['swissRecords']={};
  for(const region of REGION_IDS) for (const [i,teamId] of qualifiers[region].entries()) {
    swissRecords[teamId]={teamId,region,seed:(i+1) as 1|2,wins:0,losses:0,status:'ACTIVE',opponentsPlayed:[]};
  }
  return {id:'MASTERS_SANTIAGO',nameZh:`${rule.city}大师赛 Masters ${rule.name}`,
    ...(year === 2024 ? { format2024:'MADRID' as const } : { historicalYear: year }), topSeeds:[],swissRecords,
    swissMatches:home.map((r,i)=>({...match(`${rule.slug}-swiss-r1-m${i+1}`,'MASTERS_SWISS','MASTERS_SANTIAGO',1,qualifiers[r][0],qualifiers[away[i]!]![1]),
      id:`hist-${year}:${rule.slug}-swiss-r1-m${i+1}`,
      swissPool:'0-0',bracketSide:'SWISS'})),playoffMatches:[],championTeamId:null};
}

export function points2024(input:PointsComputationInput, filter?:RegionId): ChampionshipPointsRow[] {
  const rows:ChampionshipPointsRow[]=[];
  for(const region of REGION_IDS) {
    if(filter && filter!==region) continue;
    const ids=Object.values(input.teams).filter(t=>t.region===region).map(t=>t.id);
    const ko=input.kickoffBrackets?.[region]??[], p1=input.stage1Playoffs?.[region]??[], p2=input.stage2Playoffs?.[region]??[];
    const s1 = regularResults(input.teams, region, input.stage1Regular ?? [], 'STAGE_1_REGULAR');
    const s2 = regularResults(input.teams, region, input.stage2Regular ?? [], 'STAGE_2_REGULAR');
    const pool = [...ko,...s1,...s2,...p1,...p2,...(input.mastersSantiago?.swissMatches??[]),...(input.mastersSantiago?.playoffMatches??[]),
      ...(input.mastersLondon?.swissMatches??[]),...(input.mastersLondon?.playoffMatches??[])];
    const table = rank(ids,[...s1,...s2]);
    const post=(t:string,x:ScheduleMatch[],bonus:boolean)=>stat(t,x)[0]+Number(x.some(m=>
      (m.bracketSlot==='UB_SF1'||m.bracketSlot==='UB_SF2')&&m.teamAId===t))+(bonus && extractBracketTopPlacements(x).first===t?3:0);
    const regional=ids.map(teamId=>{
      const kickoff=extractBracketTopPlacements(ko).first===teamId?3:0;
      const mastersSantiago=input.mastersSantiago?.championTeamId===teamId?3:0;
      const stage1Regular=stat(teamId,s1)[0],stage1Playoffs=post(teamId,p1,true);
      const mastersLondon=input.mastersLondon?.championTeamId===teamId?3:0;
      const stage2Regular=stat(teamId,s2)[0],stage2Playoffs=post(teamId,p2,false);
      const [seriesWins,mapDiff,roundDiff]=stat(teamId,pool);
      const seriesLosses=pool.filter(m=>m.status==='COMPLETED'&&getMatchLoserId(m)===teamId).length;
      return {teamId,region,rank:0,kickoff,mastersSantiago,stage1Regular,stage1Playoffs,mastersLondon,stage2Regular,stage2Playoffs,
        totalPoints:kickoff+mastersSantiago+stage1Regular+stage1Playoffs+mastersLondon+stage2Regular+stage2Playoffs,
        seriesWins,seriesLosses,mapDiff,roundDiff,qualificationStatus:'IN_POINTS_RACE' as ChampionshipPointsRow['qualificationStatus']};
    });
    const ranked=[...new Set(regional.map(r=>r.totalPoints))].sort((a,b)=>b-a).flatMap(p=>{
      const tied=regional.filter(r=>r.totalPoints===p);
      const games=(tied.length===2?pool:[...s1,...s2]).filter(m=>tied.some(r=>r.teamId===m.teamAId)&&tied.some(r=>r.teamId===m.teamBId));
      return tied.sort((a,b)=>cmp(stat(a.teamId,games),stat(b.teamId,games))||table.indexOf(a.teamId)-table.indexOf(b.teamId));
    });
    ranked.forEach((r,i)=>{ r.rank=i+1; });
    rows.push(...ranked);
  }
  return rows;
}

export function standings2024(teams: Record<string, Team>, region: RegionId, schedule: ScheduleMatch[],
  stage: RegularStage, playoffBracket: ScheduleMatch[] | undefined, group?: SeasonGroup,
  groupOverrides?: Record<string, SeasonGroup>) {
  const games = regularResults(teams, region, schedule, stage);
  const options = { includeCrossGroup: true, groupOverrides };
  const rows = group ? computeGroupStandings(region, group, teams, games, options)
    : computeRegionStandings(region, teams, games, options);
  const rowsById = new Map(rows.map(row => [row.teamId, row]));
  const entrants = new Set(playoffBracket?.flatMap(match => [match.teamAId, match.teamBId]));
  return rank([...rowsById.keys()], games).map((teamId, i) => ({
    ...rowsById.get(teamId)!, rank: i + 1, qualified: entrants.has(teamId),
  }));
}
