import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { useCareerStore, type CareerStore } from '../../../store';
import { draftIssues, eligibility, templates } from '../../../store/customPlayer';
import { playerKey } from '../../../store/playerRegions';
import { contractOf, salaryRequest } from '../../../store/transferEngine';
import { MarketEntry, OfferCount, OpenMarket } from './MarketEntry';
import { Sales } from './LeagueMarket';
import { engineFor, listPlayers, marketLock, pendingListing, pendingOffers, pickOutgoing, releaseFor, type Talks } from './market';
import TransferHub from './TransferHub';

function fixture() {
  const get = useCareerStore.getState;
  get().startNewCareer('xlg', 'manager-ui-test');
  const s = get();
  const home = s.teams.xlg!;
  const target = s.teams.edg!.roster.find(p => p.handle === 'stew')!;
  const outgoing = pickOutgoing(home, target)!;
  return { s, home, target, outgoing, get };
}

describe('transfer centre', () => {
  it('requires explicit selection before a direct sale instead of proposing the next starter', () => {
    const { home } = fixture();
    const html = renderToStaticMarkup(<Sales home={home} disabled={false}/>);
    expect(html).toMatch(/<option value="" selected="">请选择一名选手/);
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>提交推销报价/);
    expect(html).not.toContain('确认转出');
  });
  it('offers one global control and four pages without writing an old save', () => {
    const { s, get } = fixture();
    const html = renderToStaticMarkup(<OpenMarket.Provider value={vi.fn()}>
      <MarketEntry/><TransferHub onExit={vi.fn()}/>
    </OpenMarket.Provider>);
    expect(html).toContain('nav-market');
    expect(html).not.toContain('career-market');
    expect(html).toContain('管理中心');
    expect(html.match(/role="tab"/g)).toHaveLength(4);
    for (const label of ['转会市场','收到报价','青训营','自创选手']) expect(html).toContain(label);
    expect(html).not.toContain('class="market-count"');
    expect(get()).toBe(s);
  });

  it('filters all leagues by club and position, matches handles, and never offers a home starter', () => {
    const {s,home,outgoing} = fixture();
    const rows = listPlayers(s, 'ALL','ALL','');
    expect(rows.filter(r => r.seller)).toHaveLength(235);
    expect(rows.every(r => r.seller?.id !== home.id)).toBe(true);
    expect(listPlayers(s,'CN','Duelist',' StEw ').map(p => p.player.id)).toEqual(['edg-stew']);
    expect(listPlayers(s,'EMEA','ALL','stew')).toEqual([]);
    expect(outgoing.role).toBe('Duelist');
  });

  it('keeps pending badges scoped to open bids on the current roster, not an old slot', () => {
    const {s, outgoing} = fixture();
    const bid = {id:'bid', playerId:outgoing.id,buyerId:'edg',cash:100000,expires:8};
    const current = {...s, transferMarket:{...s.transferMarket,round:6,inbox:[
      bid, {...bid, id:'stale',expires:6}, {...bid,id:'departed',playerId:'absent'},
    ]}, negotiateTransfer:vi.fn()} as unknown as CareerStore;
    expect(pendingOffers(current)).toEqual([bid]);
    expect(renderToStaticMarkup(<OfferCount count={pendingOffers(current).length}/>)).toContain('1 份待处理报价');
    expect(renderToStaticMarkup(<OfferCount count={0}/>)).toBe('');
    expect(pendingOffers({...current,activeSlotId:null})).toHaveLength(0);
    expect(engineFor(current)?.negotiateTransfer).not.toHaveBeenCalled();
    expect(engineFor({...current,activeSlotId:null})).toBeUndefined();
  });

  it('locks the manager in read-only, active prep or live modes and rejects a stale command', () => {
    const {s,get} = fixture();
    for (const lock of [{activeSlotId:null},{preparation:{}},{activeLiveMatch:{}}]) {
      expect(marketLock({...s,...lock} as CareerStore)).toBeTruthy();
    }
    expect(s.negotiateTransfer({type:'club',id:'outdated',cash:0,bonus:0}).ok).toBe(false);
    expect(get()).toBe(s);
  });

  it('requires named release consent only for a non-exchange contract at the personal stage', () => {
    const talk:Talks = {id:'deal-1', stage:'personal', kind:'cash', patience:3, sellerId:'edg',
      targetId:'edg-stew', outgoingId:'xlg-zmjjkk', personality:'务实', asking:1000, cash:1000, bonus:0, message:''};
    for (const kind of ['cash','free','clause'] as const)
      expect(releaseFor({...talk,kind})).toEqual({talkId:talk.id,outgoingId:talk.outgoingId});
    expect(releaseFor({...talk,id:'deal-2'})).not.toEqual(releaseFor(talk));
    expect(releaseFor({...talk,outgoingId:'xlg-wsleo'})).not.toEqual(releaseFor(talk));
    expect(releaseFor({...talk,stage:'club'})).toBeUndefined();
    expect(releaseFor({...talk,kind:'loan'})).toBeUndefined();
    expect(releaseFor({...talk,kind:'swap'})).toBeUndefined();
    expect(releaseFor(null)).toBeUndefined();
  });

  it('reopens a saved personal negotiation outside the current search, or releases a missing seat', async () => {
    const {get, target, outgoing} = fixture();
    const initial = get().clubFinance.balance;
    expect(get().negotiateTransfer({type:'start',kind:'swap',sellerId:'edg',targetId:target.id,outgoingId:outgoing.id}).ok).toBe(true);
    const talk = get().transferMarket.talk!;
    expect(get().negotiateTransfer({type:'club',id:talk.id,cash:talk.asking,bonus:0}).ok).toBe(true);
    const slot = get().activeSlotId!;
    await get().saveCurrentCareer();
    get().returnToLobby();
    await get().loadCareerFromSlot(slot);
    expect(get().transferMarket.talk?.stage).toBe('personal');
    expect(pendingListing(get())?.player.id).toBe(target.id);
    const home = get().teams.xlg!;
    expect(pendingListing({...get(),teams:{...get().teams,xlg:{...home,roster:home.roster.filter(p => p.id !== outgoing.id)}}})).toBeUndefined();
    expect(get().negotiateTransfer({type:'cancel',id:talk.id}).ok).toBe(true);
    expect(get().transferMarket.talk).toBeNull();
    expect(get().clubFinance.balance).toBe(initial);
  });

  it('can retire a parked free-agent talk even after the target has joined by another route', () => {
    const {get,target,outgoing} = fixture();
    const created = get().registerCustomPlayer({draft:{...templates.rookie,handle:'TestFree',age:18,
      nationality:'CN',originRegion:'CN',role:'Duelist',agentPool:['jett'],traits:['entry_aggro']}},{kind:'market'});
    if (!created.ok) throw Error(created.reason);
    const free = created.player.id;
    expect(get().negotiateTransfer({type:'start',kind:'free',sellerId:null,targetId:free,outgoingId:outgoing.id}).ok).toBe(true);
    const talk = get().transferMarket.talk!;
    expect(talk.stage).toBe('personal');
    expect(pendingListing(get())?.player.id).toBe(free);
    const other = get().teams.xlg!.roster.find(p => p.id !== outgoing.id)!;
    expect(get().registerCustomPlayer({freeAgentId:free},{kind:'starter',outgoingId:other.id}).ok).toBe(true);
    expect(pendingListing(get())).toBeUndefined();
    expect(get().negotiateTransfer({type:'cancel',id:talk.id}).ok).toBe(true);
    expect(get().negotiateTransfer({type:'start',kind:'swap',sellerId:'edg',targetId:target.id,outgoingId:outgoing.id}).ok).toBe(true);
  });

  it('validates each custom field and keeps the starter-only gate off the free market', () => {
    const {s, home, get} = fixture();
    const bio = {handle:'NewRookie',age:18,nationality:'CN'};
    expect(draftIssues(s,bio)).toEqual({});
    expect(eligibility(home,'','CN')).toBe('请选择要替换的首发。');
    expect(draftIssues(s,{handle:'  ',nationality:' ',age:0})).toEqual({
      handle:'请先填写选手 ID。',nationality:'请填写国家/地区。',age:'请填写年龄。',
    });
    expect(draftIssues(s,{...bio,handle:'ＳＴＥＷ'}).handle).toContain('已在联盟');
    expect(draftIssues(s,{...bio,handle:'_-.'}).handle).toContain('文字或数字');
    expect(draftIssues(s,{...bio,nationality:'9',age:16.5})).toMatchObject({
      nationality:expect.stringContaining('国家/地区'),age:expect.stringContaining('整数'),
    });
    expect(get()).toBe(s);
  });

  it('real store settles cash and personal terms once and persists both rosters', async () => {
    const {get} = fixture();
    const target = get().teams.edg!.roster[0]!, outgoing = get().teams.xlg!.roster.find(p => p.id === 'xlg-d4v41')!;
    const original = get();
    expect(get().negotiateTransfer({type:'start',kind:'swap',sellerId:'edg',targetId:target.id,outgoingId:original.teams.xlg!.roster[0]!.id}).message).toContain('3 名外援');
    expect(get()).toBe(original);
    const before = get().clubFinance.balance;
    expect(get().negotiateTransfer({type:'start',kind:'swap',sellerId:'edg',targetId:target.id,outgoingId:outgoing.id}).ok).toBe(true);
    const talk = get().transferMarket.talk!;
    expect(get().negotiateTransfer({type:'club',id:talk.id,cash:talk.asking,bonus:0}).ok).toBe(true);
    expect(get().clubFinance.balance).toBe(before);
    const terms = {salary:40000,years:3,promise:'core',clause:Math.max(280000,contractOf(get().transferMarket,target).value)} as const;
    const salary = Math.max(terms.salary,salaryRequest(get(),target,terms).minimum);
    const sign = {type:'personal',id:talk.id,...terms,salary} as const;
    expect(get().negotiateTransfer(sign).ok).toBe(true);
    expect(get().negotiateTransfer(sign).ok).toBe(false);
    const slot = get().activeSlotId!;
    await get().saveCurrentCareer();
    get().returnToLobby();
    expect(await get().loadCareerFromSlot(slot)).toBe(true);
    expect(get().teams.xlg!.roster.map(playerKey)).toContain(playerKey(target));
    expect(get().teams.edg!.roster.map(playerKey)).toContain(playerKey(outgoing));
    expect(get().clubFinance.balance).toBe(before-talk.asking-salary*terms.years);
  });
});
