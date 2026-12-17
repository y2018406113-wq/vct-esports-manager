import { AGENTS_BY_ID } from '../data/agents';
import type { Player, Team } from '../types';

export const CORE_AGENT_ROLES = ['Duelist', 'Controller', 'Initiator', 'Sentinel'] as const;

// When covering for a missing controller, first prefer a trained option on
// the map's existing recommendation list. This never grants an extra agent.
export function practicedMapController(player: Player, meta: readonly string[]): string | undefined {
  return meta.find(id => AGENTS_BY_ID[id]?.role === 'Controller' && player.agentPool.includes(id));
}

// Same coverage for automatic live lineups and BP recommendations. This
// assigns a round's agents; it does not overwrite a player's roster role.
export function practicedCoreCoverage(team: Team): Player[] | undefined {
  if (team.roster.length !== 5 || CORE_AGENT_ROLES.every(role => team.roster.some(p => p.role === role &&
    p.agentPool.some(id=>AGENTS_BY_ID[id]?.role===role)))) return;
  const picks: Player[] = [];
  const candidates = CORE_AGENT_ROLES.map(role => {
    const rank = (p: Player) => p.role === role ? 0 : p.role === 'Flex' ? 1 : 2;
    return team.roster
      .filter(p => p.agentPool.some(id => AGENTS_BY_ID[id]?.role === role))
      .sort((a, b) => rank(a) - rank(b));
  });
  function assign(slot: number): boolean {
    if (slot === candidates.length) return true;
    for (const player of candidates[slot]!) {
      if (picks.includes(player)) continue;
      picks.push(player);
      if (assign(slot + 1)) return true;
      picks.pop();
    }
    return false;
  }
  return assign(0) ? picks : undefined;
}
