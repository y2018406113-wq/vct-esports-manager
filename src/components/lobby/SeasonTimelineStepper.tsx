import { useId, useRef, useState } from 'react';
import { CheckCircle2, ChevronDown, CircleDashed, CircleDot, Lock } from 'lucide-react';
import { historicalMastersRule } from '../../data/eras/historicalTournamentRules';
import { internationalVenue } from '../../data/eras/internationalVenues';
import { useCareerStore } from '../../store';
import type { CareerPhase, HistoricalYear, MastersTournamentState, ScheduleMatch } from '../../types';

const STAGES = ['KICKOFF', 'MASTERS_SANTIAGO', 'STAGE_1', 'MASTERS_LONDON', 'STAGE_2', 'CHAMPIONS_SHANGHAI'] as const;
export type TimelineNodeId = (typeof STAGES)[number];

function timelineLabels(seasonYear: number, historicalYear: HistoricalYear | undefined, cups2027=false) {
  const ruleYear = historicalYear && historicalYear < 2027 ? historicalYear : 2026;
  const firstMasters = internationalVenue(seasonYear, 'MASTERS_SANTIAGO',cups2027);
  const secondMasters = internationalVenue(seasonYear, 'MASTERS_LONDON',cups2027);
  const champions = internationalVenue(seasonYear, 'CHAMPIONS_SHANGHAI',cups2027);
  const firstSeeds = historicalMastersRule(ruleYear,'MASTERS_SANTIAGO')!.seeds;
  const secondSeeds = historicalMastersRule(ruleYear,'MASTERS_LONDON')!.seeds;
  const kickoffFormat = cups2027?'三败':historicalYear === 2024 ? '三组双败' : historicalYear === 2026 ? '三败' : '双败';
  const firstStageFormat = cups2027?'12 队双败':historicalYear === 2024 ? '跨组常规赛' : '常规赛及季后赛';

  return {
    KICKOFF: {
      title: cups2027&&seasonYear===2027?'杭州启点赛 · 1/14–1/31':'赛区启点赛',
      subtitle: `${kickoffFormat} · 前 ${firstSeeds} 进${firstMasters.city}`,
    },
    MASTERS_SANTIAGO: {
      title: `${firstMasters.city}大师赛${cups2027&&seasonYear===2027?' · 2/20–3/7':''}`,
      subtitle: firstSeeds === 2 ? '8 队瑞士轮 · 4 强双败' : '瑞士轮 · 8 强双败',
    },
    STAGE_1: {
      title: cups2027 ? (seasonYear===2027?'武汉 Cup 1 · 4/29–5/23':'第一杯赛 Cup 1'):'第一赛段 Stage 1',
      subtitle: `${firstStageFormat} · 前 ${secondSeeds} 进${secondMasters.city}`,
    },
    MASTERS_LONDON: {
      title: `${secondMasters.city}大师赛${cups2027&&seasonYear===2027?' · 6/5–6/20':''}`,
      subtitle: '12 队 · 8 强双败',
    },
    STAGE_2: {
      title: cups2027 ? (seasonYear===2027?'上海 Cup 2 · 8/5–8/29':'第二杯赛 Cup 2'):'第二赛段 Stage 2',
      subtitle: cups2027?'12 队双败 · 前二 + 积分前二晋级':historicalYear === 2024 ? '组内常规赛 · 六队季后赛' : '常规赛及季后赛 · 决出冠军赛席位',
    },
    CHAMPIONS_SHANGHAI: {
      title: `${champions.city}全球冠军赛${cups2027&&seasonYear===2027?' · 9/16–10/10':''}`,
      subtitle: '16 队小组双败 · 8 强双败',
    },
  };
}

function phaseToTimelineIndex(phase: CareerPhase): number {
  switch (phase) {
    case 'KICKOFF':
      return 0;
    case 'MASTERS_SANTIAGO':
      return 1;
    case 'STAGE_1_REGULAR':
    case 'STAGE_1_PLAYOFFS':
      return 2;
    case 'MASTERS_LONDON':
      return 3;
    case 'STAGE_2_REGULAR':
    case 'STAGE_2_PLAYOFFS':
      return 4;
    case 'CHAMPIONS_SHANGHAI':
      return 5;
    case 'COMPLETED':
      return STAGES.length;
    default:
      return 0;
  }
}

export function phaseToTimelineStage(phase: CareerPhase): TimelineNodeId {
  return STAGES[Math.min(phaseToTimelineIndex(phase), STAGES.length - 1)]!;
}

function mastersStatus(masters: MastersTournamentState | null, userTeamId: string | null) {
  if (!masters || !userTeamId) return undefined;
  if (masters.championTeamId === userTeamId) return '夺冠！';
  return masters.topSeeds.some(seed => seed.teamId === userTeamId) || masters.swissRecords[userTeamId]
    ? '已参赛' : '未晋级';
}

function hasResults(matches: ScheduleMatch[]) {
  return matches.some(match => match.status === 'COMPLETED');
}

function hasMastersResults(event: MastersTournamentState | null) {
  return event && (event.championTeamId || hasResults(event.swissMatches) || hasResults(event.playoffMatches));
}

export function SeasonStageUnavailable() {
  return <p className="circuit-panel p-4 text-sm text-copy">此存档没有该阶段的对阵或赛果记录。</p>;
}

export function SeasonTimelineStepper({
  viewedStage,
  onSelectStage,
}: {
  viewedStage: TimelineNodeId;
  onSelectStage: (nodeId: TimelineNodeId) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const trackId = useId();
  const seasonYear = useCareerStore(s => s.seasonYear);
  const historicalYear = useCareerStore(s => s.historical?.year);
  const currentPhase = useCareerStore(s => s.phase);
  const userTeamId = useCareerStore(s => s.userTeamId);
  const kickoff = useCareerStore(s => s.kickoffBrackets);
  const firstMasters = useCareerStore(s => s.mastersSantiago);
  const stage1Schedule = useCareerStore(s => s.stage1Regular);
  const stage1Playoffs = useCareerStore(s => s.stage1Playoffs);
  const secondMasters = useCareerStore(s => s.mastersLondon);
  const stage2Schedule = useCareerStore(s => s.stage2Regular);
  const stage2Playoffs = useCareerStore(s => s.stage2Playoffs);
  const champions = useCareerStore(s => s.championsShanghai);
  const currentIdx = phaseToTimelineIndex(currentPhase);
  const cups2027=useCareerStore(s=>s.historical?.format==='cups-2027');
  const labels = timelineLabels(seasonYear,historicalYear,cups2027);
  const userQualifier = champions?.qualifiers.find(qualifier => qualifier.teamId === userTeamId);
  const userStatus: Partial<Record<TimelineNodeId, string>> = {
    MASTERS_SANTIAGO: mastersStatus(firstMasters, userTeamId),
    MASTERS_LONDON: mastersStatus(secondMasters, userTeamId),
  };
  if (champions && userTeamId) {
    userStatus.CHAMPIONS_SHANGHAI = champions.championTeamId === userTeamId ? '世界冠军！'
      : !userQualifier ? '未入围'
      : historicalYear === 2024 && !champions.circuit2024 ? '实录席位'
      : userQualifier.method === 'STAGE_2_DIRECT' ? 'S2直通晋级' : '积分晋级';
  }
  const resultsByStage = {
    KICKOFF: Object.values(kickoff ?? {}).some(hasResults),
    MASTERS_SANTIAGO: hasMastersResults(firstMasters),
    STAGE_1: hasResults(stage1Schedule) || Object.values(stage1Playoffs ?? {}).some(hasResults),
    MASTERS_LONDON: hasMastersResults(secondMasters),
    STAGE_2: hasResults(stage2Schedule) || Object.values(stage2Playoffs ?? {}).some(hasResults),
    CHAMPIONS_SHANGHAI: Boolean(champions?.championTeamId),
  };

  return (
    <section className="season-calendar" aria-label="年度赛历导航">
      <button ref={toggle} type="button" className="calendar-toggle" aria-expanded={expanded}
        aria-controls={trackId} onClick={() => setExpanded(!expanded)}>
        <span>{seasonYear} 年度赛历</span>
        <span>{currentPhase === 'COMPLETED' ? '全年已完结' : `进度 ${currentIdx + 1} / ${STAGES.length}`}</span>
        <ChevronDown size={16} aria-hidden="true"/>
      </button>
      <h2 className="sr-only">VCT {seasonYear} 六阶段年度赛历{!historicalYear && seasonYear !== 2026 && ' · 经典数据库赛制'}</h2>
      {cups2027&&seasonYear===2027&&<p className="px-2 text-xs text-muted">4 月北京石景山 Rivals · 7 月成都 Rivals（赛历热身节点，不影响正式赛程）</p>}
      <div className="stage-track" id={trackId} data-expanded={expanded}>
        {STAGES.map((id, idx) => {
          const node = labels[id];
          const isCompleted = idx < currentIdx;
          const isCurrent = idx === currentIdx;
          const isLocked = idx > currentIdx;
          const isSelected = viewedStage === id;
          const missingResults = isCompleted && !resultsByStage[id];
          const userTag = !isLocked && (missingResults ? '无存档赛果' : userStatus[id]);

          return (
            <button
              key={id}
              type="button"
              disabled={isLocked}
              aria-pressed={isSelected}
              aria-current={isCurrent ? 'step' : undefined}
              onClick={() => {
                onSelectStage(id);
                if (toggle.current?.offsetHeight) {
                  setExpanded(false);
                  toggle.current.focus({ preventScroll: true });
                }
              }}
              className="stage-stop"
            >
              <div className="stage-rail-meta">
                <span
                  className="stage-number"
                >
                  0{idx + 1}
                </span>
                {missingResults ? (
                  <CircleDashed className="h-3.5 w-3.5 text-muted" />
                ) : isCompleted ? (
                  <CheckCircle2 className="h-3.5 w-3.5 text-good" />
                ) : isCurrent ? (
                  <CircleDot className="h-3.5 w-3.5 text-key" />
                ) : (
                  <Lock className="h-3 w-3 text-muted" />
                )}
              </div>

              <div className="stage-station">
                <div className="station-title">{node.title}</div>
                <div className="station-caption">
                  {node.subtitle}
                </div>
              </div>

              {userTag && (
                <div className="station-outcome">
                  {userTag}
                </div>
              )}
            </button>
          );
        })}
      </div>
    </section>
  );
}
