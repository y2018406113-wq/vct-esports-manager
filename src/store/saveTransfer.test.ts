import { legacyScoreFixture } from '../engine/legacyScoreFixture';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MatchSimulator } from '../engine/SimulationLoop';
import { hasTacticalLayout } from '../data/maps';
import type { CareerSaveSnapshot } from '../types';
import { templates } from './customPlayer';
import { secondTeamStart } from './secondTeam';
import { createSnapshotFromState, liveMatchScope, matchPoolForCareer, useCareerStore } from './useCareerStore';
import { isRecoverySlot, listCareerSaveSlots, loadCareerSnapshot, saveCareerSnapshot } from './storage';
import { applyCareerImport, exportSaveJson, MAX_TRANSFER_BYTES, parseSaveTransfer, previewCareerImport, saveJsonToCode } from './saveTransfer';

const get = useCareerStore.getState;
class Disk implements Storage {
  data=new Map<string,string>();
  denyIndex = false;
  get length() {return this.data.size;}
  key(i:number) {return [...this.data.keys()][i]??null;}
  clear() {this.data.clear();}
  getItem(k:string) {return this.data.get(k)??null;}
  removeItem(k:string) {this.data.delete(k);}
  setItem(k:string,v:string) {
    if(this.denyIndex && (k.endsWith('_index')||k.endsWith('_meta_index'))) throw Error('quota exhausted');
    this.data.set(k,v);
  }
}
let disk: Disk;
beforeEach(()=>{
  disk=new Disk();
  vi.stubGlobal('localStorage',disk);
  vi.stubGlobal('indexedDB',undefined);
});
afterEach(()=>{get().resetStore();vi.unstubAllGlobals();});

async function newSave(team='xlg', slot='test-original') {
  get().startNewCareer(team,team.startsWith('hist-') ? undefined : slot);
  await get().saveCurrentCareer();

  return JSON.parse(JSON.stringify(createSnapshotFromState(get()))) as CareerSaveSnapshot;
}

describe('portable career backups',()=>{
  it('round-trips UTF-8 JSON, raw v3, and pasted code without re-seeding or dropping 023/3.1 fields', async()=>{
    await newSave();
    const made=get().registerCustomPlayer({draft:{...templates.academy,age:17,potential:92,developmentMode:'academy',
      handle:'青风QA',originRegion:'CN',nationality:'中国',role:'Duelist',agentPool:['jett'],traits:['big_game'],
      microStyle:{aggression:82,lurk:35,clutchIQ:72,discipline:70}}},{kind:'market'});
    if(!made.ok) throw Error(made.reason);
    const s=JSON.parse(JSON.stringify(createSnapshotFromState(get()))) as CareerSaveSnapshot;
    const team=s.teams.xlg!;
    team.mapAgentPresets={bind:{[team.roster[0]!.id]:'jett'}};
    s.clubFinance.ledger.push({id:'salary-qa',date:s.updatedAt,category:'SALARY',kind:'squadSalary',amount:-2300,note:'赛段工资'});
    s.clubFinance.balance-=2300;
    s.playerHonors={version:1,players:{},closedYears:[2025]};
    s.youthAcademy={serial:0,players:[],listed:[],reserves:[],scouted:false,secondTeam:{qa:secondTeamStart('xlg',2026)}};
    const text=await exportSaveJson(s);
    expect(await parseSaveTransfer(text)).toEqual(s);
    const code=saveJsonToCode(text);
    expect(code).toMatch(/^VCT-SAVE1\.[A-Za-z0-9_-]+$/);
    expect(await parseSaveTransfer(code.slice(0,500)+'\n'+code.slice(500))).toEqual(s);
    expect(await parseSaveTransfer(JSON.stringify(s))).toEqual(s);
    get().returnToLobby(); disk.clear();
    const preview=await previewCareerImport(code);
    expect(preview.target.previous).toBeNull();
    await applyCareerImport(preview);
    expect(await loadCareerSnapshot(s.slotId)).toEqual(s);
    expect(await get().loadCareerFromSlot(s.slotId)).toBe(true);
    expect(get().careerId).toBe(s.careerId);
    expect(get().clubFinance).toEqual(s.clubFinance);
    expect(get().freeAgents.find(p=>p.id===made.player.id)?.customProfile).toEqual(made.player.customProfile);
    expect(get().teams.xlg!.mapAgentPresets).toEqual(team.mapAgentPresets);
  });

  it('rejects checksum, size, prototype, schema and version errors before touching any slot',async()=>{
    const s=await newSave();
    const before=new Map(disk.data), old=get();
    const envelope=JSON.parse(await exportSaveJson(s));
    envelope.snapshot.currentWeek=99;
    await expect(parseSaveTransfer(JSON.stringify(envelope))).rejects.toThrow(/校验失败/);
    for (const text of [
      '', '{oops', 'VCT-SAVE2.abc', 'VCT-SAVE1.%', '{"version":1,"__proto__":{"x":1}}',
      '{"payload":'+'['.repeat(52)+'1'+']'.repeat(52)+'}',
      ...[{version:5},{rosterVersion:'v99'},{slotId:'meta_index'},{teams:{}},{unknown:{constructor:'x'}},
        {clubFinance:{...s.clubFinance,ledger:[{amount:'NaN'}]}},{scrimQuota:{...s.scrimQuota,history:[false]}},
        {playerHonors:{players:[]}}, {activeLiveMatch:{version:1,players:[]}},
        {transferMarket:{...s.transferMarket,contracts:{bad:{salary:'no'}}}},
        {teams:{...s.teams,xlg:{...s.teams.xlg!,roster:s.teams.xlg!.roster.map(p=>({...p,traits:['invalid']}))}}}
      ].map(fields=>JSON.stringify({...s,...fields})),
    ]) await expect(previewCareerImport(text)).rejects.toThrow();
    await expect(parseSaveTransfer('中'.repeat(Math.floor(MAX_TRANSFER_BYTES/3)+1))).rejects.toThrow(/20 MB/);
    expect(disk.data).toEqual(before);
    expect(get()).toBe(old);
  });

  it('retains both slots on explicit overwrite and rejects a changed destination even with the same timestamp',async()=>{
    await newSave('edg','unrelated');
    const untouched=disk.getItem('vct2026_save_unrelated');
    const s=await newSave();
    get().returnToLobby();
    const wire=await exportSaveJson(s),preview=await previewCareerImport(wire);
    await expect(applyCareerImport(preview)).rejects.toThrow(/覆盖/);
    const other={...preview.target.previous!,currentWeek:2};
    await saveCareerSnapshot(other);
    await expect(applyCareerImport(preview,true)).rejects.toThrow(/发生变化/);
    expect(await loadCareerSnapshot(s.slotId)).toEqual(other);
    const fresh=await previewCareerImport(wire);
    const id=(await applyCareerImport(fresh,true))!;
    expect(isRecoverySlot(id)).toBe(true);
    expect(await listCareerSaveSlots()).toHaveLength(3);
    expect(await loadCareerSnapshot(s.slotId)).toEqual(s);
    expect(await loadCareerSnapshot(id)).toEqual({...other,slotId:id});
    expect(disk.getItem('vct2026_save_unrelated')).toBe(untouched);
  });

  it('rolls back both recovery copy and original on fallback quota failure',async()=>{
    const s=await newSave();
    const pre=await previewCareerImport(await exportSaveJson(s));
    const before=new Map(disk.data);
    disk.denyIndex=true;
    await expect(applyCareerImport(pre,true)).rejects.toThrow();
    expect(disk.data).toEqual(before);
    disk.denyIndex=false;
    // A failed write must release the slot lock so a retry can succeed.
    const backupId=await applyCareerImport(pre,true);
    expect(backupId).toBeTruthy();
    expect((await loadCareerSnapshot(backupId!))?.careerId).toBe(s.careerId);
  });

  it('permits a four-player transfer window but rejects missing starters in fixed format',async()=>{
    const s=await newSave();
    s.teams.xlg!.roster.pop();
    await expect(parseSaveTransfer(JSON.stringify(s))).rejects.toThrow(/名单/);
    s.transferMarket!.rosterFormat='flexible-v1';
    expect((await parseSaveTransfer(JSON.stringify(s))).teams.xlg!.roster).toHaveLength(4);
  });

  it('restores a genuine score-only series waiting for confirmation without inventing players', async()=>{
    await newSave();
    for(let attempt=0; attempt<8 && !get().getNextUserMatch(); attempt++) get().simulateCurrentRound();
    const s=get(), match=s.getNextUserMatch()!;
    expect(match?.bestOf).toBe(3);
    const restore = legacyScoreFixture('icebox', 'breeze');
    const end=new MatchSimulator({matchId:match.id,bestOf:3,teamA:s.teams[match.teamAId!]!,
      teamB:s.teams[match.teamBId!]!,mapOrder:['icebox','breeze','ascent'],
      scoreOnlyMap:mapId=>({mapId,teamAScore:13,teamBScore:8,winnerId:match.teamAId!,
        mvpPlayerId:s.teams[match.teamAId!]!.roster[0]!.id})});
    const live=end.exportSessionState(true)!;
    restore();
    expect(live).toMatchObject({players:[],awaitingConfirmation:true});
    get().saveActiveLiveMatch(live,liveMatchScope(get()));
    const original=createSnapshotFromState(get())!;
    expect(original.activeLiveMatch).toMatchObject({players:[],awaitingConfirmation:true});
    const parsed=await parseSaveTransfer(await exportSaveJson(original));
    const saved=parsed.activeLiveMatch!;
    expect(saved.mapScoreRecords).toEqual(live.mapScoreRecords);
    expect(MatchSimulator.restore(saved,()=>{throw Error('待确认系列赛不能重算。');}).getSnapshot()).toMatchObject({phase:'MATCH_END',players:[]});
    await expect(parseSaveTransfer(JSON.stringify({...original,activeLiveMatch:{...saved,awaitingConfirmation:false}})))
      .rejects.toThrow(/断点/);
  });

  it('preserves a genuine historical checkpoint and independently resumes its recovery copy', {timeout:35_000}, async()=>{
    await newSave('hist-2024:edg');
    for(let attempt=0; attempt<8 && !get().getNextUserMatch(); attempt++) get().simulateCurrentRound();
    const s=get(),match=s.getNextUserMatch()!;
    expect(match?.id).toBeTruthy();
    const pool=matchPoolForCareer(s,match.id);
    if(pool.kind!=='ready') throw Error('unverified map pool');
    const live=new MatchSimulator({matchId:match.id,bestOf:match.bestOf,
      teamA:s.teams[match.teamAId!]!,teamB:s.teams[match.teamBId!]!,
      mapOrder:pool.maps.filter(hasTacticalLayout).slice(0,match.bestOf),
      buyPhaseDurationSec:0,roundEndDurationSec:.1});
    live.fastForwardRound();
    s.saveActiveLiveMatch(live.exportResumeState(true)!,liveMatchScope(s));
    await get().saveCurrentCareer();
    const original=createSnapshotFromState(get())!;
    expect(original.activeLiveMatch?.roundNumber).toBe(2);
    const noDraft={...original,activeLiveMatch:{...original.activeLiveMatch,mapDrafts:null}};
    expect((await parseSaveTransfer(JSON.stringify(noDraft))).activeLiveMatch?.roundNumber).toBe(2);
    const partialRotation={...original,activeLiveMatch:{...original.activeLiveMatch,mapDrafts:[{
      mapId: original.activeLiveMatch!.bo3.mapOrder[0], startingAttackSide:'A',
      teamALineup:original.activeLiveMatch!.teamA.roster.map(p=>p.id),
    }]}};
    await expect(parseSaveTransfer(JSON.stringify(partialRotation))).rejects.toThrow(/断点/);
    // Legacy live saves already paid for a pending timeout. New previews haven't.
    const withTimeout=(time:number, preview?:boolean)=>JSON.stringify({...original,activeLiveMatch:{
      ...original.activeLiveMatch,pendingTimeoutTeam:'A',timeoutsLeftA:time,timeoutPreviewWasPaused:preview,
    }});
    await expect(parseSaveTransfer(withTimeout(0,false))).rejects.toThrow();
    expect((await parseSaveTransfer(withTimeout(0))).activeLiveMatch?.timeoutsLeftA).toBe(0);
    expect((await parseSaveTransfer(withTimeout(3,true))).activeLiveMatch?.timeoutsLeftA).toBe(3);
    const wire=await exportSaveJson(original);
    get().returnToLobby();
    const backup=(await applyCareerImport(await previewCareerImport(wire),true))!;
    expect(backup).toMatch(/^hist-2024:before-import:/);
    for (const slot of [backup,original.slotId]) {
      expect(await get().loadCareerFromSlot(slot)).toBe(true);
      expect(get().seasonYear).toBe(2024);
      expect(get().activeLiveMatch).toMatchObject({roundNumber:2,prngState:original.activeLiveMatch!.prngState,
        scope:liveMatchScope(get())});
      expect(get().teams[get().userTeamId!]!.roster.find(p=>p.handle==='ZmjjKK')!.rating).toBe(94);
      get().returnToLobby();
    }
  });
});
