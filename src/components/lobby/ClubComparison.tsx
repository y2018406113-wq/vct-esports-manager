import { useCoachDialog } from './useCoachDialog';
import { ArrowRight, X } from 'lucide-react';
import { getTeamAverageRating, REGIONS_BY_ID } from '../../data';
import { getTeamIglStats } from '../../engine/IglModifiers';
import type { Team } from '../../types';
import { ClubMark } from './ClubMark';
import { getTeamMapMastery } from './teamMapMastery';

interface ClubComparisonProps {
  team: Team;
  challenger: Team;
  onChoose: (team: Team) => void;
  onClose: () => void;
}

type Metric = { label: string; value: (team: Team) => number | null; format?: (n: number) => string };
const metrics: Metric[] = [
  { label: '首发均分', value: getTeamAverageRating },
  { label: '进攻', value: t => t.attackRating, format: n => n.toFixed(1) },
  { label: '防守', value: t => t.defenseRating, format: n => n.toFixed(1) },
  { label: '指挥阅读', value: t => getTeamIglStats(t).iglPlayer ? getTeamIglStats(t).reading : null },
  { label: '指挥战术', value: t => getTeamIglStats(t).iglPlayer ? getTeamIglStats(t).calling : null },
  { label: '图池均熟', value: t => getTeamMapMastery(t).average },
  { label: '初始预算', value: t => t.budget, format: n => '$' + n.toLocaleString('zh-CN') },
];

function ComparisonRow({ label, left, right, format = String }: {
  label: string;
  left: number | null;
  right: number | null;
  format?: (n: number) => string;
}) {
  const comparable = left !== null && right !== null;
  return (
    <div className="comparison-row">
      <dt>{label}</dt>
      <dd className={comparable && left > right ? 'text-good' : ''}>{left === null ? '—' : format(left)}</dd>
      <dd className={comparable && right > left ? 'text-good' : ''}>{right === null ? '—' : format(right)}</dd>
    </div>
  );
}

export function ClubComparison({ team, challenger, onChoose, onClose }: ClubComparisonProps) {
  const dialog = useCoachDialog();
  const first = getTeamMapMastery(team);
  const second = getTeamMapMastery(challenger);
  const common = first.cards.filter(c => c.active && second.cards.some(d => d.active && c.map.id === d.map.id));
  return (
    <dialog ref={dialog} onCancel={onClose} aria-labelledby="compare-title" className="club-comparison">
      <div className="flex items-center justify-between gap-3">
        <h2 id="compare-title" className="text-lg font-bold">执教选择对比</h2>
        <button type="button" className="circuit-link min-w-11" onClick={onClose} data-dialog-start aria-label="关闭对比"><X size={19}/></button>
      </div>
      <div className="comparison-clubs">
        {[team, challenger].map(t => <div key={t.id}>
          <ClubMark team={t}/>
          <h3 className="club-name">{t.name}</h3>
          <span>{REGIONS_BY_ID[t.region].shortName} · {t.group}</span>
        </div>)}
        <span aria-hidden="true" className="vct-display">VS</span>
      </div>
      <dl>
        {metrics.map(({ label, value, format }) =>
          <ComparisonRow key={label} label={label} left={value(team)} right={value(challenger)} format={format}/>
        )}
      </dl>
      <p className="my-2 text-caption leading-5 text-muted">游戏内数值，不预测胜负。均熟按各队{first.historical ? '启点赛图池的年度实战样本' : '经典图池'}计算。未标注指挥或样本不足时，缺失值不比较。</p>
      {common.length > 0 && <details>
        <summary className="py-3 text-sm font-bold text-copy">共同在池地图 · {common.length} 张</summary>
        <dl>
          {common.map(c => {
            const d = second.cards.find(m => m.map.id === c.map.id);
            return <ComparisonRow key={c.map.id} label={c.map.nameZh} left={c.score ?? null} right={d?.score ?? null}/>;
          })}
        </dl>
        {first.historical && <p className="my-2 text-caption text-muted">可能含小样本，具体场次与来源见「阵容详情」。</p>}
      </details>}
      <div className="comparison-actions">
        <button className="circuit-link" type="button" onClick={onClose}>保留 {team.shortName}</button>
        <button className="circuit-cta inline-flex min-h-11 items-center justify-center gap-2" type="button" onClick={() => onChoose(challenger)}>
          选中 {challenger.shortName} <ArrowRight aria-hidden="true" size={15} />
        </button>
      </div>
    </dialog>
  );
}
