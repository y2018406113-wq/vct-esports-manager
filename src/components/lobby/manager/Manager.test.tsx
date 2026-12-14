import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { useCareerStore, type CareerStore } from '../../../store';
import { playerKey } from '../../../store/playerRegions';
import { previewTrade } from '../transferPreview';
import { MarketEntry, OfferCount, OpenMarket } from './MarketEntry';
import { closeSwap, engineFor, listPlayers, marketLock, pendingOffers, pickOutgoing, releaseFor, type Talks } from './market';
import TransferHub from './TransferHub';

function fixture() {
  const get = useCareerStore.getState;
  get().startNewCareer('xlg', 'manager-ui-test');
  const s = get();
  const home = s.teams.xlg!;
  const target = s.teams.edg!.roster.find(p => p.handle === 'stew')!;
  const outgoing = pickOutgoing(home, target)!;
  const quote = previewTrade(s, outgoing.id, 'edg', target.id)!;
  return { s, home, target, outgoing, quote, get };
}

describe('transfer centre', () => {
  it('offers independent global/coach controls and four pages without writing an old save', () => {
    const { s, get } = fixture();
    const html = renderToStaticMarkup(<OpenMarket.Provider value={vi.fn()}>
      <MarketEntry nav/><MarketEntry/><TransferHub onExit={vi.fn()}/>
    </OpenMarket.Provider>);
    expect(html).toContain('nav-market');
    expect(html).toContain('career-market');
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
    const current = {...s, transferMarket:{round:6,contracts:{},inbox:[
      bid, {...bid, id:'stale',expires:6}, {...bid,id:'departed',playerId:'absent'},
    ]}, negotiateTransfer:vi.fn()} as unknown as CareerStore;
    expect(pendingOffers(current)).toEqual([bid]);
    expect(renderToStaticMarkup(<OfferCount count={pendingOffers(current).length}/>)).toContain('1 份待处理报价');
    expect(renderToStaticMarkup(<OfferCount count={0}/>)).toBe('');
    expect(pendingOffers({...current,activeSlotId:null})).toHaveLength(0);
    expect(engineFor(current)?.negotiateTransfer).not.toHaveBeenCalled();
    expect(engineFor({...current,activeSlotId:null})).toBeUndefined();
  });

  it('refuses stale/underpaid swaps, active drafts and matches even before a live checkpoint', () => {
    const {s,quote,get} = fixture();
    expect(closeSwap(s,quote,quote.fee-1)).toBe(false);
    expect(closeSwap({...s,clubFinance:{...s.clubFinance,balance:0}},quote,quote.fee)).toBe(false);
    for (const lock of [{activeSlotId:null},{preparation:{}},{activeLiveMatch:{}}]) {
      const locked = {...s,...lock} as CareerStore;
      expect(marketLock(locked)).toBeTruthy();
      expect(closeSwap(locked,quote,quote.fee)).toBe(false);
    }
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

  it('014 settles exactly the displayed fee once and persists both rosters', async () => {
    const {quote,get,target,outgoing} = fixture();
    const legacy = () => ({...get(),transferMarket:undefined,negotiateTransfer:undefined}) as unknown as CareerStore;
    const before = get().clubFinance.balance;
    expect(closeSwap(legacy(),quote,quote.fee)).toBe(true);
    expect(closeSwap(legacy(),quote,quote.fee)).toBe(false);
    const slot = get().activeSlotId!;
    await get().saveCurrentCareer();
    get().returnToLobby();
    expect(await get().loadCareerFromSlot(slot)).toBe(true);
    expect(get().teams.xlg!.roster.map(playerKey)).toContain(playerKey(target));
    expect(get().teams.edg!.roster.map(playerKey)).toContain(playerKey(outgoing));
    expect(get().clubFinance.balance).toBe(before-quote.fee);
  });
});
