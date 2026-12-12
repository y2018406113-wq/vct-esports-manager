import { ChevronRight, Compass, Undo2 } from 'lucide-react';
import { MAPS_BY_ID } from '../../data';
import type { BPVetoSessionState } from '../../engine/BPEngine';
import type { MapId, TeamTacticCommand } from '../../types';
import { commandName } from '../coach/matchday';
import { scoutVeto } from './scouting';

export function ScoutBrief({ veto, onChoose, onUndo, onAuto }: {
  veto: BPVetoSessionState;
  onChoose: (id: MapId) => void;
  onUndo?: () => void;
  onAuto: () => void;
}) {
  const report = scoutVeto(veto);
  const step = veto.steps[veto.currentStepIndex];
  const us = veto.userSide === 'A' ? veto.teamA : veto.teamB;
  const them = veto.userSide === 'A' ? veto.teamB : veto.teamA;
  const first = report?.best;
  const other = report?.alternative;
  const action = report?.banning ? '禁用' : '选出';
  const best = first && MAPS_BY_ID[first.id];
  return (
    <section data-testid="scout-brief" className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3">
      <div className="min-w-0 flex-1 basis-72 text-xs leading-relaxed text-copy">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="inline-flex items-center gap-1.5 font-bold text-good"><Compass size={15} />对手报告</span>
          {first && best && report ? (
            <>
              <strong className="text-sm text-ink">{report.banning ? '建议禁用' : '建议选出'} · {best.nameZh}</strong>
              <span className="font-mono tabular-nums">{us.shortName} {first.ours} / {them.shortName} {first.theirs}</span>
              <strong className={first.gap < 0 ? 'text-attack' : 'text-good'}>
                {first.gap === 0 ? '持平' : `我方${first.gap > 0 ? '领先' : '落后'} ${Math.abs(first.gap)}`}
              </strong>
            </>
          ) : step?.actor !== veto.userSide ? '对方正在决策…' :
              step.kind === 'SIDE' ? `我方进攻 ${us.attackRating} 对防守 ${them.defenseRating}，我方防守 ${us.defenseRating} 对进攻 ${them.attackRating}。选边只决定起始方。` :
              '剩余地图缺少双方模拟值，暂不推荐。'}
        </div>
        {report && first && (
          <p className="mt-1">
            {report.count === 1 ? '仅这张有双方数值。' : `在可比较的 ${report.count} 张图中，我方${first.gap === 0 ? (report.banning ? '至少持平' : '至多持平') :
              first.gap > 0 ? (report.banning ? '优势最小' : '优势最大') : (report.banning ? '落后最多' : '落后最少')}。`}
            {other && (report.banning
              ? `禁掉后，${them.shortName} 仍可争取${MAPS_BY_ID[other.id].nameZh}（${other.theirs}）。`
              : `选图后由对方选边，另可考虑${MAPS_BY_ID[other.id].nameZh}（我方 ${other.ours}，对方 ${other.theirs}）。`)}
          </p>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
        {onUndo && <button type="button" data-testid="undo-veto" onClick={onUndo} className="flex min-h-11 items-center gap-1 rounded-control px-2 text-copy hover:bg-hover"><Undo2 size={15} />撤销上步</button>}
        <button type="button" data-testid="auto-to-draft" onClick={onAuto} className="min-h-11 rounded-control border border-line px-3 text-copy hover:bg-hover">自动选完 · 去配阵</button>
        {best && (
          <button type="button" data-testid="take-scout-advice" onClick={() => onChoose(best.id)}
            className={`flex min-h-11 items-center gap-1 rounded-control px-3 text-void ${report?.banning ? 'bg-attack' : 'bg-good'}`}>
            {action}{best.nameZh}{best.scoreOnly ? '（仅比分）' : ''}<ChevronRight size={15} />
          </button>
        )}
      </div>
    </section>
  );
}

export function OpeningPlan({ mapId, attacking, selected, onSelect }: {
  mapId: MapId;
  attacking: boolean;
  selected?: TeamTacticCommand;
  onSelect: (command: TeamTacticCommand | undefined) => void;
}) {
  const map = MAPS_BY_ID[mapId];
  const choices: TeamTacticCommand[] = ['EXECUTE_A', 'EXECUTE_B'];
  if (map.sites.includes('C')) choices.push('EXECUTE_C');
  choices.push('AGGRO_INFO');
  return (
    <section data-testid="opening-plan" aria-label="首回合部署" className="circuit-panel flex flex-wrap items-center justify-between gap-3 border-l-2 border-l-good px-4 py-3">
      <div className="min-w-0 flex-1 basis-80">
        <div className="flex items-center gap-2 text-sm font-bold text-ink">
          <span className="text-good">首回合部署</span>{map.nameZh} · {attacking ? '先攻' : '先守'}
        </div>
        <p className="mt-1 text-xs leading-relaxed text-copy">
          {selected === 'AGGRO_INFO' ? '提前争夺信息，先接触的队员可能等不到支援。' :
            selected ? (attacking ? '集中资源冲击单点，遇到重防时转点余地较小。' : '多数队员集中守一个点，其他区域需要更快回防。')
              : '沿用队内默认安排。可选集中打一个点，或前压抢信息。'}
          仅在本图首回合下达，教练台可改。
        </p>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {[undefined, ...choices].map(command => (
          <button key={command ?? 'none'} type="button" data-testid={`opening-${command ?? 'none'}`}
            aria-pressed={selected === command} onClick={() => onSelect(command)}
            className="min-h-11 rounded-control border border-line bg-raised px-3 text-xs font-bold text-copy hover:border-good aria-pressed:border-good aria-pressed:bg-good/10 aria-pressed:text-good">
            {command ? commandName(command, attacking) : '不预设'}
          </button>
        ))}
      </div>
    </section>
  );
}
