import { CheckCircle2, CircleDashed, CircleDot, Lock } from 'lucide-react';
import { historicalChampionsRule, historicalMastersRule } from '../../data/eras/historicalTournamentRules';
import { useCareerStore } from '../../store';
import type { CareerPhase, HistoricalYear, MastersTournamentState, ScheduleMatch } from '../../types';

const STAGES = ['KICKOFF', 'MASTERS_SANTIAGO', 'STAGE_1', 'MASTERS_LONDON', 'STAGE_2', 'CHAMPIONS_SHANGHAI'] as const;
export type TimelineNodeId = (typeof STAGES)[number];

function timelineLabels(historicalYear: HistoricalYear | undefined) {
  // Classic careers keep using the 2026 circuit as their simulation template.
  const ruleYear = historicalYear ?? 2026;
  const firstMasters = historicalMastersRule(ruleYear, 'MASTERS_SANTIAGO');
  const secondMasters = historicalMastersRule(ruleYear, 'MASTERS_LONDON');
  const champions = historicalChampionsRule(ruleYear);
  const kickoffFormat = historicalYear === 2024 ? '三组双败' : historicalYear === 2026 ? '三败' : '双败';
  const firstStageFormat = historicalYear === 2024 ? '跨组常规赛' : '常规赛及季后赛';

  return {
    KICKOFF: {
      title: '赛区启点赛',
      subtitle: firstMasters ? `${kickoffFormat} · 前 ${firstMasters.seeds} 进${firstMasters.city}` : '赛区资格赛',
    },
    MASTERS_SANTIAGO: {
      title: firstMasters ? `${firstMasters.city}大师赛` : '第一站大师赛',
      subtitle: firstMasters?.seeds === 2 ? '8 队瑞士轮 · 4 强双败' : '瑞士轮 · 8 强双败',
    },
    STAGE_1: {
      title: '第一赛段 Stage 1',
      subtitle: secondMasters ? `${firstStageFormat} · 季后赛前 ${secondMasters.seeds} 进${secondMasters.city}` : firstStageFormat,
    },
    MASTERS_LONDON: {
      title: secondMasters ? `${secondMasters.city}大师赛` : '第二站大师赛',
      subtitle: secondMasters ? '12 队 · 8 强双败' : '瑞士轮 · 双败淘汰赛',
    },
    STAGE_2: {
      title: '第二赛段 Stage 2',
      subtitle: historicalYear === 2024 ? '组内常规赛 · 六队季后赛' : '常规赛及季后赛 · 决出冠军赛席位',
    },
    CHAMPIONS_SHANGHAI: {
      title: champions ? `${champions.city}全球冠军赛` : '全球冠军赛',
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
  return <p className="circuit-panel p-4 text-sm text-slate-300">此存档没有该阶段的对阵或赛果记录。</p>;
}

export function SeasonTimelineStepper({
  viewedStage,
  onSelectStage,
}: {
  viewedStage: TimelineNodeId;
  onSelectStage: (nodeId: TimelineNodeId) => void;
}) {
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
  const labels = timelineLabels(historicalYear);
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
    <section className="circuit-panel p-4 sm:p-5" aria-label="年度赛历导航">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold text-slate-400">
        <span className="tracking-wider uppercase">
          VCT {seasonYear} 六阶段年度赛历{!historicalYear && seasonYear !== 2026 && ' · 经典数据库赛制'} · 点击节点可随时切换回顾
        </span>
        <span className="font-mono text-[#00E5CC]">
          {currentPhase === 'COMPLETED'
            ? '全年六阶段已完结'
            : `当前进度 ${currentIdx + 1} / ${STAGES.length}`}
        </span>
      </div>

      <div className="stage-track grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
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
              onClick={() => onSelectStage(id)}
              className={`group relative flex flex-col justify-between rounded-lg border px-3 py-3 text-left transition ${
                isSelected
                  ? 'border-[#FF4655] bg-[#1C141D] ring-1 ring-[#FF4655]/50'
                  : isCurrent
                    ? 'border-[#00E5CC]/60 bg-[#0F1E26]'
                    : isCompleted
                      ? 'border-white/15 bg-black/30 hover:border-white/30'
                      : 'cursor-not-allowed border-white/5 bg-black/20 text-slate-400'
              }`}
            >
              <div className="flex items-center justify-between gap-1">
                <span
                  className={`font-mono text-[10px] font-black ${
                    isLocked ? 'text-slate-500' : 'text-slate-400'
                  }`}
                >
                  STAGE {idx + 1}
                </span>
                {missingResults ? (
                  <CircleDashed className="h-3.5 w-3.5 text-slate-500" />
                ) : isCompleted ? (
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                ) : isCurrent ? (
                  <CircleDot className="h-3.5 w-3.5 animate-pulse text-[#FF4655]" />
                ) : (
                  <Lock className="h-3 w-3 text-slate-600" />
                )}
              </div>

              <div className="mt-2.5">
                <div
                  className={`truncate text-xs font-black ${
                    isLocked ? 'text-slate-500' : 'text-white'
                  }`}
                >
                  {node.title}
                </div>
                <div
                  className={`truncate text-[10px] ${
                    isLocked ? 'text-slate-600' : 'text-slate-400'
                  }`}
                >
                  {node.subtitle}
                </div>
              </div>

              {userTag && (
                <div className="mt-1.5 truncate rounded bg-white/10 px-1.5 py-0.5 font-mono text-[9px] font-bold text-[#00E5CC]">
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
