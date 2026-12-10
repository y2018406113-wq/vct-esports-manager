import { findMatchById, matchPoolForCareer } from '../../store/useCareerStore';
import { scopeForHistoricalFixture } from '../../store/historicalMatchPool';
import { resolveVctMapPool } from '../../data/eras/vctMapPools';
import type { ReactNode } from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  FastForward,
  Film,
  MessageSquare,
  Pause,
  Play,
  Radio,
  Route,
  SkipForward,
  Swords,
  Video,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { TEAMS_2026, TEAMS_BY_ID } from '../../data';
import { hasTacticalLayout, MAPS_BY_ID } from '../../data/maps';
import { simulateSeriesResult, simulateSingleMapScore } from '../../store/tournamentEngine';
import {
  BUY_PHASE_DURATION_SEC,
  HighlightRecorder,
  MatchSimulator,
  formatHighlightBadgeLabel,
  sharedAudioEngine,
  type HighlightClip,
  type SimulationSnapshot,
} from '../../engine';
import { useCareerStore, useMatchStore } from '../../store';
import type {
  CoachBuyOrder,
  HeatmapKillPoint,
  MapId,
  MapScoreRecord,
  MatchMapDraftConfig,
  MicroCommandType,
  Point2D,
  ScheduleMatch,
  SerializedLiveMatchState,
  SimSpeed,
  TacticalPlaybook,
  Team,
  TeamSide,
  TeamTacticCommand,
  TimeoutBuffType,
} from '../../types';
import { PreMatchBPStage, type PreMatchBPResult } from '../bp';
import { TacticalMap } from '../canvas/TacticalMap';
import { CoachConsole, TacticalTimeoutModal } from '../coach';
import { TeamBadge } from '../lobby/TeamBadge';
import { BroadcastHeader } from './BroadcastHeader';
import { BuyPhasePanel } from './BuyPhasePanel';
import { HighlightReplayModal } from './HighlightReplayModal';
import { RoundKillFeedOverlay } from './KillFeedOverlay';
import { PostMatchSummaryModal } from './PostMatchSummaryModal';
import { PovFocusCard } from './PovFocusCard';
import {
  BarrierDropBannerOverlay,
  ClutchOverlay,
  RoundBannerOverlay,
  SideSwapBannerOverlay,
} from './RoundAndClutchOverlays';
import { TeamRosterSidebar } from './TeamRosterSidebar';

export interface LiveMatchViewProps {
  scheduleMatch?: ScheduleMatch | null;
  onFinishCareerMatch?: (
    matchId: string,
    mapResults: MapScoreRecord[],
    heatmapPoints: HeatmapKillPoint[],
  ) => void;
  onExitToCareer?: () => void;
}

interface ActiveMatchConfig {
  matchId: string;
  teamA: Team;
  teamB: Team;
  bestOf: 3 | 5;
  isCareerMatch: boolean;
  userSide: TeamSide;
  upperBracketAdvantageTeamA: boolean;
  bpCompleted: boolean;
  mapOrder?: MapId[];
  mapDrafts?: MatchMapDraftConfig[];
  restoreState?: SerializedLiveMatchState;
}

const SIM_SPEEDS: SimSpeed[] = [0.5, 1, 2, 4];

export function LiveMatchView(props: LiveMatchViewProps) {
  const checkpointId = useCareerStore(s => s.activeLiveMatch?.matchId);
  const matchId = props.scheduleMatch?.id ?? checkpointId;
  const binding = useCareerStore(s => matchId ? s.historicalMapPools[matchId] : undefined);
  const slot = useCareerStore(s => s.activeSlotId);
  const year = useCareerStore(s => s.historical?.year);
  const simulateMatch = useCareerStore(s => s.simulateMatch);
  const fixture = props.scheduleMatch ?? (matchId ? findMatchById(useCareerStore.getState(), matchId) : null);
  const evidence = useMemo(() => {
    const scope = year && fixture && scopeForHistoricalFixture(year, fixture);
    return scope ? resolveVctMapPool(scope) : null;
  }, [year, fixture]);
  const pool = useMemo(() => matchId ? matchPoolForCareer(useCareerStore.getState(), matchId) : { kind: 'preview' as const }, [matchId, binding, slot, checkpointId]);
  if (pool.kind === 'blocked') return (
    <section role="status" className="p-6">
      <h2>本场历史图池暂不能开赛</h2>
      <p>{pool.reason === 'missing-maps' ? '尚未实现的比赛地图：' + pool.missing?.join('、') :
        pool.reason === 'unverified' ? '尚无本届赛事、赛区和赛段的已核实图池。' : '比赛和存档的图池记录无法对应。'}</p>
      <button type="button" className="mt-4 underline" onClick={props.onExitToCareer}>返回赛季</button>
    </section>
  );
  if (pool.kind === 'unverified') return (
    <section data-testid="historical-score-only" className="circuit-panel mx-auto my-5 max-w-3xl space-y-3 p-5">
      <h2 className="vct-display text-xl">历史图池待核 · 仅模拟比分</h2>
      <p>该赛区、赛段或比赛版本的图池未核齐。本场可计算比分并推进赛历。</p>
      <button type="button" className="circuit-cta mr-3 min-h-11 px-4" onClick={() => {
        if (matchId && simulateMatch(matchId)) props.onExitToCareer?.();
      }}>模拟比分并返回赛事中心</button>
      <button type="button" className="circuit-link min-h-11" onClick={props.onExitToCareer}>返回赛季</button>
    </section>
  );
  const info = year && fixture ? (
    <details aria-label="本场历史图池" className="mx-auto my-2 w-[calc(100%-1rem)] max-w-6xl rounded border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-slate-200">
      <summary className="cursor-pointer font-medium">本场图池 · {pool.kind === 'ready' ? '已核赛事七图' : '旧档沿用原选图'}</summary>
      {pool.kind==='ready' && <p className="mt-2">{pool.maps.map(id=>MAPS_BY_ID[id].nameZh+(hasTacticalLayout(id)?'':'（仅比分）')).join('、')}</p>}
      {pool.kind === 'ready' && evidence?.status === 'ready' && (
        <div className="mt-2 space-y-1 break-words">
          {evidence.pool.competitionPatch && <p>比赛版本 {evidence.pool.competitionPatch}</p>}
          <a className="underline" href={evidence.pool.source} target="_blank" rel="noreferrer">赛事图池来源</a>
          {evidence.pool.corroboratingSource && <> · <a className="underline" href={evidence.pool.corroboratingSource} target="_blank" rel="noreferrer">补充资料</a></>}
        </div>
      )}
    </details>
  ) : undefined;
  return <NativeLiveMatchView {...props} mapPool={pool.kind === 'ready' ? pool.maps : undefined} poolInfo={info} />;
}

function NativeLiveMatchView({
  scheduleMatch = null,
  onFinishCareerMatch,
  onExitToCareer,
  mapPool, poolInfo,
}: LiveMatchViewProps & { mapPool?: readonly MapId[]; poolInfo?: ReactNode }) {
  const careerTeams = useCareerStore((s) => s.teams);
  const [scoreOnlyDraft,setScoreOnlyDraft] = useState<{matchId:string; draft:PreMatchBPResult} | null>(null);
  const userTeamId = useCareerStore((s) => s.userTeamId);
  const customPlaybooks = useCareerStore((s) => s.customPlaybooks);
  const savePlaybook = useCareerStore((s) => s.savePlaybook);
  const deletePlaybook = useCareerStore((s) => s.deletePlaybook);
  const hydrateStandalonePlaybooks = useCareerStore(
    (s) => s.hydrateStandalonePlaybooks,
  );
  const historicalSlot = useCareerStore((s) => s.historical ? s.activeSlotId ?? undefined : undefined);
  const persistLive = useCareerStore((s) => s.saveActiveLiveMatch);
  const removeLive = useCareerStore((s) => s.clearActiveLiveMatch);
  const saveActiveLiveMatch = useCallback((live: SerializedLiveMatchState) => {
    persistLive(live, historicalSlot);
  }, [historicalSlot, persistLive]);
  const clearActiveLiveMatch = useCallback((id?: string) => {
    removeLive(id, historicalSlot);
  }, [historicalSlot, removeLive]);
  const hydrateActiveLiveMatch = useCareerStore((s) => s.hydrateActiveLiveMatch);
  const allTeams = Object.keys(careerTeams).length > 0 ? careerTeams : TEAMS_BY_ID;

  useEffect(() => {
    hydrateStandalonePlaybooks();
    hydrateActiveLiveMatch();
  }, [hydrateStandalonePlaybooks, hydrateActiveLiveMatch]);

  const initMatchSession = useMatchStore((s) => s.initMatchSession);
  const applyTickSnapshot = useMatchStore((s) => s.applyTickSnapshot);
  const setStorePaused = useMatchStore((s) => s.togglePause);
  const setStoreSimSpeed = useMatchStore((s) => s.setSimSpeed);

  // Exhibition match picker defaults (used if no scheduleMatch is passed)
  const defaultTeamA =
    (userTeamId && allTeams[userTeamId]?.id) ||
    allTeams.xlg?.id ||
    TEAMS_2026[0]!.id;
  const defaultTeamB =
    defaultTeamA === 'edg'
      ? allTeams.xlg?.id || TEAMS_2026[1]!.id
      : allTeams.edg?.id || TEAMS_2026[1]!.id;

  const [exhibitionTeamAId, setExhibitionTeamAId] = useState<string>(defaultTeamA);
  const [exhibitionTeamBId, setExhibitionTeamBId] = useState<string>(defaultTeamB);
  const [exhibitionBestOf, setExhibitionBestOf] = useState<3 | 5>(3);

  const [activeMatchConfig, setActiveMatchConfig] =
    useState<ActiveMatchConfig | null>(() => {
      const savedLive =
        useCareerStore.getState().activeLiveMatch ??
        useCareerStore.getState().hydrateActiveLiveMatch();
      if (scheduleMatch && scheduleMatch.teamAId && scheduleMatch.teamBId) {
        if (savedLive && savedLive.matchId === scheduleMatch.id) {
          return {
            matchId: savedLive.matchId,
            teamA: savedLive.teamA,
            teamB: savedLive.teamB,
            bestOf: savedLive.bestOf,
            isCareerMatch: true,
            userSide: savedLive.controlledSide,
            upperBracketAdvantageTeamA: Boolean(
              scheduleMatch.upperBracketAdvantage,
            ),
            bpCompleted: true,
            mapOrder: savedLive.bo3.mapOrder,
            mapDrafts: savedLive.mapDrafts,
            restoreState: savedLive,
          };
        }
        const tA = allTeams[scheduleMatch.teamAId];
        const tB = allTeams[scheduleMatch.teamBId];
        if (tA && tB) {
          const userSide: TeamSide =
            userTeamId && scheduleMatch.teamBId === userTeamId ? 'B' : 'A';
          return {
            matchId: scheduleMatch.id,
            teamA: tA,
            teamB: tB,
            bestOf: scheduleMatch.bestOf,
            isCareerMatch: true,
            userSide,
            upperBracketAdvantageTeamA: Boolean(
              scheduleMatch.upperBracketAdvantage,
            ),
            bpCompleted: false,
          };
        }
      }
      if (!scheduleMatch && savedLive) {
        return {
          matchId: savedLive.matchId,
          teamA: savedLive.teamA,
          teamB: savedLive.teamB,
          bestOf: savedLive.bestOf,
          isCareerMatch: savedLive.isCareerMatch,
          userSide: savedLive.controlledSide,
          upperBracketAdvantageTeamA: Boolean(findMatchById(useCareerStore.getState(), savedLive.matchId)?.upperBracketAdvantage),
          bpCompleted: true,
          mapOrder: savedLive.bo3.mapOrder,
          mapDrafts: savedLive.mapDrafts,
          restoreState: savedLive,
        };
      }
      return null;
    });

  // Sync if user selects a different scheduleMatch from SeasonHub or returns to active match
  useEffect(() => {
    const savedLive =
      useCareerStore.getState().activeLiveMatch ??
      useCareerStore.getState().hydrateActiveLiveMatch();
    if (scheduleMatch && scheduleMatch.teamAId && scheduleMatch.teamBId) {
      if (savedLive && savedLive.matchId === scheduleMatch.id) {
        setActiveMatchConfig((prev) => {
          if (
            prev?.matchId === scheduleMatch.id &&
            prev.bpCompleted &&
            simRef.current
          ) {
            return prev;
          }
          return {
            matchId: savedLive.matchId,
            teamA: savedLive.teamA,
            teamB: savedLive.teamB,
            bestOf: savedLive.bestOf,
            isCareerMatch: true,
            userSide: savedLive.controlledSide,
            upperBracketAdvantageTeamA: Boolean(
              scheduleMatch.upperBracketAdvantage,
            ),
            bpCompleted: true,
            mapOrder: savedLive.bo3.mapOrder,
            mapDrafts: savedLive.mapDrafts,
            restoreState: savedLive,
          };
        });
        return;
      }
      const tA = allTeams[scheduleMatch.teamAId];
      const tB = allTeams[scheduleMatch.teamBId];
      if (tA && tB) {
        const userSide: TeamSide =
          userTeamId && scheduleMatch.teamBId === userTeamId ? 'B' : 'A';
        setActiveMatchConfig({
          matchId: scheduleMatch.id,
          teamA: tA,
          teamB: tB,
          bestOf: scheduleMatch.bestOf,
          isCareerMatch: true,
          userSide,
          upperBracketAdvantageTeamA: Boolean(
            scheduleMatch.upperBracketAdvantage,
          ),
          bpCompleted: false,
        });
      }
    } else if (!scheduleMatch && savedLive) {
      setActiveMatchConfig((prev) => {
        if (prev?.matchId === savedLive.matchId && simRef.current) return prev;
        return {
          matchId: savedLive.matchId,
          teamA: savedLive.teamA,
          teamB: savedLive.teamB,
          bestOf: savedLive.bestOf,
          isCareerMatch: savedLive.isCareerMatch,
          userSide: savedLive.controlledSide,
          upperBracketAdvantageTeamA: Boolean(findMatchById(useCareerStore.getState(), savedLive.matchId)?.upperBracketAdvantage),
          bpCompleted: true,
          mapOrder: savedLive.bo3.mapOrder,
          mapDrafts: savedLive.mapDrafts,
          restoreState: savedLive,
        };
      });
    }
  }, [scheduleMatch, allTeams, userTeamId]);

  const simRef = useRef<MatchSimulator | null>(null);
  const highlightRecorderRef = useRef<HighlightRecorder>(new HighlightRecorder());
  const [snapshot, setSnapshot] = useState<SimulationSnapshot | null>(null);
  const [highlights, setHighlights] = useState<HighlightClip[]>([]);
  const [activeReplayClip, setActiveReplayClip] =
    useState<HighlightClip | null>(null);
  const [simSpeed, setSimSpeed] = useState<SimSpeed>(1);
  const [paused, setPaused] = useState(false);
  const [showCallouts, setShowCallouts] = useState(true);
  const [showTelestrator, setShowTelestrator] = useState(true);
  const [cameraDirectorEnabled, setCameraDirectorEnabled] = useState(true);
  const [muted, setMuted] = useState<boolean>(sharedAudioEngine.isMuted());
  const [volume, setVolume] = useState<number>(sharedAudioEngine.getVolume());
  const [commentaryExpanded, setCommentaryExpanded] = useState(false);
  const [pingModeEnabled, setPingModeEnabled] = useState(true);
  const [selectedCoachPlayerId, setSelectedCoachPlayerId] = useState<
    string | null
  >(null);
  const [tacticalNotice, setTacticalNotice] = useState<string | null>(null);
  const tacticalNoticeTimerRef = useRef<number | null>(null);

  const showBoardNotice = useCallback((msg: string) => {
    setTacticalNotice(msg);
    if (tacticalNoticeTimerRef.current !== null) {
      window.clearTimeout(tacticalNoticeTimerRef.current);
    }
    tacticalNoticeTimerRef.current = window.setTimeout(() => {
      setTacticalNotice(null);
    }, 3200);
  }, []);

  const handleUnlockAudio = useCallback(() => {
    sharedAudioEngine.unlock();
  }, []);

  // Initialize MatchSimulator whenever activeMatchConfig completes BP (or restore mid-match checkpoint)
  const startSimulator = useCallback(
    (cfg: ActiveMatchConfig) => {
      highlightRecorderRef.current.reset();
      setHighlights([]);
      setActiveReplayClip(null);

      const scoreOnlyMap = cfg.isCareerMatch ? (mapId: MapId, side: TeamSide, rng: () => number) =>
        simulateSingleMapScore(cfg.teamA, cfg.teamB, mapId, rng, cfg.upperBracketAdvantageTeamA, {forceStartingAttackSide: side}) : undefined;
      const sim = cfg.restoreState
        ? MatchSimulator.restore(cfg.restoreState, scoreOnlyMap)
        : new MatchSimulator({
            matchId: cfg.matchId,
            teamA: cfg.teamA,
            teamB: cfg.teamB,
            bestOf: cfg.bestOf,
            mapOrder: cfg.mapOrder,
            mapDrafts: cfg.mapDrafts,
            scoreOnlyMap,
            controlledSide: cfg.userSide,
            buyPhaseDurationSec: BUY_PHASE_DURATION_SEC,
            roundEndDurationSec: 2.8,
          });
      sim.setCareerMatchFlag(cfg.isCareerMatch);
      simRef.current = sim;
      const snap = sim.getSnapshot();
      setSnapshot(snap);
      setPaused(snap.paused);
      setSimSpeed(snap.simSpeed);
      setSelectedCoachPlayerId(null);

      initMatchSession({
        matchId: cfg.matchId,
        teamAId: cfg.teamA.id,
        teamBId: cfg.teamB.id,
        controlledSide: cfg.userSide,
        bestOf: cfg.bestOf,
        mapOrder: snap.bo3.mapOrder,
        initialPlayers: snap.players,
      });
      applyTickSnapshot({
        phase: snap.phase,
        bo3: snap.bo3,
        round: snap.round,
        players: snap.playersById,
        activeUtilities: snap.activeUtilities,
        droppedWeapons: snap.droppedWeapons,
        commentaryFeed: snap.commentaryFeed,
        povPlayerId: snap.povPlayerId,
        timeout: snap.timeout,
      });

      const resumePayload = sim.exportResumeState(cfg.isCareerMatch);
      if (resumePayload) {
        saveActiveLiveMatch(resumePayload);
      }
    },
    [applyTickSnapshot, initMatchSession, saveActiveLiveMatch],
  );

  useEffect(() => {
    if (!activeMatchConfig || !activeMatchConfig.bpCompleted) {
      simRef.current = null;
      highlightRecorderRef.current.reset();
      setHighlights([]);
      setActiveReplayClip(null);
      setSnapshot(null);
      return;
    }
    startSimulator(activeMatchConfig);
  }, [activeMatchConfig, startSimulator]);

  // 60fps Fixed-Timestep Simulation + Audio Cue Dispatch Loop
  useEffect(() => {
    if (!activeMatchConfig || !activeMatchConfig.bpCompleted) return;

    const flushCheckpoint = () => {
      const sim = simRef.current;
      if (!sim) return;
      const exported = sim.exportResumeState(activeMatchConfig.isCareerMatch);
      if (exported) {
        saveActiveLiveMatch(exported);
      } else if (!historicalSlot) {
        clearActiveLiveMatch(activeMatchConfig.matchId);
      }
    };

    const handleBeforeUnload = () => {
      flushCheckpoint();
    };
    window.addEventListener('beforeunload', handleBeforeUnload);

    let rafId = 0;
    let lastPerf = performance.now();
    let lastStoreSyncPerf = 0;
    let prevRoundNumber = simRef.current?.getSnapshot().round.roundNumber ?? 1;
    let prevMapIndex = simRef.current?.getSnapshot().bo3.currentMapIndex ?? 0;
    let prevPhase = simRef.current?.getSnapshot().phase ?? 'BUY_PHASE';

    const frame = (nowPerf: number) => {
      const realDt = Math.min(0.05, Math.max(0, (nowPerf - lastPerf) / 1000));
      lastPerf = nowPerf;

      const sim = simRef.current;
      if (sim) {
        sim.step(realDt);
        const snap = sim.getSnapshot();
        setSnapshot(snap);

        // Read-only highlight observation (in-memory only, zero impact on simulation)
        const newlyRecorded = highlightRecorderRef.current.observe(snap);
        if (newlyRecorded.length > 0) {
          setHighlights(highlightRecorderRef.current.getHighlights());
        }

        // Play discrete audio cues
        const cues = sim.consumeAudioCues();
        for (const cue of cues) {
          switch (cue.type) {
            case 'SHOT':
              sharedAudioEngine.playShot(cue.weaponId);
              break;
            case 'HEADSHOT':
              sharedAudioEngine.playHeadshot();
              break;
            case 'SPIKE_PLANTED':
              sharedAudioEngine.playSpikePlant();
              break;
            case 'FAKE_DEFUSE':
              sharedAudioEngine.playFakeDefuseTap();
              break;
            case 'BARRIERS_DOWN':
              sharedAudioEngine.playBarriersDrop();
              break;
            case 'CLUTCH_START':
              sharedAudioEngine.playClutchHeartbeat();
              break;
            case 'CROWD_CHEER':
              sharedAudioEngine.playCrowdCheer(cue.intensity);
              break;
            case 'ROUND_WIN':
              sharedAudioEngine.playRoundWin(cue.positive);
              break;
          }
        }

        // Ambient spike beep + clutch heartbeat
        sharedAudioEngine.tickAmbient(realDt, {
          active:
            !snap.paused &&
            (snap.phase === 'LIVE_ROUND' || snap.phase === 'POST_PLANT'),
          spikePlanted: snap.round.spikePlanted,
          spikeTimerSec: snap.round.spikeTimerSec,
          clutchActive: Boolean(snap.round.clutchState?.active),
        });

        // Sync Zustand store cleanly (~6Hz or on round/map transition)
        const roundChanged = snap.round.roundNumber !== prevRoundNumber;
        const mapChanged = snap.bo3.currentMapIndex !== prevMapIndex;
        const phaseChanged = snap.phase !== prevPhase;
        if (
          nowPerf - lastStoreSyncPerf >= 160 ||
          roundChanged ||
          mapChanged ||
          phaseChanged ||
          snap.phase === 'MATCH_END'
        ) {
          lastStoreSyncPerf = nowPerf;
          prevRoundNumber = snap.round.roundNumber;
          prevMapIndex = snap.bo3.currentMapIndex;
          prevPhase = snap.phase;
          applyTickSnapshot({
            phase: snap.phase,
            bo3: snap.bo3,
            round: snap.round,
            players: snap.playersById,
            activeUtilities: snap.activeUtilities,
            droppedWeapons: snap.droppedWeapons,
            commentaryFeed: snap.commentaryFeed,
            povPlayerId: snap.povPlayerId,
            timeout: snap.timeout,
          });

          if (roundChanged || mapChanged || (phaseChanged && snap.phase === 'ROUND_END')) {
            flushCheckpoint();
          }
          if (snap.phase === 'MATCH_END' && !historicalSlot) {
            clearActiveLiveMatch(snap.bo3.seriesId ?? undefined);
          }
        }
      }

      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('beforeunload', handleBeforeUnload);
      flushCheckpoint();
    };
  }, [
    activeMatchConfig,
    historicalSlot,
    applyTickSnapshot,
    saveActiveLiveMatch,
    clearActiveLiveMatch,
  ]);

  // Controls handlers
  const handleTogglePause = () => {
    handleUnlockAudio();
    const sim = simRef.current;
    if (!sim) return;
    const next = !paused;
    sim.setPaused(next);
    setPaused(next);
    setStorePaused(next);
    setSnapshot(sim.getSnapshot());
  };

  const handleSpeedChange = (speed: SimSpeed) => {
    handleUnlockAudio();
    const sim = simRef.current;
    if (!sim) return;
    sim.setSimSpeed(speed);
    setSimSpeed(speed);
    setStoreSimSpeed(speed);
    setSnapshot(sim.getSnapshot());
  };

  const handleToggleMute = () => {
    handleUnlockAudio();
    const next = !muted;
    sharedAudioEngine.setMuted(next);
    setMuted(next);
  };

  const handleVolumeChange = (val: number) => {
    handleUnlockAudio();
    sharedAudioEngine.setVolume(val);
    setVolume(val);
    if (val > 0 && muted) {
      sharedAudioEngine.setMuted(false);
      setMuted(false);
    }
  };

  const handleSelectPov = (playerId: string) => {
    handleUnlockAudio();
    const sim = simRef.current;
    if (!sim) return;
    sim.setPovPlayer(playerId, true);
    setSnapshot(sim.getSnapshot());
  };

  const handleResetAutoDirector = () => {
    handleUnlockAudio();
    const sim = simRef.current;
    if (!sim) return;
    sim.setPovPlayer(sim.getSnapshot().povPlayerId, false);
    // Clear manual override by calling setPovPlayer with non-manual flag
    setSnapshot(sim.getSnapshot());
  };

  const syncImmediate = useCallback(() => {
    const sim = simRef.current;
    if (!sim) return;
    const snap = sim.getSnapshot();
    setSnapshot(snap);
    setPaused(snap.paused);
    const newlyRecorded = highlightRecorderRef.current.observe(snap);
    if (newlyRecorded.length > 0) {
      setHighlights(highlightRecorderRef.current.getHighlights());
    }
    applyTickSnapshot({
      phase: snap.phase,
      bo3: snap.bo3,
      round: snap.round,
      players: snap.playersById,
      activeUtilities: snap.activeUtilities,
      droppedWeapons: snap.droppedWeapons,
      commentaryFeed: snap.commentaryFeed,
      povPlayerId: snap.povPlayerId,
      timeout: snap.timeout,
    });
    const exported = sim.exportResumeState(
      activeMatchConfig?.isCareerMatch ?? false,
    );
    if (exported) {
      saveActiveLiveMatch(exported);
    } else if (snap.phase === 'MATCH_END' && !historicalSlot) {
      clearActiveLiveMatch(snap.bo3.seriesId ?? undefined);
    }
  }, [
    applyTickSnapshot,
    activeMatchConfig,
    historicalSlot,
    saveActiveLiveMatch,
    clearActiveLiveMatch,
  ]);

  const handleSkipBuyPhase = () => {
    handleUnlockAudio();
    const sim = simRef.current;
    if (!sim) return;
    sim.skipBuyPhase();
    for (const cue of sim.consumeAudioCues()) {
      if (cue.type === 'BARRIERS_DOWN') {
        sharedAudioEngine.playBarriersDrop();
      }
    }
    syncImmediate();
  };

  const handleFastForwardRound = () => {
    handleUnlockAudio();
    const sim = simRef.current;
    if (!sim) return;
    sim.fastForwardRound();
    sim.consumeAudioCues();
    syncImmediate();
  };

  const handleFastForwardMap = () => {
    handleUnlockAudio();
    const sim = simRef.current;
    if (!sim) return;
    sim.fastForwardMap();
    sim.consumeAudioCues();
    syncImmediate();
  };

  const handleRequestTacticalTimeout = () => {
    handleUnlockAudio();
    const sim = simRef.current;
    if (!sim || !snapshot) return;
    const ok = sim.requestTacticalTimeout(snapshot.controlledSide);
    if (ok) {
      syncImmediate();
    }
  };

  const handleApplyTimeoutBuff = (buff: TimeoutBuffType) => {
    handleUnlockAudio();
    const sim = simRef.current;
    if (!sim || !snapshot) return;
    const targetSide =
      snapshot.timeout.activeTimeoutTeam ?? snapshot.controlledSide;
    sim.applyTimeoutBuff(targetSide, buff);
    syncImmediate();
  };

  const handleSetCoachBuyOrder = (order: CoachBuyOrder) => {
    handleUnlockAudio();
    const sim = simRef.current;
    if (!sim || !snapshot) return;
    sim.setCoachBuyOrder(snapshot.controlledSide, order);
    syncImmediate();
  };

  const handleSetTeamTactic = (tactic: TeamTacticCommand) => {
    handleUnlockAudio();
    const sim = simRef.current;
    if (!sim || !snapshot) return;
    sim.setTeamTactic(snapshot.controlledSide, tactic);
    showBoardNotice(`🎙️ 全队战术已切换为：${tactic}`);
    syncImmediate();
  };

  const handleSetPlayerMicro = (
    playerId: string,
    command: MicroCommandType,
  ) => {
    handleUnlockAudio();
    const sim = simRef.current;
    if (!sim) return;
    sim.setPlayerMicroCommand(playerId, command);
    syncImmediate();
  };

  const handleInvokePlaybook = (pb: TacticalPlaybook) => {
    handleUnlockAudio();
    const sim = simRef.current;
    if (!sim || !snapshot) return;
    sim.applyPlaybook(snapshot.controlledSide, pb);
    showBoardNotice(`📋 已调用绝活战术：【${pb.name}】`);
    syncImmediate();
  };

  const handleMapClick = (point: Point2D) => {
    handleUnlockAudio();
    const sim = simRef.current;
    if (!sim || !snapshot) return;
    if (!pingModeEnabled) return;
    const controlledPlayers = snapshot.players.filter(
      (p) => p.teamSide === snapshot.controlledSide && p.alive,
    );
    const targetPlayer = selectedCoachPlayerId
      ? controlledPlayers.find((p) => p.playerId === selectedCoachPlayerId)
      : undefined;
    const targetId = targetPlayer ? targetPlayer.playerId : ('TEAM' as const);
    const label = targetPlayer
      ? `${targetPlayer.handle} 战术点`
      : '全队集结标点';
    sim.addTacticalMarker({
      id: `live-mk-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      teamSide: snapshot.controlledSide,
      targetPlayerId: targetId,
      position: point,
      label,
      createdAtMs: Date.now(),
    });
    showBoardNotice(`📍 ${label} 已标定 (${point.x}, ${point.y})`);
    syncImmediate();
  };

  const handleLaunchExhibition = () => {
    handleUnlockAudio();
    clearActiveLiveMatch();
    const tA = allTeams[exhibitionTeamAId] ?? TEAMS_2026[0]!;
    const tB =
      allTeams[exhibitionTeamBId] ??
      TEAMS_2026.find((t) => t.id !== tA.id) ??
      TEAMS_2026[1]!;
    setActiveMatchConfig({
      matchId: `exhibition-${tA.id}-${tB.id}-${Date.now()}`,
      teamA: tA,
      teamB: tB,
      bestOf: exhibitionBestOf,
      isCareerMatch: false,
      userSide: 'A',
      upperBracketAdvantageTeamA: false,
      bpCompleted: false,
    });
  };

  const handleCompleteBP = (bpRes: PreMatchBPResult) => {
    if (activeMatchConfig && bpRes.mapOrder.every(id=>!hasTacticalLayout(id))) {
      setScoreOnlyDraft({matchId:activeMatchConfig.matchId,draft:bpRes});
      return;
    }
    handleUnlockAudio();
    setActiveMatchConfig((prev) =>
      prev
        ? {
            ...prev,
            bpCompleted: true,
            mapOrder: bpRes.mapOrder,
            mapDrafts: bpRes.mapDrafts,
            userSide: bpRes.controlledSide,
          }
        : prev,
    );
  };

  const handleConfirmMatchEnd = () => {
    const sim = simRef.current;
    if (!sim || !activeMatchConfig) return;
    setActiveReplayClip(null);
    highlightRecorderRef.current.reset();
    setHighlights([]);
    if (activeMatchConfig.isCareerMatch && onFinishCareerMatch) {
      const snap = sim.getSnapshot();
      onFinishCareerMatch(
        activeMatchConfig.matchId,
        sim.getSeriesMapResults(),
        snap.heatmapPoints,
      );
      return;
    }
    clearActiveLiveMatch(activeMatchConfig.matchId);
    setActiveMatchConfig(null);
  };

  const teamOptions = useMemo(
    () => Object.values(allTeams).sort((a, b) => a.name.localeCompare(b.name)),
    [allTeams],
  );

  const currentBannerHighlights = useMemo(() => {
    if (!snapshot?.lastRoundBanner) return undefined;
    const roundClips = highlights.filter(
      (h) =>
        h.mapIndex === snapshot.bo3.currentMapIndex &&
        h.roundNumber === snapshot.lastRoundBanner!.roundNumber,
    );
    if (roundClips.length === 0) return undefined;
    return roundClips.map((h) => ({
      heroHandle: h.heroHandle,
      label: formatHighlightBadgeLabel(h.type, h.clutchVsCount),
    }));
  }, [highlights, snapshot?.bo3.currentMapIndex, snapshot?.lastRoundBanner]);

  // ============================================================================
  // Pre-Match BO3 / BO5 BP & Agent Draft Stage
  // ============================================================================
  if (activeMatchConfig && !activeMatchConfig.bpCompleted && scoreOnlyDraft?.matchId === activeMatchConfig.matchId) {
    const {draft}=scoreOnlyDraft;
    const missing=draft.mapOrder.filter(id=>!hasTacticalLayout(id));
    return <section className="mx-auto my-5 max-w-3xl space-y-3 p-4">
      {poolInfo}
      <div className="circuit-panel space-y-3 p-5">
        <h2 className="vct-display text-xl">选图完成 · 比分模拟</h2>
        <p>{missing.map(id=>MAPS_BY_ID[id].nameZh).join('、')}没有战术画面。不换图，按你选的顺序和先攻方模拟全场比分；特工选择不参与比分模型。</p>
        <ol className="list-inside list-decimal">{draft.mapDrafts.map(d=><li key={d.mapId}>{MAPS_BY_ID[d.mapId].nameZh} · {d.startingAttackSide==='A'?activeMatchConfig.teamA.shortName:activeMatchConfig.teamB.shortName} 先攻</li>)}</ol>
        <button type="button" className="circuit-cta mr-3 min-h-11 px-4" onClick={()=>{
          const result=simulateSeriesResult(activeMatchConfig.teamA,activeMatchConfig.teamB,activeMatchConfig.bestOf,Math.random,{
            mapPool, mapDrafts:draft.mapDrafts, upperBracketAdvantageTeamA:activeMatchConfig.upperBracketAdvantageTeamA,
          });
          onFinishCareerMatch?.(activeMatchConfig.matchId,result.mapResults,[]);
        }}>按选图模拟比分</button>
        <button type="button" className="circuit-link min-h-11" onClick={()=>setScoreOnlyDraft(null)}>重新选图</button>
        <button type="button" className="circuit-link min-h-11" onClick={onExitToCareer}>返回赛季</button>
      </div>
    </section>;
  }
  if (activeMatchConfig && !activeMatchConfig.bpCompleted) {
    return (
      <>
      {poolInfo}
      <PreMatchBPStage
        key={activeMatchConfig.matchId + ':' + (mapPool?.join(',') ?? 'preview')}
        mapPool={mapPool}
        matchId={activeMatchConfig.matchId}
        teamA={activeMatchConfig.teamA}
        teamB={activeMatchConfig.teamB}
        bestOf={activeMatchConfig.bestOf}
        userSide={activeMatchConfig.userSide}
        upperBracketAdvantageTeamA={
          activeMatchConfig.upperBracketAdvantageTeamA
        }
        onComplete={handleCompleteBP}
        onCancel={() => {
          if (activeMatchConfig.isCareerMatch && onExitToCareer) {
            onExitToCareer();
          } else {
            setActiveMatchConfig(null);
          }
        }}
      />
      </>
    );
  }

  // ============================================================================
  // Standalone Exhibition Match Picker (when opened directly without scheduleMatch)
  // ============================================================================
  if (!activeMatchConfig || !snapshot) {
    const previewA = allTeams[exhibitionTeamAId] ?? TEAMS_2026[0]!;
    const previewB = allTeams[exhibitionTeamBId] ?? TEAMS_2026[1]!;

    return (
      <div className="broadcast-grid-bg min-h-[calc(100vh-52px)] px-4 py-8 sm:px-8">
        <div className="mx-auto max-w-4xl space-y-6">
          <div className="circuit-banner p-5 sm:p-7">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-white/10 pb-5">
              <div>
                <div className="circuit-eyebrow">
                  <span aria-hidden="true" className="signal-line" />
                  <Radio className="h-3.5 w-3.5 text-[#FF4655]" />
                  <span>模拟赛事转播</span>
                </div>
                <h1 className="vct-display mt-2 text-2xl tracking-wide text-white sm:text-3xl">
                  自由焦点战直播间
                </h1>
                <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                  无需等待赛程推进，任选 48 支 VCT 2026 现役战队立即开启 60fps 真实战术 AI 对决。
                </p>
              </div>
              {onExitToCareer && (
                <button
                  type="button"
                  onClick={onExitToCareer}
                  className="flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/[0.04] px-3 py-1.5 text-xs font-bold text-slate-300 transition hover:border-white/25 hover:bg-white/[0.08] hover:text-white"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  <span>返回赛事中心</span>
                </button>
              )}
            </div>

            {/* Matchup Configurator */}
            <div className="mt-6 grid grid-cols-1 items-center gap-4 md:grid-cols-11">
              <div className="vct-inset space-y-2.5 rounded-xl border-t-2 border-t-[#FF4655] p-4 md:col-span-5">
                <label className="vct-section-label block text-[#FF8A94]">
                  TEAM A · 上半场先攻
                </label>
                <div className="flex items-center gap-3">
                  <TeamBadge team={previewA} size="md" />
                  <select
                    value={exhibitionTeamAId}
                    onChange={(e) => setExhibitionTeamAId(e.target.value)}
                    className="min-w-0 w-full rounded-lg border border-white/15 bg-[#111822] px-3 py-2 text-sm font-bold text-white transition hover:border-white/25"
                  >
                    {teamOptions.map((t) => (
                      <option key={`sel-a-${t.id}`} value={t.id}>
                        [{t.region}] {t.shortName} · {t.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-1.5 border-t border-white/[0.07] pt-2 text-[10px] text-slate-400">
                  {previewA.transferNotes ? (
                    <span className="rounded bg-[#FF4655]/15 px-1.5 py-0.5 font-medium text-[#FF8A94]">
                      {previewA.transferNotes}
                    </span>
                  ) : (
                    <span className="font-mono text-slate-500">{previewA.region}</span>
                  )}
                  <span className="font-mono text-slate-300 tabular-nums">
                    攻 {previewA.attackRating} / 防 {previewA.defenseRating}
                  </span>
                </div>
              </div>

              <div className="flex flex-col items-center justify-center gap-1.5 md:col-span-1">
                <Swords className="h-5 w-5 text-slate-400" />
                <span className="vct-display text-sm tracking-widest text-slate-400">VS</span>
              </div>

              <div className="vct-inset space-y-2.5 rounded-xl border-t-2 border-t-[#00E5CC] p-4 md:col-span-5">
                <label className="vct-section-label block text-[#00E5CC]">
                  TEAM B · 上半场先守
                </label>
                <div className="flex items-center gap-3">
                  <TeamBadge team={previewB} size="md" />
                  <select
                    value={exhibitionTeamBId}
                    onChange={(e) => setExhibitionTeamBId(e.target.value)}
                    className="min-w-0 w-full rounded-lg border border-white/15 bg-[#111822] px-3 py-2 text-sm font-bold text-white transition hover:border-white/25"
                  >
                    {teamOptions.map((t) => (
                      <option
                        key={`sel-b-${t.id}`}
                        value={t.id}
                        disabled={t.id === exhibitionTeamAId}
                      >
                        [{t.region}] {t.shortName} · {t.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-1.5 border-t border-white/[0.07] pt-2 text-[10px] text-slate-400">
                  {previewB.transferNotes ? (
                    <span className="rounded bg-[#00E5CC]/12 px-1.5 py-0.5 font-medium text-[#7CEEE0]">
                      {previewB.transferNotes}
                    </span>
                  ) : (
                    <span className="font-mono text-slate-500">{previewB.region}</span>
                  )}
                  <span className="font-mono text-slate-300 tabular-nums">
                    攻 {previewB.attackRating} / 防 {previewB.defenseRating}
                  </span>
                </div>
              </div>
            </div>

            {/* Best Of + Launch */}
            <div className="mt-6 flex flex-wrap items-center justify-between gap-4 border-t border-white/10 pt-5">
              <div className="flex items-center gap-2.5">
                <span className="vct-section-label text-slate-400">赛制 FORMAT</span>
                <div className="vct-inset flex items-center gap-1 rounded-lg p-1">
                  {([3, 5] as const).map((bo) => (
                    <button
                      key={bo}
                      type="button"
                      onClick={() => setExhibitionBestOf(bo)}
                      className={`rounded-md px-3.5 py-1 font-mono text-xs font-black transition ${
                        exhibitionBestOf === bo
                          ? 'bg-[#FF4655] text-white'
                          : 'text-slate-400 hover:bg-white/5 hover:text-white'
                      }`}
                    >
                      BO{bo}
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="button"
                onClick={handleLaunchExhibition}
                data-testid="launch-live-match-btn"
                className="circuit-cta flex items-center gap-2 px-6 py-2.5 text-sm"
              >
                <Radio className="h-4 w-4" />
                <span>进入赛前 BP 舞台 · 开赛</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ============================================================================
  // Active VCT Official Broadcast Screen
  // ============================================================================
  const teamAPlayers = snapshot.players.filter((p) => p.teamSide === 'A');
  const teamBPlayers = snapshot.players.filter((p) => p.teamSide === 'B');
  const controlledSide = snapshot.controlledSide;
  const controlledTeam =
    controlledSide === 'A' ? snapshot.teamA : snapshot.teamB;
  const controlledPlayers =
    controlledSide === 'A' ? teamAPlayers : teamBPlayers;
  const timeoutsLeft =
    controlledSide === 'A'
      ? snapshot.timeout.teamATimeoutsLeft
      : snapshot.timeout.teamBTimeoutsLeft;
  const selectedCoachPlayer = controlledPlayers.find(
    (p) => p.playerId === selectedCoachPlayerId && p.alive,
  );
  const pingTargetLabel = selectedCoachPlayer
    ? selectedCoachPlayer.handle
    : '全队';

  const povPlayer =
    (snapshot.povPlayerId && snapshot.playersById[snapshot.povPlayerId]) ||
    snapshot.players[0] ||
    null;
  const povTeam =
    povPlayer?.teamSide === 'A' ? snapshot.teamA : snapshot.teamB;
  const latestComment = snapshot.commentaryFeed[0];

  return (
    <div
      className="broadcast-grid-bg min-h-[calc(100vh-52px)] px-3 pt-3.5 pb-4 sm:px-5"
      onMouseDown={handleUnlockAudio}
    >
      {/* 1vN Clutch Screen Edge Glow & Banner */}
      <ClutchOverlay clutchState={snapshot.round.clutchState} />

      {/* Tactical Board Toast Notification */}
      {tacticalNotice && (
        <div
          data-testid="tactical-board-toast"
          className="pointer-events-none fixed top-16 right-6 z-40 rounded-lg border border-white/15 border-l-2 border-l-[#00E5CC] bg-[#0D141F]/95 px-4 py-2 text-xs font-bold text-[#7CEEE0] shadow-xl backdrop-blur-md"
        >
          {tacticalNotice}
        </div>
      )}

      <div className="mx-auto max-w-[1440px] space-y-3">
        {/* Top Official VCT Broadcast Header */}
        <BroadcastHeader
          teamA={snapshot.teamA}
          teamB={snapshot.teamB}
          map={snapshot.map}
          bo3={snapshot.bo3}
          round={snapshot.round}
          teamARounds={snapshot.teamARounds}
          teamBRounds={snapshot.teamBRounds}
          timeout={snapshot.timeout}
        />
        {poolInfo}

        {/* Buy Phase Detailed Purchase Manifest Panel */}
        {snapshot.phase === 'BUY_PHASE' && (
          <BuyPhasePanel
            teamA={snapshot.teamA}
            teamB={snapshot.teamB}
            round={snapshot.round}
            teamAPlayers={teamAPlayers}
            teamBPlayers={teamBPlayers}
            paused={paused}
            povPlayerId={snapshot.povPlayerId}
            controlledSide={controlledSide}
            coachBuyOrder={snapshot.coachBuyOrder}
            onSetCoachBuyOrder={handleSetCoachBuyOrder}
            onSelectPov={handleSelectPov}
            onSkipBuyPhase={handleSkipBuyPhase}
          />
        )}

        {/* Main 3-Column Broadcast Arena: Left 5v5 | Center Tactical Map | Right 5v5 */}
        <div className="grid grid-cols-1 items-start gap-3 lg:grid-cols-12">
          {/* Left Team A 5v5 Sidebar */}
          <div className="order-2 lg:order-1 lg:col-span-3">
            <TeamRosterSidebar
              team={snapshot.teamA}
              side="A"
              players={teamAPlayers}
              attackingSide={snapshot.round.attackingSide}
              povPlayerId={snapshot.povPlayerId}
              manualPovOverride={snapshot.manualPovOverride}
              isControlledSide={controlledSide === 'A'}
              selectedCoachPlayerId={selectedCoachPlayerId}
              onSelectCoachPlayer={setSelectedCoachPlayerId}
              onSelectPov={handleSelectPov}
              onUnlockPov={handleResetAutoDirector}
            />
          </div>

          {/* Center PixiJS 2D Tactical Broadcast Feed + Overlays */}
          <div className="order-1 lg:order-2 lg:col-span-6">
            <div className="relative">
              {snapshot.map.scoreOnly ? <p className="circuit-panel p-5">{snapshot.map.nameZh} · 仅比分模拟</p> : <TacticalMap
                map={snapshot.map}
                players={snapshot.players}
                activeUtilities={snapshot.activeUtilities}
                droppedWeapons={snapshot.droppedWeapons}
                tacticalMarkers={snapshot.tacticalMarkers}
                tracers={snapshot.tracers}
                damagePopups={snapshot.damagePopups}
                povPlayerId={snapshot.povPlayerId}
                attackingSide={snapshot.round.attackingSide}
                teamAColor="#FF4655"
                teamBColor="#00E5CC"
                spikePlanted={snapshot.round.spikePlanted}
                spikePosition={snapshot.round.spikePosition}
                defuseProgress={snapshot.round.defuseProgress ?? 0}
                isFakeDefuse={snapshot.round.isFakeDefuse ?? false}
                isBuyPhase={snapshot.phase === 'BUY_PHASE'}
                showCallouts={showCallouts}
                showTelestrator={showTelestrator}
                telestratorRoutes={snapshot.telestratorRoutes}
                cameraDirectorEnabled={cameraDirectorEnabled}
                cameraManualPovLocked={snapshot.manualPovOverride}
                roundPhase={snapshot.phase}
                roundNumber={snapshot.round.roundNumber}
                roundElapsedSec={snapshot.round.roundElapsedSec ?? 0}
                killFeed={snapshot.killFeed}
                simSpeed={simSpeed}
                paused={paused}
                pingModeEnabled={pingModeEnabled}
                pingTargetLabel={pingTargetLabel}
                onMapClick={handleMapClick}
                onPlayerClick={handleSelectPov}
              />}

              <div className="pointer-events-none absolute top-3 right-3 z-20 max-w-[90%]">
                <RoundKillFeedOverlay
                  mapIndex={snapshot.bo3.currentMapIndex}
                  roundNumber={snapshot.round.roundNumber}
                  attackingSide={snapshot.round.attackingSide}
                  killFeed={snapshot.killFeed}
                />
              </div>

              {/* Bottom-Left POV Player Focus Card */}
              <div className="pointer-events-none absolute bottom-3 left-3 z-20 w-72 max-w-[85%] sm:w-80">
                <PovFocusCard
                  player={povPlayer}
                  team={povTeam}
                  attackingSide={snapshot.round.attackingSide}
                  manualOverride={snapshot.manualPovOverride}
                  onResetAutoDirector={handleResetAutoDirector}
                />
              </div>

              {/* Round End, Barrier Drop & Halftime Side-Swap Banners */}
              <BarrierDropBannerOverlay banner={snapshot.round.barrierDropBanner} />
              <SideSwapBannerOverlay banner={snapshot.round.sideSwapBanner} />
              <RoundBannerOverlay
                banner={snapshot.lastRoundBanner}
                highlightTags={currentBannerHighlights}
              />
            </div>
          </div>

          {/* Right Team B 5v5 Sidebar */}
          <div className="order-3 lg:col-span-3">
            <TeamRosterSidebar
              team={snapshot.teamB}
              side="B"
              players={teamBPlayers}
              attackingSide={snapshot.round.attackingSide}
              povPlayerId={snapshot.povPlayerId}
              manualPovOverride={snapshot.manualPovOverride}
              isControlledSide={controlledSide === 'B'}
              selectedCoachPlayerId={selectedCoachPlayerId}
              onSelectCoachPlayer={setSelectedCoachPlayerId}
              onSelectPov={handleSelectPov}
              onUnlockPov={handleResetAutoDirector}
            />
          </div>
        </div>

        {/* Live Coach Console (Zero Map Occlusion, Controls Only User's Team) */}
        <CoachConsole
          controlledTeam={controlledTeam}
          controlledSide={controlledSide}
          attackingSide={snapshot.round.attackingSide}
          phase={snapshot.phase}
          roundNumber={snapshot.round.roundNumber}
          map={snapshot.map}
          players={controlledPlayers}
          coachBuyOrder={snapshot.coachBuyOrder}
          nextRoundBuyOrder={snapshot.nextRoundBuyOrder}
          teamTactic={snapshot.teamTactic}
          timeoutsLeft={timeoutsLeft}
          selectedTargetPlayerId={
            selectedCoachPlayer ? selectedCoachPlayer.playerId : null
          }
          pingModeEnabled={pingModeEnabled}
          tacticalMarkers={snapshot.tacticalMarkers}
          customPlaybooks={customPlaybooks}
          onSetBuyOrder={handleSetCoachBuyOrder}
          onSetTeamTactic={handleSetTeamTactic}
          onSelectTargetPlayer={setSelectedCoachPlayerId}
          onSetPlayerMicro={handleSetPlayerMicro}
          onTogglePingMode={() => setPingModeEnabled((v) => !v)}
          onClearMarkers={() => {
            simRef.current?.clearTacticalMarkers(controlledSide);
            syncImmediate();
          }}
          onRequestTimeout={handleRequestTacticalTimeout}
          onSavePlaybook={(pb) => {
            const saved = savePlaybook(pb);
            showBoardNotice(`📋 已保存绝活战术：【${saved.name}】`);
          }}
          onInvokePlaybook={handleInvokePlaybook}
          onDeletePlaybook={deletePlaybook}
        />

        {/* Bottom VCT Live Commentary Ticker & Broadcast Director Controls */}
        <div className="circuit-panel p-3.5">
          {/* Commentary Ticker Row */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] pb-2.5">
            <div className="flex min-w-0 flex-1 items-center gap-2.5">
              <span className="inline-flex shrink-0 items-center gap-1.5 rounded border border-[#FF4655]/40 bg-[#FF4655]/15 px-2 py-0.5 font-mono text-[10px] font-black tracking-wider text-[#FF8A94]">
                <MessageSquare className="h-3 w-3" />
                <span>LIVE 解说</span>
              </span>
              <p
                className={`truncate text-xs font-semibold sm:text-sm ${
                  latestComment?.importance === 'highlight'
                    ? 'text-amber-200'
                    : 'text-slate-200'
                }`}
                data-testid="live-commentary-ticker"
              >
                {latestComment?.text ?? '比赛准备就绪，等待导播信号...'}
              </p>
            </div>

            <button
              type="button"
              onClick={() => setCommentaryExpanded((v) => !v)}
              className="flex shrink-0 items-center gap-1 rounded-md border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[11px] font-semibold text-slate-300 transition hover:border-white/20 hover:bg-white/[0.08] hover:text-white"
            >
              <span>解说记录 ({snapshot.commentaryFeed.length})</span>
              {commentaryExpanded ? (
                <ChevronDown className="h-3.5 w-3.5" />
              ) : (
                <ChevronUp className="h-3.5 w-3.5" />
              )}
            </button>
          </div>

          {commentaryExpanded && (
            <div className="vct-inset my-2.5 max-h-40 space-y-1.5 overflow-y-auto rounded-lg p-2.5 text-xs">
              {snapshot.commentaryFeed.map((item) => (
                <div
                  key={item.id}
                  className={`flex items-start gap-2 ${
                    item.importance === 'highlight'
                      ? 'font-bold text-amber-200'
                      : 'text-slate-300'
                  }`}
                >
                  <span className="shrink-0 font-mono text-[10px] text-slate-500 tabular-nums">
                    [R{item.roundNumber} · {item.timestampSec.toFixed(0)}s]
                  </span>
                  <span>{item.text}</span>
                </div>
              ))}
            </div>
          )}

          {/* Broadcast Controls Toolbar */}
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              {onExitToCareer && (
                <button
                  type="button"
                  data-testid="exit-to-career-btn"
                  onClick={() => {
                    const sim = simRef.current;
                    if (sim && activeMatchConfig) {
                      const exported = sim.exportResumeState(
                        activeMatchConfig.isCareerMatch,
                      );
                      if (exported) {
                        saveActiveLiveMatch(exported);
                      }
                    }
                    onExitToCareer();
                  }}
                  className="flex items-center gap-1.5 rounded-lg border border-white/12 bg-white/[0.04] px-3 py-1.5 text-xs font-semibold text-slate-300 transition hover:border-white/25 hover:bg-white/[0.08] hover:text-white"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  <span>回大厅</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleTogglePause}
                data-testid="pause-toggle-btn"
                className={`flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-black transition ${
                  paused
                    ? 'bg-emerald-500 text-[#080C12] hover:bg-emerald-400'
                    : 'border border-amber-400/40 bg-amber-400/12 text-amber-200 hover:bg-amber-400/20'
                }`}
              >
                {paused ? (
                  <>
                    <Play className="h-3.5 w-3.5 fill-current" />
                    <span>继续比赛</span>
                  </>
                ) : (
                  <>
                    <Pause className="h-3.5 w-3.5" />
                    <span>暂停</span>
                  </>
                )}
              </button>

              {/* Speed Controls */}
              <div className="vct-inset flex items-center gap-1 rounded-lg p-1">
                {SIM_SPEEDS.map((spd) => (
                  <button
                    key={`spd-${spd}`}
                    type="button"
                    data-testid={`speed-btn-${spd}`}
                    onClick={() => handleSpeedChange(spd)}
                    className={`rounded px-2 py-0.5 font-mono text-[11px] font-black transition ${
                      simSpeed === spd
                        ? 'bg-[#00E5CC] text-[#080C12]'
                        : 'text-slate-400 hover:bg-white/5 hover:text-white'
                    }`}
                  >
                    {spd}x
                  </button>
                ))}
              </div>


              {/* Telestrator Toggle */}
              <button
                type="button"
                onClick={() => setShowTelestrator((v) => !v)}
                className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-bold transition ${
                  showTelestrator
                    ? 'border-amber-400/45 bg-amber-400/12 text-amber-200'
                    : 'border-white/10 bg-white/[0.03] text-slate-400 hover:text-slate-200'
                }`}
              >
                <Route className="h-3.5 w-3.5" />
                <span>战术线路 {showTelestrator ? 'ON' : 'OFF'}</span>
              </button>

              {/* Map Callouts Toggle */}
              <button
                type="button"
                onClick={() => setShowCallouts((v) => !v)}
                data-testid="callouts-toggle"
                className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-bold transition ${
                  showCallouts
                    ? 'border-sky-400/45 bg-sky-400/12 text-sky-200'
                    : 'border-white/10 bg-white/[0.03] text-slate-400 hover:text-slate-200'
                }`}
              >
                <span>报点 {showCallouts ? 'ON' : 'OFF'}</span>
              </button>

              {/* Camera Director Toggle */}
              <button
                type="button"
                onClick={() => setCameraDirectorEnabled((v) => !v)}
                data-testid="camera-director-toggle"
                className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-bold transition ${
                  cameraDirectorEnabled
                    ? 'border-[#00E5CC]/45 bg-[#00E5CC]/12 text-[#7CEEE0]'
                    : 'border-white/10 bg-white/[0.03] text-slate-400 hover:text-slate-200'
                }`}
              >
                <Video className="h-3.5 w-3.5" />
                <span>镜头导演 {cameraDirectorEnabled ? 'ON' : 'OFF'}</span>
              </button>

              {highlights.length > 0 && (
                <span
                  data-testid="live-highlight-count-badge"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/45 bg-amber-400/15 px-2.5 py-1.5 font-mono text-[11px] font-black text-amber-300"
                >
                  <Film className="h-3.5 w-3.5" />
                  <span>精彩回放 · {highlights.length}</span>
                </span>
              )}
            </div>

            {/* Right: Audio & Fast-Forward Controls */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="vct-inset flex items-center gap-2 rounded-lg px-2.5 py-1">
                <button
                  type="button"
                  onClick={handleToggleMute}
                  className="text-slate-300 transition hover:text-white"
                  title={muted ? '开启直播音效' : '静音'}
                >
                  {muted ? (
                    <VolumeX className="h-4 w-4 text-rose-400" />
                  ) : (
                    <Volume2 className="h-4 w-4 text-[#00E5CC]" />
                  )}
                </button>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={muted ? 0 : volume}
                  onChange={(e) => handleVolumeChange(Number(e.target.value))}
                  className="w-16 accent-[#00E5CC]"
                  aria-label="音效音量"
                />
              </div>

              {snapshot.phase === 'BUY_PHASE' && (
                <button
                  type="button"
                  onClick={handleSkipBuyPhase}
                  data-testid="skip-buy-btn"
                  className="flex items-center gap-1.5 rounded-lg border border-cyan-400/45 bg-cyan-500/15 px-3 py-1.5 text-xs font-bold text-cyan-200 transition hover:bg-cyan-500/25"
                >
                  <SkipForward className="h-3.5 w-3.5" />
                  <span>跳过备战</span>
                </button>
              )}

              <button
                type="button"
                onClick={handleFastForwardRound}
                data-testid="skip-round-btn"
                className="flex items-center gap-1.5 rounded-lg border border-[#00E5CC]/35 bg-[#00E5CC]/12 px-3 py-1.5 text-xs font-bold text-[#7CEEE0] transition hover:bg-[#00E5CC]/22"
              >
                <SkipForward className="h-3.5 w-3.5" />
                <span>跳完本回合</span>
              </button>

              <button
                type="button"
                onClick={handleFastForwardMap}
                data-testid="skip-map-btn"
                className="circuit-cta flex items-center gap-1.5 px-3.5 py-1.5 text-xs"
              >
                <FastForward className="h-3.5 w-3.5" />
                <span>跳完本图</span>
              </button>
            </div>
          </div>
        </div>

        {/* Tactical Timeout 4-Choose-1 Broadcast Modal */}
        {snapshot.phase === 'TACTICAL_TIMEOUT' &&
          snapshot.timeout.activeTimeoutTeam && (
            <TacticalTimeoutModal
              team={
                snapshot.timeout.activeTimeoutTeam === 'A'
                  ? snapshot.teamA
                  : snapshot.teamB
              }
              side={snapshot.timeout.activeTimeoutTeam}
              timeoutsLeft={
                snapshot.timeout.activeTimeoutTeam === 'A'
                  ? snapshot.timeout.teamATimeoutsLeft
                  : snapshot.timeout.teamBTimeoutsLeft
              }
              roundNumber={snapshot.round.roundNumber}
              onSelectBuff={handleApplyTimeoutBuff}
            />
          )}

      {/* Post-Match MVP & Scoreboard Modal */}
      {snapshot.phase === 'MATCH_END' && (
        <PostMatchSummaryModal
          teamA={snapshot.teamA}
          teamB={snapshot.teamB}
          bo3={snapshot.bo3}
          mapScoreRecords={snapshot.mapScoreRecords}
          seriesTotals={snapshot.seriesTotals}
          isCareerMatch={activeMatchConfig.isCareerMatch}
          highlights={highlights}
          onWatchHighlight={setActiveReplayClip}
          onConfirmAndReturn={handleConfirmMatchEnd}
          onRematch={
            activeMatchConfig.isCareerMatch
              ? undefined
              : () =>
                  startSimulator({
                    ...activeMatchConfig,
                    restoreState: undefined,
                  })
          }
        />
      )}

      {/* Highlight Replay Player Modal (stacks above PostMatchSummaryModal) */}
      {activeReplayClip && (
        <HighlightReplayModal
          clip={activeReplayClip}
          onClose={() => setActiveReplayClip(null)}
        />
      )}
      </div>
    </div>
  );
}
