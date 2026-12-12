import { motion, useReducedMotion } from 'framer-motion';
import { useLayoutEffect, useRef, useState } from 'react';
import { ArrowLeft, CalendarDays, Eye, Save } from 'lucide-react';
import { getTeamAverageRating, REGIONS_BY_ID } from '../../data';
import { historicalChampionsRule, historicalMastersRule } from '../../data/eras/historicalTournamentRules';
import { regionalPlayoffsComplete, useCareerStore } from '../../store';
import type { ChampionshipRecord, ScheduleMatch, Team } from '../../types';
import { ChampionshipPointsPanel } from './ChampionshipPointsPanel';
import { Circuit2024Regional } from './Circuit2024Cards';
import { KickoffBracketPanel } from './KickoffBracketPanel';
import { MastersTournamentPanel } from './MastersTournamentPanel';
import { PlayoffsBracketPanel } from './PlayoffsBracketPanel';
import { RegularSeasonPanel } from './RegularSeasonPanel';
import { ScrimPanel } from './ScrimPanel';
import { ChampionsTournamentPanel } from './ChampionsTournamentPanel';
import { SeasonStageUnavailable, SeasonTimelineStepper, phaseToTimelineStage, type TimelineNodeId } from './SeasonTimelineStepper';
import { TeamBadge } from './TeamBadge';
import { useScrollToTopOnStageChange } from './TournamentStagePresentation';
import { TransferMarketPanel } from './TransferMarket';

function SeasonHonors({ record, onInspectTeam }: {record: ChampionshipRecord; onInspectTeam: (team: Team) => void}) {
  const year = record.seasonYear;
  const rule = historicalChampionsRule(year);
  const names = new Map(record.finalPoints?.map((row) => [row.teamId, row.shortName]));
  const name = (id: string) => names.get(id) ?? id.replace(/^hist-\d+:/, '').toUpperCase();
  const regions = [record.kickoffChampions, record.stage1Champions, record.stage2Champions];
  const labels = ['启点赛', 'Stage 1', 'Stage 2'];
  return <details className="py-2">
    <summary className="cursor-pointer text-ink">{year} · {rule?.city}全球冠军 {record.championShortName}</summary>
    <div className="mt-2 space-y-2">
      <p>我队成绩 {record.userPlacement}{record.userSeasonTrophies?.length ? ` · ${record.userSeasonTrophies.join(' / ')}` : ''}</p>
      {regions.map((champions, i) => champions && <p key={labels[i]}>
        {labels[i]}冠军 {Object.values(REGIONS_BY_ID).flatMap((region) => {
          const id = champions[region.id];
          return id ? [`${region.shortName} ${name(id)}`] : [];
        }).join(' / ')}
      </p>)}
      {record.mastersSantiagoChampionId && <p>{historicalMastersRule(year, 'MASTERS_SANTIAGO')?.city}大师赛冠军 {name(record.mastersSantiagoChampionId)}</p>}
      {record.mastersLondonChampionId && <p>{historicalMastersRule(year, 'MASTERS_LONDON')?.city}大师赛冠军 {name(record.mastersLondonChampionId)}</p>}
      {record.finalPoints ? <ChampionshipPointsPanel archivedSeason={record} onInspectTeam={onInspectTeam}/>
        : <p className="text-xs text-muted">此存档版本仅保存了该年的荣誉记录。</p>}
    </div>
  </details>;
}

export function HistoricalSeasonHub({onInspectTeam,onWatchMatch,activeMatchId}:{
  onInspectTeam:(team:Team)=>void;
  onWatchMatch:(match:ScheduleMatch)=>void;
  activeMatchId:string|null;
}) {
  const reduceMotion = useReducedMotion();
  const history = useCareerStore((s)=>s.historical);
  const phase = useCareerStore((s)=>s.phase);
  const team = useCareerStore((s)=>s.userTeamId ? s.teams[s.userTeamId] : undefined);
  const kickoffBrackets = useCareerStore((s)=>s.kickoffBrackets);
  const stage1Schedule = useCareerStore((s)=>s.stage1Regular);
  const stage2Schedule = useCareerStore((s)=>s.stage2Regular);
  const teams = useCareerStore((s)=>s.teams);
  const save = useCareerStore((s)=>s.saveCurrentCareer);
  const savedAt = useCareerStore((s)=>s.lastSavedAt);
  const honors = useCareerStore((s)=>s.championshipHistory);
  const stage1Playoffs = useCareerStore((s)=>s.stage1Playoffs);
  const stage2Playoffs = useCareerStore((s)=>s.stage2Playoffs);
  const next = useCareerStore((s)=>s.proceedHistoricalMasters);
  const mastersSantiago = useCareerStore((s)=>s.mastersSantiago);
  const mastersLondon = useCareerStore((s)=>s.mastersLondon);
  const worlds = useCareerStore((s)=>s.championsShanghai);
  const enterWorlds = useCareerStore((s)=>s.proceedHistoricalChampions);
  const back = useCareerStore((s)=>s.returnToLobby);
  const activeStage = phaseToTimelineStage(phase);
  const [viewedStage, setViewedStage] = useState(activeStage);
  const [regularReview, setRegularReview] = useState(false);
  const [showPoints, setShowPoints] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState<string | null>(null);
  const scheduleNav = useRef<HTMLElement>(null);

  useScrollToTopOnStageChange('historical-season-hub', phase, true);

  useLayoutEffect(() => {
    setViewedStage(activeStage);
    setRegularReview(false);
  }, [activeStage, phase]);

  function selectStage(stage: TimelineNodeId) {
    setViewedStage(stage);
    setRegularReview(false);
    setShowPoints(false);
  }

  function openCurrentSchedule() {
    setShowPoints(false);
    scheduleNav.current?.focus({ preventScroll: true });
    scheduleNav.current?.scrollIntoView({ block: 'start' });
  }

  async function handleSave() {
    setSaveFeedback('正在保存…');
    const backend = await save();
    if (backend === 'memory') {
      setSaveFeedback('仅保存在当前页面');
    } else {
      setSaveFeedback(backend ? '已保存存档' : '保存失败，请重试');
    }
  }

  if(!history || !team) return null;
  const finals = historicalChampionsRule(history.year);
  const activeMasters = phase === 'MASTERS_SANTIAGO' ? mastersSantiago : phase === 'MASTERS_LONDON' ? mastersLondon : null;
  const activePlayoffs = phase === 'STAGE_1_PLAYOFFS' || phase === 'STAGE_2_PLAYOFFS';
  const activeStageLabel = activeMasters?.nameZh ?? (activeStage === 'KICKOFF' ? '赛区启点赛'
    : activeStage === 'CHAMPIONS_SHANGHAI' ? `${finals?.city ?? ''}全球冠军赛`
    : (activeStage === 'STAGE_2' ? '第二赛段' : '第一赛段') + (activePlayoffs ? '季后赛' : '常规赛'));
  const isReviewing = viewedStage !== activeStage;
  const isSecond = viewedStage === 'STAGE_2';
  const bracket = isSecond ? stage2Playoffs : stage1Playoffs;
  const schedule = isSecond ? stage2Schedule : stage1Schedule;
  const inPlayoffs = isReviewing ? Boolean(bracket) : activePlayoffs;
  const playoffsDone = !isReviewing && inPlayoffs && regionalPlayoffsComplete(bracket);
  const nextMasters = !isSecond && playoffsDone ? historicalMastersRule(history.year, 'MASTERS_LONDON') : undefined;
  const masters = viewedStage === 'MASTERS_SANTIAGO' ? mastersSantiago : mastersLondon;
  const viewData = {
    KICKOFF: kickoffBrackets,
    MASTERS_SANTIAGO: mastersSantiago,
    STAGE_1: stage1Schedule.length || stage1Playoffs,
    MASTERS_LONDON: mastersLondon,
    STAGE_2: stage2Schedule.length || stage2Playoffs,
    CHAMPIONS_SHANGHAI: worlds,
  }[viewedStage];
  const yearArchived = honors.some(record => record.seasonYear === history.year);
  const mastersHonors = yearArchived ? [] : [mastersSantiago, mastersLondon].filter(event => event?.championTeamId);
  const playoffHonors = (history.playoffHonors ?? []).filter(honor => !honors.some(record => record.seasonYear === honor.year && record.stage2Champions));
  return (
    <motion.section initial={reduceMotion ? false : { opacity: 0.55 }} animate={{ opacity: 1 }} transition={{ duration: 0.16 }}
      className="broadcast-grid-bg min-h-screen px-gutter py-4" aria-label="历史赛季赛程">
      <div className="mx-auto max-w-7xl space-y-3">
        <header className="circuit-banner flex flex-wrap items-center justify-between gap-3 p-4">
          <div className="flex min-w-0 items-center gap-3">
            <TeamBadge team={team}/>
            <div className="min-w-0">
              <div className="circuit-eyebrow">{history.year} 年度赛季 · {REGIONS_BY_ID[history.region].nameZh}</div>
              <h1 className="vct-display wrap-anywhere text-heading leading-tight text-ink">{team.name}</h1>
              <p className="text-sm text-copy">同年估值 OVR {getTeamAverageRating(team)} · {activeStageLabel}</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-1">
            {!isReviewing && !regularReview && Boolean(viewData) && (
              <button type="button" className="circuit-cta inline-flex min-h-11 items-center gap-2 px-3 text-sm" onClick={openCurrentSchedule}>
                <CalendarDays className="h-4 w-4" aria-hidden="true" />查看当前赛程
              </button>
            )}
            <button type="button" className="circuit-link min-h-11" onClick={()=>onInspectTeam(team)}><Eye className="h-4 w-4"/>我队阵容</button>
            <button type="button" className="circuit-link min-h-11" onClick={handleSave}><Save className="h-4 w-4"/>保存存档</button>
            <button type="button" className="circuit-link min-h-11" onClick={back}><ArrowLeft className="h-4 w-4"/>选队大厅</button>
            <span role="status" className="self-center text-xs text-copy empty:hidden">{saveFeedback ?? (savedAt ? '已保存' : '')}</span>
          </div>
        </header>
        <SeasonTimelineStepper viewedStage={viewedStage} onSelectStage={selectStage} />
        <ScrimPanel readOnly={isReviewing || regularReview}/>
        {!isReviewing && !regularReview && <TransferMarketPanel />}
        {(honors.length > 0 || playoffHonors.length > 0 || mastersHonors.length > 0) && <section className="circuit-panel p-4 text-sm text-copy" aria-label="生涯荣誉">
          <h2 className="mb-2 font-semibold text-ink">生涯荣誉</h2>
          {honors.map(record=><SeasonHonors key={record.seasonYear} record={record} onInspectTeam={onInspectTeam}/>)}
          {playoffHonors.map(honor => <p key={`${honor.year}-${honor.stage}-${honor.region}`}>
            {honor.year} · {REGIONS_BY_ID[honor.region].nameZh} · Stage {honor.stage} 冠军 {honor.teamShortName}
          </p>)}
          {mastersHonors.map(event => event?.championTeamId && <p key={event.id}>
            {history.year} · {event.nameZh} 冠军 {teams[event.championTeamId]?.shortName}
          </p>)}
        </section>}
        <nav ref={scheduleNav} tabIndex={-1} className="flex scroll-mt-36 flex-wrap gap-1 border-b border-rule sm:scroll-mt-20" aria-label="历史赛季页面">
          <button type="button" className="circuit-link" aria-pressed={!showPoints} onClick={()=>setShowPoints(false)}>赛事赛程</button>
          <button type="button" className="circuit-link" aria-pressed={showPoints} onClick={()=>setShowPoints(true)}>全年积分</button>
          {isReviewing && !showPoints && <button type="button" className="circuit-link ml-auto border border-warn/40 bg-warn/10" onClick={()=>selectStage(activeStage)}>
            只读回看 · 点击返回当前赛程
          </button>}
        </nav>
        {showPoints ? <ChampionshipPointsPanel onInspectTeam={onInspectTeam}/> :
          !viewData ? <SeasonStageUnavailable /> :
          viewedStage === 'KICKOFF' ? <KickoffBracketPanel onInspectTeam={onInspectTeam} onWatchMatch={onWatchMatch}
            activeMatchId={activeMatchId} readOnly={isReviewing}/> :
          (viewedStage === 'MASTERS_SANTIAGO' || viewedStage === 'MASTERS_LONDON') && masters
          ? <MastersTournamentPanel key={viewedStage} masters={masters} onInspectTeam={onInspectTeam}
              onWatchMatch={onWatchMatch} activeMatchId={activeMatchId} readOnly={isReviewing}/>
          : viewedStage === 'CHAMPIONS_SHANGHAI' && worlds ? <>
          <div className="circuit-panel p-4 text-sm text-copy">
            {history.year === 2024 ? '此旧档保留 2024 首尔的真实 16 队和小组首战。' : '参赛席位由本档第二赛段季后赛及全年积分决定。'}
            {!worlds.qualifiers.some((q)=>q.teamId===team.id) && ' 你执教的队伍未获得参赛席位，可观战或模拟。'}
          </div>
          <ChampionsTournamentPanel champions={worlds} onInspectTeam={onInspectTeam} onWatchMatch={onWatchMatch} activeMatchId={activeMatchId}/>
        </> : <>
        <div className="circuit-panel p-4 text-sm text-copy">
          <p>使用当年的赛程和存档阵容。已核对局按赛事图池选图，图池待核的对局仍可模拟比分。</p>
          {history.year > 2024 && <p className="mt-1">同分先比交手，再比较图差和回合差，完全同分按俱乐部编号排序。加赛简化为上述排序。</p>}
          {history.year === 2026 && inPlayoffs && <p className="mt-1">
            {isSecond ? '第二赛段缺少可用的挑战者阵容与附加赛结构。试玩由两组前四进入赛区季后赛。' : '中国赛区额外排位赛简化为直接按常规赛组内排名落位。'}
          </p>}
          {inPlayoffs && <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className="circuit-link" onClick={()=>setRegularReview(!regularReview)}>{regularReview ? '返回季后赛' : '回顾常规赛'}</button>
            {nextMasters && <button type="button" className="circuit-cta px-3 py-2" onClick={()=>{if (next()) setRegularReview(false);}}>进入{nextMasters.city}大师赛</button>}
            {playoffsDone && isSecond && <button type="button" className="circuit-cta px-3 py-2" onClick={()=>enterWorlds()}>进入{finals?.city}全球冠军赛</button>}
          </div>}
        </div>
        {inPlayoffs && !regularReview ? history.year === 2024
          ? <Circuit2024Regional key={viewedStage} brackets={bracket} kind={isSecond ? 'S2' : 'S1'} onInspectTeam={onInspectTeam}
              onWatchMatch={onWatchMatch} activeMatchId={activeMatchId} readOnly={isReviewing}/>
          : <PlayoffsBracketPanel key={viewedStage} stageType={isSecond ? 'STAGE_2_PLAYOFFS' : 'STAGE_1_PLAYOFFS'}
              onGoToRegular={()=>setRegularReview(true)} onInspectTeam={onInspectTeam} onWatchMatch={onWatchMatch}
              activeMatchId={activeMatchId} readOnly={isReviewing}/>
          : <RegularSeasonPanel
          key={viewedStage} stageType={isSecond?'STAGE_2_REGULAR':'STAGE_1_REGULAR'}
          onInspectTeam={onInspectTeam} onWatchMatch={onWatchMatch} activeMatchId={activeMatchId}
          scheduleOverride={schedule} historicalSchedule readOnly={isReviewing || inPlayoffs}
        />}
        </>}
      </div>
    </motion.section>
  );
}
