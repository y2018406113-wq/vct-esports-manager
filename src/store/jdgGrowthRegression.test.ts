import { afterEach, describe, expect, it } from 'vitest';
import type { MatchReport, ReportPlayer, ScrimRecord } from '../types';
import { editOf } from './playerEditor';
import { settleDevelopment } from './playerDevelopment';
import { playerKey } from './playerRegions';
import { exportSaveJson, parseSaveTransfer } from './saveTransfer';
import { academyAfterSeries } from './youthAcademy';
import { createSnapshotFromState, useCareerStore } from './useCareerStore';

const get = useCareerStore.getState;
const home = 'hist-2024:jdg', newHome = 'hist-2025:jdg', away = 'hist-2024:sen';
const lineup = () => get().teams[get().userTeamId!]!.roster;
const squadPlayer = (handle: string) => lineup().find(p=>p.handle===handle)!;
afterEach(() => get().resetStore());

describe('career growth after a workshop edit and mid-season club change',()=>{
  it('pays JDG first-team growth independently of four academy gains, preserving actual skills after rollover and reload',async()=>{
    const slot='hist-2024:jdg:career:growth-regression';
    get().startNewCareer(home,slot);
    const original = squadPlayer('stew');
    const tenzBefore = get().teams[away]!.roster.find(p=>p.handle==='TenZ')!;
    await get().savePlayerEdit('slot',original.id,{...editOf(original), agentPool:['phoenix','yoru']});
    const homes = get().teams;
    const scratch = homes[home]!.roster.find(p=>p.id!==original.id)!;
    expect(get().tradeDynastyStarter(scratch.id,away,tenzBefore.id)).toBe(true);
    const tenzMoved = squadPlayer('TenZ');
    expect(tenzMoved.id).not.toBe(tenzBefore.id);
    expect(playerKey(tenzMoved)).toBe(playerKey(tenzBefore));
    await get().savePlayerEdit('slot',tenzMoved.id,{...editOf(tenzMoved),aim:tenzMoved.aim-1});
    const teams=get().teams;
    const steward=squadPlayer('stew'), senior=squadPlayer('TenZ');
    useCareerStore.setState({teams:{...teams,[home]:{...teams[home]!,roster:lineup().map(p=>
      p.id===steward.id ? {...p,development:{birthYear:2005,potential:99,simulatedAge:false}} :
      p.id===senior.id ? {...p,development:{birthYear:2001,potential:97,simulatedAge:false}} : p)}}});

    for(let seat=0; seat<4; seat++){
      // Each recruit came on a separate scouting window and didn't play a first-team game.
      useCareerStore.setState({youthAcademy:{...get().youthAcademy,scouted:false}});
      expect(get().academyAction({kind:'scout',region:'CN'}).ok).toBe(true);
    }
    const prospects=new Map(get().youthAcademy.players.map(p=>[playerKey(p),p.rating]));
    expect(prospects.size).toBe(4);
    const jdg = get().teams[home]!, sen=get().teams[away]!, foe=get().teams['hist-2024:edg']!;
    function appearance(id: string, handle: string, acs:number): ReportPlayer {
      return [id,handle,'A',40,21,16,7,5500,30,8,2,1,acs*40];
    }
    const reports: Record<string,MatchReport>={};
    for(let n=0;n<36;n++){
      const won=n<34, id='jdg-measured-'+n;
      const tally=won?[13,7] as const:[7,13] as const;
      const players=[appearance(steward.id,'stew',147)];
      if(n>=6) players.push(appearance(senior.id,'TenZ',209));
      const report:MatchReport={id,year:2024,teamA:jdg,teamB:foe,score:won?[2,0]:[0,2],userTeamId:home,
        maps:[['haven',...tally,'live'],['bind',...tally,'live']],players};
      reports['2024:'+id]=report;
      if(n<6){
        const prior='sen-before-transfer-'+n;
        reports['2024:'+prior]={...report,id:prior,teamA:sen,players:[appearance(tenzBefore.id,'TenZ',209)]};
      }
      // Genuine background academy training and wages, four distinct earlier commitments.
      if(n<4) useCareerStore.setState(academyAfterSeries(get(),report,2024));
    }
    const history=Array.from({length:15},(_,n):ScrimRecord=>({
      id:'jdg-practice-'+n,week:n+1,opponentTeamId:foe.id,mapId:'haven',masteryGain:0.2,completedAt:'2024-09-01T00:00:00Z',
      report:{teamId:home,seasonYear:2024,phase:'STAGE_2_REGULAR',fixtureId:'practice-'+n,
        lineup:n<12?[steward.id,senior.id]:[steward.id],
        score:{mapId:'haven',teamAScore:13,teamBScore:7,winnerId:home,mvpPlayerId:steward.id}},
    }));
    useCareerStore.setState({phase:'COMPLETED',matchReports:reports,scrimQuota:{...get().scrimQuota,history}});
    // Also exercise the unedited path of the exact same reports and the no-headroom boundary.
    const s=get(), modified=(rating:number)=>({...s,playerPatches:{},teams:{...s.teams,
      [home]:{...s.teams[home]!,roster:lineup().map(p=>p.id===steward.id?{...p,rating}:p)}}});
    const projected=(rating:number)=>settleDevelopment(modified(rating)).seasonReview.players.find(p=>p.id===steward.id)!;
    const freeGrowth=projected(steward.rating);
    expect(freeGrowth.after.rating-freeGrowth.before.rating).toBeGreaterThan(0);
    expect(projected(99)).toMatchObject({before:{rating:99},after:{rating:99}});

    expect(s.openDynastyOffseason()).toBe(true);
    expect(get().userTeamId).toBe(newHome);
    const review=get().seasonReview!;
    const early = review.players.filter(p=>p.place==='青训');
    expect(early).toHaveLength(4);
    for(const p of early){
      expect(p).toMatchObject({played:0,won:0,scrims:0});
      expect(p.before.rating).toBe(prospects.get(playerKey({id:p.id} as typeof steward)));
      expect(p.after.rating-p.before.rating).toBe(1);
    }
    const junior=review.players.find(p=>p.handle==='stew')!, veteran=review.players.find(p=>p.handle==='TenZ')!;
    expect(junior).toMatchObject({place:'首发',age:20,potential:99,played:36,won:34,acs:147,scrims:15});
    expect(veteran).toMatchObject({place:'首发',age:24,potential:97,played:36,won:34,acs:209,scrims:12});
    for (const r of [junior,veteran]){
      expect(r.after.rating).toBeGreaterThan(r.before.rating);
      expect(r.after.rating).toBeLessThanOrEqual(r.potential);
      expect(r.after.gameSense).toBeGreaterThan(r.before.gameSense);
      expect(squadPlayer(r.handle)).toMatchObject({rating:r.after.rating,gameSense:r.after.gameSense,aim:r.after.aim});
    }
    expect(veteran.after.aim).toBe(senior.aim); // Intentionally pinned, not a global liability.
    expect(squadPlayer('stew').agentPool).toEqual(['phoenix','yoru']);
    await get().saveCurrentCareer();
    const exported=await parseSaveTransfer(await exportSaveJson(createSnapshotFromState(get())!));
    expect(exported.seasonReview).toEqual(review);
    get().returnToLobby();
    expect(await get().loadCareerFromSlot(slot)).toBe(true);
    expect(get().seasonReview).toEqual(review);
    expect(squadPlayer('stew')).toMatchObject({rating:junior.after.rating,gameSense:junior.after.gameSense});
    expect(squadPlayer('TenZ')).toMatchObject({rating:veteran.after.rating,gameSense:veteran.after.gameSense,aim:senior.aim});
    console.info('JDG regression:',JSON.stringify({stew:[junior.before.rating,junior.after.rating],
      TenZ:[veteran.before.rating,veteran.after.rating],academy:early.map(r=>r.after.rating-r.before.rating)}));
  });
});
