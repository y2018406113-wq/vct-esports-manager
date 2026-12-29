import { internationalVenue, internationalAwardLabel } from '../../data/eras/internationalVenues';
import { isCircuit2024 } from '../../store/format2024';
import { Circuit2024Regional } from './Circuit2024Cards';
import { useContext, useLayoutEffect, useMemo, useState } from 'react';
import { OpenMarket } from './manager/MarketEntry';
import {
  AlertTriangle,
  Award,
  Briefcase,
  Calendar,
  Crown,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import { AGENTS_BY_ID, TRAIT_DEFINITIONS } from '../../data';
import { getPlayerTraits } from '../../engine/TraitModifiers';
import { useCareerStore } from '../../store';
import { marketRegion } from '../../store/transferEngine';
import type { CareerPhase, ScheduleMatch, Team } from '../../types';
import { ChampionshipPointsPanel } from './ChampionshipPointsPanel';
import { ChampionsTournamentPanel } from './ChampionsTournamentPanel';
import { KickoffBracketPanel } from './KickoffBracketPanel';
import { MastersTournamentPanel } from './MastersTournamentPanel';
import { useScrollToTopOnStageChange } from './TournamentStagePresentation';
import { PlayoffsBracketPanel } from './PlayoffsBracketPanel';
import { RegularSeasonPanel } from './RegularSeasonPanel';
import { StageSmartStrip } from './SmartAdvanceBar';
import { ScrimPanel } from './ScrimPanel';
import { MapPracticeEntry } from './MapPractice';
import { RegionBadge } from './PlayerRegion';
import {
  SeasonStageUnavailable,
  SeasonTimelineStepper,
  phaseToTimelineStage,
  type TimelineNodeId,
} from './SeasonTimelineStepper';
import { TeamBadge } from './TeamBadge';
import { CoachCheckpoint, CoachHeader } from './CoachHeader';

interface SeasonHubProps {
  onInspectTeam: (team: Team) => void;
  onWatchMatch?: (match: ScheduleMatch) => void;
  activeMatchId?: string | null;
  onResume: () => void;
}

type HubTab = 'STAGE' | 'POINTS' | 'CLUB_OPS';

function getPhaseLabelZh(phase: CareerPhase, seasonYear: number): string {
  switch (phase) {
    case 'KICKOFF':
      return '阶段一 · 赛区启点赛';
    case 'MASTERS_SANTIAGO':
      return `阶段二 · ${internationalVenue(seasonYear,phase).city}大师赛`;
    case 'STAGE_1_REGULAR':
      return '阶段三 · Stage 1 常规赛';
    case 'STAGE_1_PLAYOFFS':
      return '阶段三 · Stage 1 赛区季后赛';
    case 'MASTERS_LONDON':
      return `阶段四 · ${internationalVenue(seasonYear,phase).city}大师赛`;
    case 'STAGE_2_REGULAR':
      return '阶段五 · Stage 2 常规赛';
    case 'STAGE_2_PLAYOFFS':
      return '阶段五 · Stage 2 赛区季后赛';
    case 'CHAMPIONS_SHANGHAI':
      return `阶段六 · ${internationalVenue(seasonYear,phase).city}全球冠军赛`;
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
  onResume,
}: SeasonHubProps) {
  const market = useContext(OpenMarket);
  const circuit2024=useCareerStore(s=>isCircuit2024(s.historical));
  const cups2027=useCareerStore(s=>s.historical?.format==='cups-2027');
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
  const iglNotice = useCareerStore(s => s.iglNotice);
  const dismissIglNotice = useCareerStore(s => s.dismissIglNotice);
  const migrationNotice = useCareerStore((s) => s.migrationNotice);
  const freeAgents = useCareerStore((s) => s.freeAgents);
  const dismissMigrationNotice = useCareerStore((s) => s.dismissMigrationNotice);
  const [expandedFaId, setExpandedFaId] = useState<string | null>(null);
  const getChampionshipPointsBoard = useCareerStore(
    (s) => s.getChampionshipPointsBoard,
  );

  const [activeTab, setActiveTab] = useState<HubTab>('STAGE');
  const [viewedStage, setViewedStage] = useState<TimelineNodeId>(() =>
    phaseToTimelineStage(phase),
  );
  const [stageSubView, setStageSubView] = useState<'REGULAR' | 'PLAYOFFS'>(
    phase === 'STAGE_1_PLAYOFFS' || phase === 'STAGE_2_PLAYOFFS'
      ? 'PLAYOFFS'
      : 'REGULAR',
  );

  useScrollToTopOnStageChange('season-hub', phase, true);

  // Auto-follow live phase transitions
  useLayoutEffect(() => {
    setViewedStage(phaseToTimelineStage(phase));
    if (phase === 'STAGE_1_PLAYOFFS' || phase === 'STAGE_2_PLAYOFFS') {
      setStageSubView('PLAYOFFS');
    } else if (phase === 'STAGE_1_REGULAR' || phase === 'STAGE_2_REGULAR') {
      setStageSubView('REGULAR');
    }
  }, [phase]);

  const userTeam = userTeamId ? teams[userTeamId] : undefined;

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


  const protectedCareer = Boolean(activeMatchId);
  const activeNode = phaseToTimelineStage(phase);
  const isViewingPastStage = viewedStage !== activeNode;
  const reviewing = isViewingPastStage || ((viewedStage === 'STAGE_1' || viewedStage === 'STAGE_2')
    && phase !== `${viewedStage}_${stageSubView}`);
  const viewData = {
    KICKOFF: kickoffBrackets,
    MASTERS_SANTIAGO: mastersSantiago,
    STAGE_1: stage1Regular.length || stage1Playoffs,
    MASTERS_LONDON: mastersLondon,
    STAGE_2: stage2Regular.length || stage2Playoffs,
    CHAMPIONS_SHANGHAI: championsShanghai,
  }[viewedStage];

  function selectStage(nodeId: TimelineNodeId) {
    setViewedStage(nodeId);
    setActiveTab('STAGE');
    if (nodeId === 'STAGE_1') {
      setStageSubView(stage1Playoffs ? 'PLAYOFFS' : 'REGULAR');
    } else if (nodeId === 'STAGE_2') {
      setStageSubView(stage2Playoffs ? 'PLAYOFFS' : 'REGULAR');
    }
  }

  return (
    <div className="season-hub min-h-screen">
      <div className="season-stack mx-auto max-w-7xl">
        {iglNotice && (
          <div role="status" className="flex items-center justify-between gap-2 rounded-board border border-warn/40 bg-warn/10 px-4 text-sm text-warn">
            <span>👑 {iglNotice}</span>
            <button type="button" aria-label="关闭指挥递补提示" onClick={dismissIglNotice} className="p-3"><X size={16} /></button>
          </div>
        )}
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

        {userTeam && <CoachHeader team={userTeam} stageLabel={getPhaseLabelZh(phase, seasonYear)}
          points={userPointsRow} onPoints={() => setActiveTab('POINTS')} onInspect={onInspectTeam}/>}

        <CoachCheckpoint onResume={onResume}/>
        {/* 6-Stage Season Timeline Stepper */}
        <SeasonTimelineStepper viewedStage={viewedStage} onSelectStage={selectStage} />

        <nav className="season-tabs" aria-label="执教工作区">
          <button type="button" className="circuit-link" aria-pressed={activeTab === 'STAGE'}
            aria-label="赛事对阵与赛程" onClick={() => setActiveTab('STAGE')}>
            <Calendar size={16} aria-hidden="true"/><span><span className="tab-long">赛事对阵与</span>赛程</span>
          </button>
          <button type="button" className="circuit-link" aria-pressed={activeTab === 'POINTS'}
            aria-label="冠军赛积分总榜" onClick={() => setActiveTab('POINTS')}>
            <Award size={16} aria-hidden="true"/><span><span className="tab-long">冠军赛</span>积分<span className="tab-long">总</span>榜</span>
          </button>
          <button type="button" className="circuit-link" aria-pressed={activeTab === 'CLUB_OPS'}
            aria-label="俱乐部与荣誉殿堂" onClick={() => setActiveTab('CLUB_OPS')}>
            <Briefcase size={16} aria-hidden="true"/><span>俱乐部<span className="tab-long">与荣誉殿堂</span></span>
          </button>
        </nav>
        {isViewingPastStage && activeTab === 'STAGE' && (
          <button type="button" onClick={() => selectStage(activeNode)} className="season-resume">
            正在回顾历史阶段 · 点击返回当前赛程
          </button>
        )}

        {/* Active View */}
        {activeTab === 'STAGE' && !viewData && <SeasonStageUnavailable />}
        {activeTab === 'STAGE' && Boolean(viewData) && (
          <>
            {!protectedCareer && !reviewing && <StageSmartStrip readOnly={protectedCareer || reviewing} />}
            {!protectedCareer && !reviewing && <MapPracticeEntry />}
            {!protectedCareer && !reviewing && <ScrimPanel onOpenClub={() => setActiveTab('CLUB_OPS')} />}
            {viewedStage === 'KICKOFF' && (circuit2024 ?
              <Circuit2024Regional brackets={kickoffBrackets} kind="KICKOFF" onInspectTeam={onInspectTeam}
                onWatchMatch={onWatchMatch} activeMatchId={activeMatchId} readOnly={protectedCareer || phase!=='KICKOFF'}/> :
              (
              <KickoffBracketPanel
                onOpenClub={() => setActiveTab('CLUB_OPS')}
                onInspectTeam={onInspectTeam}
                onWatchMatch={onWatchMatch}
                activeMatchId={activeMatchId}
                readOnly={protectedCareer || phase !== 'KICKOFF'}
              />
            ))}

            {viewedStage === 'MASTERS_SANTIAGO' && mastersSantiago && (
              <MastersTournamentPanel
                masters={mastersSantiago}
                onInspectTeam={onInspectTeam}
                onWatchMatch={onWatchMatch}
                activeMatchId={activeMatchId}
                readOnly={protectedCareer || phase !== 'MASTERS_SANTIAGO'}
              />
            )}

            {viewedStage === 'STAGE_1' && (
              <div className="space-y-4">
                {!cups2027&&<div className="season-split flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setStageSubView('REGULAR')}
                    className={`rounded-lg px-3.5 py-1.5 text-xs font-bold transition ${
                      stageSubView === 'REGULAR'
                        ? 'bg-[#00E5CC] text-[#080C12]'
                        : 'border border-white/10 bg-[#10161F] text-slate-300'
                    }`}
                  >
                    Stage 1 常规赛（{circuit2024 && '跨组 · '}{stage1Regular.length} 场）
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
                </div>}

                {!cups2027&&stageSubView === 'REGULAR' ? (
                  <RegularSeasonPanel
                    stageType="STAGE_1_REGULAR"
                    scheduleOverride={stage1Regular}
                    readOnly={protectedCareer || phase !== 'STAGE_1_REGULAR'}
                    onInspectTeam={onInspectTeam}
                    onGoToPlayoffs={() => setStageSubView('PLAYOFFS')}
                    onWatchMatch={onWatchMatch}
                    activeMatchId={activeMatchId}
                  />
                ) : circuit2024 ? (
                  <Circuit2024Regional brackets={stage1Playoffs} kind="S1" onInspectTeam={onInspectTeam}
                    onWatchMatch={onWatchMatch} activeMatchId={activeMatchId} readOnly={protectedCareer || phase!=='STAGE_1_PLAYOFFS'}/>
                ) : (
                  <PlayoffsBracketPanel
                    stageType="STAGE_1_PLAYOFFS"
                    bracketsOverride={stage1Playoffs}
                    readOnly={protectedCareer || phase !== 'STAGE_1_PLAYOFFS'}
                    onInspectTeam={onInspectTeam}
                    onGoToRegular={() => setStageSubView('REGULAR')}
                    onWatchMatch={onWatchMatch}
                    activeMatchId={activeMatchId}
                  />
                )}
              </div>
            )}

            {viewedStage === 'MASTERS_LONDON' && mastersLondon && (
              <MastersTournamentPanel
                masters={mastersLondon}
                onInspectTeam={onInspectTeam}
                onWatchMatch={onWatchMatch}
                activeMatchId={activeMatchId}
                readOnly={protectedCareer || phase !== 'MASTERS_LONDON'}
              />
            )}

            {viewedStage === 'STAGE_2' && (
              <div className="space-y-4">
                {!cups2027&&<div className="season-split flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setStageSubView('REGULAR')}
                    className={`rounded-lg px-3.5 py-1.5 text-xs font-bold transition ${
                      stageSubView === 'REGULAR'
                        ? 'bg-[#00E5CC] text-[#080C12]'
                        : 'border border-white/10 bg-[#10161F] text-slate-300'
                    }`}
                  >
                    Stage 2 常规赛（{circuit2024 ? '组内' : '重抽分组'} · {stage2Regular.length} 场）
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
                </div>}

                {!cups2027&&stageSubView === 'REGULAR' ? (
                  <RegularSeasonPanel
                    stageType="STAGE_2_REGULAR"
                    scheduleOverride={stage2Regular}
                    readOnly={protectedCareer || phase !== 'STAGE_2_REGULAR'}
                    onInspectTeam={onInspectTeam}
                    onGoToPlayoffs={() => setStageSubView('PLAYOFFS')}
                    onWatchMatch={onWatchMatch}
                    activeMatchId={activeMatchId}
                  />
                ) : circuit2024 ? (
                  <Circuit2024Regional brackets={stage2Playoffs} kind="S2" onInspectTeam={onInspectTeam}
                    onWatchMatch={onWatchMatch} activeMatchId={activeMatchId} readOnly={protectedCareer || phase!=='STAGE_2_PLAYOFFS'}/>
                ) : (
                  <PlayoffsBracketPanel
                    stageType="STAGE_2_PLAYOFFS"
                    bracketsOverride={stage2Playoffs}
                    readOnly={protectedCareer || phase !== 'STAGE_2_PLAYOFFS'}
                    onInspectTeam={onInspectTeam}
                    onGoToRegular={() => setStageSubView('REGULAR')}
                    onWatchMatch={onWatchMatch}
                    activeMatchId={activeMatchId}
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
                activeMatchId={activeMatchId}
                readOnly={
                  protectedCareer || (phase !== 'CHAMPIONS_SHANGHAI' && phase !== 'COMPLETED')
                }
              />
            )}
          </>
        )}

        {activeTab === 'POINTS' && (
          <ChampionshipPointsPanel onInspectTeam={onInspectTeam} />
        )}

        {activeTab === 'CLUB_OPS' && (
          <div className="club-ops space-y-4">
            <ScrimPanel readOnly={reviewing} />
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
                              {rec.seasonYear} CHAMPIONS {internationalVenue(rec.seasonYear,'CHAMPIONS_SHANGHAI',rec.format2027).name.toUpperCase()}
                            </div>
                            <div className="text-sm font-black text-white">
                              总冠军：{rec.championName}
                            </div>
                          </div>
                        </div>
                        <div className="space-y-0.5 border-t border-white/10 pt-2 text-caption text-slate-400">
                          {santiagoTeam && (
                            <div>{internationalVenue(rec.seasonYear,'MASTERS_SANTIAGO',rec.format2027).city}大师赛：{santiagoTeam.shortName}</div>
                          )}
                          {londonTeam && (
                            <div>{internationalVenue(rec.seasonYear,'MASTERS_LONDON',rec.format2027).city}大师赛：{londonTeam.shortName}</div>
                          )}
                          <div className="text-good">
                            我队成绩：{rec.userPlacement}
                          </div>
                          {rec.userSeasonTrophies &&
                            rec.userSeasonTrophies.length > 0 && (
                              <div className="text-amber-300">
                                赛季奖杯：{rec.userSeasonTrophies.map(trophy => internationalAwardLabel(rec.seasonYear,trophy)).join('、')}
                              </div>
                            )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {reviewing
              ? <p className="circuit-panel p-4 text-sm text-muted">正在回看过往赛段，无法交易。返回当前赛段后可调整首发。</p>
              : <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="text-muted">下方仅列自由人。各队在约选手、青训和自创选手请进入「管理中心」。</p>
                  {market && <button className="circuit-cta min-h-11 px-4" onClick={market}>浏览全联盟 · 发起转会</button>}
                </div>}

            <div>
              <div className="circuit-panel min-w-0 p-4 sm:p-5">
                <div className="market-heading mb-4 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-base font-bold text-white">
                    <Users className="h-4 w-4 text-[#FF6270]" />
                    <span>{seasonYear} 自由人资料库 ({freeAgents.length})</span>
                  </div>
                  <span className="text-caption text-muted">
                    点击卡片查看能力与特质；请在管理中心洽谈免签。
                  </span>
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {freeAgents.map((fa) => {
                    const isExpanded = expandedFaId === fa.id;
                    const traits = getPlayerTraits(fa);
                    const stats = [
                      { k: '枪法', v: fa.aim },
                      { k: '意识', v: fa.gameSense },
                      { k: '残局', v: fa.clutch },
                      { k: '道具', v: fa.utility },
                      { k: '抗压', v: fa.composure },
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
                          <span className="font-mono text-xs font-bold text-good">
                            OVR {fa.rating}
                          </span>
                        </div>
                        {userTeam && <RegionBadge player={{ ...fa, residencyRegion: marketRegion(fa) }} team={userTeam} showLocal />}
                        <div className="mt-1 flex items-center justify-between text-caption text-slate-400">
                          <span>
                            {fa.role} · ${(Number(fa.marketValue ?? 0) / 1000).toFixed(0)}K
                          </span>
                          <span className="text-caption text-muted">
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
                                className="rounded border px-1.5 py-0.5 text-caption font-bold"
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
                        <div className="mt-2.5 grid grid-cols-5 gap-1 border-t border-white/10 pt-2 font-mono text-caption">
                          {stats.map((s) => (
                            <div key={s.k} className="text-center">
                              <div className="text-muted">{s.k}</div>
                              <div
                                className={`font-bold ${
                                  s.v >= 90
                                    ? 'text-good'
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
                          <div className="mt-2.5 space-y-1.5 border-t border-white/10 pt-2.5 text-caption">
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
                                  className="rounded border border-white/10 bg-black/40 px-1.5 py-0.5 text-caption text-slate-300"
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
