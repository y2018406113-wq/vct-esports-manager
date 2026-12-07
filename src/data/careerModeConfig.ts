import { FREE_AGENTS_2026, PLAYERS_2026 } from './teams2026';

// Setup-only configuration. The existing league roster is a nonbinding
// candidate list until the approved Challengers pool and rules are supplied.
const foundingCandidates = new Map(
  [...FREE_AGENTS_2026, ...PLAYERS_2026].map((player) => [player.id, player]),
);

export const CAREER_FOUNDING_CONFIG = {
  rosterSize: 5,
  maxTeamNameLength: 32,
  maxShortNameLength: 8,
  defaultPrimaryColor: '#00e5cc',
  previewCandidates: Array.from(foundingCandidates.values()),
} as const;
