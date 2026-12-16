import type { Player, PlayerRole, Team } from '../types';

const essential = ['Controller', 'Initiator', 'Sentinel', 'Duelist'] as const;
export const missingCoreRole = (roster: readonly Player[]) => essential.find(role=>!roster.some(p=>p.role===role));

export function roleFit(roster: readonly Player[], role: PlayerRole): number {
  const same = roster.reduce((n,p)=>n + Number(p.role===role),0);
  // Fix a missing smoke/recon/sentinel seat before stacking a third duelist.
  return role === 'Flex' ? 0 : same === 0 ? 90 - 8 * essential.indexOf(role) : -same * (role === 'Duelist' ? 14 : 9);
}

export function missingRoleCount(roster: readonly Player[]) {
  return essential.reduce((n,role)=>n + Number(!roster.some(p=>p.role===role)),0);
}

// The registered bench is not the lineup. Search the at-most 21 fives in a
// normal seven-player squad; never bench the strongest player for incumbency.
export function optimizeAiLineup(team: Team): Team {
  const bench = team.reserves;
  if (!bench?.length) return team;
  const current = team.roster;
  const players = [...current, ...bench];
  const size = Math.min(5, players.length);
  const rating = (p: Player) => Number.isFinite(p.rating) ? p.rating : 0;
  const top = Math.max(...players.map(rating));
  let best: Player[] = [];
  let bestScore = -Infinity;
  let bestIncumbents = -1;
  const picked: Player[] = [];

  function choose(start: number, total: number, incumbents: number, hasCore: boolean) {
    if (picked.length === size) {
      if (!hasCore) return;
      const score = total - 8 * missingRoleCount(picked);
      if (score > bestScore || (score === bestScore && incumbents > bestIncumbents)) {
        best = [...picked];
        bestScore = score;
        bestIncumbents = incumbents;
      }
      return;
    }
    for (let i = start; i <= players.length - (size - picked.length); i += 1) {
      const p = players[i]!;
      picked.push(p);
      choose(i + 1, total + rating(p), incumbents + Number(i < current.length), hasCore || rating(p) === top);
      picked.pop();
    }
  }
  choose(0, 0, 0, false);
  if (bestIncumbents === size && current.length === size) return team;

  const selected = new Set(best);
  const promoted = best.filter(p => !current.includes(p));
  const roster = current.flatMap(p => {
    if (selected.has(p)) return [p];
    const replacement = promoted.findIndex(q => q.role === p.role);
    return replacement < 0 ? [] : promoted.splice(replacement, 1);
  });
  for (const p of promoted) roster.push(p);
  return { ...team, roster, reserves: players.filter(p => !selected.has(p)) };
}