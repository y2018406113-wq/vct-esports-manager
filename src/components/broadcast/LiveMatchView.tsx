import { managedByCoach } from '../../store/coachOffice';
import { fixtureSeed } from '../../engine/SeededRng';
import { broadcastPool, checkpointMatchesFixture, findMatchById, getActiveStageMatches, liveMatchScope, matchPoolForCareer } from '../../store/useCareerStore';
import { MatchRecovery } from './MatchErrorBoundary';
import { matchPlaybooks, repairMapDraft, sanitizeMatchEntryState } from '../../store/matchEntry';
import { seriesTeam } from '../../store/playerRegions';
import { careerInternationalExperience } from '../../store/internationalExperience';
import { scopeForHistoricalFixture } from '../../store/historicalMatchPool';
import type { ActiveChallengersMatch } from '../../store/challengersLive';
import { resolveVctMapPool } from '../../data/eras/vctMapPools';
import type { ReactNode } from 'react';
import { lazy, Suspense, useCallback, useContext, useEffect, useId, useMemo, useRef, useState } from 'react';
import './MatchdayArena.css';
import {
  ArrowLeft,
  ClipboardList,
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
  type ReplayObservation,
  type SimulationSnapshot,
} from '../../engine';
import { useCareerStore, useMatchStore } from '../../store';
import type {
  CoachBuyOrder,
  CoachPlan,
  CoachMapNote,
  HeatmapKillPoint,
  MapId,
  MatchPreparation,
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
  WhiteboardPlan,
} from '../../types';
import { PreMatchBPStage, type PreMatchBPResult } from '../bp';
import { LiveArenaMap, preferredArenaView } from '../canvas/LiveArenaMap';
import { followSeat } from '../canvas/holo/pov';
import { CoachConsole } from '../coach/CoachConsole';
import { MatchNotebook, reasonName, withNotes } from '../coach/matchday';
import { useCoachDialog } from '../lobby/useCoachDialog';
import { TeamBadge } from '../lobby/TeamBadge';
import { rivalries } from '../../store/rivalryIndex';
import { sameClub } from '../../store/chronicleFacts';
import { matchStakes,recentMulti } from './matchStakes';
import { QuickBench, MatchStrip, resolveQuickChoice } from './QuickBench';
import { BroadcastHeader } from './BroadcastHeader';
import { BroadcastTrendPanel } from './BroadcastTrendPanel';
import { BuyPhasePanel } from './BuyPhasePanel';
import { CoachControlDialog } from './CoachControlDialog';
import { halfOpeningKey, openingRegion, readHalfOpening } from '../../engine/OpeningSetup';
import type { CoachBoard } from '../../engine/CoachControl';
import type { WhiteboardState } from '../../engine/TacticalWhiteboard';
import { TacticalWhiteboardDialog } from './TacticalWhiteboardDialog';
import { HighlightReplayModal } from './HighlightReplayModal';
import { BroadcastMix, directorFeed, streak, turningClip } from './director';
import { LiveKillFeedDock } from './KillFeedOverlay';
import { PostMatchSummaryModal } from './PostMatchSummaryModal';
import { PovFocusCard } from './PovFocusCard';
import {
  BarrierDropBannerOverlay,
  RoundBannerOverlay,
  SideSwapBannerOverlay,
} from './RoundAndClutchOverlays';
import { TeamRosterSidebar } from './TeamRosterSidebar';

const TacticalTimeoutModal=lazy(()=>import('../coach/TacticalTimeoutModal').then(m=>({default:m.TacticalTimeoutModal})));

export interface IndependentSession {
  // Exhibition-only authoritative transport; the renderer never constructs a local simulator.
  remote?: {
    subscribe: (publish:(snapshot:SimulationSnapshot,cues:import('../../engine/SimulationLoop').SimAudioCue[])=>void)=>()=>void;
    voteSpeed:(speed:1|2)=>void;
  };
  rules?: import('../../engine/SimulationLoop').MatchRules;
  config: ActiveMatchConfig;
  scout?: import('../../engine/BPEngine').BpScoutTarget;
  firstBan: TeamSide;
  preparation?: MatchPreparation;
  saveDraft: (scope: string, draft?: MatchPreparation) => Promise<boolean>;
  checkpoint: (live: SerializedLiveMatchState) => void;
  finish: (snapshot: SimulationSnapshot) => void;
  observe?: (frame: ReplayObservation, source: 'live' | 'skip') => void;
  audio: typeof sharedAudioEngine;
  mute: (muted: boolean) => void;
  matchStore: typeof useMatchStore;
}

export interface LiveMatchViewProps {
  session?: IndependentSession;
  resultFooter?: ReactNode;
  broadcastSlot?: ReactNode;
  scheduleMatch?: ScheduleMatch | null;
  challengers?: ActiveChallengersMatch;
  onDraftChange?: (dirty: boolean) => void;
  onFinishCareerMatch?: (
    matchId: string,
    mapResults: MapScoreRecord[],
    heatmapPoints: HeatmapKillPoint[],
    source?: 'simulated',
  ) => boolean;
  onExitToCareer?: () => void;
}

interface ActiveMatchConfig {
  bansBySide?:import('../../types').SeriesMapBans;
  matchId: string;
  teamA: Team;
  teamB: Team;
  bestOf: 1 | 3 | 5;
  isCareerMatch: boolean;
  userSide: TeamSide;
  upperBracketAdvantageTeamA: boolean;
  bpCompleted: boolean;
  mapOrder?: MapId[];
  mapDrafts?: MatchMapDraftConfig[];
  coachNotes?: CoachMapNote[];
  restoreState?: SerializedLiveMatchState;
}

const SIM_SPEEDS: SimSpeed[] = [0.5, 1, 2, 4];
type SkipMode = 'map' | 'round' | 'takeover' | null;

export function LiveMatchView(props: LiveMatchViewProps) {
  if (props.session) return <NativeLiveMatchView key={props.session.config.matchId} {...props} />;
  const sidecar = props.challengers;
  if (sidecar) return (
    <div data-testid="challengers-live-desk">
      <div className="mx-auto flex max-w-[1440px] flex-wrap gap-2 px-4 pt-4 text-sm text-muted">
        <strong className="text-info">次级联赛实况 · {sidecar.fixture.region}</strong>
        <span>可返回次级联赛，局内续赛从当前回合准备阶段恢复。</span>
      </div>
      <NativeLiveMatchView key={sidecar.scope} {...props} scheduleMatch={sidecar.fixture} mapPool={sidecar.mapPool} />
    </div>
  );
  return <CareerLiveMatchView {...props} />;
}

function CareerLiveMatchView(props: LiveMatchViewProps) {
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
  if (fixture?.status === 'COMPLETED') return (
    <section role="status" className="mx-auto max-w-3xl space-y-3 p-5">
      <p>本场已结束，可返回赛程查看赛果。</p>
      <button type="button" className="circuit-link min-h-11" onClick={props.onExitToCareer}>返回赛季</button>
    </section>
  );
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
    <details aria-label="本场历史图池" className="mx-auto w-full max-w-[1440px] border-y border-line px-1 py-2 text-caption text-muted">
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
  const requested = props.scheduleMatch;
  const matchKey = requested ? `${requested.id}:${requested.teamAId}:${requested.teamBId}:${requested.bestOf}` : 'direct';
  return <NativeLiveMatchView key={matchKey} {...props} mapPool={pool.kind === 'ready' ? pool.maps : undefined} poolInfo={info} broadcastFixture={fixture??undefined} />;
}

function NativeLiveMatchView({
  scheduleMatch = null, session, resultFooter, broadcastSlot,
  challengers,
  onDraftChange,
  onFinishCareerMatch,
  onExitToCareer,
  mapPool, poolInfo, broadcastFixture,
}: LiveMatchViewProps & { mapPool?: readonly MapId[]; poolInfo?: ReactNode; broadcastFixture?:ScheduleMatch }) {
  const remote=session?.remote;
  const {fail:matchFailed}=useContext(MatchRecovery);
  const careerTeams = useCareerStore((s) => s.teams);
  const [scoreOnlyDraft,setScoreOnlyDraft] = useState<{matchId:string; draft:PreMatchBPResult} | null>(null);
  const userTeamId = useCareerStore((s) => s.userTeamId);
  const contextFixture=broadcastFixture??scheduleMatch;
  const rivalry=useMemo(()=>{
    if(!contextFixture||!userTeamId)return;
    const foe=contextFixture.teamAId===userTeamId?contextFixture.teamBId:contextFixture.teamBId===userTeamId?contextFixture.teamAId:null;
    if(!foe)return;
    return rivalries(useCareerStore.getState(),userTeamId).find(r=>sameClub(r.id,foe)&&r.heat>=30);
  },[contextFixture,userTeamId]);
  const careerBooks = useCareerStore((s) => s.customPlaybooks);
  const saveCareerBook = useCareerStore((s) => s.savePlaybook);
  const deleteCareerBook = useCareerStore((s) => s.deletePlaybook);
  const [localBooks, setLocalBooks] = useState<TacticalPlaybook[]>([]);
  const savedPlaybooks = session ? localBooks : careerBooks;
  const savePlaybook: typeof saveCareerBook = !session ? saveCareerBook : input => {
    const book = {...input, id: input.id ?? String(Date.now())};
    setLocalBooks(all => [...all.filter(b => b.id !== book.id), book]);
    return book;
  };
  const deletePlaybook = session ? (id:string) => setLocalBooks(all => all.filter(b => b.id !== id)) : deleteCareerBook;
  const hydrateStandalonePlaybooks = useCareerStore(
    (s) => s.hydrateStandalonePlaybooks,
  );
  const historicalSlot = useCareerStore((s) => s.historical ? s.activeSlotId ?? undefined : undefined);
  const scope = useCareerStore(liveMatchScope);
  const notebook = useRef(new MatchNotebook());
  // Presentation preference only: never enters simulation config or career state.
  const [viewDensity, setViewDensity] = useState<'full'|'simple'>(() => {
    try { return localStorage.getItem(session?'vct:ut-beta-live-view-density':'vct:live-view-density') === 'simple' ? 'simple' : 'full'; }
    catch { return 'full'; }
  });
  function toggleViewDensity() {
    const next = viewDensity === 'full' ? 'simple' : 'full';
    setViewDensity(next);
    try { localStorage.setItem(session?'vct:ut-beta-live-view-density':'vct:live-view-density', next); } catch { /* Storage may be unavailable. */ }
  }
  const [buyCollapsed, setBuyCollapsed] = useState(true);
  const [autoOpeningPause,setAutoOpeningPause]=useState(()=>{
    try{return localStorage.getItem(session?'vct:ut-beta-opening-auto-pause':'vct:opening-auto-pause')==='1'}catch{return false}
  });
  const appliedOpeningRound=useRef('');
  const toggleAutoOpeningPause=()=>{
    const next=!autoOpeningPause;setAutoOpeningPause(next);
    try{localStorage.setItem(session?'vct:ut-beta-opening-auto-pause':'vct:opening-auto-pause',next?'1':'0')}catch{}
  };
  const [coachEditor, setCoachEditor] = useState<{
    board: CoachBoard; playerId?: string; wasPaused: boolean; setupOnly?: boolean; halfKey?: string;
  } | null>(null);
  const [whiteboardEditor, setWhiteboardEditor] = useState<{ board: WhiteboardState; wasPaused: boolean } | null>(null);
  const [confirmError, setConfirmError] = useState(false);
  const persistLive = useCareerStore((s) => s.saveActiveLiveMatch);
  const removeLive = useCareerStore((s) => s.clearActiveLiveMatch);
  const persistChallengers = useCareerStore((s) => s.saveChallengersCheckpoint);
  const saveChallengersPreparation = useCareerStore((s) => s.saveChallengersPreparation);
  const challengerScope = challengers?.scope;
  const separatePreparation = useCallback((id: string, draft?: MatchPreparation) =>
    saveChallengersPreparation(id,draft), [saveChallengersPreparation]);
  const saveActiveLiveMatch = useCallback((live: SerializedLiveMatchState) => {
    const snapshot = { ...live, coachNotes: [...notebook.current.notes] };
    if (session) return session.checkpoint(snapshot);
    if (challengerScope) persistChallengers(challengerScope, snapshot);
    else persistLive(snapshot, scope);
  }, [scope, persistLive, challengerScope, persistChallengers, session]);
  const clearActiveLiveMatch = useCallback((id: string) => {
    if (!session && !challengerScope) removeLive(id, scope);
  }, [scope, removeLive, challengerScope, session]);
  const allTeams = Object.keys(careerTeams).length > 0 ? careerTeams : TEAMS_BY_ID;

  useEffect(() => {
    if (!session) hydrateStandalonePlaybooks();
  }, [hydrateStandalonePlaybooks, session]);

  const useLiveStore = session?.matchStore ?? useMatchStore;
  const mix = useRef(new BroadcastMix());
  const audio = session?.audio ?? sharedAudioEngine;

  const initMatchSession = useLiveStore((s) => s.initMatchSession);
  const applyTickSnapshot = useLiveStore((s) => s.applyTickSnapshot);
  const setStorePaused = useLiveStore((s) => s.togglePause);
  const setStoreSimSpeed = useLiveStore((s) => s.setSimSpeed);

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
      if (session) return session.config;
      if (challengers) {
        const saved = challengers.checkpoint;
        return {
          matchId: challengers.fixture.id, teamA: sanitizeMatchEntryState(saved?.teamA ?? challengers.teamA), teamB: sanitizeMatchEntryState(saved?.teamB ?? challengers.teamB),
          bestOf: challengers.fixture.bestOf, isCareerMatch: true, userSide: challengers.controlledSide,
          upperBracketAdvantageTeamA: !!challengers.fixture.upperBracketAdvantage, bpCompleted: !!saved,
          mapOrder: saved?.bo3.mapOrder, mapDrafts: saved?.mapDrafts, restoreState: saved,
        };
      }
      const state = useCareerStore.getState();
      const savedLive = state.activeLiveMatch;
      if (savedLive?.scope === scope && (!scheduleMatch || checkpointMatchesFixture(savedLive, scheduleMatch))) {
        const fixture = scheduleMatch ?? (savedLive.isCareerMatch ? findMatchById(state, savedLive.matchId) : null);
        return {
          matchId: savedLive.matchId,
          teamA: sanitizeMatchEntryState(savedLive.teamA),
          teamB: sanitizeMatchEntryState(savedLive.teamB),
          bestOf: savedLive.bestOf,
          isCareerMatch: savedLive.isCareerMatch,
          userSide: savedLive.controlledSide,
          upperBracketAdvantageTeamA: Boolean(fixture?.upperBracketAdvantage),
          bpCompleted: true,
          mapOrder: savedLive.bo3.mapOrder,
          mapDrafts: savedLive.mapDrafts,
          restoreState: savedLive,
        };
      }
      if (!scheduleMatch?.teamAId || !scheduleMatch.teamBId) return null;
      const a = allTeams[scheduleMatch.teamAId], b=allTeams[scheduleMatch.teamBId];
      if (!a || !b) return null;
      const bench=state.youthAcademy.reserves.map(r=>r.player);
      const teamA=seriesTeam(a,bench), teamB=seriesTeam(b,bench);
      return {
        matchId: scheduleMatch.id,
        teamA,
        teamB,
        bestOf: scheduleMatch.bestOf,
        isCareerMatch: true,
        userSide: scheduleMatch.teamBId === userTeamId ? 'B' : 'A',
        upperBracketAdvantageTeamA: Boolean(scheduleMatch.upperBracketAdvantage),
        bpCompleted: false,
      };
    });

  const playbookTeam=activeMatchConfig ? activeMatchConfig.userSide==='A'?activeMatchConfig.teamA:activeMatchConfig.teamB : undefined;
  const customPlaybooks=useMemo(()=>!playbookTeam?savedPlaybooks:matchPlaybooks(savedPlaybooks,playbookTeam),[savedPlaybooks,playbookTeam]);
  const simRef = useRef<MatchSimulator | null>(null);
  const skipRef = useRef<SkipMode>(null);
  const wakeSimulation = useRef<(() => void) | null>(null);
  const [quick,setQuick]=useState<{index:number;paused:boolean}>();
  const quickDialog=useCoachDialog(!!quick);
  const [skipMode, setSkipMode] = useState<SkipMode>(null);
  const changeSkip = useCallback((mode: SkipMode) => {
    skipRef.current = mode;
    setSkipMode(mode);
  }, []);
  const pauseButtonRef = useRef<HTMLButtonElement>(null);
  const coachRef = useRef<HTMLDivElement>(null);
  const [benchOpen,setBenchOpen] = useState(false);
  useEffect(()=>{
    if (benchOpen) coachRef.current?.focus({preventScroll:true});
  },[benchOpen]);
  const coachId = useId();
  const killFeedId = useId();
  const jumpToCoach = () => setBenchOpen(v=>!v);
  const backToArena = () => {
    setBenchOpen(false);
    pauseButtonRef.current?.focus({ preventScroll: true });
  };
  const highlightRecorderRef = useRef<HighlightRecorder>(new HighlightRecorder());
  const [snapshot, setSnapshot] = useState<SimulationSnapshot | null>(null);
  // POV is a presentation-only lock. Do not write the sim's director, RNG,
  // coaching target, save state or recorded highlights while following.
  const [followId, setFollowId] = useState<string | null>(null);
  const fog=remote&&snapshot?.vision==='fog';
  const povPolicy=useRef({fog:Boolean(fog),side:snapshot?.controlledSide,players:snapshot?.playersById});
  povPolicy.current={fog:Boolean(fog),side:snapshot?.controlledSide,players:snapshot?.playersById};
  // HoloMap owns a WebGL stage in an effect keyed by the callback. Keep it
  // stable across snapshots, while checking the latest server view policy.
  const remoteFollowPov=useCallback((id:string|null)=>{const policy=povPolicy.current;if(id===null||!policy.fog||policy.players?.[id]?.teamSide===policy.side)setFollowId(id)},[]);
  const followed = followId ? followSeat(fog?snapshot?.players.filter(p=>p.teamSide===snapshot.controlledSide)??[]:snapshot?.players??[], followId) : undefined;
  const followedId = followed?.playerId;
  useEffect(() => {
    if(fog&&followId&&snapshot?.playersById[followId]?.teamSide!==snapshot?.controlledSide)setFollowId(null);
    else if (followedId && followedId !== followId) setFollowId(followedId);
  }, [followedId, followId, fog, snapshot?.controlledSide]);
  const [highlights, setHighlights] = useState<HighlightClip[]>([]);
  const [lastRecordedRound, setLastRecordedRound] = useState<HighlightClip | null>(null);
  const turning = useMemo(()=>turningClip(lastRecordedRound,highlights),[lastRecordedRound,highlights]);
  const [returnPaused,setReturnPaused]=useState<boolean|null>(null);
  const [activeReplayClip, setActiveReplayClip] =
    useState<HighlightClip | null>(null);
  const [simSpeed, setSimSpeed] = useState<SimSpeed>(1);
  const [paused, setPaused] = useState(false);
  const [showCallouts, setShowCallouts] = useState(true);
  const [showKillFeed, setShowKillFeed] = useState(true);
  const [showTelestrator, setShowTelestrator] = useState(true);
  const [cameraDirectorEnabled, setCameraDirectorEnabled] = useState(true);
  const [muted, setMuted] = useState<boolean>(audio.isMuted());
  const [volume, setVolume] = useState<number>(audio.getVolume());
  const [commentaryExpanded, setCommentaryExpanded] = useState(false);
  const [pingModeEnabled, setPingModeEnabled] = useState(()=>!session && preferredArenaView()!=='holo');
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
    audio.unlock();
  }, []);

  // Initialize MatchSimulator whenever activeMatchConfig completes BP (or restore mid-match checkpoint)
  const startSimulator = useCallback(
    (cfg: ActiveMatchConfig) => {
      changeSkip(null);
      highlightRecorderRef.current.reset();
      setHighlights([]);
      setActiveReplayClip(null);
      setLastRecordedRound(null);

      const scoreOnlyMap = (mapId: MapId, side: TeamSide, rng: () => number, a:Team, b:Team) =>
        simulateSingleMapScore(a, b, mapId, rng, cfg.upperBracketAdvantageTeamA, {
          forceStartingAttackSide: side,
          ...(challengerScope?{reportSeed:fixtureSeed(career.seasonYear,cfg.matchId,a.id,b.id),captureTrainingAgents:true}:{}),
        });
      const career = useCareerStore.getState();
      const internationalExperience = cfg.isCareerMatch && !challengerScope && !cfg.restoreState
        ? careerInternationalExperience(career, getActiveStageMatches(career).find(m => m.id === cfg.matchId), cfg.teamA, cfg.teamB,cfg.mapDrafts)
        : undefined;
      const teamA=sanitizeMatchEntryState(cfg.teamA),teamB=sanitizeMatchEntryState(cfg.teamB);
      if(teamA.roster.length!==5||teamB.roster.length!==5)throw new Error('比赛需要两支队伍各有五名合法首发。');
      const sim = cfg.restoreState
        ? MatchSimulator.restore({...cfg.restoreState,teamA,teamB}, scoreOnlyMap, !!session, session?.rules)
        : new MatchSimulator({
            matchId: cfg.matchId, neutralMorale: !!session, rules:session?.rules,
            seed: session ? cfg.matchId : cfg.isCareerMatch
              ? fixtureSeed(career.seasonYear, cfg.matchId, cfg.teamA.id, cfg.teamB.id)
              : JSON.stringify(['exhibition', cfg.teamA.id, cfg.teamB.id, cfg.bestOf]),
            historicalMapPool: session || challengerScope ? undefined : broadcastPool(career, cfg.matchId, cfg.isCareerMatch),
            internationalExperience,
            teamA,
            teamB,
            bestOf: cfg.bestOf,
            mapOrder: cfg.mapOrder,
            bansBySide:cfg.bansBySide,
            mapDrafts: cfg.mapDrafts?.map(row=>repairMapDraft(row,teamA,teamB,row.mapId)),
            scoreOnlyMap,
            controlledSide: cfg.userSide,
            buyPhaseDurationSec: BUY_PHASE_DURATION_SEC,
            roundEndDurationSec: 2.8,
          });
      sim.setCareerMatchFlag(cfg.isCareerMatch);
      sim.setAutoCoachTimeout(cfg.isCareerMatch&&managedByCoach(career,'timeout'));
      simRef.current = sim;
      notebook.current = new MatchNotebook(cfg.coachNotes, cfg.restoreState);
      const snap = notebook.current.read(sim);
      setBuyCollapsed(true);
      setCoachEditor(null);
      setConfirmError(false);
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

      const resumePayload = sim.exportSessionState(cfg.isCareerMatch);
      if (resumePayload) {
        saveActiveLiveMatch(resumePayload);
      }
    },
    [applyTickSnapshot, initMatchSession, saveActiveLiveMatch, changeSkip, challengerScope],
  );

  useEffect(() => {
    if (remote) return;
    if (!activeMatchConfig || !activeMatchConfig.bpCompleted) {
      simRef.current = null;
      highlightRecorderRef.current.reset();
      setHighlights([]);
      setActiveReplayClip(null);
      setLastRecordedRound(null);
      setSnapshot(null);
      return;
    }
    startSimulator(activeMatchConfig);
  }, [activeMatchConfig, startSimulator, remote]);

  useEffect(()=>{
    if(!remote||!activeMatchConfig)return;
    return remote.subscribe((snap,cues)=>{
      setSnapshot(snap);setPaused(snap.paused);setSimSpeed(snap.simSpeed);
      for(const cue of mix.current.filter(cues,snap.simSpeed,performance.now())){
        switch(cue.type){
          case 'SHOT':audio.playShot(cue.weaponId);break;
          case 'HEADSHOT':audio.playHeadshot();break;
          case 'SPIKE_PLANTED':audio.playSpikePlant();break;
          case 'FAKE_DEFUSE':audio.playFakeDefuseTap();break;
          case 'BARRIERS_DOWN':audio.playBarriersDrop();break;
          case 'CLUTCH_START':audio.playClutchHeartbeat();break;
          case 'CROWD_CHEER':audio.playCrowdCheer(cue.intensity);break;
          case 'ROUND_WIN':audio.playRoundWin(cue.positive);break;
        }
      }
    });
  },[remote,activeMatchConfig,audio]);

  // 60fps Fixed-Timestep Simulation + Audio Cue Dispatch Loop
  useEffect(() => {
    if (remote || !activeMatchConfig || !activeMatchConfig.bpCompleted) return;

    let failed = false;
    const flushCheckpoint = () => {
      if(failed)return;
      try {
      const sim = simRef.current;
      if (!sim) return;
      const exported = sim.exportSessionState(activeMatchConfig.isCareerMatch);
      if (exported) {
        saveActiveLiveMatch(exported);
      } else if (!historicalSlot) {
        clearActiveLiveMatch(activeMatchConfig.matchId);
      }
      } catch(error){failed=true;matchFailed(error);}
    };

    const stopInBackground = () => {
      const sim = simRef.current;
      if (!sim || !skipRef.current || !document.hidden) return;
      changeSkip(null);
      sim.setPaused(true);
      setPaused(true);
      setStorePaused(true);
      setSnapshot(notebook.current.read(sim));
      flushCheckpoint();
    };
    window.addEventListener('beforeunload', flushCheckpoint);

    // 只有一个推进循环。快进分片之间交还主线程，常速仍用原来的动画帧和真实时间差。
    const channel = new MessageChannel();
    let rafId: number | null = null;
    let pendingSlice = false;
    const enqueueSlice = () => {
      pendingSlice = true;
      channel.port2.postMessage(null);
    };
    let lastPerf = performance.now();
    let lastStoreSyncPerf = 0;
    let prevRoundNumber = simRef.current?.getSnapshot().round.roundNumber ?? 1;
    let prevMapIndex = simRef.current?.getSnapshot().bo3.currentMapIndex ?? 0;
    let prevPhase = simRef.current?.getSnapshot().phase ?? 'BUY_PHASE';

    let observedFixedTick = false;
    let lastPublishedRound: HighlightClip | null = null;
    const observeRound = (observation: ReplayObservation) => {
      observedFixedTick = true;
      session?.observe?.(observation, 'live');
      const recorder = highlightRecorderRef.current;
      const clips = recorder.observe(observation);
      if (clips.length > 0) setHighlights(previous => [...previous, ...clips]);
      const latest = recorder.getLatestRound();
      if (latest !== lastPublishedRound) {
        lastPublishedRound = latest;
        setLastRecordedRound(latest);
      }
    };

    let progress='', stalled=0;
    const frame = (nowPerf: number) => {
      try {
      rafId = null;
      if (document.hidden || failed) return;
      const realDt = Math.min(0.05, Math.max(0, (nowPerf - lastPerf) / 1000));
      lastPerf = nowPerf;

      const sim = simRef.current;
      if (sim) {
        const skip = skipRef.current;
        observedFixedTick = false;
        if (!skip) sim.step(realDt, observeRound);
        const snap = skip ? notebook.current.advanceSlice(sim) : notebook.current.read(sim);
        if(!Number.isFinite(snap.round.phaseTimeRemainingSec)||!Number.isFinite(snap.round.roundElapsedSec))
          throw new Error('比赛计时器损坏');
        const nextProgress=[snap.bo3.currentMapIndex,snap.round.roundNumber,snap.phase,snap.round.phaseTimeRemainingSec,snap.round.roundElapsedSec].join(':');
        stalled=nextProgress===progress&&!snap.paused&&snap.phase!=='TACTICAL_TIMEOUT'?stalled+(skip?0.05:realDt):0;
        progress=nextProgress;
        if(stalled>12)throw new Error('比赛计时器停止推进');
        const roundChanged = snap.round.roundNumber !== prevRoundNumber;
        const mapChanged = snap.bo3.currentMapIndex !== prevMapIndex;
        const phaseChanged = snap.phase !== prevPhase;
        if (skip) {
          session?.observe?.(snap, 'skip');
          const done = mapChanged || snap.phase === 'MATCH_END' || snap.phase === 'TACTICAL_TIMEOUT' ||
            (roundChanged && skip !== 'map');
          if (!done && !roundChanged) {
            if (phaseChanged && snap.phase === 'ROUND_END') flushCheckpoint();
            prevPhase = snap.phase;
            enqueueSlice();
            return;
          }
          if (done) changeSkip(null);
        }
        if (snap.phase === 'MATCH_END') session?.finish(snap);
        setSnapshot(snap);

        // 手动落屏障或暂停可能没有固定步；仍可用同一只读观察器领到起始帧。
        if (!skip && !observedFixedTick) observeRound(snap);

        // Play discrete audio cues
        const cues = sim.consumeAudioCues();
        for (const cue of session && skip ? [] : mix.current.filter(cues,snap.simSpeed,performance.now())) {
          switch (cue.type) {
            case 'SHOT':
              audio.playShot(cue.weaponId);
              break;
            case 'HEADSHOT':
              audio.playHeadshot();
              break;
            case 'SPIKE_PLANTED':
              audio.playSpikePlant();
              break;
            case 'FAKE_DEFUSE':
              audio.playFakeDefuseTap();
              break;
            case 'BARRIERS_DOWN':
              audio.playBarriersDrop();
              break;
            case 'CLUTCH_START':
              audio.playClutchHeartbeat();
              break;
            case 'CROWD_CHEER':
              audio.playCrowdCheer(cue.intensity);
              break;
            case 'ROUND_WIN':
              audio.playRoundWin(cue.positive);
              break;
          }
        }

        // Ambient spike beep + clutch heartbeat
        audio.tickAmbient(realDt, {
          active:
            !snap.paused &&
            (snap.phase === 'LIVE_ROUND' || snap.phase === 'POST_PLANT'),
          spikePlanted: snap.round.spikePlanted,
          spikeTimerSec: snap.round.spikeTimerSec,
          clutchActive: Boolean(snap.round.clutchState?.active),
        });

        // Sync Zustand store cleanly (~6Hz or on round/map transition)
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

          if (roundChanged || mapChanged || (phaseChanged && (snap.phase === 'ROUND_END' || snap.phase === 'MATCH_END'))) {
            flushCheckpoint();
          }
        }
        // Publish the final paused snapshot, silence ambient audio, then stop polling.
        if (snap.phase === 'MATCH_END' || (snap.paused && !skipRef.current)) return;
      }

      if (skipRef.current) enqueueSlice();
      else rafId = requestAnimationFrame(frame);
      } catch(error){failed=true;simRef.current?.setPaused(true);matchFailed(error);}
    };

    const wake = () => {
      if (document.hidden || rafId !== null || pendingSlice) return;
      lastPerf = performance.now(); // don't charge paused or background time to the match
      rafId = requestAnimationFrame(frame);
    };
    const visibilityChanged = () => {
      if (!document.hidden) return wake();
      if (rafId !== null) cancelAnimationFrame(rafId);
      rafId = null;
      stopInBackground();
      if (session && !skipRef.current) flushCheckpoint();
    };
    channel.port1.onmessage = () => {
      pendingSlice = false;
      frame(performance.now());
    };
    wakeSimulation.current = wake;
    document.addEventListener('visibilitychange', visibilityChanged);
    wake();
    return () => {
      wakeSimulation.current = null;
      if (rafId !== null) cancelAnimationFrame(rafId);
      channel.port1.close();
      channel.port2.close();
      document.removeEventListener('visibilitychange', visibilityChanged);
      window.removeEventListener('beforeunload', flushCheckpoint);
      flushCheckpoint();
    };
  }, [
    activeMatchConfig,
    historicalSlot,
    changeSkip,
    setStorePaused,
    applyTickSnapshot,
    saveActiveLiveMatch,
    clearActiveLiveMatch,
    matchFailed,remote,
  ]);

  // Keep checkpoint, commentary and replay state alive across pause/resume.
  useEffect(() => {
    if (!paused || skipMode) wakeSimulation.current?.();
  }, [paused, skipMode]);

  // Controls handlers
  const handleTogglePause = () => {
    handleUnlockAudio();
    const sim = simRef.current;
    if (!sim) return;
    const next = !paused;
    sim.setPaused(next);
    setPaused(next);
    setStorePaused(next);
    if (session) syncImmediate();
    setSnapshot(sim.getSnapshot());
  };

  const openTurn = () => {
    const sim=simRef.current;
    if (!sim || !turning || skipMode || remote) return;
    setReturnPaused(sim.getSnapshot().paused);
    sim.setPaused(true);
    setPaused(true);
    setStorePaused(true);
    setActiveReplayClip(turning.clip);
  };

  const closeReplay = () => {
    setActiveReplayClip(null);
    if (returnPaused===null) return;
    simRef.current?.setPaused(returnPaused);
    setPaused(returnPaused);
    setStorePaused(returnPaused);
    setReturnPaused(null);
    if (!returnPaused) wakeSimulation.current?.();
  };

  const openLastRound = () => {
    if (!lastRecordedRound) return;
    simRef.current?.setPaused(true);
    setPaused(true);
    setStorePaused(true);
    setActiveReplayClip(lastRecordedRound);
  };

  const handleSpeedChange = (speed: SimSpeed) => {
    handleUnlockAudio();
    if(remote){if(speed===1||speed===2)remote.voteSpeed(speed);return;}
    const sim = simRef.current;
    if (!sim) return;
    sim.setSimSpeed(speed);
    setSimSpeed(speed);
    setStoreSimSpeed(speed);
    if (session) syncImmediate();
    setSnapshot(sim.getSnapshot());
  };

  const handleToggleMute = () => {
    handleUnlockAudio();
    const next = !muted;
    audio.setMuted(next);
    session?.mute(next);
    setMuted(next);
  };

  const handleVolumeChange = (val: number) => {
    handleUnlockAudio();
    audio.setVolume(val);
    setVolume(val);
    if (val > 0 && muted) {
      audio.setMuted(false);
      session?.mute(false);
      setMuted(false);
    }
  };

  const handleSelectPov = (playerId: string) => {
    if(remote){if(!fog||snapshot?.playersById[playerId]?.teamSide===snapshot?.controlledSide)setFollowId(playerId);return;}
    if (followed) {
      if (snapshot?.playersById[playerId]?.alive) setFollowId(playerId);
      return;
    }
    handleUnlockAudio();
    const sim = simRef.current;
    if (!sim) return;
    sim.setPovPlayer(playerId, true);
    setSnapshot(sim.getSnapshot());
  };

  const handleResetAutoDirector = () => {
    if(remote){setFollowId(null);return;}
    if (followed) {
      setFollowId(null);
      return;
    }
    handleUnlockAudio();
    const sim = simRef.current;
    if (!sim) return;
    sim.setPovPlayer(sim.getSnapshot().povPlayerId, false);
    // Clear manual override by calling setPovPlayer with non-manual flag
    setSnapshot(sim.getSnapshot());
  };

  const syncImmediate = useCallback(() => {
    const sim = simRef.current;
    if (!sim || !activeMatchConfig) return;
    const snap = notebook.current.read(sim);
    setSnapshot(snap);
    setPaused(snap.paused);
    setStorePaused(snap.paused);
    const newlyRecorded = highlightRecorderRef.current.observe(snap);
    if (newlyRecorded.length > 0) {
      setHighlights(previous => [...previous, ...newlyRecorded]);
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
    const exported = sim.exportSessionState(activeMatchConfig.isCareerMatch);
    if (exported) {
      saveActiveLiveMatch(exported);
    } else if (snap.phase === 'MATCH_END' && !historicalSlot) {
      clearActiveLiveMatch(activeMatchConfig.matchId);
    }
  }, [
    applyTickSnapshot,
    setStorePaused,
    activeMatchConfig,
    historicalSlot,
    saveActiveLiveMatch,
    clearActiveLiveMatch,
  ]);

  const openCoach = (playerId?: string) => {
    const sim = simRef.current;
    const board = sim?.getCoachBoard();
    if (!sim || !board || skipRef.current) return;
    const halfKey=halfOpeningKey(scope,activeMatchConfig?.matchId??'exhibition',board.mapId,board.roundNumber,board.attacking);
    setCoachEditor({ board, playerId: playerId ?? selectedCoachPlayerId ?? undefined, wasPaused: sim.getSnapshot().paused, setupOnly:!playerId, halfKey });
    sim.setPaused(true);
    setStorePaused(true);
    setPaused(true);
  };

  const applyCoach = (plan: CoachPlan) => {
    if (!simRef.current?.setCoachPlan(plan)) return false;
    syncImmediate();
    return true;
  };

  const closeCoach = () => {
    if (!coachEditor) return;
    simRef.current?.setPaused(coachEditor.wasPaused);
    setCoachEditor(null);
    syncImmediate();
  };

  useEffect(()=>{
    if(snapshot?.phase!=='BUY_PHASE'||skipRef.current||!activeMatchConfig)return;
    const sim=simRef.current,board=sim?.getCoachBoard();
    if(!sim||!board)return;
    const roundKey=[scope,activeMatchConfig.matchId,board.mapId,board.roundNumber,board.attacking].join(':');
    if(appliedOpeningRound.current===roundKey)return;
    appliedOpeningRound.current=roundKey;
    const halfKey=halfOpeningKey(scope,activeMatchConfig.matchId,board.mapId,board.roundNumber,board.attacking);
    const stored=session?[]:readHalfOpening(halfKey);
    if(stored.length){
      const region=openingRegion(snapshot.map,board.attacking),next=[...board.orders];
      for(const saved of stored){
        const row=board.players.find(p=>p.playerId===saved.playerId&&p.agentId===saved.agentId);
        if(!row||!saved.pose||!region.contains(saved.pose.position))continue;
        const i=next.findIndex(o=>o.playerId===row.playerId);
        if(i>=0){if(!next[i]!.pose)next[i]={...next[i]!,pose:saved.pose};}
        else next.push(saved);
      }
      if(sim.setCoachPlan({...board,orders:next}))syncImmediate();
    }
    if(autoOpeningPause)openCoach();
  },[scope,activeMatchConfig?.matchId,snapshot?.phase,snapshot?.round.roundNumber,snapshot?.bo3.currentMapIndex,skipMode]);

  const openWhiteboard = () => {
    const sim = simRef.current;
    const board = sim?.getWhiteboard();
    if (!sim || !board || skipRef.current) return;
    setWhiteboardEditor({ board, wasPaused: sim.getSnapshot().paused });
    sim.setPaused(true);
    setPaused(true);
    setStorePaused(true);
  };

  const applyWhiteboard = (plan: WhiteboardPlan) => {
    const sim = simRef.current;
    if (!sim) return '当前比赛不可用。';
    const error = sim.setWhiteboard(plan);
    if (!error) { notebook.current.board(sim); syncImmediate(); }
    return error;
  };

  const closeWhiteboard = () => {
    if (!whiteboardEditor) return;
    simRef.current?.setPaused(whiteboardEditor.wasPaused);
    setWhiteboardEditor(null);
    syncImmediate();
  };

  const handleSkipBuyPhase = () => {
    handleUnlockAudio();
    const sim = simRef.current;
    if (!sim) return;
    sim.skipBuyPhase();
    for (const cue of sim.consumeAudioCues()) {
      if (cue.type === 'BARRIERS_DOWN') {
        audio.playBarriersDrop();
      }
    }
    syncImmediate();
  };

  const startSkip = (mode: 'round' | 'map') => {
    if (skipRef.current || !simRef.current || !snapshot ||
        snapshot.phase === 'TACTICAL_TIMEOUT' || snapshot.phase === 'MATCH_END') return;
    handleUnlockAudio();
    // 已收录的回合和高光不动，不把跳过的时间补成回放。
    highlightRecorderRef.current.discardUnfinishedRound();
    changeSkip(mode);
  };

  const closeQuick = (confirm:boolean) => {
    const sim=simRef.current;
    if (!quick || !sim) return;
    setQuick(undefined);

    if (resolveQuickChoice(sim,quick,confirm)) {
      highlightRecorderRef.current.reset();
      setHighlights(clips=>clips.filter(c=>c.mapIndex!==quick.index));
      setLastRecordedRound(null);
      const notes=notebook.current.notes;
      notebook.current=new MatchNotebook(notes.map((note,i)=>i===quick.index?
        {mapId:note.mapId,side:note.side,orders:[]}:note));
    }
    syncImmediate();
    if(!quick.paused)wakeSimulation.current?.();
  };

  const takeOver = () => {
    const sim = simRef.current;
    if (!sim || skipRef.current !== 'map') return;
    changeSkip('takeover');
    sim.setPaused(true);
    setPaused(true);
    setStorePaused(true);
  };

  const handleRequestTacticalTimeout = () => {
    handleUnlockAudio();
    const sim = simRef.current;
    if (!sim || !snapshot) return;
    const ok = sim.previewTacticalTimeout(snapshot.controlledSide);
    if (ok) {
      syncImmediate();
    }
  };

  const handleCancelTacticalTimeout = () => {
    const side = snapshot?.timeout.activeTimeoutTeam;
    if (!side || !simRef.current?.cancelTacticalTimeout(side)) return;
    syncImmediate();
    requestAnimationFrame(() => pauseButtonRef.current?.focus({ preventScroll: true }));
  };

  const handleApplyTimeoutBuff = (buff: TimeoutBuffType) => {
    handleUnlockAudio();
    const sim = simRef.current;
    if (!sim || !snapshot) return;
    const targetSide =
      snapshot.timeout.activeTimeoutTeam ?? snapshot.controlledSide;
    sim.applyTimeoutBuff(targetSide, buff);
    if (sim.getSnapshot().phase!=='TACTICAL_TIMEOUT') notebook.current.timeout(snapshot, buff);
    syncImmediate();
    // 用完最后一次暂停时，请求按钮会禁用。待对话框卸载后回到始终可用的控件。
    requestAnimationFrame(() => pauseButtonRef.current?.focus());
  };

  const handleSetCoachBuyOrder = (order: CoachBuyOrder) => {
    handleUnlockAudio();
    const sim = simRef.current;
    if (!sim || !snapshot) return;
    sim.setCoachBuyOrder(snapshot.controlledSide, order);
    syncImmediate();
  };

  const handleSetTeamTactic = (tactic: TeamTacticCommand, rounds = 1) => {
    handleUnlockAudio();
    const sim = simRef.current;
    if (!sim || !snapshot || snapshot.phase === 'ROUND_END' || snapshot.phase === 'MATCH_END') return;
    sim.setTeamTactic(snapshot.controlledSide, tactic, rounds);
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
    const error = sim.applyPlaybook(snapshot.controlledSide, pb);
    if (error) {
      showBoardNotice(error);
      return;
    }
    if (pb.whiteboard) notebook.current.board(sim);
    showBoardNotice(`📋 已调用绝活战术：【${pb.name}】`);
    syncImmediate();
  };

  const handleMapClick = (point: Point2D) => {
    handleUnlockAudio();
    const sim = simRef.current;
    if (!sim || !snapshot) return;
    if (!pingModeEnabled || skipRef.current) return;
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
      id: `live-mk-${snapshot.controlledSide}-${targetId}-${point.x}-${point.y}`,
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
    const tA = allTeams[exhibitionTeamAId] ?? TEAMS_2026[0]!;
    const tB =
      allTeams[exhibitionTeamBId] ??
      TEAMS_2026.find((t) => t.id !== tA.id) ??
      TEAMS_2026[1]!;
    const teamA=sanitizeMatchEntryState(tA),teamB=sanitizeMatchEntryState(tB);
    if (teamA.roster.length!==5 || teamB.roster.length!==5) {
      showBoardNotice('参赛队伍须有五名首发。请先补齐阵容或更换热身赛队伍。');
      return;
    }
    setActiveMatchConfig({
      matchId: `exhibition-${tA.id}-${tB.id}-${Date.now()}`,
      teamA,
      teamB,
      bestOf: exhibitionBestOf,
      isCareerMatch: false,
      userSide: 'A',
      upperBracketAdvantageTeamA: false,
      bpCompleted: false,
    });
  };

  const handleCompleteBP = (bpRes: PreMatchBPResult) => {
    window.scrollTo(0, 0);
    if (!session && activeMatchConfig && bpRes.mapOrder.every(id=>!hasTacticalLayout(id))) {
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
            bansBySide:bpRes.bansBySide,
            mapDrafts: bpRes.mapDrafts,
            coachNotes: bpRes.coachNotes,
            userSide: bpRes.controlledSide,
          }
        : prev,
    );
  };

  const handleConfirmMatchEnd = () => {
    if(remote){onExitToCareer?.();return;}
    try {
    const sim = simRef.current;
    if (!sim || !activeMatchConfig) return;
    if (activeMatchConfig.isCareerMatch && onFinishCareerMatch) {
      const snap = sim.getSnapshot();
      // Confirm from authoritative frozen combat data even if this review was
      // reached in the same accelerated slice as the handoff.
      if (challengerScope) {
        const report = sim.exportSessionState(true);
        if (report) saveActiveLiveMatch(report);
      }
      const ok = onFinishCareerMatch(
        activeMatchConfig.matchId,
        withNotes(sim.getSeriesMapResults(), notebook.current.notes),
        snap.heatmapPoints,
      );
      if (!ok) setConfirmError(true);
      return;
    }
    clearActiveLiveMatch(activeMatchConfig.matchId);
    setActiveMatchConfig(null);
    } catch(error){matchFailed(error);}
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
      label: formatHighlightBadgeLabel(h.type, h.clutchVsCount, h.tags),
    }));
  }, [highlights, snapshot?.bo3.currentMapIndex, snapshot?.lastRoundBanner]);

  // ============================================================================
  // Pre-Match BO3 / BO5 BP & Agent Draft Stage
  // ============================================================================
  if (!session && activeMatchConfig && activeMatchConfig.bestOf !== 1 && !activeMatchConfig.bpCompleted && scoreOnlyDraft?.matchId === activeMatchConfig.matchId) {
    const {draft}=scoreOnlyDraft;
    const missing=draft.mapOrder.filter(id=>!hasTacticalLayout(id));
    return <section className="mx-auto my-5 max-w-3xl space-y-3 p-4">
      {poolInfo}
      <div className="circuit-panel space-y-3 p-5">
        <h2 className="vct-display text-xl">选图完成 · 比分模拟</h2>
        <p>{missing.map(id=>MAPS_BY_ID[id].nameZh).join('、')}均无战术画面。按选图顺序和先攻方模拟，特工阵容不参与计算。确认模拟后写入赛程，可在对阵卡查看结果。</p>
        <ol className="list-inside list-decimal">{draft.mapDrafts.map(d=><li key={d.mapId}>{MAPS_BY_ID[d.mapId].nameZh} · {d.startingAttackSide==='A'?activeMatchConfig.teamA.shortName:activeMatchConfig.teamB.shortName} 先攻</li>)}</ol>
        <button type="button" className="circuit-cta mr-3 min-h-11 px-4" onClick={()=>{
          if (activeMatchConfig.bestOf === 1) return;
          const result=simulateSeriesResult(activeMatchConfig.teamA,activeMatchConfig.teamB,activeMatchConfig.bestOf,undefined,{
            seed: fixtureSeed(useCareerStore.getState().seasonYear, activeMatchConfig.matchId,
              activeMatchConfig.teamA.id, activeMatchConfig.teamB.id),
            mapPool, mapDrafts:draft.mapDrafts, upperBracketAdvantageTeamA:activeMatchConfig.upperBracketAdvantageTeamA,
          });
          if (!onFinishCareerMatch?.(activeMatchConfig.matchId,withNotes(result.mapResults, draft.coachNotes),[],'simulated')) setConfirmError(true);
        }}>按选图模拟比分</button>
        {confirmError && <p role="alert" className="text-warn">赛程或图池已变化，未写入赛果。请返回赛季核对。</p>}
        <button type="button" className="circuit-link min-h-11" onClick={()=>{
          void useCareerStore.getState().savePreparation(activeMatchConfig.matchId, scope);
          setScoreOnlyDraft(null);
        }}>重新选图</button>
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
        isCareerMatch={activeMatchConfig.isCareerMatch && !challengers}
        preparationSlot={session ? {scope:activeMatchConfig.matchId, draft:session.preparation,
          firstBan:session.firstBan, scout:session.scout, save:session.saveDraft} : challengers ? { scope: challengers.scope, fixture: challengers.fixture,
          draft: challengers.preparation, save: separatePreparation } : undefined}
        onDraftChange={onDraftChange}
        onLineupChange={session ? undefined : team => setActiveMatchConfig(cfg => cfg && !cfg.bpCompleted ?
          {...cfg,[cfg.userSide==='A'?'teamA':'teamB']:seriesTeam(team,useCareerStore.getState().youthAcademy.reserves.map(r=>r.player))} : cfg)}
        teamA={activeMatchConfig.teamA}
        teamB={activeMatchConfig.teamB}
        bestOf={activeMatchConfig.bestOf}
        userSide={activeMatchConfig.userSide}
        upperBracketAdvantageTeamA={
          activeMatchConfig.upperBracketAdvantageTeamA
        }
        onComplete={handleCompleteBP}
        onQuickPrepared={activeMatchConfig.isCareerMatch && !challengers ? draft=>{
          const result = useCareerStore.getState().simulateMatch(activeMatchConfig.matchId,undefined,draft);
          if (result) onExitToCareer?.();
          return !!result;
        } : undefined}
        onCancel={() => {
          if ((session || activeMatchConfig.isCareerMatch) && onExitToCareer) {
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
  if(remote&&!snapshot)return <div role="status" className="p-5 text-copy">等待权威比赛快照…</div>;
  if (!activeMatchConfig || !snapshot) {
    const previewA = allTeams[exhibitionTeamAId] ?? TEAMS_2026[0]!;
    const previewB = allTeams[exhibitionTeamBId] ?? TEAMS_2026[1]!;

    return (
      <div className="broadcast-grid-bg min-h-[calc(100vh-52px)] px-4 py-8 sm:px-8">
        <div className="mx-auto max-w-4xl space-y-6">
          <div className="circuit-banner p-5 sm:p-7">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-line pb-5">
              <div>
                <div className="circuit-eyebrow">
                  <span aria-hidden="true" className="signal-line" />
                  <Radio className="h-3.5 w-3.5 text-key" />
                  <span>模拟赛事转播</span>
                </div>
                <h1 className="vct-display mt-2 text-2xl tracking-wide text-ink sm:text-3xl">
                  自由焦点战直播间
                </h1>
                <p className="mt-1.5 text-xs leading-relaxed text-muted">
                  无需等待赛程推进，任选 48 支 VCT 2026 现役战队立即开启 60fps 真实战术 AI 对决。
                </p>
              </div>
              {onExitToCareer && (
                <button
                  type="button"
                  onClick={onExitToCareer}
                  className="flex items-center gap-1.5 rounded-board border border-rule bg-raised px-3 py-1.5 text-xs font-bold text-copy transition hover:border-rule hover:bg-hover hover:text-ink"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  <span>返回赛事中心</span>
                </button>
              )}
            </div>

            {/* Matchup Configurator */}
            <div className="mt-6 grid grid-cols-1 items-center gap-4 md:grid-cols-11">
              <div className="vct-inset space-y-2.5 rounded-board border-t-2 border-t-key p-4 md:col-span-5">
                <label className="vct-section-label block text-attack">
                  TEAM A · 上半场先攻
                </label>
                <div className="flex items-center gap-3">
                  <TeamBadge team={previewA} size="md" />
                  <select
                    value={exhibitionTeamAId}
                    onChange={(e) => setExhibitionTeamAId(e.target.value)}
                    className="min-w-0 w-full rounded-board border border-rule bg-panel px-3 py-2 text-sm font-bold text-ink transition hover:border-rule"
                  >
                    {teamOptions.map((t) => (
                      <option key={`sel-a-${t.id}`} value={t.id}>
                        [{t.region}] {t.shortName} · {t.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-1.5 border-t border-white/[0.07] pt-2 text-[11px] text-muted">
                  {previewA.transferNotes ? (
                    <span className="rounded bg-key/15 px-1.5 py-0.5 font-medium text-attack">
                      {previewA.transferNotes}
                    </span>
                  ) : (
                    <span className="font-mono text-muted">{previewA.region}</span>
                  )}
                  <span className="font-mono text-copy tabular-nums">
                    攻 {previewA.attackRating.toFixed(1)} / 防 {previewA.defenseRating.toFixed(1)}
                  </span>
                </div>
              </div>

              <div className="flex flex-col items-center justify-center gap-1.5 md:col-span-1">
                <Swords className="h-5 w-5 text-muted" />
                <span className="vct-display text-sm tracking-widest text-muted">VS</span>
              </div>

              <div className="vct-inset space-y-2.5 rounded-board border-t-2 border-t-good p-4 md:col-span-5">
                <label className="vct-section-label block text-good">
                  TEAM B · 上半场先守
                </label>
                <div className="flex items-center gap-3">
                  <TeamBadge team={previewB} size="md" />
                  <select
                    value={exhibitionTeamBId}
                    onChange={(e) => setExhibitionTeamBId(e.target.value)}
                    className="min-w-0 w-full rounded-board border border-rule bg-panel px-3 py-2 text-sm font-bold text-ink transition hover:border-rule"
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
                <div className="flex flex-wrap items-center justify-between gap-1.5 border-t border-white/[0.07] pt-2 text-[11px] text-muted">
                  {previewB.transferNotes ? (
                    <span className="rounded bg-good/12 px-1.5 py-0.5 font-medium text-good">
                      {previewB.transferNotes}
                    </span>
                  ) : (
                    <span className="font-mono text-muted">{previewB.region}</span>
                  )}
                  <span className="font-mono text-copy tabular-nums">
                    攻 {previewB.attackRating.toFixed(1)} / 防 {previewB.defenseRating.toFixed(1)}
                  </span>
                </div>
              </div>
            </div>

            {/* Best Of + Launch */}
            <div className="mt-6 flex flex-wrap items-center justify-between gap-4 border-t border-line pt-5">
              <div className="flex items-center gap-2.5">
                <span className="vct-section-label text-muted">赛制 FORMAT</span>
                <div className="vct-inset flex items-center gap-1 rounded-board p-1">
                  {([3, 5] as const).map((bo) => (
                    <button
                      key={bo}
                      type="button"
                      onClick={() => setExhibitionBestOf(bo)}
                      className={`rounded-control px-3.5 py-1 font-mono text-xs font-black transition ${
                        exhibitionBestOf === bo
                          ? 'bg-key text-void'
                          : 'text-muted hover:bg-raised hover:text-ink'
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

  const povId = (fog&&followedId&&snapshot.playersById[followedId]?.teamSide!==controlledSide?undefined:followedId) ?? (fog&&snapshot.povPlayerId&&snapshot.playersById[snapshot.povPlayerId]?.teamSide!==controlledSide?null:snapshot.povPlayerId);
  const povPlayer =
    (povId && snapshot.playersById[povId]) ||
    snapshot.players[0] ||
    null;
  const povTeam =
    povPlayer?.teamSide === 'A' ? snapshot.teamA : snapshot.teamB;
  const latestComment = snapshot.commentaryFeed.find(e=>e.roundNumber===snapshot.round.roundNumber &&
    (e.category==='KILL' || e.category==='UTILITY' || e.category==='SPIKE')) ?? snapshot.commentaryFeed[0];
  const order = controlledSide==='A' ? snapshot.timeout.teamABuff : snapshot.timeout.teamBBuff;
  const tacticalCall = snapshot.commentaryFeed.find(e=>e.roundNumber===snapshot.round.roundNumber && e.category==='TACTIC');
  const guidance = snapshot.telestratorRoutes.find(r=>r.kind==='rally')?.label ?? tacticalCall?.text ?? snapshot.iglCall;
  // A kill or team call may supersede the action on the same simulation tick.
  // Keep the latest signature briefly, without hiding that higher-priority headline.
  const recentStyle = (snapshot.phase === 'LIVE_ROUND' || snapshot.phase === 'POST_PLANT')
    ? snapshot.commentaryFeed.find(item => item.roundNumber === snapshot.round.roundNumber &&
      (snapshot.round.roundElapsedSec ?? 0) - item.timestampSec <= 3 && item.text.startsWith('【招牌】'))
    : undefined;
  const lastRound = snapshot.round.roundHistory.at(-1);
  const stakes=matchStakes(snapshot.teamARounds,snapshot.teamBRounds,snapshot.bo3);
  const multi=(snapshot.phase==='LIVE_ROUND'||snapshot.phase==='POST_PLANT')
    ?recentMulti(snapshot.killFeed,snapshot.round.roundNumber,snapshot.round.roundElapsedSec??0):undefined;
  const final=contextFixture?.bracketSlot==='GF'&&
    (contextFixture.tournamentId==='CHAMPIONS_SHANGHAI'||contextFixture.tournamentId==='MASTERS_SANTIAGO'||contextFixture.tournamentId==='MASTERS_LONDON');
  const timeoutBoard = snapshot.phase === 'TACTICAL_TIMEOUT'
    ? coachEditor?.board ?? simRef.current?.getCoachBoard() : undefined;

  return (
    <div
      className="mdm-live broadcast-grid-bg min-h-[calc(100vh-52px)] px-3 pt-2 pb-4 sm:px-5"
      data-view-density={viewDensity}
      onMouseDown={handleUnlockAudio}
    >
      {/* Tactical Board Toast Notification */}
      {tacticalNotice && (
        <div
          data-testid="tactical-board-toast"
          className="pointer-events-none fixed top-24 right-3 z-40 max-w-[90vw] wrap-anywhere rounded-board border border-rule border-l-2 border-l-good bg-panel/95 px-4 py-2 text-xs font-bold text-good shadow-float"
        >
          <MessageSquare className="mr-2 inline size-4" />
          {tacticalNotice.replace(/^\p{Extended_Pictographic}\uFE0F? /u, '')}
        </div>
      )}

      {!snapshot.map.scoreOnly && <div className="mdm-arena mx-auto max-w-[1440px]">
        {broadcastSlot}
        <MatchStrip snapshot={snapshot} />
        <details className="arena-details">
          <summary>比赛详情 · 经济与回合记录</summary>
        <div className="live-density-controls">
          <span>观战视图</span>
          <button type="button" data-testid="live-view-density-toggle" aria-pressed={viewDensity === 'simple'}
            className="mdm-console-jump" onClick={toggleViewDensity}
            title="简洁视图保留比分、地图、选手、暂停和基本战术，隐藏进阶信息；比赛不中断">
            {viewDensity === 'simple' ? '简洁 · 切换完整' : '完整 · 切换简洁'}
          </button>
        </div>
        {/* Top Official VCT Broadcast Header */}
        <BroadcastHeader fog={Boolean(fog)}
          teamA={snapshot.teamA}
          teamB={snapshot.teamB}
          map={snapshot.map}
          bo3={snapshot.bo3}
          round={snapshot.round}
          iglCall={snapshot.iglCall}
          teamARounds={snapshot.teamARounds}
          teamBRounds={snapshot.teamBRounds}
          timeout={snapshot.timeout}
          paused={paused}
        />
        {(rivalry||final||stakes.overtime||stakes.decider||stakes.point||multi)&&
          <div data-testid="match-stakes" aria-label="关键局提示"
            className={'my-1 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 rounded-board border px-3 py-1.5 text-caption font-bold '+
              (stakes.matchPoint||stakes.overtime?'border-amber-400/60 bg-amber-500/15 text-amber-200':'border-rule bg-raised text-copy')}>
            {final&&<span>国际赛总决赛</span>}
            {rivalry&&<span className="wrap-anywhere">宿敌对决 · {rivalry.name} {rivalry.heat}/100</span>}
            {stakes.overtime&&<span>加时 · 净胜两分</span>}
            {stakes.decider&&<span>系列赛决胜图</span>}
            {stakes.point&&<span>{(stakes.point==='A'?snapshot.teamA:snapshot.teamB).shortName} {stakes.matchPoint?'赛点':'地图点'}</span>}
            {multi&&<span className="text-good wrap-anywhere">{multi}</span>}
          </div>}
        {poolInfo}
        </details>

        {skipMode && (
          <div data-testid="skip-progress" role="status" className="sticky top-16 z-20 flex items-center justify-between gap-2 rounded-board border border-good/40 bg-panel px-3 py-2 text-xs text-copy">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <strong className="inline-flex items-center gap-1 text-good">
                <FastForward className="size-4 motion-safe:animate-pulse" />
                {skipMode === 'map' ? '自动模拟中 · 保留统计，可能需数十秒或更久' : '本回合模拟中'} · R{snapshot.round.roundNumber}
              </strong>
              <span>{lastRound
                ? `R${lastRound.roundNumber} ${lastRound.winnerSide === controlledSide ? '我方' : '对方'}得分 · ${reasonName[lastRound.reason]}`
                : '等待本回合结算'}</span>
            </div>
            {skipMode !== 'round' && (
              <button type="button" data-testid="stop-skip" onClick={takeOver} disabled={skipMode === 'takeover'}
                className="min-h-11 shrink-0 rounded-control bg-good px-3 font-bold text-void">
                {skipMode === 'takeover' ? '接管中…' : '下回合接管'}
              </button>
            )}
          </div>
        )}
        <div role="group" aria-label="比赛快捷操作" style={skipMode ? {display:'none'} : undefined} className="live-actions flex flex-wrap items-center gap-2 border-b border-line pb-2">
          {onExitToCareer && (
            <button
              type="button"
              data-testid="exit-to-career-btn"
              onClick={() => {
                const sim = simRef.current;
                if (sim && activeMatchConfig) {
                  const exported = sim.exportSessionState(
                    activeMatchConfig.isCareerMatch,
                  );
                  if (exported) {
                    saveActiveLiveMatch(exported);
                  }
                }
                onExitToCareer();
              }}
              className="flex min-h-11 items-center gap-1.5 rounded-board border border-line bg-raised px-3 py-1.5 text-xs font-semibold text-copy transition hover:border-rule hover:bg-hover hover:text-ink"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>{session ? '暂离比赛' : '回大厅'}</span>
            </button>
          )}
          {!remote&&<>
          <button type="button" data-testid="jump-to-coach" onClick={jumpToCoach} aria-controls={coachId}
            className="mdm-console-jump">
            <ClipboardList size={16} />教练台
          </button>
          </>}
          <button type="button" data-testid="live-killfeed-toggle" aria-label="击杀播报开关"
            aria-pressed={showKillFeed} aria-controls={killFeedId}
            onClick={() => setShowKillFeed(value => !value)}
            className="mdm-console-jump mdm-kill-switch">
            播报 <span>{showKillFeed ? '开' : '关'}</span>
          </button>
          {lastRecordedRound && (
            <button type="button" data-testid="open-last-round-replay" onClick={openLastRound}
              className="flex min-h-11 items-center gap-1.5 rounded-board border border-warn/35 bg-warn/10 px-3 text-xs font-bold text-warn hover:bg-warn/20">
              <Film className="size-3.5" />回看 R{lastRecordedRound.roundNumber}
            </button>
          )}
          {!remote&&<>{snapshot.phase === 'BUY_PHASE' && (
            <button
              type="button"
              onClick={handleSkipBuyPhase}
              data-testid="skip-buy-btn"
              className="flex min-h-11 items-center gap-1.5 rounded-board border border-info/45 bg-info/15 px-3 py-1.5 text-xs font-bold text-info transition hover:bg-info/25"
            >
              <SkipForward className="h-3.5 w-3.5" />
              <span>跳过购买</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => startSkip('round')}
            data-testid="skip-round-btn"
            disabled={Boolean(skipMode) || snapshot.phase === 'TACTICAL_TIMEOUT'}
            className="flex min-h-11 items-center gap-1.5 rounded-board border border-good/35 bg-good/12 px-3 py-1.5 text-xs font-bold text-good transition hover:bg-good/22"
          >
            <SkipForward className="h-3.5 w-3.5" />
            <span>跳本回合</span>
          </button>

          <button
            type="button"
            onClick={() => startSkip('map')}
            data-testid="skip-map-btn"
            disabled={Boolean(skipMode) || snapshot.phase === 'TACTICAL_TIMEOUT'}
            title="自动模拟本图剩余回合，保留详细统计，可能需要数十秒或更久。可在下一回合接管。"
            className="mdm-skip-map"
          >
            <FastForward className="h-3.5 w-3.5" />
            <span>续算本图 · 留统计</span>
          </button>
          {!session && <>
          <button type="button" data-testid="quick-map-btn" aria-haspopup="dialog" className="mdm-skip-map"
            disabled={!!skipMode || snapshot.phase==='TACTICAL_TIMEOUT' || snapshot.phase==='MATCH_END' ||
              (snapshot.phase==='ROUND_END' && snapshot.timeout.unavailable)}
            onClick={()=>{
              const sim=simRef.current;
              if(!sim || skipRef.current)return;
              setQuick({index:snapshot.bo3.currentMapIndex,paused:snapshot.paused});
              sim.setPaused(true);
              setPaused(true);
            }}>从 0:0 重算 · {challengerScope?'估算统计':'仅比分'}</button>
          {quick&&<dialog ref={quickDialog} className="delete-save-dialog" aria-labelledby="quick-map-title"
            onCancel={e=>{e.preventDefault();closeQuick(false);}}>
            <h2 id="quick-map-title" className="text-lg font-bold">从 0:0 重算 · {snapshot.map.nameZh}</h2>
            <p className="my-3">按整图从 0∶0 快算，<strong className="text-attack">覆盖本图 {snapshot.teamARounds}∶{snapshot.teamBRounds}、已打回合与高光。</strong>{challengerScope?'次级战报使用快算估算的选手数据':'只保留比分，不生成本图选手统计'}，无位置数据或回放。已完成地图保留，系列赛结束后仍需确认。</p>
            <p className="text-copy">要保留当前进度和详细统计，请取消并选「续算本图 · 留统计」。逐回合推演可能需要数十秒或更久，期间不录制高光。</p>
            <div className="mt-4 flex flex-wrap justify-end gap-2">
              <button type="button" className="circuit-link" data-dialog-start onClick={()=>closeQuick(false)}>取消</button>
              <button type="button" className="circuit-cta min-h-11 px-3" onClick={()=>closeQuick(true)}>确认秒结算本图</button>
            </div>
          </dialog>}
          </>}
          </>}

        </div>

        {/* Buy Phase Detailed Purchase Manifest Panel */}
        {!remote&&!skipMode && snapshot.phase === 'BUY_PHASE' && (
          <details className="arena-purchases"><summary>购买与开局布置 · 战术画板</summary>
          <BuyPhasePanel
            collapsed={buyCollapsed}
            onToggle={() => setBuyCollapsed(value => !value)}
            note={notebook.current.notes[snapshot.bo3.currentMapIndex]}
            teamTactic={snapshot.teamTactic}
            onSetTeamTactic={handleSetTeamTactic}
            teamA={snapshot.teamA}
            teamB={snapshot.teamB}
            round={snapshot.round}
            teamAPlayers={teamAPlayers}
            teamBPlayers={teamBPlayers}
            paused={paused}
            povPlayerId={povId}
            controlledSide={controlledSide}
            coachBuyOrder={snapshot.coachBuyOrder}
            onSetCoachBuyOrder={handleSetCoachBuyOrder}
            onOpenCoach={openCoach}
            autoOpeningPause={autoOpeningPause}
            onToggleAutoOpeningPause={toggleAutoOpeningPause}
            onOpenWhiteboard={openWhiteboard}
            onSelectPov={handleSelectPov}
          /></details>
        )}

        {/* Main 3-Column Broadcast Arena: Left 5v5 | Center Tactical Map | Right 5v5 */}
        <div inert={Boolean(skipMode)} className="mdm-court grid grid-cols-1 items-start gap-3">
          {/* Left Team A 5v5 Sidebar */}
          <div className="order-2 min-w-0 lg:order-1">
            <TeamRosterSidebar
              team={snapshot.teamA}
              side="A"
              players={teamAPlayers}
              ultimateCasts={snapshot.ultimateCasts}
              attackingSide={snapshot.round.attackingSide}
              povPlayerId={povId}
              manualPovOverride={Boolean(followed) || snapshot.manualPovOverride}
              isControlledSide={controlledSide === 'A'}
              povLocked={Boolean(fog&&controlledSide!=='A')}
              selectedCoachPlayerId={selectedCoachPlayerId}
              onSelectCoachPlayer={setSelectedCoachPlayerId}
              following={Boolean(followed)}
              onSelectPov={handleSelectPov}
              onUnlockPov={handleResetAutoDirector}
            />
          </div>

          {/* Tactical Broadcast Feed + Overlays */}
          <div className="order-1 min-w-0 lg:order-2">
            <div className="relative" data-testid="live-map-surface">
              {(activeReplayClip && returnPaused===null) || snapshot.phase === 'MATCH_END' ? <div className="aspect-square w-full rounded-xl bg-panel" /> : <LiveArenaMap privateView={!!session}
                key={snapshot.bo3.currentMapIndex}
                map={snapshot.map}
                abilityHighlights={snapshot.abilityHighlights}
                ultimateCasts={snapshot.ultimateCasts}
                spikeTimerSec={snapshot.round.spikeTimerSec}
                onEnableHolo={() => setPingModeEnabled(false)}
                following={Boolean(followed)}
                onFollowPov={remote?remoteFollowPov:setFollowId}
                povRestrictedSide={fog?controlledSide:undefined}
                players={snapshot.players}
                activeUtilities={[...snapshot.activeUtilities, ...(snapshot.presentation?.warnings ?? [])]}
                positionCuts={snapshot.presentation?.positionCuts}
                droppedWeapons={snapshot.droppedWeapons}
                tacticalMarkers={snapshot.tacticalMarkers}
                tracers={snapshot.tracers}
                damagePopups={snapshot.damagePopups}
                povPlayerId={povId}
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
                roundElapsedSec={snapshot.presentation?.roundSec ?? snapshot.round.roundElapsedSec ?? 0}
                killFeed={snapshot.killFeed}
                simSpeed={simSpeed}
                paused={paused}
                coachFocus={selectedCoachPlayerId ?? undefined}
                renderSuspended={Boolean(coachEditor || whiteboardEditor || activeReplayClip)}
                pingModeEnabled={pingModeEnabled}
                pingTargetLabel={pingTargetLabel}
                onMapClick={handleMapClick}
                onPlayerClick={handleSelectPov}
              />}


              {!fog && !skipMode && !activeReplayClip && snapshot.phase!=='MATCH_END' && <>
                {showKillFeed && (snapshot.phase==='LIVE_ROUND'||snapshot.phase==='POST_PLANT') && <div className="director-cards">
                  {snapshot.round.clutchState?.active && <strong data-testid="director-clutch">
                    {snapshot.round.clutchState.vsLabel} · {snapshot.round.clutchState.playerHandle}
                    {snapshot.round.spikePlanted && ' · 包 '+snapshot.round.spikeTimerSec.toFixed(1)+'s'}
                    {snapshot.round.isFakeDefuse?' · 假拆':snapshot.round.defuseProgress?' · 拆 '+Math.floor(snapshot.round.defuseProgress*100)+'%':''}
                  </strong>}
                  {directorFeed(snapshot.matchId,snapshot.bo3.currentMapIndex,snapshot.round.roundNumber,snapshot.killFeed)
                    .slice(0,snapshot.round.clutchState?.active?1:2).map(({event:e,kills,revenge})=>
                    <span key={e.id} data-testid="director-kill">
                      {kills.some(k=>k.isFirstBlood)&&<b>首杀 </b>}
                      {revenge && revenge.victimHandle+' 阵亡 → '}{e.killerHandle}
                      {kills.length>1 && <b> {streak(kills.length)}</b>}
                      {e.isRefrag?' 补枪':''}{e.throughSmoke?' 穿烟':''}{e.headshot?' 爆头':''} → {e.victimHandle}
                    </span>)}
                </div>}
                {!remote && turning && turning.clip.mapIndex===snapshot.bo3.currentMapIndex && snapshot.phase!=='TACTICAL_TIMEOUT' &&
                  <button type="button" data-testid="turn-replay" className="director-turn" onClick={openTurn}>
                    R{turning.clip.roundNumber} · {turning.label}　回看转折
                  </button>}
              </>}

              {/* Round End, Barrier Drop & Halftime Side-Swap Banners */}
              <BarrierDropBannerOverlay banner={snapshot.round.barrierDropBanner} />
              <SideSwapBannerOverlay banner={snapshot.round.sideSwapBanner} />
              <RoundBannerOverlay
                banner={snapshot.round.weaponRecoveryRemainingSec !== undefined &&
                  snapshot.round.weaponRecoveryRemainingSec <= 4 ? null : snapshot.lastRoundBanner}
                highlightTags={currentBannerHighlights}
              />
            </div>
            {!remote && !skipMode && <QuickBench snapshot={snapshot} players={controlledPlayers}
              selected={selectedCoachPlayer?.playerId} select={setSelectedCoachPlayerId}
              issue={handleSetPlayerMicro} open={jumpToCoach} paused={paused} />}
            {!skipMode&&<div className="arena-transport">
          {!remote&&<button
            type="button"
            onClick={handleTogglePause}
            ref={pauseButtonRef}
            aria-pressed={paused}
            data-testid="pause-toggle-btn"
            className={`flex min-h-11 items-center gap-1.5 rounded-board px-3.5 py-1.5 text-xs font-black transition ${
              paused
                ? 'bg-good text-void hover:bg-good'
                : 'border border-warn/40 bg-warn/12 text-warn hover:bg-warn/20'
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
          </button>}
          {/* Speed Controls */}
          <div className="speed-controls flex items-center gap-1" role="group" aria-label="播放速度">
            {SIM_SPEEDS.filter(spd=>!remote||spd===1||spd===2).map((spd) => (
              <button
                key={`spd-${spd}`}
                type="button"
                aria-pressed={simSpeed === spd}
                data-testid={`speed-btn-${spd}`}
                onClick={() => handleSpeedChange(spd)}
                className={`min-h-11 min-w-11 rounded-control px-2 font-mono text-[11px] font-black transition ${
                  simSpeed === spd
                    ? 'bg-hover text-ink'
                    : 'text-muted hover:bg-raised hover:text-ink'
                }`}
              >
                {spd}x
              </button>
            ))}
          </div>
              <div aria-label="近期回合" className="arena-timeline">
                {snapshot.round.roundHistory.slice(-8).map(r=><i key={r.roundNumber}
                  title={'R'+r.roundNumber+' · '+(r.winnerSide==='A'?snapshot.teamA:snapshot.teamB).shortName+' 胜'}
                  data-win={r.winnerSide===controlledSide}/>)}
              </div>
            </div>}
            <LiveKillFeedDock
              id={killFeedId}
              visible={showKillFeed && !activeReplayClip}
              ultimateCasts={snapshot.ultimateCasts}
              mapIndex={snapshot.bo3.currentMapIndex}
              roundNumber={snapshot.round.roundNumber}
              attackingSide={snapshot.round.attackingSide}
              killFeed={snapshot.killFeed}
            />
            <details className="mdm-density-detail"><summary>视角与走势</summary>
            <div className="mdm-density-detail mdm-pov mt-2 w-full">
              <PovFocusCard
                player={povPlayer}
                team={povTeam}
                attackingSide={snapshot.round.attackingSide}
                manualOverride={Boolean(followed) || snapshot.manualPovOverride}
                following={Boolean(followed)}
                onResetAutoDirector={handleResetAutoDirector}
              />
            </div>
            {!skipMode && !fog && <div className="mdm-density-detail"><BroadcastTrendPanel snapshot={snapshot} /></div>}
            </details>
          </div>

          {/* Right Team B 5v5 Sidebar */}
          <div className="order-3 min-w-0">
            <TeamRosterSidebar
              team={snapshot.teamB}
              side="B"
              players={teamBPlayers}
              ultimateCasts={snapshot.ultimateCasts}
              attackingSide={snapshot.round.attackingSide}
              povPlayerId={povId}
              manualPovOverride={Boolean(followed) || snapshot.manualPovOverride}
              isControlledSide={controlledSide === 'B'}
              povLocked={Boolean(fog&&controlledSide!=='B')}
              selectedCoachPlayerId={selectedCoachPlayerId}
              onSelectCoachPlayer={setSelectedCoachPlayerId}
              following={Boolean(followed)}
              onSelectPov={handleSelectPov}
              onUnlockPov={handleResetAutoDirector}
            />
          </div>
        </div>

        {/* Live Coach Console (Zero Map Occlusion, Controls Only User's Team) */}
        {!remote&&<div inert={Boolean(skipMode)} ref={coachRef} hidden={!benchOpen} onKeyDown={e=>{if(e.key==='Escape'&&!e.defaultPrevented)backToArena()}} className="mdm-live-coach" id={coachId}
          tabIndex={-1} role="region" aria-label="临场教练台">
          <div className="mdm-console-nav">
            <span>R{snapshot.round.roundNumber} · {snapshot.teamA.shortName}　{snapshot.teamARounds} : {snapshot.teamBRounds}　{snapshot.teamB.shortName}</span>
            <button type="button" onClick={backToArena} data-testid="back-to-arena">
              <ChevronUp size={16} />返回比赛
            </button>
          </div>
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
          timeoutUnavailable={snapshot.timeout.unavailable}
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
          onRequestTimeout={()=>{setBenchOpen(false);handleRequestTacticalTimeout();}}
          onSavePlaybook={(pb) => {
            const saved = savePlaybook(pb);
            showBoardNotice(`📋 已保存绝活战术：【${saved.name}】`);
          }}
          onInvokePlaybook={handleInvokePlaybook}
          onDeletePlaybook={deletePlaybook}
        />
        </div>

        }
        {/* Bottom VCT Live Commentary Ticker & Broadcast Director Controls */}
        <details className="mdm-director circuit-panel p-3"><summary>解说记录与导播设置</summary>
          {/* Commentary Ticker Row */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-2.5">
            <div data-testid="coach-live-track" className="min-w-0 grow basis-52 rounded-lg border-l-2 border-teal-300 bg-teal-950/40 px-3 py-1.5 text-xs font-semibold text-teal-100">
              <strong className="text-teal-300">{order ? (order.startsAt??0)>snapshot.round.roundNumber ? '暂停 · 下回合起' : '暂停生效 '+(4-order.remainingRounds)+'/3' : '战术指挥'}　</strong>
              {guidance ?? '等待开局布置'}
            </div>
            <div className="flex min-w-0 grow basis-64 items-center gap-2.5">
              <span className="inline-flex shrink-0 items-center gap-1.5 rounded border border-key/40 bg-key/15 px-2 py-0.5 font-mono text-[11px] font-black tracking-wider text-attack">
                <MessageSquare className="h-3 w-3" />
                <span>现场解说</span>
              </span>
              <div className="min-w-0">
                <p
                  className={`wrap-anywhere text-xs font-semibold sm:text-sm ${
                    latestComment?.importance === 'highlight'
                      ? 'text-warn'
                      : 'text-copy'
                  }`}
                  data-testid="live-commentary-ticker"
                >
                  {latestComment?.text ?? '比赛准备就绪，等待导播信号...'}
                </p>
                {recentStyle && recentStyle.id !== latestComment?.id && (
                  <p className="mt-1 wrap-anywhere text-xs text-good" data-testid="live-style-ticker">
                    {recentStyle.text}
                  </p>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={() => setCommentaryExpanded((v) => !v)}
              className="mdm-density-detail flex min-h-11 shrink-0 items-center gap-1 rounded-control border border-line bg-raised px-2.5 py-1 text-[11px] font-semibold text-copy transition hover:border-rule hover:bg-hover hover:text-ink"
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
            <div className="mdm-density-detail vct-inset my-2.5 max-h-56 divide-y divide-line overflow-y-auto rounded-board p-2.5 text-xs">
              {snapshot.commentaryFeed.map((item) => (
                <div
                  key={item.id}
                  className={`flex items-start gap-2 py-2 wrap-anywhere ${
                    item.importance === 'highlight'
                      ? 'font-bold text-warn'
                      : 'text-copy'
                  }`}
                >
                  <span className="shrink-0 font-mono text-[11px] text-muted tabular-nums">
                    [R{item.roundNumber} · {item.timestampSec.toFixed(0)}s]
                  </span>
                  <span>{item.text}</span>
                </div>
              ))}
            </div>
          )}

          {/* Broadcast Controls Toolbar */}
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2.5">
            <div className="mdm-density-detail flex flex-wrap items-center gap-2">
              {/* Telestrator Toggle */}
              <button
                type="button"
                aria-pressed={showTelestrator}
                onClick={() => setShowTelestrator((v) => !v)}
                className={`flex min-h-11 items-center gap-1.5 rounded-board border px-2.5 py-1.5 text-xs font-bold transition ${
                  showTelestrator
                    ? 'border-warn/45 bg-warn/12 text-warn'
                    : 'border-line bg-white/[0.03] text-muted hover:text-copy'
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
                aria-pressed={showCallouts}
                className={`flex min-h-11 items-center gap-1.5 rounded-board border px-2.5 py-1.5 text-xs font-bold transition ${
                  showCallouts
                    ? 'border-sky-400/45 bg-sky-400/12 text-sky-200'
                    : 'border-line bg-white/[0.03] text-muted hover:text-copy'
                }`}
              >
                <span>报点 {showCallouts ? 'ON' : 'OFF'}</span>
              </button>

              {/* Camera Director Toggle */}
              <button
                type="button"
                onClick={() => setCameraDirectorEnabled((v) => !v)}
                data-testid="camera-director-toggle"
                aria-pressed={cameraDirectorEnabled}
                className={`flex min-h-11 items-center gap-1.5 rounded-board border px-2.5 py-1.5 text-xs font-bold transition ${
                  cameraDirectorEnabled
                    ? 'border-good/45 bg-good/12 text-good'
                    : 'border-line bg-white/[0.03] text-muted hover:text-copy'
                }`}
              >
                <Video className="h-3.5 w-3.5" />
                <span>镜头导演 {cameraDirectorEnabled ? 'ON' : 'OFF'}</span>
              </button>

              {highlights.length > 0 && (
                <span
                  data-testid="live-highlight-count-badge"
                  className="inline-flex items-center gap-1.5 rounded-board border border-warn/45 bg-warn/15 px-2.5 py-1.5 font-mono text-[11px] font-black text-warn"
                >
                  <Film className="h-3.5 w-3.5" />
                  <span>精彩回放 · {highlights.length}</span>
                </span>
              )}
            </div>

            {/* Right: Audio & Fast-Forward Controls */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="vct-inset flex items-center gap-2 rounded-board px-2.5 py-1">
                <button
                  type="button"
                  onClick={handleToggleMute}
                  aria-pressed={muted}
                  className="text-copy transition hover:text-ink"
                  title={muted ? '开启直播音效' : '静音'}
                >
                  {muted ? (
                    <VolumeX className="h-4 w-4 text-attack" />
                  ) : (
                    <Volume2 className="h-4 w-4 text-good" />
                  )}
                </button>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={muted ? 0 : volume}
                  onChange={(e) => handleVolumeChange(Number(e.target.value))}
                  className="w-16 accent-good"
                  aria-label="音效音量"
                />
              </div>

            </div>
          </div>
        </details>

        {/* Tactical Timeout Broadcast Modal */}
        {!remote&&snapshot.phase === 'TACTICAL_TIMEOUT' &&
          snapshot.timeout.activeTimeoutTeam && (
            <Suspense fallback={<p role="status">正在打开教练板…</p>}><TacticalTimeoutModal snapshot={snapshot}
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
              onCancel={handleCancelTacticalTimeout}
              onSelectBuff={handleApplyTimeoutBuff}
              onOpenCoach={timeoutBoard ? () => openCoach() : undefined}
              onOpenWhiteboard={timeoutBoard ? openWhiteboard : undefined}
              nextRound={timeoutBoard?.next}
              whiteboardNextRound={whiteboardEditor?.board.next ?? simRef.current?.getWhiteboard()?.next}
            /></Suspense>
          )}
        {coachEditor && (
          <CoachControlDialog privateSession={!!session} board={coachEditor.board} map={snapshot.map} teamId={controlledTeam.id}
            initialPlayerId={coachEditor.playerId} setupOnly={coachEditor.setupOnly} halfKey={session?undefined:coachEditor.halfKey} onApply={applyCoach} onDismiss={closeCoach}/>
        )}
        {whiteboardEditor && (
          <TacticalWhiteboardDialog board={whiteboardEditor.board} map={snapshot.map}
            initialPlayerId={selectedCoachPlayerId ?? undefined} playbooks={customPlaybooks} onSave={savePlaybook}
            onApply={applyWhiteboard} onDismiss={closeWhiteboard}/>
        )}
      </div>}

      {/* Post-Match MVP & Scoreboard Modal */}
      {snapshot.phase === 'MATCH_END' && (
        <PostMatchSummaryModal footer={resultFooter}
          teamA={snapshot.teamA}
          teamB={snapshot.teamB}
          bo3={snapshot.bo3}
          mapScoreRecords={withNotes(snapshot.mapScoreRecords, notebook.current.notes)}
          confirmError={confirmError}
          onReturnAfterError={onExitToCareer}
          seriesTotals={snapshot.seriesTotals}
          isCareerMatch={activeMatchConfig.isCareerMatch}
          lowerTier={!!challengerScope}
          highlights={highlights}
          onWatchHighlight={setActiveReplayClip}
          onConfirmAndReturn={handleConfirmMatchEnd}
          onRematch={
            session || activeMatchConfig.isCareerMatch
              ? undefined
              : () =>
                  setActiveMatchConfig({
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
          turn={returnPaused!==null}
          onClose={closeReplay}
        />
      )}
    </div>
  );
}
