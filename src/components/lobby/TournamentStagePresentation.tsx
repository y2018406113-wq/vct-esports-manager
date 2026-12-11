import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import type { ScheduleMatch } from '../../types';

export function useScrollToTopOnStageChange(
  scope: string,
  stage: string | null,
  scrollOnMount = false,
) {
  const previous = useRef<{ scope: string; stage: string | null } | null>(null);
  useLayoutEffect(() => {
    const last = previous.current;
    if (stage !== null && (
      (!last && scrollOnMount) ||
      (last?.scope === scope && last.stage !== null && last.stage !== stage)
    )) {
      window.scrollTo({ top: 0, behavior: 'instant' });
    }
    previous.current = { scope, stage };
  }, [scope, stage, scrollOnMount]);
}

export function getTeamStageRecord(matches: ScheduleMatch[], teamId: string | null) {
  if (!teamId) return null;
  let wins = 0;
  let losses = 0;
  for (const match of matches) {
    if (match.status !== 'COMPLETED' || !match.winnerId) continue;
    if (match.teamAId !== teamId && match.teamBId !== teamId) continue;
    if (match.winnerId === teamId) wins++;
    else losses++;
  }
  return wins + losses > 0 ? `我队 ${wins} 胜 ${losses} 负` : null;
}

export function isWaitingForKickoffByeOpponent(matches: ScheduleMatch[], teamId: string | null) {
  if (!teamId) return false;
  const ownMatches = matches.filter(match => match.teamAId === teamId || match.teamBId === teamId);
  return !ownMatches.some(match => match.round === 1 || match.status === 'COMPLETED') &&
    ownMatches.some(match => match.round === 2 && (!match.teamAId || !match.teamBId));
}

export function CompletedStage({
  title,
  record,
  children,
}: {
  title: string;
  record: string;
  children: ReactNode;
}) {
  return (
    <details className="group rounded-xl border border-white/10 bg-[#10161F]">
      <summary className="flex cursor-pointer flex-wrap items-center gap-2 px-4 py-3 text-xs font-bold text-slate-200 hover:text-white focus-visible:outline-2 focus-visible:outline-[#00E5CC]">
        <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0 text-[#00E5CC] group-open:rotate-90" />
        <span>{title}</span>
        <span className="ml-auto font-mono text-[11px] text-slate-400 tabular-nums">{record}</span>
      </summary>
      <div className="border-t border-white/10 p-3 sm:p-4">{children}</div>
    </details>
  );
}

export function getKickoffRoundSections(matches: ScheduleMatch[]) {
  const groups = new Map<number, ScheduleMatch[]>();
  for (const match of matches) {
    if (!groups.has(match.round)) groups.set(match.round, []);
    groups.get(match.round)!.push(match);
  }
  const rounds = [...groups].sort(([a], [b]) => a - b).map(([round, roundMatches]) => ({
    round,
    matches: roundMatches,
    completed: roundMatches.filter((match) => match.status === 'COMPLETED').length,
  }));
  // Match the engine's definition of a playable round, also allowing a later
  // match to have been resolved early via an individual simulate/watch action.
  const active = rounds.find(({ matches: roundMatches }) =>
    roundMatches.some((match) =>
      match.status === 'PENDING' && match.teamAId !== null && match.teamBId !== null,
    ),
  );
  const history = rounds.filter((round) => round.completed === round.matches.length);
  return {
    active,
    upcoming: rounds.filter((round) => round !== active && round.completed < round.matches.length),
    history: history.reverse(),
  };
}
