import { useMemo } from 'react';
import { AlertTriangle, HeartHandshake } from 'lucide-react';
import { useCareerStore } from '../../store';
import { MORALE_RULES } from '../../store/moraleSystem';

/** 选手士气 / 状态小徽章（无更衣室记录时渲染为空，例如 AI 队伍） */
export function PlayerMoraleBadge({ playerId }: { playerId: string }) {
  const state = useCareerStore((s) => s.clubhouse.players[playerId]);
  if (!state) return null;

  const morale = Math.round(state.morale);
  const form = Math.round(state.form * 10) / 10;
  const moraleTone =
    morale >= 75
      ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-300'
      : morale >= MORALE_RULES.lowMoraleThreshold
        ? 'border-white/15 bg-white/5 text-slate-200'
        : 'border-rose-400/50 bg-rose-500/15 text-rose-300';
  const formArrow = form >= 1.5 ? '↑' : form <= -1.5 ? '↓' : '→';
  const formTone =
    form >= 1.5
      ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-300'
      : form <= -1.5
        ? 'border-rose-400/50 bg-rose-500/15 text-rose-300'
        : 'border-white/15 bg-white/5 text-slate-300';

  return (
    <div className="mt-2 flex flex-wrap items-center gap-1.5">
      <span
        title="士气 0-100，影响枪法 / 意识 / 抗压（单项封顶 ±3）"
        className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums ${moraleTone}`}
      >
        士气 {morale}
      </span>
      <span
        title="近期状态 -10…+10，由最近 5 场个人表现滚动派生，影响枪法 / 残局（单项封顶 ±3）"
        className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums ${formTone}`}
      >
        状态 {formArrow} {form > 0 ? `+${form}` : form}
      </span>
    </div>
  );
}

/** 队伍信息区的化学反应 + 情绪预警 */
export function TeamChemistryPanel({ teamId }: { teamId: string }) {
  const teamState = useCareerStore((s) => s.clubhouse.teams[teamId]);
  const players = useCareerStore((s) => s.clubhouse.players);
  const roster = useCareerStore((s) => s.teams[teamId]?.roster);

  const warnings = useMemo(() => {
    if (!teamState) return [];
    const handleById = new Map((roster ?? []).map((p) => [p.id, p.handle]));
    return teamState.rosterIds
      .map((id) => ({ id, handle: handleById.get(id) ?? id, morale: players[id]?.morale }))
      .filter((item): item is { id: string; handle: string; morale: number } =>
        typeof item.morale === 'number' &&
        item.morale < MORALE_RULES.lowMoraleThreshold,
      )
      .sort((a, b) => a.morale - b.morale);
  }, [teamState, players, roster]);

  if (!teamState) return null;

  const chemistry = Math.round(teamState.chemistry);
  const tone =
    chemistry >= 70
      ? 'text-emerald-300'
      : chemistry >= 50
        ? 'text-slate-100'
        : 'text-rose-300';

  return (
    <div className="flex flex-col items-end gap-1">
      <div>
        <div className="flex items-center justify-end gap-1 text-[11px] text-slate-400">
          <HeartHandshake className="h-3.5 w-3.5 text-[#00E5CC]" />
          <span>更衣室氛围</span>
        </div>
        <div className={`font-mono text-xl font-black tabular-nums ${tone}`}>
          {chemistry}
        </div>
      </div>
      <div className="text-[10px] text-slate-500">
        阵容稳定 {teamState.lineupMatches} 场 ·{' '}
        {teamState.winStreak > 0
          ? `${teamState.winStreak} 连胜`
          : teamState.lossStreak > 0
            ? `${teamState.lossStreak} 连败`
            : '无连胜连败'}
      </div>
      {warnings.length > 0 && (
        <div className="mt-1 max-w-[260px] space-y-1 rounded border border-rose-400/40 bg-rose-500/10 px-2 py-1.5 text-left">
          {warnings.map((item) => (
            <div
              key={item.id}
              className="flex items-start gap-1 text-[10px] leading-tight text-rose-200"
            >
              <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0 text-rose-300" />
              <span>
                {item.handle}{' '}
                {item.morale < MORALE_RULES.transferUnrestThreshold
                  ? '情绪低迷，转会意愿上升（仅提示）'
                  : '情绪低落，可能影响发挥'}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
