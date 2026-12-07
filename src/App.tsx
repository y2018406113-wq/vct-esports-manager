import { useEffect, useState } from 'react';
import { Map, Radio, Trophy } from 'lucide-react';
import { LiveMatchView } from './components/broadcast';
import { MapLabView } from './components/canvas';
import { SeasonHub, TeamRosterModal, TeamSelectLobby } from './components/lobby';
import { useCareerStore } from './store';
import type { HeatmapKillPoint, MapScoreRecord, ScheduleMatch, Team } from './types';

type AppWorkspaceView = 'CAREER' | 'LIVE_MATCH' | 'MAP_LAB';

export function App() {
  const phase = useCareerStore((s) => s.phase);
  const userTeamId = useCareerStore((s) => s.userTeamId);
  const activeLiveMatch = useCareerStore((s) => s.activeLiveMatch);
  const startNewCareer = useCareerStore((s) => s.startNewCareer);
  const recordManualMatchResult = useCareerStore((s) => s.recordManualMatchResult);
  const hydrateActiveLiveMatch = useCareerStore((s) => s.hydrateActiveLiveMatch);
  const clearActiveLiveMatch = useCareerStore((s) => s.clearActiveLiveMatch);

  const [inspectedTeam, setInspectedTeam] = useState<Team | null>(null);
  const [workspaceView, setWorkspaceView] = useState<AppWorkspaceView>('CAREER');
  const [watchedMatch, setWatchedMatch] = useState<ScheduleMatch | null>(null);

  useEffect(() => {
    hydrateActiveLiveMatch();
  }, [hydrateActiveLiveMatch]);

  const handleWatchMatch = (match: ScheduleMatch) => {
    setWatchedMatch(match);
    setWorkspaceView('LIVE_MATCH');
  };

  const handleResumeLiveMatch = () => {
    setWorkspaceView('LIVE_MATCH');
  };

  const handleFinishCareerMatch = (
    matchId: string,
    mapResults: MapScoreRecord[],
    heatmapPoints: HeatmapKillPoint[],
  ) => {
    clearActiveLiveMatch(matchId);
    recordManualMatchResult(matchId, mapResults, heatmapPoints);
    setWatchedMatch(null);
    setWorkspaceView('CAREER');
  };

  return (
    <div className="min-h-screen bg-[#0B0F14] text-[#ECE8E1]">
      {/* Global Broadcast Top Switcher */}
      <nav aria-label="主导航" className="circuit-nav">
        <div className="circuit-nav-inner">
          <div className="flex items-center gap-3">
            <span aria-hidden="true" className="circuit-mark" />
            <div>
              <div className="circuit-wordmark">VCT 2026 <span>MANAGER</span></div>
              <div className="hidden font-mono text-[9px] tracking-widest text-slate-400 sm:block">
                OFFICIAL 2026 CIRCUIT · LIVE BROADCAST
              </div>
            </div>
          </div>

          <div className="circuit-links">
            <button
              type="button"
              onClick={() => setWorkspaceView('CAREER')}
              aria-current={workspaceView === 'CAREER' ? 'page' : undefined}
              className="circuit-link"
            >
              <Trophy className="h-4 w-4" />
              <span>生涯大厅</span>
            </button>

            {activeLiveMatch && workspaceView !== 'LIVE_MATCH' && (
              <button
                type="button"
                onClick={handleResumeLiveMatch}
                data-testid="nav-resume-watch-btn"
                className="flex items-center gap-1.5 rounded-lg border border-[#00E5CC]/60 bg-[#00E5CC]/20 px-3 py-1.5 text-xs font-black text-[#00E5CC] shadow-[0_0_12px_rgba(0,229,204,0.25)] transition hover:bg-[#00E5CC]/30"
              >
                <Radio className="h-3.5 w-3.5 animate-pulse" />
                <span>
                  返回观赛 ({activeLiveMatch.teamA.shortName} vs {activeLiveMatch.teamB.shortName} · R{activeLiveMatch.roundNumber})
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setWorkspaceView('LIVE_MATCH')}
              data-testid="nav-live-match-tab"
              aria-current={workspaceView === 'LIVE_MATCH' ? 'page' : undefined}
              className="circuit-link"
            >
              <Radio className="h-3.5 w-3.5" />
              <span>{activeLiveMatch ? '返回观赛' : '实况直播间'}</span>
            </button>

            <button
              type="button"
              onClick={() => setWorkspaceView('MAP_LAB')}
              aria-current={workspaceView === 'MAP_LAB' ? 'page' : undefined}
              className="circuit-link"
            >
              <Map className="h-3.5 w-3.5" />
              <span>战术地图</span>
            </button>
          </div>
        </div>
      </nav>

      {workspaceView === 'MAP_LAB' ? (
        <MapLabView />
      ) : workspaceView === 'LIVE_MATCH' ? (
        <LiveMatchView
          scheduleMatch={watchedMatch}
          onFinishCareerMatch={handleFinishCareerMatch}
          onExitToCareer={() => {
            setWatchedMatch(null);
            setWorkspaceView('CAREER');
          }}
        />
      ) : phase === 'LOBBY' ? (
        <TeamSelectLobby onInspectTeam={(team) => setInspectedTeam(team)} />
      ) : (
        <SeasonHub
          onInspectTeam={(team) => setInspectedTeam(team)}
          onWatchMatch={handleWatchMatch}
          activeMatchId={activeLiveMatch?.matchId ?? watchedMatch?.id ?? null}
        />
      )}

      <TeamRosterModal
        team={inspectedTeam}
        onClose={() => setInspectedTeam(null)}
        isUserTeam={inspectedTeam !== null && inspectedTeam.id === userTeamId}
        onSelectTeam={
          phase === 'LOBBY'
            ? (teamId) => {
                startNewCareer(teamId);
                setWorkspaceView('CAREER');
              }
            : undefined
        }
      />
    </div>
  );
}

export default App;
