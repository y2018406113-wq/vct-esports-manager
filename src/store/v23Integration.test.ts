import { afterEach, describe, expect, it } from 'vitest';
import { getTeamIgl } from '../engine/IglModifiers';
import { academyPlayers, isYouth } from './youthAcademy';
import { playerKey } from './playerRegions';
import { templates, type CustomDraft } from './customPlayer';
import { useCareerStore } from './useCareerStore';

const get = useCareerStore.getState;
const home = () => get().teams.xlg!;
const xpOf = (id: string) => { const p = home().roster.find(x => x.id === id); return p && isYouth(p) ? p.youth.xp : undefined; };
const draft = (handle: string): CustomDraft => ({
  handle, nationality: 'CN', originRegion: 'CN', age: 18, role: 'Flex',
  agentPool: ['jett','omen'], traits:['big_game'], ...templates.star,
});
let seed = 527;
const rng = () => ((seed = (Math.imul(seed,1664525) + 1013904223) >>> 0) / 4294967296);
function play() {
  for (let i=0;i<30;i++) {
    const ready = get().getNextUserMatch();
    if (ready) return get().simulateMatch(ready.id,rng)!;
    const managed = get().simulateCurrentRound(rng).find(m => [m.teamAId,m.teamBId].includes('xlg'));
    if (managed) return managed;
  }
  throw new Error('No playable fixture');
}
async function reload() {
  const slot = get().activeSlotId!;
  await get().saveCurrentCareer();
  get().returnToLobby();
  expect(await get().loadCareerFromSlot(slot)).toBe(true);
}
afterEach(() => get().resetStore());

describe('integrated V2.3 real career actions', () => {
  it('keeps youth growth during the stage and defers AI bids and custom signings to its intermission', async () => {
    get().startNewCareer('xlg','integrated-series');
    expect(get().academyAction({kind:'scout',region:'CN'}).ok).toBe(true);
    const prospect = academyPlayers(get().youthAcademy,'xlg')[0]!;
    const currentCaptain = getTeamIgl(home())!;
    expect(get().academyAction({kind:'promote',id:prospect.id,outgoing:home().roster.find(p=>p.id!==currentCaptain.id)!.id}).ok).toBe(true);
    const registered = get().registerCustomPlayer({draft:draft('IntegratedFlex')},{kind:'market'});
    expect(registered.ok).toBe(true);
    if (!registered.ok) throw Error(registered.reason);
    const round = get().transferMarket.round;
    const match = play();
    expect(match.status).toBe('COMPLETED');
    expect(get().transferMarket.round).toBe(round+1);
    expect(get().transferMarket.inbox).toHaveLength(0);
    expect(xpOf(prospect.id)).toBe(40);
    expect(getTeamIgl(home())?.id).toBe(currentCaptain.id);
    const key = playerKey(registered.player);
    expect(get().freeAgents.some(p=>playerKey(p)===key)).toBe(true);
    get().simulateCurrentStage(rng);
    const xp=xpOf(prospect.id), finished=get().transferMarket.round;
    expect(get().transferMarket.inbox.length).toBeGreaterThan(0);
    expect(get().closeTransferWindow().ok).toBe(true);
    const owner = Object.values(get().teams).find(t => t.roster.some(p => playerKey(p)===key))!;
    expect(owner.id).not.toBe('xlg');
    expect(get().freeAgents.some(p=>playerKey(p)===key)).toBe(false);
    await reload();
    expect(xpOf(prospect.id)).toBe(xp);
    expect(get().teams[owner.id]!.roster.some(p=>playerKey(p)===key)).toBe(true);
    expect(get().transferMarket.round).toBe(finished);
  });

  it('does not displace a short-loan starter from another roster workflow', () => {
    get().startNewCareer('xlg','integrated-loan');
    expect(get().academyAction({kind:'scout',region:'CN'}).ok).toBe(true);
    const prospect = academyPlayers(get().youthAcademy,'xlg')[0]!;
    const homeBefore = home(), away = get().teams.edg!.roster[0]!;
    const whenHome = homeBefore.roster.find(p => p.id === 'xlg-d4v41')!;
    expect(get().negotiateTransfer({type:'start',kind:'loan',targetId:away.id,sellerId:'edg',outgoingId:homeBefore.roster[0]!.id}).message).toContain('3 名外援');
    expect(home()).toBe(homeBefore);
    expect(get().negotiateTransfer({type:'start',kind:'loan',targetId:away.id,sellerId:'edg',outgoingId:whenHome.id}).ok).toBe(true);
    const talk = get().transferMarket.talk!;
    expect(get().negotiateTransfer({type:'club',id:talk.id,cash:talk.asking,bonus:0}).ok).toBe(true);
    expect(get().negotiateTransfer({type:'personal',id:talk.id,salary:40000,years:3,clause:280000,promise:'core'}).ok).toBe(true);
    const outgoingId = home().roster.find(p => playerKey(p) === playerKey(away))!.id;
    expect(get().academyAction({kind:'promote',id:prospect.id,outgoing:outgoingId}).message).toContain('短租');
    expect(get().registerCustomPlayer({draft:draft('DuringLoan')},{kind:'starter',outgoingId})).toMatchObject({ok:false,reason:expect.stringContaining('短租')});
    expect(get().registerCustomPlayer({draft:draft('LoanMarket')},{kind:'market'}).ok).toBe(true);
    const partner = get().teams.edg!;
    play();
    expect(get().teams.edg!.roster.map(playerKey)).toEqual(partner.roster.map(playerKey));
    play(); play();
    expect(get().transferMarket.loan).toBeNull();
    expect(home().roster.map(playerKey)).toContain(playerKey(whenHome));
    expect(get().teams.edg!.roster.map(playerKey)).toContain(playerKey(away));
  });

  it('keeps a manual captain on unrelated changes and assigns a legal successor only on removal', async () => {
    get().startNewCareer('xlg','integrated-igl');
    const pinned = home().roster.find(p=>!p.isIgl)!;
    expect(get().designateIgl(pinned.id)).toBe(true);
    const other = home().roster.find(p=>p.id!==pinned.id && !p.isIgl)!;
    const add = get().registerCustomPlayer({draft:draft('PinIntact')},{kind:'starter',outgoingId:other.id});
    expect(add.ok).toBe(true);
    expect(getTeamIgl(home())?.id).toBe(pinned.id);
    expect(get().iglNotice).toBeUndefined();
    expect(get().academyAction({kind:'scout',region:'CN'}).ok).toBe(true);
    const prospect = academyPlayers(get().youthAcademy,'xlg')[0]!;
    expect(get().academyAction({kind:'promote',id:prospect.id,outgoing:pinned.id}).ok).toBe(true);
    expect(get().iglNotice).toContain(pinned.handle);
    const successor = getTeamIgl(home())!.id;
    expect(successor).not.toBe(pinned.id);
    await reload();
    expect(getTeamIgl(home())?.id).toBe(successor);
  });
});
