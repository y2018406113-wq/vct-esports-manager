import { motion, useReducedMotion } from 'framer-motion';
import { useLayoutEffect, useRef, useState } from 'react';
import { Award, Briefcase, Calendar } from 'lucide-react';
import { REGIONS_BY_ID } from '../../data';
import { historicalChampionsRule, historicalMastersRule } from '../../data/eras/historicalTournamentRules';
import { internationalVenue, internationalAwardLabel } from '../../data/eras/internationalVenues';
import { regionalPlayoffsComplete, useCareerStore } from '../../store';
import type { ChampionshipRecord, ScheduleMatch, Team } from '../../types';
import { ChampionshipPointsPanel } from './ChampionshipPointsPanel';
import { Circuit2024Regional } from './Circuit2024Cards';
import { KickoffBracketPanel } from './KickoffBracketPanel';
import { MastersTournamentPanel } from './MastersTournamentPanel';
import { PlayoffsBracketPanel } from './PlayoffsBracketPanel';
import { RegularSeasonPanel } from './RegularSeasonPanel';
import { StageSmartStrip } from './SmartAdvanceBar';
import { ScrimPanel } from './ScrimPanel';
import { MapPracticeEntry } from './MapPractice';
import { ChampionsTournamentPanel } from './ChampionsTournamentPanel';
import { SeasonStageUnavailable, SeasonTimelineStepper, phaseToTimelineStage, type TimelineNodeId } from './SeasonTimelineStepper';
import { CoachCheckpoint, CoachHeader } from './CoachHeader';
import { useScrollToTopOnStageChange } from './TournamentStagePresentation';

function SeasonHonors({ record, onInspectTeam }: {record: ChampionshipRecord; onInspectTeam: (team: Team) => void}) {
  const year = record.seasonYear;
  const city = internationalVenue(year,'CHAMPIONS_SHANGHAI',record.format2027).city;
  const names = new Map(record.finalPoints?.map((row) => [row.teamId, row.shortName]));
  const name = (id: string) => names.get(id) ?? id.replace(/^hist-\d+:/, '').toUpperCase();
  const regions = [record.kickoffChampions, record.stage1Champions, record.stage2Champions];
  const labels = ['启点赛', 'Stage 1', 'Stage 2'];
  return <details className="py-2">
    <summary className="cursor-pointer text-ink">{year} · {city}全球冠军 {record.championShortName}</summary>
    <div className="mt-2 space-y-2">
      <p>我队成绩 {record.userPlacement}{record.userSeasonTrophies?.length ? ` · ${record.userSeasonTrophies.map(trophy => internationalAwardLabel(year,trophy)).join(' / ')}` : ''}</p>
      {regions.map((champions, i) => champions && <p key={labels[i]}>
        {labels[i]}冠军 {Object.values(REGIONS_BY_ID).flatMap((region) => {
          const id = champions[region.id];
          return id ? [`${region.shortName} ${name(id)}`] : [];
        }).join(' / ')}
      </p>)}
      {record.mastersSantiagoChampionId && <p>{internationalVenue(year,'MASTERS_SANTIAGO',record.format2027).city}大师赛冠军 {name(record.mastersSantiagoChampionId)}</p>}
      {record.mastersLondonChampionId && <p>{internationalVenue(year,'MASTERS_LONDON',record.format2027).city}大师赛冠军 {name(record.mastersLondonChampionId)}</p>}
      {record.finalPoints ? <ChampionshipPointsPanel archivedSeason={record} onInspectTeam={onInspectTeam}/>
        : <p className="text-xs text-muted">此存档版本仅保存了该年的荣誉记录。</p>}
    </div>
  </details>;
}

export function HistoricalSeasonHub({onInspectTeam,onWatchMatch,activeMatchId,onResume}:{
  onInspectTeam:(team:Team)=>void;
  onWatchMatch:(match:ScheduleMatch)=>void;
  activeMatchId:string|null;
  onResume:()=>void;
}) {
  const reduceMotion = useReducedMotion();
  const history = useCareerStore((s)=>s.historical);
  const phase = useCareerStore((s)=>s.phase);
  const team = useCareerStore((s)=>s.userTeamId ? s.teams[s.userTeamId] : undefined);
  const kickoffBrackets = useCareerStore((s)=>s.kickoffBrackets);
  const stage1Schedule = useCareerStore((s)=>s.stage1Regular);
  const stage2Schedule = useCareerStore((s)=>s.stage2Regular);
  const teams = useCareerStore((s)=>s.teams);
  const honors = useCareerStore((s)=>s.championshipHistory);
  const stage1Playoffs = useCareerStore((s)=>s.stage1Playoffs);
  const stage2Playoffs = useCareerStore((s)=>s.stage2Playoffs);
  const next = useCareerStore((s)=>s.proceedHistoricalMasters);
  const mastersSantiago = useCareerStore((s)=>s.mastersSantiago);
  const mastersLondon = useCareerStore((s)=>s.mastersLondon);
  const worlds = useCareerStore((s)=>s.championsShanghai);
  const enterWorlds = useCareerStore((s)=>s.proceedHistoricalChampions);
  const activeStage = phaseToTimelineStage(phase);
  const [viewedStage, setViewedStage] = useState(activeStage);
  const [regularReview, setRegularReview] = useState(false);
  const [showPoints, setShowPoints] = useState(false);
  const [showClub, setShowClub] = useState(false);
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
    setShowClub(false);
  }

  function openCurrentSchedule() {
    setShowPoints(false);
    setShowClub(false);
    scheduleNav.current?.focus({ preventScroll: true });
    scheduleNav.current?.scrollIntoView({ block: 'start' });
  }


  if(!history || !team) return null;
  const cups2027=history.format==='cups-2027';
  const finals = cups2027?internationalVenue(history.year,'CHAMPIONS_SHANGHAI',true):historicalChampionsRule(history.year);
  const activeMasters = phase === 'MASTERS_SANTIAGO' ? mastersSantiago : phase === 'MASTERS_LONDON' ? mastersLondon : null;
  const activePlayoffs = phase === 'STAGE_1_PLAYOFFS' || phase === 'STAGE_2_PLAYOFFS';
  const activeStageLabel = activeMasters?.nameZh ?? (activeStage === 'KICKOFF' ? '赛区启点赛'
    : activeStage === 'CHAMPIONS_SHANGHAI' ? `${finals?.city ?? ''}全球冠军赛`
    : cups2027?(activeStage==='STAGE_2'?'Cup 2 第二杯赛':'Cup 1 第一杯赛'):(activeStage === 'STAGE_2' ? '第二赛段' : '第一赛段') + (activePlayoffs ? '季后赛' : '常规赛'));
  const protectedCareer = Boolean(activeMatchId);
  const isReviewing = viewedStage !== activeStage;
  const isSecond = viewedStage === 'STAGE_2';
  const bracket = isSecond ? stage2Playoffs : stage1Playoffs;
  const schedule = isSecond ? stage2Schedule : stage1Schedule;
  const inPlayoffs = isReviewing ? Boolean(bracket) : activePlayoffs;
  const playoffsDone = !protectedCareer && !isReviewing && inPlayoffs && regionalPlayoffsComplete(bracket);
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
      className="season-hub min-h-screen" aria-label="历史赛季赛程">
      <div className="season-stack mx-auto max-w-7xl">
        <CoachHeader team={team} stageLabel={activeStageLabel} onInspect={onInspectTeam}
          onSchedule={!isReviewing && !regularReview && viewData ? openCurrentSchedule : undefined}/>
        <CoachCheckpoint onResume={onResume}/>
        <SeasonTimelineStepper viewedStage={viewedStage} onSelectStage={selectStage} />
        <nav ref={scheduleNav} tabIndex={-1} className="season-tabs" aria-label="历史赛季页面">
          <button type="button" className="circuit-link" aria-pressed={!showPoints && !showClub}
            onClick={()=>{setShowPoints(false); setShowClub(false);}}><Calendar size={16}/><span>赛事赛程</span></button>
          <button type="button" className="circuit-link" aria-pressed={showPoints}
            onClick={()=>{setShowPoints(true); setShowClub(false);}}><Award size={16}/><span>全年积分</span></button>
          <button type="button" className="circuit-link" aria-label="俱乐部与荣誉殿堂" aria-pressed={showClub}
            onClick={()=>{setShowClub(true); setShowPoints(false);}}>
            <Briefcase size={16}/><span>俱乐部<span className="tab-long">与荣誉殿堂</span></span>
          </button>
        </nav>
        {isReviewing && !showPoints && <button type="button" className="season-resume" onClick={()=>selectStage(activeStage)}>
          只读回看 · 点击返回当前赛程
        </button>}
        {!protectedCareer && !isReviewing && !regularReview && !showClub && !showPoints && <StageSmartStrip readOnly={protectedCareer || isReviewing || regularReview} />}
        {!protectedCareer && !isReviewing && !regularReview && !showClub && !showPoints && <MapPracticeEntry />}
        {showClub ? <div className="club-ops space-y-4">
          <ScrimPanel readOnly={isReviewing || regularReview}/>
        </div> : showPoints ? <ChampionshipPointsPanel onInspectTeam={onInspectTeam}/> :
          !viewData ? <SeasonStageUnavailable /> :
          viewedStage === 'KICKOFF' ? <KickoffBracketPanel onOpenClub={() => setShowClub(true)} onInspectTeam={onInspectTeam} onWatchMatch={onWatchMatch}
            activeMatchId={activeMatchId} readOnly={protectedCareer || isReviewing}/> :
          (viewedStage === 'MASTERS_SANTIAGO' || viewedStage === 'MASTERS_LONDON') && masters
          ? <MastersTournamentPanel key={viewedStage} masters={masters} onInspectTeam={onInspectTeam}
              onWatchMatch={onWatchMatch} activeMatchId={activeMatchId} readOnly={protectedCareer || isReviewing}/>
          : viewedStage === 'CHAMPIONS_SHANGHAI' && worlds ? <>
          <div className="circuit-panel p-4 text-sm text-copy">
            {history.year === 2024 && !worlds.circuit2024 ? '此旧档保留 2024 首尔的真实 16 队和小组首战。' : '参赛席位由本档第二赛段季后赛及全年积分决定。'}
            {!worlds.qualifiers.some((q)=>q.teamId===team.id) && ' 你执教的队伍未获得参赛席位，可观战或模拟。'}
          </div>
          <ChampionsTournamentPanel readOnly={protectedCareer} champions={worlds} onInspectTeam={onInspectTeam} onWatchMatch={onWatchMatch} activeMatchId={activeMatchId}/>
        </> : <>
        <div className="circuit-panel p-4 text-sm text-copy">
          <p>{cups2027?'12 队杯赛，前四号种子首轮轮空。图池使用游戏模拟配置，非已确认的官方 2027 图池。':'使用当年的赛程和存档阵容。已核对局按赛事图池选图，图池待核的对局仍可模拟比分。'}</p>
          {history.year > 2024 && <p className="mt-1">同分先比交手，再比较图差和回合差，完全同分按俱乐部编号排序。加赛简化为上述排序。</p>}
          {history.year === 2026 && inPlayoffs && <p className="mt-1">
            {isSecond ? '第二赛段缺少可用的挑战者阵容与附加赛结构。试玩由两组前四进入赛区季后赛。' : '中国赛区额外排位赛简化为直接按常规赛组内排名落位。'}
          </p>}
          {inPlayoffs && <div className="mt-3 flex flex-wrap gap-2">
            {!cups2027&&<button type="button" className="circuit-link" onClick={()=>setRegularReview(!regularReview)}>{regularReview ? '返回季后赛' : '回顾常规赛'}</button>}
            {nextMasters && <button type="button" className="circuit-cta px-3 py-2" onClick={()=>{if (next()) setRegularReview(false);}}>进入{nextMasters.city}大师赛</button>}
            {playoffsDone && isSecond && <button type="button" className="circuit-cta px-3 py-2" onClick={()=>enterWorlds()}>进入{finals?.city}全球冠军赛</button>}
          </div>}
        </div>
        {inPlayoffs && !regularReview ? history.year === 2024
          ? <Circuit2024Regional key={viewedStage} brackets={bracket} kind={isSecond ? 'S2' : 'S1'} onInspectTeam={onInspectTeam}
              onWatchMatch={onWatchMatch} activeMatchId={activeMatchId} readOnly={protectedCareer || isReviewing}/>
          : <PlayoffsBracketPanel key={viewedStage} stageType={isSecond ? 'STAGE_2_PLAYOFFS' : 'STAGE_1_PLAYOFFS'}
              onGoToRegular={()=>{if(!cups2027)setRegularReview(true)}} onInspectTeam={onInspectTeam} onWatchMatch={onWatchMatch}
              activeMatchId={activeMatchId} readOnly={protectedCareer || isReviewing}/>
          : <RegularSeasonPanel
          key={viewedStage} stageType={isSecond?'STAGE_2_REGULAR':'STAGE_1_REGULAR'}
          onInspectTeam={onInspectTeam} onWatchMatch={onWatchMatch} activeMatchId={activeMatchId}
          scheduleOverride={schedule} historicalSchedule readOnly={protectedCareer || isReviewing || inPlayoffs}
        />}
        </>}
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
      </div>
    </motion.section>
  );
}
