import { selectedMapPlayers } from '../engine/MapLineups';
import type { InternationalExperience, MatchMapDraftConfig, ScheduleMatch, Team } from '../types';
import { playerKey } from '../utils/playerKey';
import { allMatchReports } from './matchReports';
import type { CareerState } from './useCareerStore';

function internationalEvent(match: Pick<ScheduleMatch, 'stage'>): InternationalExperience['event'] | undefined {
  if (match.stage === 'MASTERS_SWISS' || match.stage === 'MASTERS_PLAYOFFS') return 'masters';
  if (match.stage === 'CHAMPIONS_GSL' || match.stage === 'CHAMPIONS_PLAYOFFS') return 'champions';
}

/** Freeze experience at entry, from confirmed series with player-level rounds, not scorelines or team membership. */
export function careerInternationalExperience(
  state: CareerState, match: ScheduleMatch | undefined, teamA: Team, teamB: Team, drafts?:readonly MatchMapDraftConfig[],
): InternationalExperience | undefined {
  if (!state.activeSlotId || !match || match.status !== 'PENDING' ||
      teamA.id !== match.teamAId || teamB.id !== match.teamBId) return;
  const event = internationalEvent(match);
  if (!event) return;
  const roster = selectedMapPlayers(teamA,teamB,drafts);
  const registered = new Map(roster.map(p => [playerKey(p), p.id]));
  const appearances: Record<string, number> = Object.fromEntries(roster.map(p => [p.id, 0]));
  const seen = new Set<string>();
  // The standard report reader recovers the competition tag of old in-season fixtures only when known.
  for (const report of Object.values(allMatchReports(state))) {
    const ref = report.year + ':' + report.id;
    if (report.year > state.seasonYear || (report.year === state.seasonYear && report.id === match.id) ||
        (report.competition !== 'masters' && report.competition !== 'champions') ||
        report.scoreOnly || report.score[0] === report.score[1] || seen.has(ref)) continue;
    const played = report.maps.reduce((n,[,a,b,source]) =>
      n + (report.recoveredLive || source === 'live' || source === 'quick' ? a + b : 0),0);
    if (!played) continue;
    seen.add(ref);
    const credited = new Set<string>();
    for (const [id,,,rounds] of report.players) {
      const currentId = registered.get(playerKey({id}));
      if (currentId === undefined || !Number.isInteger(rounds) || rounds <= 0 || rounds > played ||
          credited.has(currentId)) continue;
      credited.add(currentId);
      appearances[currentId] = (appearances[currentId] ?? 0) + 1;
    }
  }
  return { event, appearances };
}
