import { useState } from 'react';
import { ChevronDown, TrendingUp } from 'lucide-react';
import { useCareerStore } from '../../store/useCareerStore';
import { ageStage } from '../../store/playerDevelopment';

const skills = [
  ['aim', '枪法 / 反应'], ['gameSense', '意识'], ['clutch', '残局'],
  ['utility', '道具'], ['composure', '抗压'], ['leadership', '指挥'],
] as const;

function Delta({ value }: { value: number }) {
  return <span className={'font-mono font-bold tabular-nums ' + (value > 0 ? 'text-good' : value < 0 ? 'text-warn' : 'text-muted')}>
    {value > 0 ? '+' + value + ' ↑' : value < 0 ? value + ' ↓' : '±0'}
  </span>;
}

export function SeasonGrowthPanel() {
  const report = useCareerStore(s => s.seasonReview);
  const [open, toggle] = useState(false);
  if (!report) return null;
  const improving = report.players.filter(p => !p.retired && p.after.rating > p.before.rating).length;
  const declining = report.players.filter(p => !p.retired && p.after.rating < p.before.rating).length;
  return <section className="mx-auto mt-3 max-w-7xl px-3 md:px-6" aria-label="赛季成长与衰退战报">
    <div className="overflow-hidden rounded border border-line bg-panel">
      <button className="flex w-full flex-wrap items-center gap-x-4 gap-y-2 border-l-2 border-info bg-info/5 p-3 text-left"
        type="button" onClick={() => toggle(!open)} aria-expanded={open}>
        <span className="flex items-center gap-2 text-sm font-bold text-ink">
          <TrendingUp size={17} className="text-info"/>{report.year} 赛季成长与衰退战报
        </span>
        <span className="text-xs text-muted">{report.team} · <b className="text-good">{improving} 人提升</b>
          {' / '}<b className="text-warn">{declining} 人下滑</b> · 联盟退役 {report.retirements} 人</span>
        <span className="ml-auto flex items-center gap-1 text-xs text-ink">{open ? '收起' : '查看六维变化'}
          <ChevronDown size={16} className={open ? 'rotate-180' : ''}/></span>
      </button>
      {report.mapPoolReset && <p className="border-t border-line px-3 py-2 text-sm text-copy">新赛季版本变动：全联盟图池熟练度已重新洗牌</p>}
      {open && <div className="space-y-3 p-3" role="region" aria-label={report.year + ' 赛季六维变化'}>
        {!report.players.length && <p className="text-sm text-muted">该赛季未保存个人六维明细。</p>}
        <p className="text-xs leading-5 text-muted">
          正赛出场、ACS、胜率和训练决定潜力兑现。主动手调的技能保留原值，其余仍可成长。快算 ACS 为估算值，缺少出生年份则使用模拟年龄。
        </p>
        <div className="grid gap-2 lg:grid-cols-2">
          {report.players.map(p => <article key={p.id} className="min-w-0 rounded border border-line bg-void/60 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="break-words font-bold text-ink">{p.handle} <span className="text-xs font-normal text-muted">{p.place}</span></h3>
                <span className="text-xs text-muted">{p.simulatedAge ? '模拟 ' : ''}{p.age - 1} → {p.age} 岁 · {p.retired ? '退役' : ageStage(p.age)} · POT {p.potential}</span>
              </div>
              <b className="text-sm text-ink">OVR {p.before.rating} → {p.after.rating} <Delta value={p.after.rating - p.before.rating}/></b>
            </div>
            <dl className="my-2 grid grid-cols-3 gap-2 border-y border-line py-2 text-xs sm:grid-cols-6 lg:grid-cols-3 xl:grid-cols-6">
              {skills.map(([key, label]) => <div key={key}>
                <dt className="text-muted">{label}</dt>
                <dd className="text-ink">{Number.isFinite(p.before[key]) && Number.isFinite(p.after[key]) ? <>
                  <span className="block tabular-nums">{p.before[key]} → {p.after[key]}</span>
                  <Delta value={p.after[key] - p.before[key]}/>
                </> : '未记录'}</dd>
              </div>)}
            </dl>
            <p className="text-xs text-muted">正赛 {p.played} 场 · {p.won} 胜 · ACS {Number.isFinite(p.acs) ? p.acs!.toFixed(1) : '未记录'} · 约练 {p.scrims} 场</p>
            {p.secondary && <p className="mt-1 text-xs text-info">二队 {p.secondary.played} 场 · {p.secondary.won} 胜 · 估算 ACS {Number.isFinite(p.secondary.acs) ? p.secondary.acs.toFixed(1) : '未记录'} · 带教 {p.secondary.mentoring} 场</p>}
            {p.successor && <p className="mt-1 text-xs text-warn">退役空位由 {p.successor} 接替</p>}
          </article>)}
        </div>
      </div>}
    </div>
  </section>;
}
