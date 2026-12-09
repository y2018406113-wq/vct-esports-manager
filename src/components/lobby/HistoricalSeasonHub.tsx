import { ArrowLeft, Eye, Save } from 'lucide-react';
import { getTeamAverageRating, REGIONS_BY_ID } from '../../data';
import { useCareerStore } from '../../store';
import type { ScheduleMatch, Team } from '../../types';
import { RegularSeasonPanel } from './RegularSeasonPanel';
import { ChampionsTournamentPanel } from './ChampionsTournamentPanel';
import { TeamBadge } from './TeamBadge';
import { TransferMarketPanel } from './TransferMarket';

export function HistoricalSeasonHub({onInspectTeam,onWatchMatch,activeMatchId}:{
  onInspectTeam:(team:Team)=>void;
  onWatchMatch:(match:ScheduleMatch)=>void;
  activeMatchId:string|null;
}) {
  const history = useCareerStore((s)=>s.historical);
  const phase = useCareerStore((s)=>s.phase);
  const team = useCareerStore((s)=>s.userTeamId ? s.teams[s.userTeamId] : undefined);
  const schedule = useCareerStore((s)=>s.regularSchedule);
  const stage2 = useCareerStore((s)=>s.stage2Regular);
  const save = useCareerStore((s)=>s.saveCurrentCareer);
  const savedAt = useCareerStore((s)=>s.lastSavedAt);
  const honors = useCareerStore((s)=>s.championshipHistory);
  const next = useCareerStore((s)=>s.proceedHistoricalStage2);
  const worlds = useCareerStore((s)=>s.championsShanghai);
  const enterWorlds = useCareerStore((s)=>s.proceedHistoricalChampions);
  const back = useCareerStore((s)=>s.returnToLobby);
  if(!history || !team) return null;
  const isSecond=phase==='STAGE_2_REGULAR';
  const inWorlds = history.year===2024 && worlds && (phase==='CHAMPIONS_SHANGHAI' || phase==='COMPLETED');
  const completed=schedule.length>0 && schedule.every((m)=>m.status==='COMPLETED');
  const nextReady=!isSecond && completed && stage2.some((m)=>m.region===history.region);
  return (
    <section className="broadcast-grid-bg min-h-screen px-4 py-6 sm:px-8" aria-label="历史赛季赛程">
      <div className="mx-auto max-w-7xl space-y-5">
        <header className="circuit-banner flex flex-wrap items-center justify-between gap-4 p-4 sm:p-5">
          <div className="flex min-w-0 items-center gap-3">
            <TeamBadge team={team}/>
            <div className="min-w-0">
              <div className="circuit-eyebrow">{history.year} 年度赛季 · {REGIONS_BY_ID[history.region].nameZh}</div>
              <h1 className="vct-display text-2xl text-white">{team.name}</h1>
              <p className="text-sm text-slate-300">同年估值 OVR {getTeamAverageRating(team)} · {inWorlds?'首尔全球冠军赛':(isSecond?'第二赛段':'第一赛段')+'常规赛'}</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="circuit-link min-h-11" onClick={()=>onInspectTeam(team)}><Eye className="h-4 w-4"/>我队阵容</button>
            <button type="button" className="circuit-link min-h-11" onClick={()=>void save()}><Save className="h-4 w-4"/>保存存档</button>
            <button type="button" className="circuit-link min-h-11" onClick={back}><ArrowLeft className="h-4 w-4"/>选队大厅</button>
          </div>
        </header>
        <TransferMarketPanel />
        {history.dynasty && honors.length > 0 && <div className="circuit-panel p-4 text-sm text-slate-300">
          <h2 className="mb-2 font-semibold text-white">生涯荣誉</h2>
          {honors.map(record=><p key={record.seasonYear}>{record.seasonYear} · {record.userSeasonTrophies?.join(' / ') || `当年全球冠军：${record.championShortName}`}</p>)}
        </div>}
        {inWorlds ? <>
          <div className="circuit-panel p-4 text-sm text-slate-300">
            历史席位：采用 2024 首尔赛真实 16 队和小组首战，赛果由当前模拟决定。
            地区季后赛及动态资格未接入，本档常规赛成绩不会改变入围名单。
            {savedAt && <span className="ml-2 text-xs text-slate-400">已保存</span>}
            {!worlds.qualifiers.some((q)=>q.teamId===team.id) && ' 你执教的队伍没有历史席位，可观战或模拟。'}
          </div>
          <ChampionsTournamentPanel champions={worlds} historicalSeoul onInspectTeam={onInspectTeam} onWatchMatch={onWatchMatch} activeMatchId={activeMatchId}/>
        </> : <>
        <div className="circuit-panel p-4 text-sm text-slate-300">
          {history.dynasty
            ? '王朝生涯：按当年真实常规赛程，对阵使用存档阵容。仍使用通用七图和现引擎兼容特工；当年启点赛、季后赛和国际赛事尚未接入。'
            : '年度赛季回放：用当季最后一场的实际五人阵容和同年数据估值，重演实际常规赛程。不逐日还原；沿用通用七图和现引擎兼容的特工；档案原角色不改。启点赛、季后赛和国际赛事不套用旧赛历。'}
          {savedAt && <span className="ml-2 text-xs text-slate-400">已保存</span>}
          {completed && <div className="mt-2">
             {nextReady
                ? <><p>第一赛段已完成。试玩从实况第二赛段赛程继续，不模拟未接入的中间赛事。</p>
                    <button type="button" className="circuit-cta mt-2 px-3 py-2" onClick={()=>next()}>进入第二赛段常规赛</button></>
                : isSecond && history.year===2024
                  ? <><p>常规赛已完成；接下来可用真实 2024 席位重演首尔全球冠军赛。地区季后赛与动态资格尚未接入。</p>
                      <button type="button" className="circuit-cta mt-2 px-3 py-2" onClick={()=>enterWorlds()}>进入 2024 全球冠军赛</button></>
                  : <p>已完成目前开放的赛段。后续赛制待验收。</p>}
          </div>}
        </div>
        <RegularSeasonPanel
          key={phase} stageType={isSecond?'STAGE_2_REGULAR':'STAGE_1_REGULAR'}
          onInspectTeam={onInspectTeam} onWatchMatch={onWatchMatch} activeMatchId={activeMatchId}
          scheduleOverride={schedule} historicalSchedule
        />
        </>}
      </div>
    </section>
  );
}
