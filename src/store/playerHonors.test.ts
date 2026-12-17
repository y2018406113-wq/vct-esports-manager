import {afterEach,describe,expect,it} from 'vitest';
import type { CareerSaveSnapshot, CombatPlayerTotals, MapScoreRecord, MatchReport, PlayerHonorBook,
  ReportPlayer, ScheduleMatch, Team } from '../types';
import { createMatchReport, reportCombatAwards, reportKey, seasonLeaderboard } from './matchReports';
import { clubKey } from './dynasty';
import { reconcileFinalsNews, resultNewsEvents } from './careerNewsEvents';
import { addLeagueNews } from './leagueNews';
import { playerKey } from './playerRegions';
import { CLUB_HALL_MIN, HALL_MIN, honorScore, isHallMember, readOrInitializeHonors,
  settleMatchHonors, validPlayerHonors } from './playerHonors';
import { loadCareerSnapshot, saveCareerSnapshot } from './storage';
import { useCareerStore, type CareerState } from './useCareerStore';

const get=useCareerStore.getState;
afterEach(()=>get().resetStore());
function finishYear() {
  for(let i=0; i<12 && get().phase!=='COMPLETED';i++)get().simulateCurrentStage();
  expect(get().phase).toBe('COMPLETED');
}
const worldsFinal=()=>get().championsShanghai!.playoffMatches.find(m=>m.bracketSlot==='GF')!;
const awardRows=(book:PlayerHonorBook,kind:string)=>Object.values(book.players).flatMap(p=>p.awards.filter(a=>a.kind===kind));

function finalFixture(a:Team,b:Team,id:string,stage:ScheduleMatch['stage'],tournamentId:ScheduleMatch['tournamentId']):ScheduleMatch{
  const maps=['haven','lotus','bind'] as const;
  const mapResults:MapScoreRecord[]=maps.map((mapId,i)=>({
    mapId,teamAScore:13,teamBScore:8,winnerId:a.id,mvpPlayerId:a.roster[0]!.id,
    reportStats:{source:'quick',players:[...a.roster,...b.roster].map((p,index)=>({
      playerId:p.id,roundsPlayed:21,kills:index===0&&i===0?31:21,deaths:10,assists:5,
      damageDealt:2100,shotHits:25,headshotHits:8,firstKills:2,firstDeaths:1,acsPoints:index===8?5200:3800,
    }))},
  }));
  return {id,stage,tournamentId,bracketSlot:'GF',round:7,bestOf:5,teamAId:a.id,teamBId:b.id,
    status:'COMPLETED',teamAMapsWon:3,teamBMapsWon:0,winnerId:a.id,loserId:b.id,mapResults};
}

describe('career player honors',()=>{
  it('awards FMVP to the winning final five only and keeps event MVP independent',()=>{
    get().startNewCareer('xlg','honors-awards');
    const s=get(), a=s.teams.xlg!, b=s.teams.edg!;
    const masters=finalFixture(a,b,'test-masters-final','MASTERS_PLAYOFFS','MASTERS_SANTIAGO');
    const mr=createMatchReport(s,masters,masters.mapResults)!;
    const prior={...mr,id:'prior-event-round'};
    const priorFixture={...masters,id:prior.id,bracketSlot:'UB_SF1' as const};
    const group={ ...s,mastersSantiago:{id:'MASTERS_SANTIAGO' as const,nameZh:'圣地亚哥大师赛',topSeeds:[],
      swissRecords:{},swissMatches:[],playoffMatches:[priorFixture,masters],championTeamId:a.id},matchReports:{
        [reportKey(s.seasonYear,prior.id)]:prior, [reportKey(s.seasonYear,mr.id)]:mr,
      } };
    const staged=settleMatchHonors(s,group,masters);
    expect(awardRows(staged.playerHonors!,'masters')).toHaveLength(5);
    const best=b.roster[3]!, top=staged.playerHonors!.players[playerKey(best)]!;
    expect(top.awards).toHaveLength(1);
    expect(top.awards[0]).toMatchObject({kind:'eventMvp',club:{id:b.id},acs:5200/21,event:'圣地亚哥大师赛'});
    const champion=staged.playerHonors!.players[playerKey(a.roster[0]!)]!;
    const fmvp=champion.awards.find(award=>award.kind==='fmvp')!;
    expect(fmvp).toMatchObject({club:{id:a.id},acs:3800/21,event:'圣地亚哥大师赛',matchId:masters.id});
    const awardNews=resultNewsEvents(s,staged,masters,mr,group.mastersSantiago.playoffMatches);
    expect(awardNews.filter(e=>e.kind==='honor'&&e.award==='总决赛 FMVP'))
      .toMatchObject([{team:{id:a.id},player:champion.handle}]);
    expect(awardNews).toContainEqual(expect.objectContaining({kind:'honor',award:'赛事 MVP',player:best.handle}));
    expect(staged.playerHonors!.players[playerKey(a.roster[0]!)]!.awards
      .filter(x=>x.kind==='map30')).toHaveLength(1);
    expect(staged.playerHonors!.players[playerKey(a.roster[1]!)]!.awards
      .filter(x=>x.kind==='map30')).toHaveLength(0); // 63 in the series, never 30 on a map.

    const wc=finalFixture(a,b,'test-world-final','CHAMPIONS_PLAYOFFS','CHAMPIONS_SHANGHAI');
    const wr=createMatchReport(s,wc,wc.mapResults)!;
    const old={...group,...staged};
    const completed:CareerState={...old,phase:'COMPLETED',championsShanghai:{qualifiers:[],
      gslGroups:{A:[],B:[],C:[],D:[]},gslMatches:[],playoffMatches:[wc],championTeamId:a.id},
      matchReports:{...staged.matchReports,[reportKey(s.seasonYear,wc.id)]:wr}};
    const settled=settleMatchHonors(old,completed,wc);
    expect(awardRows(settled.playerHonors!,'champions')).toHaveLength(5);
    expect(awardRows(settled.playerHonors!,'grandSlam')).toHaveLength(5);
    expect(settleMatchHonors({...old,...settled},{...completed,...settled},wc).playerHonors).toEqual(settled.playerHonors);

    const missing=createMatchReport(old,wc)!;
    const partial=settleMatchHonors(old,{...completed,matchReports:{...old.matchReports,[reportKey(s.seasonYear,wc.id)]:missing}},wc);
    expect(awardRows(partial.playerHonors!,'champions')).toHaveLength(5);
    expect(awardRows(partial.playerHonors!,'fmvp')).toHaveLength(1); // Only the observed Masters final.

    // A legacy final that awarded the runner-up is repaired only from its
    // retained evidence; the original saved book and non-FMVP awards survive.
    const legacy=structuredClone(staged.playerHonors!);
    legacy.players[champion.id]!.awards=champion.awards.filter(row=>row.kind!=='fmvp');
    legacy.players[top.id]!.awards.push({...fmvp,club:mr.teamB,handle:top.handle,acs:5200/21});
    const stale=addLeagueNews([], ...resultNewsEvents(s,{playerHonors:legacy},{...masters,winnerId:b.id},mr,[masters]));
    const fixed=readOrInitializeHonors(legacy,staged.matchReports);
    expect(fixed).toEqual(staged.playerHonors);
    expect(legacy.players[top.id]!.awards.at(-1)?.kind).toBe('fmvp');
    expect(readOrInitializeHonors(legacy,{})).toBe(legacy);
    expect(readOrInitializeHonors(fixed,staged.matchReports)).toBe(fixed);
    const fixedNews=reconcileFinalsNews(stale,legacy,fixed);
    expect(stale.find(article=>article.title.includes('总决赛 FMVP'))?.teamIds).toEqual([b.id]);
    expect(fixedNews.filter(article=>article.title.includes('总决赛 FMVP'))).toMatchObject([{teamIds:[a.id]}]);
    expect(fixedNews.find(article=>article.title.includes('赛事 MVP'))?.teamIds).toEqual([b.id]);
  });

  it('counts one player’s full 2:0 series across live and quick when another player’s evidence is missing',()=>{
    expect(get().startGrassrootsCareer({region:'CN',name:'荣誉测试队',shortName:'AWD',
      primaryColor:'#194073',secondaryColor:'#E4A54D'}).ok).toBe(true);
    const initial=get(), a=initial.teams[initial.userTeamId!]!, b=initial.teams.edg!;
    const core = a.roster.find(p=>p.role==='Duelist')!;
    const bench = {...core,id:a.id+':p:never-played',handle:'Bench999',rating:99};
    let current:CareerState={...initial,phase:'STAGE_2_REGULAR',teams:{...initial.teams,[a.id]:{...a,reserves:[bench]}}};
    for (let i=0;i<3;i++) {
      const sideA=i===0?a:b, sideB=i===0?b:a;
      const winner=i===0?'A':'B';
      const match:ScheduleMatch={...finalFixture(sideA,sideB,'short-'+i,'REGULAR_SEASON','STAGE_2_REGULAR'),
        bracketSlot:undefined,bestOf:3,teamAMapsWon:winner==='A'?2:0,teamBMapsWon:winner==='B'?2:0,
        winnerId:a.id,loserId:b.id,mapResults:(['haven','lotus'] as const).map(mapId=>{
          const players=[...sideA.roster,...sideB.roster].map((p,index)=>({
            playerId:p.id,handle:p.handle,agentId:p.agentPool[0]!,teamSide:index<5?'A' as const:'B' as const,
            roundsPlayed:13,acsRounds:13,acsPoints:(p.id===core.id?235:p.teamId===a.id?174:181)*13,
            kills:p.teamId===a.id?9:4,deaths:p.teamId===a.id?4:9,assists:2,clutchesWon:0,
            damageDealt:1000,firstKills:1,
          }));
          const omitted=winner==='A'?9:4;
          // One opponent’s first-kill counter is absent, not the home core's ACS.
          const rows=players.map((p,index)=>index===omitted?{...p,firstKills:undefined}:p);
          return {mapId,teamAScore:winner==='A'?13:0,teamBScore:winner==='B'?13:0,winnerId:a.id,
            mvpPlayerId:'',...(i===0?{reportStats:{source:'quick' as const,players:rows}}
              :{playerTotals:rows as CombatPlayerTotals[]})};
        })};
      const report=createMatchReport(current,match,match.mapResults)!;
      expect(reportCombatAwards(report)).toBeNull();
      expect(report.maps.every(m=>m[3]===(i===0?'quick':'live'))).toBe(true);
      expect(report.players.find(p=>p[0]===core.id)?.[3]).toBe(26);
      expect(report.score).toEqual(i===0?[2,0]:[0,2]);
      // Legacy team metadata can omit region, but the club is still registered.
      if(i===1) report.teamB={...report.teamB,region:undefined};
      const settled=settleMatchHonors(current,{...current,phase:i===2?'COMPLETED':'STAGE_2_REGULAR',
        matchReports:{...current.matchReports,[reportKey(current.seasonYear,match.id)]:report}},match);
      current={...current,...settled};
    }
    const result=current.playerHonors!, person=result.players[playerKey(core)]!;
    expect(person.awards).toContainEqual(expect.objectContaining({kind:'regionMvp',acs:235,club:{...person.lastClub}}));
    expect(person.awards).toContainEqual(expect.objectContaining({kind:'firstTeam',position:'Duelist',acs:235}));
    expect(result.closedYears).toEqual([initial.seasonYear]);
    expect(result.players[playerKey(bench)]).toBeUndefined();
  });

  it('includes the champion core in annual honors even when their opponents have higher raw ACS',()=>{
    get().startNewCareer('xlg','awards-sweep-harness');
    let current:CareerState=get();
    const home=current.teams.xlg!, rival=current.teams.edg!, core=home.roster[0]!;
    const blank:NonNullable<CareerState['kickoffBrackets']>={CN:[],Pacific:[],Americas:[],EMEA:[]};
    const events = [
      ['kickoff','KICKOFF','KICKOFF'],['regional1','STAGE_PLAYOFFS','STAGE_1_PLAYOFFS'],
      ['masters1','MASTERS_PLAYOFFS','MASTERS_SANTIAGO'],['regional2','STAGE_PLAYOFFS','STAGE_2_PLAYOFFS'],
      ['masters2','MASTERS_PLAYOFFS','MASTERS_LONDON'],['worlds','CHAMPIONS_PLAYOFFS','CHAMPIONS_SHANGHAI'],
    ] as const;
    for (const [id,stage,tournamentId] of events) {
      const baseline=finalFixture(home,rival,id,stage,tournamentId);
      const match:ScheduleMatch={...baseline,region:'CN',mapResults:baseline.mapResults.map(map=>({
        ...map,reportStats:{...map.reportStats!,players:map.reportStats!.players.map((p,i)=>({
          ...p,acsPoints:(i===0?205:i<5?165:265)*p.roundsPlayed,
        }))},
      }))};
      const report=createMatchReport(current,match,match.mapResults)!;
      const masters=(id:'MASTERS_SANTIAGO'|'MASTERS_LONDON')=>({id,nameZh:'大师赛',topSeeds:[],
        swissRecords:{},swissMatches:[],playoffMatches:[match],championTeamId:home.id});
      const calendar:Partial<CareerState> = tournamentId==='KICKOFF'?{kickoffBrackets:{...blank,CN:[match]}}
        : tournamentId==='STAGE_1_PLAYOFFS'?{stage1Playoffs:{...blank,CN:[match]}}
        : tournamentId==='STAGE_2_PLAYOFFS'?{stage2Playoffs:{...blank,CN:[match]}}
        : tournamentId==='MASTERS_SANTIAGO'?{mastersSantiago:masters(tournamentId)}
        : tournamentId==='MASTERS_LONDON'?{mastersLondon:masters(tournamentId)}
        : {phase:'COMPLETED',championsShanghai:{qualifiers:[],gslGroups:{A:[],B:[],C:[],D:[]},
          gslMatches:[],playoffMatches:[match],championTeamId:home.id}};
      const end={...current,...calendar,matchReports:{...current.matchReports,[reportKey(current.seasonYear,id)]:report}};
      current={...end,...settleMatchHonors(current,end,match)};
    }
    const book=current.playerHonors!, earned=book.players[playerKey(core)]!.awards;
    expect(earned.filter(a=>a.kind==='regional')).toHaveLength(3);
    expect(earned.filter(a=>a.kind==='masters')).toHaveLength(2);
    expect(earned.filter(a=>a.kind==='champions')).toHaveLength(1);
    expect(earned.filter(a=>a.kind==='fmvp')).toHaveLength(6);
    const stats=seasonLeaderboard(Object.values(current.matchReports),current.seasonYear);
    expect(stats.find(p=>p.id===playerKey(core))).toMatchObject({wins:6,winRate:100,acs:205});
    expect(stats.find(p=>p.team.id===rival.id)?.acs).toBe(265);
    expect(awardRows(book,'regionMvp')).toMatchObject([{handle:core.handle,club:{id:home.id},acs:205}]);
    expect(earned).toContainEqual(expect.objectContaining({kind:'firstTeam',position:core.role,acs:205}));
    expect(new Set(awardRows(book,'firstTeam').filter(a=>a.club.id===home.id).map(a=>a.position)))
      .toEqual(new Set(home.roster.map(p=>p.role).filter(role=>role!=='Flex')));
  });

  it('initializes career milestones from verifiable old rows, never inventing old champions or map kills',()=>{
    const sideA={id:'xlg',shortName:'XLG',name:'XLG',region:'CN' as const};
    const sideB={id:'edg',shortName:'EDG',name:'EDG',region:'CN' as const};
    const oldRows=Object.fromEntries(Array.from({length:100},(_,n)=>{
      const id='archive-series-'+n;
      const r:ReportPlayer=['alias:p:stable','Historical','A',26,10];
      const report:MatchReport={id,year:2024,teamA:sideA,teamB:sideB,score:[2,0],maps:[['haven',13,13]],players:[r]};
      return [reportKey(2024,id),report];
    }));
    const book=readOrInitializeHonors(undefined,oldRows);
    expect(validPlayerHonors(book)).toBe(true);
    expect(book.players.stable).toMatchObject({matches:100,kills:1000,firstYear:2024});
    expect(book.players.stable!.awards.map(x=>x.kind).sort()).toEqual(['kills1000','matches100']);
    expect(readOrInitializeHonors(JSON.parse(JSON.stringify(book)),oldRows)).toEqual(book);
  });

  it('honors a young real in-save debut only once, even when still under 21 in the next season', {timeout:30_000},()=>{
    get().startNewCareer('hist-2024:prx','hist-2024:honors-rookie');
    const s=get(), team=s.teams[s.userTeamId!]!;
    const seat=team.roster.find(p=>p.handle==='Jinggg')!;
    const registered=s.registerCustomPlayer({draft:{handle:'FirstLight',age:18,nationality:'新加坡',
      originRegion:'Pacific',role:'Duelist',agentPool:['jett'],traits:['entry_aggro'],
      aim:99,gameSense:99,clutch:99,utility:99,composure:99,leadership:99}},
      {kind:'starter',outgoingId:seat.id});
    if(!registered.ok) throw Error(registered.reason);
    finishYear();
    const key=playerKey(registered.player);
    const first=get(), debut=first.playerHonors!.players[key]!;
    expect(debut.firstYear).toBe(2024);
    expect(Object.values(first.matchReports).some(r=>r.awardRoles?.some(([id,,young])=>id===registered.player.id && young))).toBe(true);
    const rookies=(state:typeof first,year:number) => Object.values(state.playerHonors!.players)
      .filter(p=>p.awards.some(a=>a.kind==='rookie' && a.year===year && a.region==='Pacific')).map(p=>p.id);
    const awards2024=rookies(first,2024);
    expect(awards2024).toHaveLength(1);
    expect(first.playerHonors!.players[awards2024[0]!]!.firstYear).toBe(2024);
    expect(get().openDynastyOffseason()).toBe(true);
    expect(get().completeDynastyOffseason()).toBe(true);
    finishYear();
    const archive=get().playerHonors!.players[key]!;
    expect(archive.firstYear).toBe(2024);
    expect(archive.awards.filter(a=>a.kind==='rookie' && a.year===2025)).toHaveLength(0);
    expect(rookies(get(),2024)).toEqual(awards2024);
    expect(rookies(get(),2025).some(id=>awards2024.includes(id))).toBe(false);
  });

  it('settles a real season, preserves historical award club and old champion history, then retires an honored world champion',
    {timeout:35_000},async()=>{
      get().startNewCareer('hist-2024:edg','hist-2024:honors-real');
      finishYear();
      const complete=get(), year=complete.seasonYear, wc=worldsFinal(), book=complete.playerHonors!;
      expect(book.closedYears).toContain(2024);
      expect(validPlayerHonors(book)).toBe(true);
      const worldAward=awardRows(book,'champions');
      expect(worldAward).toHaveLength(5);
      expect(worldAward.every(a=>a.club.id===wc.winnerId && a.event==='首尔全球冠军赛' && a.year===2024)).toBe(true);
      expect(awardRows(book,'masters')).toHaveLength(10);
      expect(awardRows(book,'regional').some(a=>a.event.includes('第二赛段'))).toBe(true);
      const wr=complete.matchReports[reportKey(year,wc.id)]!;
      const fmvp=reportCombatAwards(wr)?.mvpPlayerId;
      expect(fmvp).toBeTruthy();
      expect(book.players[playerKey({id:fmvp!} as Team['roster'][number])]!.awards)
        .toContainEqual(expect.objectContaining({kind:'fmvp',event:'首尔全球冠军赛'}));
      expect(awardRows(book,'eventMvp').filter(x=>x.event==='首尔全球冠军赛')).toHaveLength(1);
      expect(new Set(awardRows(book,'regionMvp').map(a=>a.region)).size).toBe(4);
      expect(awardRows(book,'firstTeam').length).toBeGreaterThanOrEqual(12);
      expect(awardRows(book,'firstTeam').every(a=>a.position && a.acs && a.region===a.club.region)).toBe(true);
      const originalHistory=complete.championshipHistory;
      await get().saveCurrentCareer();
      const snapshot=(await loadCareerSnapshot('hist-2024:honors-real'))!;
      expect(snapshot.playerHonors).toEqual(book);
      const legacy:CareerSaveSnapshot={...snapshot,slotId:'hist-2024:pre-honors',playerHonors:undefined,
        activeLiveMatch:null,matchReports:Object.fromEntries(Object.entries(snapshot.matchReports??{}).map(([k,r])=>[
          k,{...r,awardRoles:undefined},
        ]))};
      await saveCareerSnapshot(legacy);
      expect(await get().loadCareerFromSlot(legacy.slotId)).toBe(true);
      expect(get().championshipHistory).toEqual(originalHistory);
      expect(awardRows(get().playerHonors!,'champions')).toHaveLength(0);
      expect((await loadCareerSnapshot(legacy.slotId))?.playerHonors).toBeUndefined();

      expect(await get().loadCareerFromSlot(snapshot.slotId)).toBe(true);
      const team=get().teams[wc.winnerId!]!;
      const retired=team.roster[0]!, key=playerKey(retired);
      const teams={...get().teams,[team.id]:{...team,roster:team.roster.map(p=>p.id===retired.id
        ? {...p,customProfile:{birthYear:1989},development:{birthYear:1989,potential:p.rating,simulatedAge:false}} : p)}};
      useCareerStore.setState({teams});
      expect(get().openDynastyOffseason()).toBe(true);
      expect(get().seasonYear).toBe(2025);
      const hall=get().playerHonors!.players[key]!;
      expect(hall.retirement?.year).toBe(2024);
      expect(isHallMember(hall)).toBe(true);
      expect(isHallMember(hall,clubKey(team.id))).toBe(true);
      expect(honorScore(hall)).toBeGreaterThanOrEqual(HALL_MIN);
      expect(honorScore(hall,clubKey(team.id))).toBeGreaterThanOrEqual(CLUB_HALL_MIN);
      expect(hall.awards).toEqual(book.players[key]!.awards);
      await get().saveCurrentCareer();
      get().returnToLobby();
      expect(await get().loadCareerFromSlot(snapshot.slotId)).toBe(true);
      expect(get().playerHonors!.players[key]).toEqual(hall);
    });
});
