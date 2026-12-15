import { getTeamAverageRating } from '../../data';
import { getTeamIglStats, pinTeamIgl } from '../../engine/IglModifiers';
import { planStarterTrade } from '../../store/dynasty';
import { createClubhouseForRoster } from '../../store/moraleSystem';
import { liveMatchScope, type CareerState } from '../../store/useCareerStore';
import type { Player, RegionId } from '../../types';

type Side = NonNullable<ReturnType<typeof planStarterTrade>>['home'];

function lineupImpact(side: Side, leaving: Player) {
  const { team, after, incoming } = side;
  return {
    ...side,
    average: getTeamAverageRating(team), nextAverage: getTeamAverageRating(after),
    igl: getTeamIglStats(team), nextIgl: getTeamIglStats(after),
    // nextIgl retains the specialist/vacancy filter; after succession the slot cannot be empty.
    successor: getTeamIglStats(pinTeamIgl(after)),
    lostRole: after.roster.some(p => p.role === leaving.role) ? null : leaving.role,
    addedRole: team.roster.some(p => p.role === incoming.role) ? null : incoming.role,
  };
}

// Over-budget or over-quota offers are inspectable, but cannot be confirmed.
export function previewTrade(state: CareerState, outgoingId: string, partnerId: string, targetId: string) {
  const team = state.userTeamId && state.teams[state.userTeamId];
  const partner = state.teams[partnerId];
  if (!team || !partner || state.activeLiveMatch) return null;
  const plan = planStarterTrade(team, outgoingId, partner, targetId, state.youthAcademy.reserves.map(s => s.player));
  if (!plan) return null;
  const home = lineupImpact(plan.home, plan.outgoing);
  const away = lineupImpact(plan.away, plan.target);
  const reset = createClubhouseForRoster(team.id, home.after.roster);
  return {
    scope: liveMatchScope(state), phase: state.phase,
    ...plan, home, away, balance: state.clubFinance.balance,
    remaining: state.clubFinance.balance - plan.fee,
    morale: state.clubhouse.teams[team.id],
    nextMorale: reset.teams[team.id]!,
    nextPlayer: reset.players[home.incoming.id]!,
  };
}

export type TradePreview = NonNullable<ReturnType<typeof previewTrade>>;

// Compare the reviewed offer with the current immutable store, including
// changes to other starters that could alter role coverage or IGL order.
export function isCurrentTrade(state: CareerState, quote: TradePreview) {
  const fresh = previewTrade(state, quote.outgoing.id, quote.away.team.id, quote.target.id);
  return !!fresh && !fresh.limitError && fresh.remaining >= 0 && fresh.fee === quote.fee && fresh.balance === quote.balance
    && fresh.scope === quote.scope && fresh.phase === quote.phase && fresh.morale === quote.morale
    && fresh.home.team === quote.home.team && fresh.away.team === quote.away.team;
}

export type MarketRegion = 'ALL' | RegionId;

export function tradePartners(state: CareerState, region: MarketRegion) {
  return Object.values(state.teams).filter(t =>
    t.id !== state.userTeamId && t.roster.length && (region === 'ALL' || t.region === region));
}

export function tradeCandidates(state: CareerState, outgoingId: string, region: MarketRegion = 'ALL') {
  const offers: TradePreview[] = [];
  for (const club of tradePartners(state, region)) {
    for (const player of club.roster) {
      const offer = previewTrade(state, outgoingId, club.id, player.id);
      if (offer && offer.remaining >= 0) offers.push(offer);
    }
  }
  return offers.sort((a, b) => Number(!!a.limitError) - Number(!!b.limitError) || b.target.rating - a.target.rating || a.fee - b.fee);
}
