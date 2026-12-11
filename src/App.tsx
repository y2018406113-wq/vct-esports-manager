import { isCircuit2024 } from './store/format2024';
import { Component, lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import { ChartNoAxesColumnIncreasing, Map, Radio, Trophy } from 'lucide-react';
import { SeasonHub, TeamRosterModal, TeamSelectLobby } from './components/lobby';
import { FirstVisitFanNotice, FooterFanDisclaimer } from './components/lobby/FanWorkDisclaimer';
import { useCareerStore } from './store';
import { HistoricalSeasonHub } from './components/lobby/HistoricalSeasonHub';
import { DynastyOffseason, DynastySeasonEnd } from './components/lobby/DynastyOffseason';
import type { HeatmapKillPoint, MapScoreRecord, ScheduleMatch, Team } from './types';

type AppWorkspaceView = 'CAREER' | 'LIVE_MATCH' | 'MAP_LAB';

const LiveMatchView = lazy(() =>
  import('./components/broadcast/LiveMatchView').then(({ LiveMatchView }) => ({ default: LiveMatchView })),
);
const MapLabView = lazy(() =>
  import('./components/canvas/MapLabView').then(({ MapLabView }) => ({ default: MapLabView })),
);

class WorkspaceErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (this.state.failed) {
      return (
        <p role="alert" className="mx-auto max-w-7xl p-6">
          当前页面暂时无法打开。可从导航返回生涯大厅，或刷新后重试。
        </p>
      );
    }
    return this.props.children;
  }
}

export function App() {
  const phase = useCareerStore((s) => s.phase);
  const seasonYear = useCareerStore((s) => s.seasonYear);
  const historical = useCareerStore((s) => s.historical);
  const activeSlotId = useCareerStore((s) => s.activeSlotId);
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
    if (historical) setWatchedMatch(null);
    setWorkspaceView('LIVE_MATCH');
  };

  const handleLiveTab = () => {
    if (workspaceView === 'LIVE_MATCH') return;
    if (historical) setWatchedMatch(useCareerStore.getState().getNextUserMatch());
    setWorkspaceView('LIVE_MATCH');
  };

  const handleExitToCareer = () => {
    setWatchedMatch(null);
    setWorkspaceView('CAREER');
  };

  const handleFinishCareerMatch = (
    matchId: string,
    mapResults: MapScoreRecord[],
    heatmapPoints: HeatmapKillPoint[],
  ) => {
    if (!recordManualMatchResult(matchId, mapResults, heatmapPoints)) return;
    clearActiveLiveMatch(matchId, historical ? activeSlotId ?? undefined : undefined);
    setWatchedMatch(null);
    setWorkspaceView('CAREER');
  };

  return (
    <div className="min-h-screen bg-[#0B0F14] text-[#ECE8E1]">
      {/* Global Broadcast Top Switcher */}
      <nav aria-label="主导航" className="circuit-nav">
        <div className="circuit-nav-inner">
          <div className="flex items-center gap-3">
            <ChartNoAxesColumnIncreasing aria-hidden="true" className="h-7 w-7 shrink-0 text-[#FF4655]" />
            <div>
              <div className="circuit-wordmark">电竞经理</div>
              <div className="hidden font-mono text-[9px] tracking-widest text-slate-400 sm:block">
                赛事经营 · 模拟转播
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

            {activeLiveMatch && workspaceView !== 'LIVE_MATCH' ? (
              <button
                type="button"
                onClick={handleResumeLiveMatch}
                data-testid="nav-resume-watch-btn"
                data-live="true"
                className="circuit-link"
              >
                <Radio className="h-3.5 w-3.5 animate-pulse" />
                <span>
                  返回观赛 ({activeLiveMatch.teamA.shortName} vs {activeLiveMatch.teamB.shortName} · R{activeLiveMatch.roundNumber})
                </span>
              </button>
            ) : (
              <button
                type="button"
                onClick={handleLiveTab}
                data-testid="nav-live-match-tab"
                aria-current={workspaceView === 'LIVE_MATCH' ? 'page' : undefined}
                className="circuit-link"
              >
                <Radio className="h-3.5 w-3.5" />
                <span>实况直播间</span>
              </button>
            )}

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

      {workspaceView !== 'CAREER' ? (
        <WorkspaceErrorBoundary key={workspaceView}>
          <Suspense fallback={<p role="status" className="mx-auto max-w-7xl p-6">正在载入页面…</p>}>
            {workspaceView === 'MAP_LAB' ? (
              <MapLabView />
            ) : historical && !watchedMatch && !activeLiveMatch ? (
              <section className="mx-auto max-w-7xl space-y-3 p-6">
                <p role="status">暂无已排定的我队比赛。可返回生涯大厅推进赛程或观赛其他对局。</p>
                <button type="button" className="circuit-link min-h-11" onClick={handleExitToCareer}>
                  返回生涯大厅
                </button>
              </section>
            ) : (
              <LiveMatchView
                key={historical ? activeSlotId ?? 'historical' : 'classic'}
                scheduleMatch={watchedMatch}
                onFinishCareerMatch={handleFinishCareerMatch}
                onExitToCareer={handleExitToCareer}
              />
            )}
          </Suspense>
        </WorkspaceErrorBoundary>
      ) : phase === 'LOBBY' ? (
        <TeamSelectLobby onInspectTeam={(team) => setInspectedTeam(team)} />
      ) : historical?.dynasty?.offseason && userTeamId ? (
        <DynastyOffseason onInspect={() => setInspectedTeam(useCareerStore.getState().teams[userTeamId] ?? null)} />
      ) : historical && !isCircuit2024(historical) ? (
        <>
        <DynastySeasonEnd key={historical.year} />
        <HistoricalSeasonHub
          key={`${activeSlotId}:${seasonYear}`}
          onInspectTeam={(team) => setInspectedTeam(team)}
          onWatchMatch={handleWatchMatch}
          activeMatchId={activeLiveMatch?.matchId ?? watchedMatch?.id ?? null}
        />
        </>
      ) : (
        <>
        <DynastySeasonEnd />
        <SeasonHub
          key={`${activeSlotId}:${seasonYear}`}
          onInspectTeam={(team) => setInspectedTeam(team)}
          onWatchMatch={handleWatchMatch}
          activeMatchId={activeLiveMatch?.matchId ?? watchedMatch?.id ?? null}
        />
        </>
      )}

      {workspaceView === 'CAREER' && (
        <footer aria-label="电竞经理">
          <FooterFanDisclaimer />
        </footer>
      )}

      <TeamRosterModal
        team={inspectedTeam}
        onClose={() => setInspectedTeam(null)}
        isUserTeam={inspectedTeam !== null && inspectedTeam.id === userTeamId}
        onSelectTeam={
          phase === 'LOBBY'
            ? (teamId) => {
                startNewCareer(teamId);
                setInspectedTeam(null);
                setWorkspaceView('CAREER');
              }
            : undefined
        }
      />
      <FirstVisitFanNotice />
    </div>
  );
}

export default App;
