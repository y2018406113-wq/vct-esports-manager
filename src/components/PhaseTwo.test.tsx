import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { TEAMS_BY_ID } from '../data';
import { AudioEngine } from '../engine/AudioEngine';
import { applyBPVetoAction, createInitialBPVetoState } from '../engine/BPEngine';
import { HighlightRecorder, type HighlightClip } from '../engine/HighlightRecorder';
import { MatchSimulator } from '../engine/SimulationLoop';
import type { CoachMapNote, ScheduleMatch } from '../types';
import { ScoutBrief } from './bp/ScoutBrief';
import { priorMaps, projectRoutes } from './bp/scouting';
import { BroadcastMix, directorFeed, turningClip } from './broadcast/director';
import { followPose } from './canvas/holo/pov';
import { execution, MatchNotebook } from './coach/matchday';

const opts={teamA:TEAMS_BY_ID.xlg!,teamB:TEAMS_BY_ID.edg!,matchId:'phase2',seed:'phase2:bind:A'};
describe('赛前副本',()=>{
  it.each([1,3,5] as const)('BO%s 两条路线均可下达，正式对象和随机流不变',bestOf=>{
    const state=createInitialBPVetoState({...opts,bestOf});
    const before=structuredClone(state);
    const spy=vi.spyOn(Math,'random');
    try {
      const paths=projectRoutes(state)!;
      expect(paths.safe.choice.id).not.toBe(paths.exchange.choice.id);
      for(const p of [paths.safe,paths.exchange]) {
        expect(p.pickedMaps).toHaveLength(bestOf);
        expect(new Set(p.pickedMaps.map(m=>m.mapId)).size).toBe(bestOf);
        expect(applyBPVetoAction(state,{mapId:p.choice.id}).currentStepIndex).toBe(1);
      }
      expect(spy).not.toHaveBeenCalled();
      expect(state).toEqual(before);
    } finally {spy.mockRestore();}
  });
  it('当轮、未来轮和异阶段都不做样本',()=>{
    const fixture={id:'now',stage:'KICKOFF',tournamentId:'KICKOFF',round:3,teamAId:'xlg',teamBId:'edg',status:'COMPLETED',
      mapResults:[{winnerId:'xlg',mapId:'bind'}]} as ScheduleMatch;
    const games:ScheduleMatch[]=[
      fixture,
      {...fixture,id:'next',round:4},
      {...fixture,id:'same'},
      {...fixture,id:'other',round:1,tournamentId:'STAGE_1_REGULAR'},
    ];
    expect(priorMaps(games,fixture,'edg')).toHaveLength(0);
    expect(priorMaps([...games,{...fixture,id:'old',round:1}],fixture,'edg')).toHaveLength(1);
    expect(renderToStaticMarkup(<ScoutBrief veto={createInitialBPVetoState({...opts,bestOf:3})}
      games={games} fixture={fixture} onAuto={()=>{}} onChoose={()=>{}}/>)).toContain('无样本，仅按模拟熟练度推演');
  });
});

function run(show:boolean) {
  const sim=new MatchSimulator({...opts,bestOf:1,mapOrder:['bind'],buyPhaseDurationSec:.2,roundEndDurationSec:.2});
  sim.setSimSpeed(4);
  const recorder=new HighlightRecorder(), mix=new BroadcastMix();
  const clips:HighlightClip[]=[], results:string[]=[];
  let reviewed=0;
  for(let step=0;step<6000;step++) {
    sim.step(.1,show ? frame=>{clips.push(...recorder.observe(frame));} : undefined);
    const s=sim.getSnapshot(), cues=sim.consumeAudioCues();
    if(show) {
      directorFeed(s.matchId,s.bo3.currentMapIndex,s.round.roundNumber,s.killFeed);
      mix.filter(cues,s.simSpeed,step*100);
    }
    if(s.round.roundHistory.length>results.length) {
      const save=sim.exportSessionState(true)!;
      expect(typeof save.prngState).toBe('number');
      results.push(JSON.stringify([s.teamARounds,s.teamBRounds,s.killFeed,save.prngState]));
      if(show) {
        const full=recorder.getLatestRound();
        const before=JSON.stringify(full);
        const turn=turningClip(full,clips);
        if(turn) {
          expect(turn.clip.frames.length).toBeGreaterThan(1);
          expect(turn.clip.durationSec-turn.clip.frames[0]!.roundElapsedSec).toBeLessThanOrEqual(7.01);
          expect(turningClip(full,clips)).toEqual(turn);
          expect(JSON.stringify(recorder.getLatestRound())).toBe(before);
          expect(sim.consumeAudioCues()).toEqual([]);
          reviewed++;
        }
      }
    }
    if(s.phase==='MATCH_END')break;
  }
  expect(results.length).toBeGreaterThanOrEqual(13);
  if(show)expect(reviewed).toBeGreaterThan(0);
  return results;
}
it('全图开关演出后，逐回合比分、击杀全序列及随机游标逐字一致，回看无重发',()=>{
  expect(run(true)).toEqual(run(false));
},60000);
it('4 倍合并射击，假拆避让人群，其他通道保留；静音与无音频设备安全兜底',()=>{
  const mix=new BroadcastMix();
  const shot={type:'SHOT',weaponId:'a'} as const;
  expect(mix.filter([shot,shot,{type:'FAKE_DEFUSE'},{type:'CROWD_CHEER',intensity:'normal'},{type:'HEADSHOT'}],4,10))
    .toEqual([shot,{type:'FAKE_DEFUSE'},{type:'HEADSHOT'}]);
  expect(mix.filter([shot,shot],1,15)).toHaveLength(2);
  const engine=new AudioEngine({initialMuted:true});
  expect(()=>{
    engine.unlock();
    engine.playShot('vandal');
    engine.playHeadshot();
    engine.playSpikePlant();
    engine.playCrowdCheer('huge');
    engine.dispose();
  }).not.toThrow();
});

it('2.5D 跟随镜头保留平滑死区与最短停留时间，防止高频抖动切镜',()=>{
  const frame={roundNumber:1,roundElapsedSec:10,replayRevision:0};
  const p1={playerId:'a1',position:{x:100,y:100},facingRad:0.5};
  const p2={playerId:'a2',position:{x:300,y:250},facingRad:1.2};
  const first=followPose(undefined,p1,frame,1000,false);
  // 微小位移与偏航落在死区内，保持原镜头坐标与朝向
  const jitter=followPose(first,{...p1,position:{x:101,y:100.5},facingRad:0.52},{...frame,roundElapsedSec:10.05},1050,false);
  expect(jitter.x).toBe(first.x);
  expect(jitter.y).toBe(first.y);
  expect(jitter.heading).toBe(first.heading);
  // 切换至另一目标后，在 520ms 最短停留期内不被立即抢镜
  const switched=followPose(jitter,p2,{...frame,roundElapsedSec:10.1},1100,false);
  expect(switched.id).toBe('a2');
  const bounceBack=followPose(switched,p1,{...frame,roundElapsedSec:10.2},1300,false);
  expect(bounceBack.id).toBe('a2');
  // 超过 520ms 停留期后允许平滑切镜
  const afterHold=followPose(switched,p1,{...frame,roundElapsedSec:10.7},1700,false);
  expect(afterHold.id).toBe('a1');
});

const call={start:11,attacking:true,before:10,evidence:'',suggested:'',selected:''};
const note:CoachMapNote={side:'A',mapId:'bind',orders:[],calls:[call],
  observations:Array.from({length:13},(_,i)=>({round:i+1,attack:i<12,won:true,command:'DEFAULT'}))};
it('截断按实际分母计，暂停前只取三局',()=>{
  const segment=execution(note,call);
  expect(segment.before.map(r=>r.round)).toEqual([8,9,10]);
  expect(segment.after).toHaveLength(2);
  expect(segment.reason).toBe('换边结束');
  for(const [reason,patch] of [['画板覆盖',{board:[{}]}],['快进跳过',{skipped:true}],['未录制',{missing:true}]] as const) {
    const changed=structuredClone(note);
    Object.assign(changed.observations![11]!,patch);
    expect(execution(changed,call).reason).toBe(reason);
    expect(execution(changed,call).after).toHaveLength(1);
  }
  expect(execution(note,{...call,interrupted:11}).after).toHaveLength(0);
});
it('实扣暂停断点不重复派卡，旧档无笔记仍可往返',()=>{
  const sim=new MatchSimulator({...opts,bestOf:1,mapOrder:['bind']});
  const book=new MatchNotebook();
  book.read(sim);
  expect(sim.previewTacticalTimeout('A')).toBe(true);
  const preview=book.read(sim);
  sim.applyTimeoutBuff('A','UTILITY_SYNC');
  book.timeout(preview,'UTILITY_SYNC');
  book.read(sim);
  const saved=sim.exportSessionState(true)!;
  for(const coachNotes of [undefined,book.notes]){
    const checkpoint={...saved,coachNotes};
    const restored=MatchSimulator.restore(checkpoint);
    const after=new MatchNotebook(undefined,checkpoint);
    after.read(restored);
    const state=restored.exportSessionState(true)!;
    expect(state.timeoutsLeftA).toBe(saved.timeoutsLeftA);
    expect(state.timeoutBuffStateA).toEqual(saved.timeoutBuffStateA);
    expect(state.prngState).toBe(saved.prngState);
    if(coachNotes)expect(after.notes[0]!.calls).toMatchObject([{interrupted:1}]);
  }
});
