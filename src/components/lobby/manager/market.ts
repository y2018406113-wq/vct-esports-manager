import type { CareerStore } from '../../../store';
import { getTeamIgl } from '../../../engine/IglModifiers';
import { isListed, requestFor } from '../../../store/departureRequests';
import { transferWindow } from '../../../store/transferWindow';
import { bidReplacement, teamSales, clubPlayers, reserves, contractOf, loanWages, marketRegion, planDeal, salaryRequest } from '../../../store/transferEngine';
import type { Player, PlayerRole, Team } from '../../../types';
import type { DealKind, IncomingBid, MarketContract, PromiseRole, Talk } from '../../../types/transfer';
import type { MarketRegion } from '../transferPreview';

export type { DealKind, IncomingBid as Bid, MarketContract as Contract, PromiseRole, Talk as Talks };
export const marketHelpers = { bidReplacement, contractOf, loanWages, marketRegion, salaryRequest };

export function engineFor(s: CareerStore) {
  return s.activeSlotId && s.userTeamId ? s : undefined;
}

export function pendingOffers(s: CareerStore): IncomingBid[] {
  const book = engineFor(s)?.transferMarket;
  const home = s.userTeamId && s.teams[s.userTeamId];
  return book && home && transferWindow(s).open ? book.inbox.filter(b => b.expires > book.round && s.teams[b.buyerId]
    && teamSales(s,home).some(p => p.id === b.playerId)) : [];
}

export function marketLock(s: CareerStore) {
  if (!s.activeSlotId || !s.userTeamId) return '正在浏览经典赛季，选队开档后即可谈判。';
  if (s.activeLiveMatch) return '对局或复盘尚未结束，阵容暂时锁定。';
  if (s.preparation) return '备战期间暂停交易。可在本场备战页面轮换首发。';
  return '';
}

// Never consent by default to a release. Bind consent to the particular
// conversation AND starter so that it cannot follow a changed offer.
export function releaseFor(talk?:Talk|null) {
  if (!talk || talk.stage !== 'personal' || talk.kind === 'swap' || talk.kind === 'loan') return;
  return { talkId:talk.id, outgoingId:talk.outgoingId };
}

export const money = (amount: number) => '$' + amount.toLocaleString('zh-CN');
export const attributes = [
  ['aim', '枪法'], ['gameSense', '意识'], ['clutch', '残局'], ['utility', '道具'], ['composure', '抗压'],
] as const;
export type DepartureFilter = 'all' | 'listed' | 'wants';
export interface Listing { player:Player; seller:Team|null; value:number; bench?:boolean; listed?:boolean; wants?:boolean }
// A saved target can leave the market while the coach is on another tab.
// Match both rosters, not the current search results or just the display name.
export function pendingListing(s: CareerStore): Listing | undefined {
  const talk = engineFor(s)?.transferMarket.talk;
  if (!talk || !s.userTeamId || (talk.kind!=='free' && !transferWindow(s).open) || !planDeal(s,talk)) return;
  const seller = talk.sellerId === null ? null : s.teams[talk.sellerId];
  if (seller === undefined || seller?.id === s.userTeamId) return;
  const player = (seller ? clubPlayers(seller) : s.freeAgents).find(p => p.id === talk.targetId);
  if (player) return { player, seller, bench: !!seller && reserves(seller).includes(player), value: contractOf(s.transferMarket, player).value };
}

export function listPlayers(s: CareerStore, region: MarketRegion, role: PlayerRole|'ALL', query: string, club='ALL', filter: DepartureFilter='all', includeBench=false): Listing[] {
  const book = engineFor(s)?.transferMarket;
  const text = query.trim().toLowerCase();
  const rows: Listing[] = [];
  function add(player: Player, seller: Team|null) {
    if (player.emergencyCallUp || (role !== 'ALL' && player.role !== role)) return;
    if (text && ![player.handle, player.name, seller?.name, seller?.shortName, seller ? '' : '自由身']
        .some(name => name?.toLowerCase().includes(text))) return;
    const wants = !!(book && seller && requestFor(book,player));
    const listed = !!(book && seller && isListed(s,seller,player));
    if ((filter==='listed' && !listed) || (filter==='wants' && !wants)) return;
    const value = book ? contractOf(book, player).value : player.marketValue ?? player.rating * 1800;
    rows.push({ player, seller, value, listed, wants, bench: !!seller && reserves(seller).includes(player) });
  }
  for (const team of Object.values(s.teams)) {
    if (team.id === (s.activeSlotId && s.userTeamId) || (region !== 'ALL' && team.region !== region)) continue;
    if (club !== 'ALL' && team.id !== club) continue;
    // The league overview is the five starters per opponent. Registered
    // substitutes are still discoverable in a club or an explicit search.
    for (const player of (club !== 'ALL' || text || filter !== 'all' || includeBench ? clubPlayers(team) : team.roster)) add(player, team);
  }
  if (book && (club === 'FREE' || club === 'ALL')) for (const player of s.freeAgents) {
    const residencyRegion = marketRegion(player);
    if (region === 'ALL' || residencyRegion === region) add({ ...player, residencyRegion }, null);
  }
  return rows.sort((a,b) => b.player.rating - a.player.rating || a.value - b.value || a.player.handle.localeCompare(b.player.handle));
}

export function pickOutgoing(home: Team, target: Player): Player | undefined {
  const igl = getTeamIgl(home)?.id;
  return [...home.roster].sort((a,b) =>
    Number(b.role === target.role) - Number(a.role === target.role)
    || Number(a.id === igl) - Number(b.id === igl) || a.rating - b.rating)[0];
}
