import { ClipboardList } from 'lucide-react';
import type { MapId, Team } from '../../types';
import { getScrimPlan, useCareerStore } from '../../store/useCareerStore';
import { fixturePractice, practiceSides, seasonPractice } from '../lobby/scrimBriefing';

/** Compact per-map training note for the upcoming fixture only.
 *  Shown only when the BP match is the career's pending fixture, for the
 *  user's team, in the current season, with the exact lineup that trained.
 *  Exhibition matches, other teams' matches and post-trade lineups show nothing. */
export function BpScrimHint({ matchId, team, mapId, opponentId }: {
  matchId: string; team: Team; mapId: MapId; opponentId?: string;
}) {
  const state = useCareerStore();
  if (!state.scrimQuota.history.some(r => r?.mapId === mapId)) return null;
  const plan = getScrimPlan(state);
  if ('reason' in plan || plan.fixture.id !== matchId || plan.team.id !== team.id) return null;
  if (opponentId !== undefined && plan.opponent?.id !== opponentId) return null;
  if (team.roster?.length !== plan.team.roster.length
    || !plan.team.roster.every((p, i) => p.id === team.roster[i]?.id)) return null;
  const series = fixturePractice(plan, seasonPractice(state)).filter(r => r.mapId === mapId);
  if (!series.length) return null;
  const wins = series.filter(r => r.report.score.winnerId === team.id).length;
  const sides = practiceSides(series);
  return <p data-testid={`bp-scrim-hint-${mapId}`}
    className="mt-2 flex items-start gap-1.5 text-xs leading-5 text-amber-200/90">
    <ClipboardList className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
    <span>本图训练 {wins} 胜 {series.length - wins} 负{sides && ` · ${sides}`}</span>
  </p>;
}
