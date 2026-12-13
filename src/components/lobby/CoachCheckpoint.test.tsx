import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { TEAMS_2026 } from '../../data';
import type { ScheduleMatch } from '../../types';
import { BracketMatchCard } from './BracketMatchCard';
import { CoachCheckpoint } from './CoachHeader';

const teamA = TEAMS_2026[0]!;
const teamB = TEAMS_2026[1]!;
const match: ScheduleMatch = {
  id: 'resume-1', stage: 'KICKOFF', round: 2, bestOf: 3, status: 'PENDING',
  teamAId: teamA.id, teamBId: teamB.id, teamAMapsWon: 0, teamBMapsWon: 0,
  winnerId: null, mapResults: [],
};

function fixture(isCareerMatch = true, awaitingConfirmation = false) {
  return {
    isCareerMatch, awaitingConfirmation, matchId: match.id, teamA, teamB, bestOf: match.bestOf,
    teamARounds: 8, teamBRounds: 5, roundNumber: 14,
    bo3: { currentMapIndex: 1, mapOrder: ['bind', 'lotus'], teamAMapsWon: awaitingConfirmation ? 2 : 1, teamBMapsWon: 0 },
  };
}

let activeLiveMatch: ReturnType<typeof fixture> | null;
vi.mock('../../store', () => ({
  useCareerStore: <T,>(select: (s: { activeLiveMatch: typeof activeLiveMatch }) => T) => select({ activeLiveMatch }),
}));

function checkpoint(live: typeof activeLiveMatch) {
  activeLiveMatch = live;
  return renderToStaticMarkup(<CoachCheckpoint onResume={() => {}}/>);
}

function card(activeMatchId?: string) {
  return renderToStaticMarkup(
    <BracketMatchCard match={match} teams={{[teamA.id]:teamA,[teamB.id]:teamB}} userTeamId={teamA.id}
      activeMatchId={activeMatchId} onInspectTeam={() => {}} onSimulate={() => {}} onWatchMatch={() => {}} />,
  );
}

describe('protected career stages', () => {
  it('does not create a resume card for an empty slot or a standalone exhibition', () => {
    expect(checkpoint(null)).toBe('');
    expect(checkpoint(fixture(false))).toBe('');
  });

  it('shows the correct map and distinguishes rounds from series score', () => {
    const html = checkpoint(fixture());
    expect(html).toContain('第 2 图 · 莲华古城 · 第 14 回合');
    expect(html).toContain('8 : 5');
    expect(html).toContain('大比分 1 : 0');
    expect(html).toContain('继续观赛');
    expect(html).toContain('resume-match-btn-resume-1');
  });

  it('offers review, not a new match or a stale round score, before confirmation', () => {
    const html = checkpoint(fixture(true, true));
    expect(html).toContain('结果待确认');
    expect(html).toContain('查看复盘');
    expect(html).toContain('2 : 0');
    expect(html).not.toMatch(/8 : 5|继续观赛/);
  });

  it('keeps team inspection but removes all bracket shortcuts until the live series is confirmed', () => {
    expect(card()).toContain('模拟');
    expect(card()).toContain('watch-match-btn-resume-1');
    for (const id of [match.id, 'another-series']) {
      const locked = card(id);
      expect(locked).not.toMatch(/模拟|watch-match-btn|resume-match-btn/);
      expect(locked).toContain('role="button"');
    }
  });
});
