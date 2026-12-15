import { playerResidency, withPlayerResidency } from '../data/residency';
import type { RegionId, Team } from '../types';

const passports: Record<RegionId, string> = { CN: 'HK', Pacific: 'JP', Americas: 'CA', EMEA: 'NL' };

// Test-only counterfactual squad: isolate negotiations and ledgers from the default roster's finite slots.
export function domesticTestRoster(team: Team): Team {
  return {
    ...team,
    roster: team.roster.map(p => playerResidency(p) === team.region
      ? p
      : withPlayerResidency({ ...p, nationality: passports[team.region] })),
  };
}
