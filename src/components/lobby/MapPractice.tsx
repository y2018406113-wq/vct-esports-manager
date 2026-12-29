import type { ReviewScrim } from '../reports/MatchReportDialog';
import { ScrimLabEntry } from './ScrimLabEntry';
import { useId, useState } from 'react';
import { ChevronDown, CircleHelp, Target } from 'lucide-react';
import { MAPS_BY_ID } from '../../data/maps';
import { readCoreMapCare,MAX_CORE_MAPS } from '../../store/coreMapCare';
import { masteryCondition, roundMastery } from '../../store/mapMasteryForm';
import type { Team } from '../../types';
import { trainingGain } from '../../store/scrims';
import { getScrimPlan, liveMatchScope, useCareerStore, type CareerStore } from '../../store/useCareerStore';
import { AgentTraining } from './AgentTraining';
import { MapAgentPresets } from './MapAgentPresets';
import { getTeamMapMastery } from './teamMapMastery';
import type { MapId, ScrimRecord } from '../../types';
import { practicePartners, regulationSides, seasonPractice } from './scrimBriefing';

export function MapMasteryForm({team,mapId,level}: {team:Team;mapId:MapId;level?:CareerStore['careerDifficulty']}) {
  const condition = masteryCondition(team,mapId,level);
  if (!condition) return null;
  return <span className={'block text-caption '+(condition === 'HOT' ? 'text-good' : 'text-warn')}>
    {condition === 'HOT' ? '状态火热' : condition === 'STALE_DECAY' ? '久未演练 · 衰减中' : '久未演练'}
  </span>;
}

export function MasteryTip() {
  const id = useId();
  const [open, setOpen] = useState<boolean | 'hover'>(false);
  return <span className="text-caption font-medium tracking-normal text-copy"
    onPointerEnter={e => { if (e.pointerType === 'mouse') setOpen('hover'); }}
    onPointerLeave={e => { if (e.pointerType === 'mouse') setOpen(false); }}>
    <button type="button" aria-describedby={id} aria-expanded={!!open}
      className="inline-flex min-h-10 items-center gap-1 text-good hover:underline"
      onClick={() => setOpen(shown => shown !== true)} onBlur={() => setOpen(false)}
      onFocus={e => { if (e.target.matches(':focus-visible')) setOpen('hover'); }}
      onKeyDown={e => {
        if (open && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setOpen(false); }
      }}>
      <CircleHelp size={16} aria-hidden="true" /> 怎么练？
    </button>
    <span id={id} role="tooltip" hidden={!open}
      className="absolute top-full left-0 z-10 w-80 max-w-full rounded-board border border-rule bg-raised p-3 text-left leading-5 shadow-float">
      专项练图选 1–2 张，每图耗 1 点。标准与硬核难度下，80 分起收益减半，90 分后进一步减少。每两场正式系列赛为一个维护周期，周期内练过或打过的地图不会衰减；标准档连续四个周期未用才每周期降 1 分，最低 65；硬核仍是两个周期后衰减，轻松不衰减。被对手禁掉的地图会刷新闲置计时，不加分。
      BP 时 AI 优先选强图，对手也更可能禁；实战进点和回防配合更快，模拟时攻防也有加成。
    </span>
  </span>;
}

export function MapPracticeEntry({startOpen=false,reviewScrim}:{startOpen?:boolean;reviewScrim?:ReviewScrim}={}) {
  const career = useCareerStore();
  const [open, setOpen] = useState(startOpen);
  const [careNotice,setCareNotice]=useState('');
  const id = useId();
  const team = career.userTeamId && career.teams[career.userTeamId];
  if (!team || !career.activeSlotId) {
    return <p className="mb-3 text-sm text-muted">图池管理 · 开始或读取生涯后即可专项练图、约训练赛。</p>;
  }
  return <div className="circuit-panel mb-3 px-3">
    <div className="relative flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-body">
      <strong className="text-ink">图池管理 · {team.shortName}</strong>
      <span className="text-copy">训练点 {career.scrimQuota.remainingThisWeek} / {career.scrimQuota.maxPerWeek}</span>
      <MasteryTip />
      <button type="button" className="circuit-cta ml-auto flex min-h-11 w-full items-center justify-center gap-2 px-4 sm:w-auto"
        aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
        专项涨图熟 · 每图 1 点 <ChevronDown aria-hidden="true" size={16} className={open ? 'rotate-180' : ''}/>
      </button>
    </div>
    <ScrimLabEntry reviewScrim={reviewScrim}/>
    <details className="my-2 min-w-0 rounded-board border border-rule p-3">
      <summary className="cursor-pointer font-bold text-ink">重点图池自动托管</summary>
      {(()=>{
        const care=readCoreMapCare(career.scrimQuota.coreCare);
        const maps=getTeamMapMastery(team,career).cards.filter(c=>c.active&&!c.map.scoreOnly&&Number.isFinite(team.mapMastery[c.map.id]));
        const change=(input:{mapId:MapId}|{auto:boolean})=>setCareNotice(career.configureCoreMapCare(input).message);
        return <div className="space-y-2 pt-2">
          <label className="flex items-center gap-2 text-copy"><input type="checkbox" checked={care.auto}
            onChange={e=>change({auto:e.target.checked})}/>自动维持强图</label>
          <p className="text-caption text-muted">最多 6 张核心图（已选 {care.core.length}/{MAX_CORE_MAPS}）。每轮恢复训练点后最多用 1 点，优先保住将衰减的图，其次练熟练度最低的图。</p>
          <div className="grid min-w-0 grid-cols-2 gap-2 sm:grid-cols-4">
            {maps.map(c=><button type="button" key={c.map.id} aria-label={c.map.nameZh+' 设为核心图'}
              aria-pressed={care.core.includes(c.map.id)} className="circuit-link min-h-11 min-w-0 border border-rule px-2"
              onClick={()=>change({mapId:c.map.id})}>{c.map.nameZh}{care.core.includes(c.map.id)?' · 核心':''}</button>)}
          </div>
          {care.last&&<p className="text-good" data-testid="core-care-receipt">最近自动护图：{care.last.year} 年第 {care.last.week} 周 · {MAPS_BY_ID[care.last.mapId].nameZh} +{care.last.gain} · 消耗 {care.last.points} 点</p>}
          <p className="text-caption text-muted" role="status">{careNotice}</p>
        </div>;
      })()}
    </details>
    <MapAgentPresets team={team} scope={liveMatchScope(career)} locked={!!career.activeLiveMatch}
      maps={getTeamMapMastery(team, career).cards.filter(c => c.active && !c.map.scoreOnly).map(c => c.map.id)} />
    <AgentTraining />
    <div id={id}>{open && <MapPractice key={career.careerId} career={career}/>}</div>
  </div>;
}

export function MapPractice({ career, activeMaps, initialSide='attack' }: { initialSide?:'attack'|'defense'; career: CareerStore; activeMaps?: MapId[] }) {
  const [selection, setSelection] = useState<{ token: string; maps: MapId[] }>();
  const [start,setStart]=useState<'attack'|'defense'>(initialSide);
  const [receipt, setReceipt] = useState<ScrimRecord[] | null>();
  const [tacticsReceipt,setTacticsReceipt]=useState<{attack:number;defense:number}>();
  const recent = seasonPractice(career).filter(r => r.masteryGain > 0).slice(0, 2);
  const plan = getScrimPlan(career);
  if ('reason' in plan || career.preparation) {
    return <p className="mb-3 text-caption text-muted">每周专项练图 · {'reason' in plan ? plan.reason : '本场已进入备战，赛后再练。'}</p>;
  }
  const { team, token, fixture } = plan;
  const { remainingThisWeek: left, maxPerWeek } = career.scrimQuota;
  const maps = plan.maps.filter(id => (!activeMaps || activeMaps.includes(id)) && !MAPS_BY_ID[id].scoreOnly);
  const selected = selection?.token === token ? selection.maps : [];
  const partner = practicePartners(plan, plan.maps[0]!).closest.team;
  const regular = fixture.stage === 'REGULAR_SEASON';

  function toggle(mapId: MapId) {
    const maps = selected.includes(mapId) ? selected.filter(id => id !== mapId) : [...selected, mapId];
    setSelection({ token, maps });
    setReceipt(undefined);
    setTacticsReceipt(undefined);
  }
  function train() {
    const records=career.trainMaps({ token, teamId: team.id, partnerId: partner.id, mapIds: selected, start });
    setReceipt(records);
    const updated=useCareerStore.getState().teams[team.id];
    setTacticsReceipt(records&&updated?{attack:updated.attackRating-team.attackRating,defense:updated.defenseRating-team.defenseRating}:undefined);
    setSelection(undefined);
  }
  const gainLabel=(v:number)=>v>1e-8&&v<.1-1e-8?'不足0.1，已累计':v>1e-8?'+'+v.toFixed(1):'本次无增长';

  return <section aria-label="每周专项练图" className="scrim-panel mb-4 space-y-3 rounded-board bg-raised/60 p-3 text-body">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="flex items-center gap-2 font-bold text-ink">
        <Target size={16} aria-hidden="true" className="text-good" />每周专项练图
      </h3>
      {activeMaps ? <strong className="text-good">训练点 {left} / {maxPerWeek}</strong>
        : <span className="text-caption text-muted">本档模拟熟练度</span>}
    </div>
    <p className="text-caption leading-5 text-copy">
      选 1–2 张图，每图消耗 1 点，按当前熟练度增加。与赛间训练赛共用次数，{regular ? '下一周或换赛段' : '我队打完本轮或换赛段'}补满。
      {career.historical && '只提升本存档的模拟熟练度，年度实战数据不变。仅比分模拟的地图不参与。'}
    </p>
    <p data-testid="tactical-growth-values" className="text-caption text-copy">进攻体系 <b>{team.attackRating.toFixed(1)}</b> · 防守体系 <b>{team.defenseRating.toFixed(1)}</b></p>
    {maps.length > 0 && <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-7">
      {maps.map(id => {
        const checked = selected.includes(id);
        const current = team.mapMastery[id]!;
        const gain = trainingGain(team, id, career.careerDifficulty);
        return <button key={id} type="button" aria-pressed={checked}
          disabled={!gain || (!checked && selected.length >= Math.min(2, left))} onClick={() => toggle(id)}
          className="min-h-14 rounded-control border border-rule bg-void px-2 py-1 text-left hover:enabled:border-good aria-pressed:border-good aria-pressed:bg-good/10 disabled:cursor-not-allowed disabled:opacity-60">
          <span className="block font-semibold text-ink">{MAPS_BY_ID[id].nameZh}</span>
          <span className={checked ? 'text-good' : 'text-muted'}>
            {current ?? '—'}{checked ? ' → ' + roundMastery(current + gain) : current === 100 ? ' · 已满' : ''}
          </span>
          <MapMasteryForm team={team} mapId={id} level={career.careerDifficulty} />
          <span className="my-1 block h-1 overflow-hidden rounded-full bg-hover">
            <span className={checked ? 'block h-full bg-good' : 'block h-full bg-info'} style={{ width: (current ?? 0) + '%' }} />
          </span>
        </button>;
      })}
    </div>}
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-caption text-copy">训练侧重</span>
      {(['attack','defense'] as const).map(side=><button key={side} type="button" aria-pressed={start===side}
        className="circuit-link min-h-11 border border-rule px-3 aria-pressed:border-good aria-pressed:bg-good/10"
        onClick={()=>setStart(side)}>{side==='attack'?'偏攻（先攻）':'偏守（先守）'}</button>)}
    </div>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="text-caption text-copy">
        {!left ? '训练点已用完' : !maps.some(id => trainingGain(team, id, career.careerDifficulty)) ? '暂无可提升的地图'
          : '陪练 ' + partner.shortName + (start==='attack'?' · 我队先攻':' · 我队先守') + ' · 已选 ' + selected.length + ' 张'}
      </p>
      <button type="button" className="circuit-cta min-h-11 w-full px-4 sm:w-auto" disabled={!selected.length} onClick={train}>
        确认专项训练{selected.length > 0 && ' · 消耗 ' + selected.length + ' 点'}
      </button>
    </div>
    <div role="status" className="text-good empty:hidden">
      {tacticsReceipt&&<p data-testid="tactical-growth-receipt">进攻体系 {gainLabel(tacticsReceipt.attack)} · 防守体系 {gainLabel(tacticsReceipt.defense)}</p>}
      {receipt === null && <span className="text-warn">赛程、图池或名额有变化，未扣点，请重新选图。</span>}
      {recent.length > 0 && <p className="text-caption text-muted">{receipt?.includes(recent[0]!) ? '训练完成' : '最近专项训练'}</p>}
      {recent.map(record => {
        const { id, report, mapId, masteryGain, opponentTeamId }=record;
        const sides=regulationSides(record);
        return <p key={id}>{MAPS_BY_ID[mapId].nameZh} · 对 {career.teams[opponentTeamId]?.shortName} {report.score.teamAScore}:{report.score.teamBScore}　熟练度 +{masteryGain}
          {sides && <strong> · 攻 {sides.attack.teamA}–{sides.attack.teamB} / 防 {sides.defense.teamA}–{sides.defense.teamB}</strong>}</p>;
      })}
    </div>
  </section>;
}
