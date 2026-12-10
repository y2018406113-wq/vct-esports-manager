import { CheckCircle2, CircleDot, Lock } from 'lucide-react';
import type { CareerPhase } from '../../types';

export type TimelineNodeId =
  | 'KICKOFF'
  | 'MASTERS_SANTIAGO'
  | 'STAGE_1'
  | 'MASTERS_LONDON'
  | 'STAGE_2'
  | 'CHAMPIONS_SHANGHAI';

interface TimelineNode {
  id: TimelineNodeId;
  order: number;
  title: string;
  subtitle: string;
}

const NODES: TimelineNode[] = [
  { id: 'KICKOFF', order: 1, title: '赛区启点赛', subtitle: '前3进圣地亚哥' },
  { id: 'MASTERS_SANTIAGO', order: 2, title: '圣地亚哥大师赛', subtitle: '12队瑞士轮+双败' },
  { id: 'STAGE_1', order: 3, title: '第一赛段 Stage 1', subtitle: '常规赛+前3进伦敦' },
  { id: 'MASTERS_LONDON', order: 4, title: '伦敦大师赛', subtitle: '12队瑞士轮+双败' },
  { id: 'STAGE_2', order: 5, title: '第二赛段 Stage 2', subtitle: '直通前2+积分前2' },
  { id: 'CHAMPIONS_SHANGHAI', order: 6, title: '上海全球冠军赛', subtitle: '16队GSL+8强双败' },
];

const NODES_2024: TimelineNode[] = [
  {id:'KICKOFF',order:1,title:'赛区启点赛',subtitle:'三组双败 → 前二进马德里'},
  {id:'MASTERS_SANTIAGO',order:2,title:'马德里大师赛',subtitle:'8 队瑞士轮 · 4 强双败'},
  {id:'STAGE_1',order:3,title:'第一赛段 Stage 1',subtitle:'跨组常规赛 · 前三进上海'},
  {id:'MASTERS_LONDON',order:4,title:'上海大师赛',subtitle:'12 队 · 8 强双败'},
  {id:'STAGE_2',order:5,title:'第二赛段 Stage 2',subtitle:'组内常规赛 · 六队季后赛'},
  {id:'CHAMPIONS_SHANGHAI',order:6,title:'首尔全球冠军赛',subtitle:'16 队小组双败 · 8 强双败'},
];

export function phaseToTimelineIndex(phase: CareerPhase): number {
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
      return 6;
    default:
      return 0;
  }
}

export function SeasonTimelineStepper({
  currentPhase,
  viewedStage,
  onSelectStage,
  userStatusByStage, circuit2024=false,
}: {
  currentPhase: CareerPhase;
  viewedStage: TimelineNodeId;
  onSelectStage: (nodeId: TimelineNodeId) => void;
  circuit2024?: boolean;
  userStatusByStage?: Partial<Record<TimelineNodeId, string>>;
}) {
  const currentIdx = phaseToTimelineIndex(currentPhase);

  return (
    <section className="circuit-panel p-4 sm:p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold text-slate-400">
        <span className="tracking-wider uppercase">
          VCT {circuit2024?2024:2026} 六阶段年度赛历 · 点击节点可随时切换回顾
        </span>
        <span className="font-mono text-[#00E5CC]">
          {currentPhase === 'COMPLETED'
            ? '全年六阶段已完结'
            : `当前进度 ${Math.min(6, currentIdx + 1)} / 6`}
        </span>
      </div>

      <div className="stage-track grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        {(circuit2024?NODES_2024:NODES).map((node, idx) => {
          const isCompleted = idx < currentIdx;
          const isCurrent = idx === currentIdx;
          const isLocked = idx > currentIdx;
          const isSelected = viewedStage === node.id;
          const userTag = userStatusByStage?.[node.id];

          return (
            <button
              key={node.id}
              type="button"
              disabled={isLocked}
              aria-pressed={isSelected}
              onClick={() => !isLocked && onSelectStage(node.id)}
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
                  STAGE {node.order}
                </span>
                {isCompleted ? (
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
