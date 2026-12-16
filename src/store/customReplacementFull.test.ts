import { afterEach, describe, expect, it } from 'vitest';
import { reviewStarterRelease, templates, type CustomDraft } from './customPlayer';
import { playerKey, registeredPlayers } from './playerRegions';
import { contractOf } from './transferEngine';
import { useCareerStore } from './useCareerStore';

const get = useCareerStore.getState;
const team = () => get().teams.edg!;
const draft: CustomDraft = {...templates.rookie,handle:'FullBenchQA',age:18,originRegion:'CN',nationality:'CN',
  role:'Duelist',agentPool:['jett'],traits:['entry_aggro']};
afterEach(()=>get().resetStore());

function fullClub(slot: string) {
  get().startNewCareer('edg',slot);
  for(let i=0;i<2;i++){
    useCareerStore.setState({youthAcademy:{...get().youthAcademy,scouted:false}});
    expect(get().academyAction({kind:'scout',region:'CN'}).ok).toBe(true);
    const prospect=get().youthAcademy.players.at(-1)!;
    expect(get().academyAction({kind:'bench',id:prospect.id}).ok).toBe(true);
  }
  expect(registeredPlayers(team())).toHaveLength(7);
}

describe('full roster workshop replacement',()=>{
  it('requires a second confirmation before changing the five, then releases exactly that starter and preserves saved identity',async()=>{
    const slot='full-club-replacement';
    fullClub(slot);
    const initial=get(), leaving=team().roster[0]!, bench=team().reserves!;
    const previous=contractOf(initial.transferMarket,leaving), input={draft};
    const destination={kind:'starter',outgoingId:leaving.id} as const;
    const review=reviewStarterRelease(initial,input,leaving.id)!;
    expect(review).toMatchObject({full:true,outgoing:leaving.handle,incoming:draft.handle});
    expect(initial.registerCustomPlayer(input,destination)).toMatchObject({ok:false,reason:expect.stringContaining('先确认')});
    expect(get()).toBe(initial);

    useCareerStore.setState({teams:{...initial.teams,edg:{...team(),reserves:[...bench].reverse()}}});
    const changed=get();
    expect(changed.registerCustomPlayer(input,{...destination,confirmRelease:review.key})).toMatchObject({
      ok:false,reason:expect.stringContaining('重新核对'),
    });
    expect(get()).toBe(changed);
    const exact=reviewStarterRelease(changed,input,leaving.id)!;
    const swap=changed.registerCustomPlayer(input,{...destination,confirmRelease:exact.key});
    expect(swap).toMatchObject({ok:true,player:{handle:draft.handle}});
    expect(team().roster[0]!.handle).toBe(draft.handle);
    expect(registeredPlayers(team())).toHaveLength(7);
    const released=get().freeAgents.filter(p=>playerKey(p)===playerKey(leaving));
    expect(released).toMatchObject([{id:leaving.id,teamId:'free-agent',handle:leaving.handle,customRelease:'edg'}]);
    expect(contractOf(get().transferMarket,released[0]!)).toMatchObject({years:0,clause:0,value:previous.value,salary:previous.salary});
    expect(contractOf(get().transferMarket,team().roster[0]!).years).toBeGreaterThan(0);
    expect(get().clubFinance).toEqual(initial.clubFinance);
    await get().saveCurrentCareer();
    get().returnToLobby();
    expect(await get().loadCareerFromSlot(slot)).toBe(true);
    expect(team().roster[0]!.handle).toBe(draft.handle);
    expect(get().freeAgents.filter(p=>p.id===leaving.id)).toHaveLength(1);
  });

  it('does not bypass name uniqueness or third-import eligibility even with a matching confirmation',()=>{
    fullClub('full-club-cap-tests');
    const t=team(),leaving=t.roster[0]!;
    const extras=t.reserves!.map((p,i)=>({...p,nationality:i?'JP':'KR',residencyRegion:'Pacific' as const}));
    useCareerStore.setState({teams:{...get().teams,edg:{...t,reserves:extras}}});
    const state=get();
    for(const [candidate,text] of [[{...draft,handle:t.roster[1]!.handle},'已在联盟'],[{...draft,nationality:'US'},'外援']] as const) {
      const input={draft:candidate};
      const review=reviewStarterRelease(state,input,leaving.id)!;
      expect(state.registerCustomPlayer(input,{kind:'starter',outgoingId:leaving.id,confirmRelease:review.key}))
        .toMatchObject({ok:false,reason:expect.stringContaining(text)});
      expect(get()).toBe(state);
    }
  });
});
