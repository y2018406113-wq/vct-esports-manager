import { isCircuit2024 } from '../../store/format2024';
import { Circuit2024Regional } from './Circuit2024Cards';
import { useLayoutEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Award,
  Briefcase,
  Calendar,
  Crown,
  DollarSign,
  Eye,
  Save,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import { AGENTS_BY_ID, REGIONS_BY_ID, TRAIT_DEFINITIONS, getTeamAverageRating } from '../../data';
import { getPlayerTraits } from '../../engine';
import { useCareerStore, useMatchStore } from '../../store';
import type { CareerPhase, ScheduleMatch, Team } from '../../types';
import { ChampionshipPointsPanel } from './ChampionshipPointsPanel';
import { ChampionsTournamentPanel } from './ChampionsTournamentPanel';
import { KickoffBracketPanel } from './KickoffBracketPanel';
import { MastersTournamentPanel } from './MastersTournamentPanel';
import { useScrollToTopOnStageChange } from './TournamentStagePresentation';
import { PlayoffsBracketPanel } from './PlayoffsBracketPanel';
import { RegularSeasonPanel } from './RegularSeasonPanel';
import { TransferMarketPanel } from './TransferMarket';
import {
  SeasonTimelineStepper,
  type TimelineNodeId,
} from './SeasonTimelineStepper';
import { TeamBadge } from './TeamBadge';

interface SeasonHubProps {
  onInspectTeam: (team: Team) => void;
  onWatchMatch?: (match: ScheduleMatch) => void;
  activeMatchId?: string | null;
}

type HubTab = 'STAGE' | 'POINTS' | 'CLUB_OPS';

function phaseToNodeId(phase: CareerPhase): TimelineNodeId {
  switch (phase) {
    case 'KICKOFF':
      return 'KICKOFF';
    case 'MASTERS_SANTIAGO':
      return 'MASTERS_SANTIAGO';
    case 'STAGE_1_REGULAR':
    case 'STAGE_1_PLAYOFFS':
      return 'STAGE_1';
    case 'MASTERS_LONDON':
      return 'MASTERS_LONDON';
    case 'STAGE_2_REGULAR':
    case 'STAGE_2_PLAYOFFS':
      return 'STAGE_2';
    case 'CHAMPIONS_SHANGHAI':
    case 'COMPLETED':
      return 'CHAMPIONS_SHANGHAI';
    default:
      return 'KICKOFF';
  }
}

function getPhaseLabelZh(phase: CareerPhase, seasonYear: number): string {
  switch (phase) {
    case 'KICKOFF':
      return '阶段一 · 赛区启点赛';
    case 'MASTERS_SANTIAGO':
      return seasonYear===2024?'阶段二 · 马德里大师赛':'阶段二 · 圣地亚哥大师赛';
    case 'STAGE_1_REGULAR':
      return '阶段三 · Stage 1 常规赛';
    case 'STAGE_1_PLAYOFFS':
      return '阶段三 · Stage 1 赛区季后赛';
    case 'MASTERS_LONDON':
      return seasonYear===2024?'阶段四 · 上海大师赛':'阶段四 · 伦敦大师赛';
    case 'STAGE_2_REGULAR':
      return '阶段五 · Stage 2 常规赛';
    case 'STAGE_2_PLAYOFFS':
      return '阶段五 · Stage 2 赛区季后赛';
    case 'CHAMPIONS_SHANGHAI':
      return seasonYear===2024?'阶段六 · 首尔全球冠军赛':'阶段六 · 上海全球冠军赛';
    case 'COMPLETED':
      return `${seasonYear} 赛季圆满收官`;
    default:
      return '赛事进行中';
  }
}

export function SeasonHub({
  onInspectTeam,
  onWatchMatch,
  activeMatchId,
}: SeasonHubProps) {
  const circuit2024=useCareerStore(s=>isCircuit2024(s.historical));
  const seasonYear = useCareerStore((s) => s.seasonYear);
  const userTeamId = useCareerStore((s) => s.userTeamId);
  const teams = useCareerStore((s) => s.teams);
  const phase = useCareerStore((s) => s.phase);
  const kickoffBrackets = useCareerStore((s) => s.kickoffBrackets);
  const mastersSantiago = useCareerStore((s) => s.mastersSantiago);
  const stage1Regular = useCareerStore((s) => s.stage1Regular);
  const stage1Playoffs = useCareerStore((s) => s.stage1Playoffs);
  const mastersLondon = useCareerStore((s) => s.mastersLondon);
  const stage2Regular = useCareerStore((s) => s.stage2Regular);
  const stage2Playoffs = useCareerStore((s) => s.stage2Playoffs);
  const championsShanghai = useCareerStore((s) => s.championsShanghai);
  const championshipHistory = useCareerStore((s) => s.championshipHistory);
  const migrationNotice = useCareerStore((s) => s.migrationNotice);
  const clubFinance = useCareerStore((s) => s.clubFinance);
  const scrimQuota = useCareerStore((s) => s.scrimQuota);
  const freeAgents = useCareerStore((s) => s.freeAgents);
  const lastSavedAt = useCareerStore((s) => s.lastSavedAt);
  const storageBackend = useCareerStore((s) => s.storageBackend);
  const returnToLobby = useCareerStore((s) => s.returnToLobby);
  const saveCurrentCareer = useCareerStore((s) => s.saveCurrentCareer);
  const dismissMigrationNotice = useCareerStore((s) => s.dismissMigrationNotice);
  const [expandedFaId, setExpandedFaId] = useState<string | null>(null);
  const getChampionshipPointsBoard = useCareerStore(
    (s) => s.getChampionshipPointsBoard,
  );
  const liveMatchId = useMatchStore((s) => s.matchId);

  const [activeTab, setActiveTab] = useState<HubTab>('STAGE');
  const [viewedStage, setViewedStage] = useState<TimelineNodeId>(() =>
    phaseToNodeId(phase),
  );
  const [stageSubView, setStageSubView] = useState<'REGULAR' | 'PLAYOFFS'>(
    phase === 'STAGE_1_PLAYOFFS' || phase === 'STAGE_2_PLAYOFFS'
      ? 'PLAYOFFS'
      : 'REGULAR',
  );
  const [saveFeedback, setSaveFeedback] = useState<string | null>(null);

  useScrollToTopOnStageChange('season-hub', phase, true);

  // Auto-follow live phase transitions
  useLayoutEffect(() => {
    setViewedStage(phaseToNodeId(phase));
    if (phase === 'STAGE_1_PLAYOFFS' || phase === 'STAGE_2_PLAYOFFS') {
      setStageSubView('PLAYOFFS');
    } else if (phase === 'STAGE_1_REGULAR' || phase === 'STAGE_2_REGULAR') {
      setStageSubView('REGULAR');
    }
  }, [phase]);

  const userTeam = userTeamId ? teams[userTeamId] : undefined;
  const resolvedActiveMatchId = activeMatchId ?? liveMatchId;

  const userPointsRow = useMemo(() => {
    if (!userTeam) return null;
    return (
      getChampionshipPointsBoard(userTeam.region).find(
        (r) => r.teamId === userTeam.id,
      ) ?? null
    );
  }, [
    userTeam,
    getChampionshipPointsBoard,
    phase,
    kickoffBrackets,
    mastersSantiago,
    stage1Regular,
    stage1Playoffs,
    mastersLondon,
    stage2Regular,
    stage2Playoffs,
  ]);

  const userStatusByStage = useMemo<Partial<Record<TimelineNodeId, string>>>(() => {
    if (!userTeamId) return {};
    const status: Partial<Record<TimelineNodeId, string>> = {};
    if (mastersSantiago) {
      const inTop = mastersSantiago.topSeeds.some((t) => t.teamId === userTeamId);
      const inSwiss = Boolean(mastersSantiago.swissRecords[userTeamId]);
      status.MASTERS_SANTIAGO =
        mastersSantiago.championTeamId === userTeamId
          ? '夺冠！'
          : inTop || inSwiss
            ? '已参赛'
            : '未晋级';
    }
    if (mastersLondon) {
      const inTop = mastersLondon.topSeeds.some((t) => t.teamId === userTeamId);
      const inSwiss = Boolean(mastersLondon.swissRecords[userTeamId]);
      status.MASTERS_LONDON =
        mastersLondon.championTeamId === userTeamId
          ? '夺冠！'
          : inTop || inSwiss
            ? '已参赛'
            : '未晋级';
    }
    if (championsShanghai) {
      const qual = championsShanghai.qualifiers.find(
        (q) => q.teamId === userTeamId,
      );
      status.CHAMPIONS_SHANGHAI =
        championsShanghai.championTeamId === userTeamId
          ? '世界冠军！'
          : qual
            ? circuit2024 && !championsShanghai.circuit2024
              ? '实录席位'
              : qual.method === 'STAGE_2_DIRECT' ? 'S2直通晋级' : '积分晋级'
            : '未入围';
    }
    return status;
  }, [userTeamId, circuit2024, mastersSantiago, mastersLondon, championsShanghai]);

  const handleSave = async () => {
    const backend = await saveCurrentCareer();
    setSaveFeedback(backend ? `已保存 (${backend})` : '已保存');
    setTimeout(() => setSaveFeedback(null), 2500);
  };

  const activeNode = phaseToNodeId(phase);
  const isViewingPastStage =
    phase !== 'COMPLETED' && viewedStage !== activeNode;

  return (
    <div className="broadcast-grid-bg min-h-screen px-4 py-5 sm:px-8">
      <div className="mx-auto max-w-7xl space-y-5">
        {/* Legacy Save Migration Banner */}
        {migrationNotice && (
          <div className="flex items-start justify-between gap-3 rounded-xl border border-amber-400/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
            <div className="flex items-center gap-2.5">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-300" />
              <span>{migrationNotice}</span>
            </div>
            <button
              type="button"
              onClick={dismissMigrationNotice}
              className="rounded p-1 text-amber-300 hover:bg-white/10"
              aria-label="关闭迁移提示"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Top Broadcast Club Header */}
        <header className="circuit-banner flex flex-wrap items-center justify-between gap-5 px-5 py-6 sm:px-7">
          <div className="flex items-center gap-4">
            {userTeam && <TeamBadge team={userTeam} size="md" />}
            <div>
              <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold uppercase">
                <span className="text-[#FF4655]">VCT {seasonYear} OFFICIAL CIRCUIT</span>
                {userTeam && (
                  <>
                    <span
                      className="rounded px-1.5 py-0.5"
                      style={{
                        backgroundColor: `${REGIONS_BY_ID[userTeam.region].themeColor}22`,
                        color: REGIONS_BY_ID[userTeam.region].themeColor,
                      }}
                    >
                      {REGIONS_BY_ID[userTeam.region].nameZh}
                    </span>
                    <span className="rounded bg-[#00E5CC]/15 px-1.5 py-0.5 font-mono text-[#00E5CC]">
                      {userTeam.group} 组
                    </span>
                  </>
                )}
                <span className="rounded bg-white/10 px-1.5 py-0.5 text-slate-200">
                  {getPhaseLabelZh(phase, seasonYear)}
                </span>
              </div>
              <h1 className="club-title mt-1 text-white">
                {userTeam?.name ?? 'VCT Club'}{' '}
                {userTeam && (
                  <span className="ml-2 font-mono text-sm font-semibold text-[#00E5CC]">
                    OVR {getTeamAverageRating(userTeam)}
                  </span>
                )}
              </h1>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {userPointsRow && (
              <button
                type="button"
                onClick={() => setActiveTab('POINTS')}
                className="flex items-center gap-1.5 rounded-lg border border-amber-400/35 bg-amber-400/10 px-3 py-1.5 text-xs text-amber-200 hover:bg-amber-400/20"
              >
                <Award className="h-3.5 w-3.5 text-amber-300" />
                <span>冠军赛积分</span>
                <span className="font-mono font-black text-white">
                  {userPointsRow.totalPoints} 分
                </span>
                <span className="text-[10px] text-amber-300">
                  (赛区 #{userPointsRow.rank})
                </span>
              </button>
            )}

            <div className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-black/30 px-3 py-1.5 text-xs">
              <DollarSign className="h-3.5 w-3.5 text-emerald-400" />
              <span className="text-slate-400">资金</span>
              <span className="font-mono font-bold text-white tabular-nums">
                ${clubFinance.balance.toLocaleString()}
              </span>
            </div>

            {userTeam && (
              <button
                type="button"
                onClick={() => onInspectTeam(userTeam)}
                className="flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-white/10"
              >
                <Eye className="h-3.5 w-3.5 text-[#00E5CC]" />
                <span>我队阵容</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => void handleSave()}
              className="flex items-center gap-1.5 rounded-lg border border-[#00E5CC]/40 bg-[#00E5CC]/15 px-3 py-1.5 text-xs font-bold text-[#00E5CC] hover:bg-[#00E5CC]/25"
            >
              <Save className="h-3.5 w-3.5" />
              <span>{saveFeedback ?? '保存存档'}</span>
            </button>

            <button
              type="button"
              onClick={returnToLobby}
              className="flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-semibold text-slate-300 hover:bg-white/10 hover:text-white"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>选队大厅</span>
            </button>
          </div>
        </header>

        {/* 6-Stage Season Timeline Stepper */}
        <SeasonTimelineStepper
          currentPhase={phase}
          viewedStage={viewedStage}
          onSelectStage={(nodeId) => {
            setViewedStage(nodeId);
            setActiveTab('STAGE');
            if (nodeId === 'STAGE_1') {
              setStageSubView(stage1Playoffs ? 'PLAYOFFS' : 'REGULAR');
            } else if (nodeId === 'STAGE_2') {
              setStageSubView(stage2Playoffs ? 'PLAYOFFS' : 'REGULAR');
            }
          }}
          userStatusByStage={userStatusByStage}
          circuit2024={circuit2024}
        />

        {/* Sub Navigation */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setActiveTab('STAGE')}
              aria-pressed={activeTab === 'STAGE'}
              className="circuit-link"
            >
              <Calendar className="h-4 w-4" />
              <span>赛事对阵与赛程</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('POINTS')}
              aria-pressed={activeTab === 'POINTS'}
              className="circuit-link"
            >
              <Award className="h-4 w-4" />
              <span>冠军赛积分总榜</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('CLUB_OPS')}
              aria-pressed={activeTab === 'CLUB_OPS'}
              className="circuit-link"
            >
              <Briefcase className="h-4 w-4" />
              <span>俱乐部与荣誉殿堂</span>
            </button>
          </div>

          <div className="flex items-center gap-3">
            {isViewingPastStage && activeTab === 'STAGE' && (
              <button
                type="button"
                onClick={() => setViewedStage(activeNode)}
                className="rounded-lg border border-[#00E5CC]/40 bg-[#00E5CC]/15 px-3 py-1 text-[11px] font-bold text-[#00E5CC] hover:bg-[#00E5CC]/25"
              >
                正在回顾历史阶段 · 点击返回当前赛程
              </button>
            )}
            {lastSavedAt && (
              <span className="text-[11px] text-slate-500">
                存储: {storageBackend ?? 'indexeddb'} ·{' '}
                {new Date(lastSavedAt).toLocaleTimeString()}
              </span>
            )}
          </div>
        </div>

        {/* Active View */}
        {activeTab === 'STAGE' && (
          <>
            {viewedStage === 'KICKOFF' && (circuit2024 ?
              <Circuit2024Regional brackets={kickoffBrackets} kind="KICKOFF" onInspectTeam={onInspectTeam}
                onWatchMatch={onWatchMatch} activeMatchId={resolvedActiveMatchId} readOnly={phase!=='KICKOFF'}/> :
              (
              <KickoffBracketPanel
                onInspectTeam={onInspectTeam}
                onWatchMatch={onWatchMatch}
                activeMatchId={resolvedActiveMatchId}
                readOnly={phase !== 'KICKOFF'}
              />
            ))}

            {viewedStage === 'MASTERS_SANTIAGO' && mastersSantiago && (
              <MastersTournamentPanel
                masters={mastersSantiago}
                onInspectTeam={onInspectTeam}
                onWatchMatch={onWatchMatch}
                activeMatchId={resolvedActiveMatchId}
                readOnly={phase !== 'MASTERS_SANTIAGO'}
              />
            )}

            {viewedStage === 'STAGE_1' && (
              <div className="space-y-4">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setStageSubView('REGULAR')}
                    className={`rounded-lg px-3.5 py-1.5 text-xs font-bold transition ${
                      stageSubView === 'REGULAR'
                        ? 'bg-[#00E5CC] text-[#080C12]'
                        : 'border border-white/10 bg-[#10161F] text-slate-300'
                    }`}
                  >
                    {circuit2024?'Stage 1 常规赛（跨组 · 120 场）':'Stage 1 常规赛 (120场)'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setStageSubView('PLAYOFFS')}
                    className={`flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-bold transition ${
                      stageSubView === 'PLAYOFFS'
                        ? 'bg-[#00E5CC] text-[#080C12]'
                        : 'border border-white/10 bg-[#10161F] text-slate-300'
                    }`}
                  >
                    <Trophy className="h-3.5 w-3.5" />
                    <span>Stage 1 赛区 {circuit2024?6:8} 强季后赛</span>
                  </button>
                </div>

                {stageSubView === 'REGULAR' ? (
                  <RegularSeasonPanel
                    stageType="STAGE_1_REGULAR"
                    scheduleOverride={stage1Regular}
                    readOnly={phase !== 'STAGE_1_REGULAR'}
                    onInspectTeam={onInspectTeam}
                    onGoToPlayoffs={() => setStageSubView('PLAYOFFS')}
                    onWatchMatch={onWatchMatch}
                    activeMatchId={resolvedActiveMatchId}
                  />
                ) : circuit2024 ? (
                  <Circuit2024Regional brackets={stage1Playoffs} kind="S1" onInspectTeam={onInspectTeam}
                    onWatchMatch={onWatchMatch} activeMatchId={resolvedActiveMatchId} readOnly={phase!=='STAGE_1_PLAYOFFS'}/>
                ) : (
                  <PlayoffsBracketPanel
                    stageType="STAGE_1_PLAYOFFS"
                    bracketsOverride={stage1Playoffs}
                    readOnly={phase !== 'STAGE_1_PLAYOFFS'}
                    onInspectTeam={onInspectTeam}
                    onGoToRegular={() => setStageSubView('REGULAR')}
                    onWatchMatch={onWatchMatch}
                    activeMatchId={resolvedActiveMatchId}
                  />
                )}
              </div>
            )}

            {viewedStage === 'MASTERS_LONDON' && mastersLondon && (
              <MastersTournamentPanel
                masters={mastersLondon}
                onInspectTeam={onInspectTeam}
                onWatchMatch={onWatchMatch}
                activeMatchId={resolvedActiveMatchId}
                readOnly={phase !== 'MASTERS_LONDON'}
              />
            )}

            {viewedStage === 'STAGE_2' && (
              <div className="space-y-4">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setStageSubView('REGULAR')}
                    className={`rounded-lg px-3.5 py-1.5 text-xs font-bold transition ${
                      stageSubView === 'REGULAR'
                        ? 'bg-[#00E5CC] text-[#080C12]'
                        : 'border border-white/10 bg-[#10161F] text-slate-300'
                    }`}
                  >
                    {circuit2024?'Stage 2 常规赛（组内 · 100 场）':'Stage 2 常规赛 (重抽分组 · 120场)'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setStageSubView('PLAYOFFS')}
                    className={`flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-bold transition ${
                      stageSubView === 'PLAYOFFS'
                        ? 'bg-[#00E5CC] text-[#080C12]'
                        : 'border border-white/10 bg-[#10161F] text-slate-300'
                    }`}
                  >
                    <Trophy className="h-3.5 w-3.5" />
                    <span>Stage 2 赛区 {circuit2024?6:8} 强季后赛</span>
                  </button>
                </div>

                {stageSubView === 'REGULAR' ? (
                  <RegularSeasonPanel
                    stageType="STAGE_2_REGULAR"
                    scheduleOverride={stage2Regular}
                    readOnly={phase !== 'STAGE_2_REGULAR'}
                    onInspectTeam={onInspectTeam}
                    onGoToPlayoffs={() => setStageSubView('PLAYOFFS')}
                    onWatchMatch={onWatchMatch}
                    activeMatchId={resolvedActiveMatchId}
                  />
                ) : circuit2024 ? (
                  <Circuit2024Regional brackets={stage2Playoffs} kind="S2" onInspectTeam={onInspectTeam}
                    onWatchMatch={onWatchMatch} activeMatchId={resolvedActiveMatchId} readOnly={phase!=='STAGE_2_PLAYOFFS'}/>
                ) : (
                  <PlayoffsBracketPanel
                    stageType="STAGE_2_PLAYOFFS"
                    bracketsOverride={stage2Playoffs}
                    readOnly={phase !== 'STAGE_2_PLAYOFFS'}
                    onInspectTeam={onInspectTeam}
                    onGoToRegular={() => setStageSubView('REGULAR')}
                    onWatchMatch={onWatchMatch}
                    activeMatchId={resolvedActiveMatchId}
                  />
                )}
              </div>
            )}

            {viewedStage === 'CHAMPIONS_SHANGHAI' && championsShanghai && (
              <ChampionsTournamentPanel
                champions={championsShanghai}
                onInspectTeam={onInspectTeam}
                onWatchMatch={onWatchMatch}
                onStartNextSeason={() => setViewedStage('KICKOFF')}
                activeMatchId={resolvedActiveMatchId}
                readOnly={
                  phase !== 'CHAMPIONS_SHANGHAI' && phase !== 'COMPLETED'
                }
              />
            )}
          </>
        )}

        {activeTab === 'POINTS' && (
          <ChampionshipPointsPanel onInspectTeam={onInspectTeam} />
        )}

        {activeTab === 'CLUB_OPS' && (
          <div className="space-y-6">
            {championshipHistory.length > 0 && (
              <section className="rounded-xl border border-amber-400/25 bg-[#10161F] p-5">
                <div className="mb-3 flex items-center gap-2 text-xs font-black tracking-wider text-amber-300 uppercase">
                  <Crown className="h-4 w-4" />
                  <span>生涯荣誉殿堂 Hall of Fame ({championshipHistory.length} 赛季)</span>
                </div>
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
                  {championshipHistory.map((rec) => {
                    const champTeam = teams[rec.championTeamId];
                    const santiagoTeam = rec.mastersSantiagoChampionId
                      ? teams[rec.mastersSantiagoChampionId]
                      : undefined;
                    const londonTeam = rec.mastersLondonChampionId
                      ? teams[rec.mastersLondonChampionId]
                      : undefined;
                    return (
                      <div
                        key={rec.seasonYear}
                        className="space-y-2 rounded-xl border border-white/10 bg-black/30 p-4"
                      >
                        <div className="flex items-center gap-3">
                          {champTeam && <TeamBadge team={champTeam} size="sm" />}
                          <div>
                            <div className="font-mono text-xs font-black text-amber-300">
                              {rec.seasonYear} CHAMPIONS {rec.seasonYear === 2024 ? 'SEOUL' : 'SHANGHAI'}
                            </div>
                            <div className="text-sm font-black text-white">
                              总冠军：{rec.championName}
                            </div>
                          </div>
                        </div>
                        <div className="space-y-0.5 border-t border-white/10 pt-2 text-[11px] text-slate-400">
                          {santiagoTeam && (
                            <div>{circuit2024?'马德里':'圣地亚哥'}大师赛：{santiagoTeam.shortName}</div>
                          )}
                          {londonTeam && (
                            <div>{circuit2024?'上海':'伦敦'}大师赛：{londonTeam.shortName}</div>
                          )}
                          <div className="text-[#00E5CC]">
                            我队成绩：{rec.userPlacement}
                          </div>
                          {rec.userSeasonTrophies &&
                            rec.userSeasonTrophies.length > 0 && (
                              <div className="text-amber-300">
                                赛季奖杯：{rec.userSeasonTrophies.join('、')}
                              </div>
                            )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            <TransferMarketPanel />

            <div className="market-layout">
              <div className="circuit-panel scrim-panel p-5">
                <div className="flex items-center gap-2 text-sm font-bold text-[#77e5d7] uppercase">
                  <Briefcase className="h-4 w-4" />
                  <span>赛间训练赛配额</span>
                </div>
                <div className="mt-3 font-mono text-2xl font-black text-white tabular-nums">
                  {scrimQuota.remainingThisWeek} / {scrimQuota.maxPerWeek} 场可用
                </div>
                <p className="mt-2 text-xs text-slate-400">
                  已配置每周训练赛次数、历史记录与地图熟练度成长字段。
                </p>
              </div>

              <div className="circuit-panel min-w-0 p-4 sm:p-5">
                <div className="market-heading mb-4 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-base font-bold text-white">
                    <Users className="h-4 w-4 text-[#FF6270]" />
                    <span>{seasonYear} 自由人转会市场池 ({freeAgents.length})</span>
                  </div>
                  <span className="text-[11px] text-slate-500">
                    点击卡片或悬停特质查看完整五维能力与特质效果
                  </span>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {freeAgents.map((fa) => {
                    const isExpanded = expandedFaId === fa.id;
                    const traits = getPlayerTraits(fa);
                    const stats = [
                      { k: 'Aim', v: fa.aim },
                      { k: 'Sense', v: fa.gameSense },
                      { k: 'Clutch', v: fa.clutch },
                      { k: 'Util', v: fa.utility },
                      { k: 'Comp', v: fa.composure },
                    ];
                    return (
                      <div
                        key={fa.id}
                        role="button"
                        aria-expanded={isExpanded}
                        tabIndex={0}
                        onClick={() => setExpandedFaId(isExpanded ? null : fa.id)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setExpandedFaId(isExpanded ? null : fa.id);
                          }
                        }}
                        className={`market-card rounded-lg border p-3.5 text-left transition-colors ${
                          isExpanded
                            ? 'border-[#00E5CC]/60 bg-[#141E2B]'
                            : 'border-white/10 bg-black/30 hover:border-white/30'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="player-handle text-white">{fa.handle}</span>
                          <span className="font-mono text-xs font-bold text-[#00E5CC]">
                            OVR {fa.rating}
                          </span>
                        </div>
                        <div className="mt-1 flex items-center justify-between text-[11px] text-slate-400">
                          <span>
                            {fa.role} · ${(Number(fa.marketValue ?? 0) / 1000).toFixed(0)}K
                          </span>
                          <span className="text-[10px] text-slate-500">
                            {isExpanded ? '收起' : '五维详情'}
                          </span>
                        </div>
                        <div className="mt-2 flex flex-wrap gap-1">
                          {traits.map((tid) => {
                            const def = TRAIT_DEFINITIONS[tid];
                            return (
                              <span
                                key={tid}
                                title={def.description}
                                className="rounded border px-1.5 py-0.5 text-[10px] font-bold"
                                style={{
                                  borderColor: `${def.color}66`,
                                  backgroundColor: `${def.color}20`,
                                  color: def.color,
                                }}
                              >
                                {def.name}
                              </span>
                            );
                          })}
                        </div>
                        {/* Compact Five-Dim Summary Bars */}
                        <div className="mt-2.5 grid grid-cols-5 gap-1 border-t border-white/10 pt-2 font-mono text-[9px]">
                          {stats.map((s) => (
                            <div key={s.k} className="text-center">
                              <div className="text-slate-500">{s.k}</div>
                              <div
                                className={`font-bold ${
                                  s.v >= 90
                                    ? 'text-[#00E5CC]'
                                    : s.v < 75
                                      ? 'text-rose-400'
                                      : 'text-slate-200'
                                }`}
                              >
                                {s.v}
                              </div>
                            </div>
                          ))}
                        </div>
                        {isExpanded && (
                          <div className="mt-2.5 space-y-1.5 border-t border-white/10 pt-2.5 text-[10px]">
                            {traits.map((tid) => {
                              const def = TRAIT_DEFINITIONS[tid];
                              return (
                                <div key={tid} className="text-slate-300">
                                  <span className="font-bold" style={{ color: def.color }}>
                                    {def.name}：
                                  </span>
                                  <span>{def.description}</span>
                                </div>
                              );
                            })}
                            <div className="flex flex-wrap gap-1 pt-1">
                              {fa.agentPool.map((aid) => (
                                <span
                                  key={aid}
                                  className="rounded border border-white/10 bg-black/40 px-1.5 py-0.5 text-[9px] text-slate-300"
                                >
                                  {AGENTS_BY_ID[aid]?.nameZh ?? aid}
                                </span>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
