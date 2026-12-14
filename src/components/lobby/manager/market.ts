import type { CareerStore } from '../../../store';
import { playerKey } from '../../../store/playerRegions';
import type { Player, PlayerRole, RegionId, Team } from '../../../types';
import { isCurrentTrade, type MarketRegion, type TradePreview } from '../transferPreview';

// 014 only settles a starter swap. When the contract feature is installed,
// consume its store actions, never mutate an inbox, contract or save here.
export type DealKind = 'swap' | 'cash' | 'clause' | 'loan' | 'free';
export type PromiseRole = 'core' | 'starter' | 'rotation';
export type Contract = { value: number; clause: number; salary: number; years: number; promise: PromiseRole };
export type Bid = { id: string; buyerId: string; playerId: string; cash: number; swapId?: string; expires: number; acs?:number; estimated?:boolean };
export type Talks = {
  id:string; stage:'club'|'personal'; targetId:string; sellerId:string|null; outgoingId:string;
  patience:number; asking:number; personality:string; cash:number; bonus:number; kind:DealKind; message:string;
};
type Command =
  | {type:'start'; targetId:string; sellerId:string|null; outgoingId:string; kind:DealKind}
  | {type:'club'; id:string; cash:number; bonus:number}
  | {type:'personal'; id:string; salary:number; years:number; promise:PromiseRole; clause:number; confirmReleaseId?:string}
  | {type:'cancel'; id:string}
  | {type:'reply'; id:string; action:'reject'|'accept'|'counter'; cash?:number; swapId?:string; confirmReplacementId?:string};
type Engine = {
  transferMarket: { round:number; contracts:Record<string, Contract>; inbox:Bid[]; talk:Talks|null };
  negotiateTransfer: (command:Command) => { ok:boolean; message:string };
};

type MarketHelpers = {
  marketRegion: (player:Player)=>RegionId|undefined;
  bidReplacement: (s:CareerStore,bid:Bid)=>{incoming:Player; salary:number}|undefined;
  contractOf: (book:Engine['transferMarket'],player:Player)=>Contract;
  loanWages: (salary:number)=>number;
  salaryRequest: (s:CareerStore,target:Player,terms:Contract)=>{minimum:number};
};
export const marketHelpers = import.meta.glob<MarketHelpers>('../../../store/transferEngine.ts',
  { eager:true })['../../../store/transferEngine.ts'];

export function engineFor(s: CareerStore): Engine | undefined {
  const e = s as CareerStore & Partial<Engine>;
  if (s.activeSlotId && s.userTeamId && e.transferMarket && typeof e.negotiateTransfer === 'function') return e as Engine;
}

export function pendingOffers(s: CareerStore): Bid[] {
  const book = engineFor(s)?.transferMarket;
  const home = s.userTeamId && s.teams[s.userTeamId];
  return book && home ? book.inbox.filter(b => b.expires > book.round && s.teams[b.buyerId]
    && home.roster.some(p => p.id === b.playerId || playerKey(p) === b.playerId)) : [];
}

export function marketLock(s: CareerStore) {
  if (!s.activeSlotId || !s.userTeamId) return '正在浏览经典赛季，选队开档后即可谈判。';
  if (s.activeLiveMatch) return '对局或复盘尚未结束，阵容暂时锁定。';
  if (s.preparation) return '请先完成本场备战，期间不能更改首发。';
  return '';
}

// Never consent by default to a release. Bind consent to the particular
// conversation AND starter so that it cannot follow a changed offer.
export function releaseFor(talk?:Talks|null) {
  if (!talk || talk.stage !== 'personal' || talk.kind === 'swap' || talk.kind === 'loan') return;
  return { talkId:talk.id, outgoingId:talk.outgoingId };
}

export const money = (amount: number) => '$' + amount.toLocaleString('zh-CN');
export const attributes = [
  ['aim', '枪法'], ['gameSense', '意识'], ['clutch', '残局'], ['utility', '道具'], ['composure', '抗压'],
] as const;
export interface Listing { player:Player; seller:Team|null; value:number }
export function listPlayers(s: CareerStore, region: MarketRegion, role: PlayerRole|'ALL', query: string): Listing[] {
  const book = engineFor(s)?.transferMarket;
  const text = query.trim().toLowerCase();
  const rows: Listing[] = [];
  function add(player: Player, seller: Team|null) {
    if (role !== 'ALL' && player.role !== role) return;
    if (text && ![player.handle, player.name, seller?.name, seller?.shortName, seller ? '' : '自由身']
        .some(name => name?.toLowerCase().includes(text))) return;
    const value = (book && marketHelpers?.contractOf(book,player).value)
      ?? book?.contracts[playerKey(player)]?.value ?? player.marketValue ?? player.rating * 1800;
    rows.push({ player, seller, value });
  }
  for (const team of Object.values(s.teams)) {
    if (team.id === (s.activeSlotId && s.userTeamId) || (region !== 'ALL' && team.region !== region)) continue;
    for (const player of team.roster) add(player, team);
  }
  if (book) for (const player of s.freeAgents) {
    const originRegion = marketHelpers?.marketRegion(player) ?? player.originRegion;
    if (region === 'ALL' || originRegion === region) add({...player,originRegion}, null);
  }
  return rows.sort((a,b) => b.player.rating - a.player.rating || a.value - b.value || a.player.handle.localeCompare(b.player.handle));
}

export function pickOutgoing(home: Team, target: Player): Player | undefined {
  return [...home.roster].sort((a,b) =>
    Number(b.role === target.role) - Number(a.role === target.role)
    || Number(!!a.isIgl) - Number(!!b.isIgl) || a.rating - b.rating)[0];
}

// The reviewed amount must exactly match the 014 settlement; never take a
// discount unofficially, nor charge an amount different from the confirmation.
export function closeSwap(s: CareerStore, quote: TradePreview, cash: number) {
  return !engineFor(s) && !marketLock(s) && cash === quote.fee && isCurrentTrade(s, quote)
    && s.tradeDynastyStarter(quote.outgoing.id, quote.away.team.id, quote.target.id);
}
