import { afterEach,expect,it } from 'vitest';
import { TEAMS_BY_ID } from '../data';
import { createSeededRng } from '../engine/SeededRng';
import type { ChampionshipRecord, HonorPerson, MatchReport, ScheduleMatch, Team } from '../types';
import { createMatchReport,reportKey } from './matchReports';
import { dynastyDigest } from './dynastyChronicle';
import { chronicleMatches,rivalries } from './rivalryIndex';
import { readChronicleMarks, significantAlumni, validChronicleStory } from './chronicleFacts';
import { createSnapshotFromState, liveMatchScope, useCareerStore } from './useCareerStore';
import { exportSaveJson, parseSaveTransfer } from './saveTransfer';
import { addLeagueNews } from './leagueNews';
import { resultNewsEvents } from './careerNewsEvents';
import { simulateSeriesResult } from './tournamentEngine';

const get=useCareerStore.getState;

it('retains a grassroots scoreline once while the active league keeps full detail',()=>{
 expect(get().startGrassrootsCareer({region:'CN',name:'Tidal Club',shortName:'TIDE',primaryColor:'#194073',secondaryColor:'#e4a54d'}).ok).toBe(true);
 const club=get().userTeamId!;
 expect(get().advanceChallengersRound('CN').ok).toBe(true);
 const raw=Object.values(get().challengers!.regions.CN.reports).find(r=>r.teamA.id===club||r.teamB.id===club)!;
 const key=reportKey(raw.year,raw.id);
 expect(raw.players.length).toBeGreaterThan(0);
 const saved=get().matchReports[key]!;
 expect(saved.story?.event).toBe('CHALLENGERS');
 expect(saved.players).toEqual([]);
 expect(saved.score).toEqual(raw.score);
 expect(chronicleMatches(get().matchReports,club,get().playerHonors)).toHaveLength(1);
 expect(get().advanceChallengersRound('CN').ok).toBe(true);
 expect(get().matchReports[key]).toEqual(saved);
});
const edg=TEAMS_BY_ID.edg!,prx=TEAMS_BY_ID.prx!;
afterEach(()=>get().resetStore());
const make=(year:number,n:number,won:boolean,final=false):MatchReport=>{
  const club=(t:Team)=>({name:t.name,shortName:t.shortName,id:'hist-'+year+':'+t.id});
  return {id:'game-'+year+'-'+n,year,teamA:club(edg),teamB:club(prx),score:won?[3,2]:[1,3],maps:[],players:[],
    competition:final?'champions':'playoffs',...(final?{story:{event:'CHAMPIONS_SHANGHAI',final:true,elimination:true}}:{})};
};
function retired(p:Team['roster'][number]):HonorPerson {
 return {id:p.id,handle:p.handle,firstYear:2024,matches:80,kills:1300,lastClub:edg,retirement:{year:2029,club:edg},
   awards:[{id:'v1',kind:'fmvp',year:2025,event:'大师赛',club:edg,handle:p.handle,matchId:'old-final'}]};
}

it('joins club identities across 66 years and derives facts from headers without inflating any player block',()=>{
 const rows=[make(2024,1,true,true),make(2024,2,true),make(2025,1,true),make(2025,2,false,true),
   make(2089,1,false,true),make(2090,1,true,true),make(2090,2,false,true)];
 const archive=Object.fromEntries(rows.map(r=>[reportKey(r.year,r.id),Object.defineProperty(r,'players',{get(){throw Error('loaded player body');}})]));
 const s={seasonYear:2090,matchReports:archive,playerHonors:undefined,
   championshipHistory:[{seasonYear:2024,championTeamId:'hist-2024:edg',invitationReplay:undefined,
     runnerUpTeamId:'hist-2024:prx',championName:'EDG'} as ChampionshipRecord]};
 const old=chronicleMatches(archive,'hist-2090:edg',undefined);
 const r=rivalries(s,'hist-2090:edg')[0]!;
 expect(r).toMatchObject({wins:4,losses:3,internationalFinals:5,title:'传奇宿敌'});
 expect(r.exchanges).toBeGreaterThanOrEqual(2);
 const d=dynastyDigest(s,edg);
 expect(d.rows).toBe(old);
 expect(d.firstInternational?.year).toBe(2024);
 expect(d.best).toHaveLength(3);
 expect(d.eras.map(y=>y.year)).toEqual([2090,2089,2025,2024]);
 expect(d.cups.filter(c=>c.year===2024)).toHaveLength(1);
 expect(d.pain?.score).toEqual([1,3]);
 expect(d.youth).toEqual([]);
});

it('captures actual finalist participants, a recorded coach, and quiet bounded rivalry news',()=>{
 get().startNewCareer('edg','chronicle-final');
 const p=retired(edg.roster[0]!);
 const academy={...edg.roster[0]!,youth:{homegrownClub:edg.id}};
 const own={...edg,roster:[academy,...edg.roster.slice(1)],headCoach:get().teams.edg!.headCoach};
 const opponent={...prx,attackRating:60,defenseRating:60,roster:prx.roster.map(p=>({...p,rating:60}))};
 const oldStar={...p,retirement:undefined,awards:[{...p.awards[0]!,handle:p.handle}]};
 const bk={version:1 as const,closedYears:[2025],players:{[p.id]:oldStar}};
 expect(significantAlumni([academy],'hist-2090:edg',2026,bk)).toEqual([p.handle]);
 let series=simulateSeriesResult(own,opponent,3,createSeededRng('chronicle-world-0'),{reportSeed:'final-0'});
 for(let i=1;series.winnerId!==own.id&&i<=30;i++)series=simulateSeriesResult(own,opponent,3,createSeededRng('chronicle-world-'+i),{reportSeed:'final-'+i});
 expect(series.winnerId).toBe(own.id);
 const match:ScheduleMatch={id:'final',stage:'CHAMPIONS_PLAYOFFS',tournamentId:'CHAMPIONS_SHANGHAI',
   bracketSlot:'GF',round:1,bestOf:3,teamAId:own.id,teamBId:prx.id,status:'COMPLETED',...series};
 const s={...get(),teams:{...get().teams,edg:own,prx:opponent},playerHonors:bk};
 const report=createMatchReport(s,match,series.mapResults)!;
 expect(report.story?.coach?.[1]).toBe(own.headCoach?.name);
 expect(report.story?.academy).toEqual([[academy.id,academy.handle]]);
 expect(validChronicleStory(report.story)).toBe(true);
 expect(validChronicleStory({academy:'made up'})).toBe(false);
 const other=Array.from({length:4},(_,i)=>make(2025,i,i%2===0,true));
 const history=Object.fromEntries(other.map(m=>[reportKey(m.year,m.id),m]));
 const stories=resultNewsEvents({...s,matchReports:history},{},match,report,[match]);
 const published=addLeagueNews([], ...stories);
 expect(published.some(r=>r.kind==='rivalry'&&r.community?.label==='虚构社区评论')).toBe(true);
 expect(published.some(r=>r.kind==='chronicle'&&!r.title.includes('首座'))).toBe(true);
 const withFinalMatch={...s,matchReports:{...history,[reportKey(2026,'final')]:report}};
 expect(dynastyDigest(withFinalMatch,own).youth[0]?.handle).toBe(academy.handle);
 expect(addLeagueNews(published,...stories)).toBe(published);
});

it('preserves legitimate tributes and report bookmarks across export, rejects other clubs and number collisions',async()=>{
 get().startNewCareer('edg','chronicle-marks');
 const a=retired(edg.roster[0]!),b=retired(edg.roster[1]!);
 const raw=make(2024,1,true), key=reportKey(raw.year,raw.id), r={...raw,players:[]};
 const other={...r,id:'other',teamA:{...r.teamA,id:'th'}};
 useCareerStore.setState({seasonYear:2026,playerHonors:{version:1,closedYears:[],players:{[a.id]:a,[b.id]:b}},
   matchReports:{[key]:r,'2024:other':other}});
 expect(get().markChronicle({kind:'honor',person:'bogus',shirt:7}).ok).toBe(false);
 expect(get().markChronicle({kind:'honor',person:a.id,shirt:7}).ok).toBe(true);
 expect(get().markChronicle({kind:'honor',person:b.id,shirt:7}).ok).toBe(false);
 expect(get().markChronicle({kind:'highlight',key:'2024:other'}).ok).toBe(false);
 expect(get().markChronicle({kind:'highlight',key}).ok).toBe(true);
 const snap=createSnapshotFromState(get())!;
 const restored=await parseSaveTransfer(await exportSaveJson(snap));
 expect(readChronicleMarks(restored.chronicleMarks)).toEqual({tributes:[['edg',a.id,7,2026]],highlights:[['edg',key]]});
 const unmarked={...get(),chronicleMarks:undefined};
 expect(liveMatchScope(get())).toBe(liveMatchScope(unmarked));
 expect(get().markChronicle({kind:'honor',person:a.id,shirt:null}).ok).toBe(true);
 expect(get().chronicleMarks?.tributes).toEqual([]);
});
