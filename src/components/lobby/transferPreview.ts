import { getTeamAverageRating } from '../../data';
import { getTeamIglStats } from '../../engine/IglModifiers';
import { moveDynastyPlayer, transferFee } from '../../store/dynasty';
import { createClubhouseForRoster } from '../../store/moraleSystem';
import { liveMatchScope, type CareerState } from '../../store/useCareerStore';
import type { Player, Team } from '../../types';

function replaceStarter(team: Team, leaving: Player, joining: Player) {
  const incoming = moveDynastyPlayer(joining, team.id);
  const roster = team.roster.map(p => p.id === leaving.id ? incoming : p);
  const after = { ...team, roster };
  return {
    team, after, incoming,
    average: getTeamAverageRating(team), nextAverage: getTeamAverageRating(after),
    igl: getTeamIglStats(team), nextIgl: getTeamIglStats(after),
    lostRole: roster.some(p => p.role === leaving.role) ? null : leaving.role,
    addedRole: team.roster.some(p => p.role === joining.role) ? null : joining.role,
  };
}

// Match tradeDynastyStarter's roster order and ID remapping. Over-budget offers
// remain inspectable in the manual picker, but cannot be confirmed.
export function previewTrade(state: CareerState, outgoingId: string, partnerId: string, targetId: string) {
  const team = state.userTeamId && state.teams[state.userTeamId];
  const partner = state.teams[partnerId];
  if (!team || !partner || team.id === partner.id || team.region !== partner.region || state.activeLiveMatch) return null;
  const outgoing = team.roster.find(p => p.id === outgoingId);
  const target = partner.roster.find(p => p.id === targetId);
  if (!outgoing || !target) return null;

  const home = replaceStarter(team, outgoing, target);
  const away = replaceStarter(partner, target, outgoing);
  const fee = transferFee(target, outgoing);
  const reset = createClubhouseForRoster(team.id, home.after.roster);
  return {
    scope: liveMatchScope(state), phase: state.phase,
    outgoing, target, home, away, fee, balance: state.clubFinance.balance,
    remaining: state.clubFinance.balance - fee,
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
  return !!fresh && fresh.remaining >= 0 && fresh.fee === quote.fee && fresh.balance === quote.balance
    && fresh.scope === quote.scope && fresh.phase === quote.phase && fresh.morale === quote.morale
    && fresh.home.team === quote.home.team && fresh.away.team === quote.away.team;
}

export function tradeCandidates(state: CareerState, outgoingId: string) {
  const offers: TradePreview[] = [];
  for (const club of Object.values(state.teams)) {
    for (const player of club.roster) {
      const offer = previewTrade(state, outgoingId, club.id, player.id);
      if (offer && offer.remaining >= 0) offers.push(offer);
    }
  }
  return offers.sort((a, b) => b.target.rating - a.target.rating || a.fee - b.fee);
}
