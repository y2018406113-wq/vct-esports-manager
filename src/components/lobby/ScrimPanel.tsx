import { MapPractice } from './MapPractice';
import { LineupCohesion } from '../lobby/LineupCohesion';
import { ScrimLabEntry } from './ScrimLabEntry';
import { useLayoutEffect, useRef, useState } from 'react';
import { Check, ClipboardList, Target } from 'lucide-react';
import { getTeamAverageRating, MAPS_BY_ID } from '../../data';
import type { ScrimPlan, ScrimRequest } from '../../store/scrims';
import { liveMatchScope, getScrimPlan, useCareerStore } from '../../store/useCareerStore';
import type { CareerPhase, MapId, ScrimRecord, Team } from '../../types';
import { fixturePractice, nextMatchAdvice, practiceMaps, practicePartners, regulationSides, seasonPractice, type PracticeResult } from './scrimBriefing';
import { TeamBadge } from './TeamBadge';

function ScrimPlanner({ plan, historical, results, onPlay, onCancel }: {
  plan: ScrimPlan;
  historical: boolean;
  results: PracticeResult[];
  onPlay: (request: ScrimRequest) => void;
  onCancel: () => void;
}) {
  const { team, opponent } = plan;
  const { cards, best, weakest } = practiceMaps(plan, results);
  const key='scrim-focus:'+liveMatchScope(useCareerStore.getState());
  const [focus,setFocus]=useState(()=>{
    try {return plan.maps.find(id=>id===localStorage.getItem(key));} catch {return undefined;}
  });
  const [mapId, setMap] = useState<MapId>(focus ?? best?.id ?? plan.maps[0]!);
  const [partnerId, setPartner] = useState('');
  const [start, setStart] = useState<ScrimRequest['start']>('attack');
  const { choices, closest, specialist } = practicePartners(plan, mapId);
  const partner = choices.find(c => c.team.id === partnerId) ?? closest;
  const map = MAPS_BY_ID[mapId];
  const selectedScore = cards.find(c => c.id === mapId)?.own.score;
  return <div className="mt-3 space-y-4 border-t border-line pt-4">
    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
      <h3 className="font-bold text-ink">下场图池</h3>
      {focus && <span className="text-good">复盘约练重点 · {MAPS_BY_ID[focus].nameZh}
        <button type="button" className="ml-2 min-h-11" onClick={()=>{try {localStorage.removeItem(key);} catch {return;} setFocus(undefined);}}>取消标记</button></span>}
      <span className="text-caption text-muted">{historical ? '年度实战熟练度仅供选图参考，模拟使用存档阵容与地图参数。' : '地图熟练度'}
        {opponent && ' · 我队 / ' + opponent.shortName}</span>
    </div>
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-7">
      {cards.map(card => {
        const selected = mapId === card.id;
        return <button type="button" key={card.id} aria-pressed={selected} onClick={() => setMap(card.id)}
          className={`min-w-0 rounded-board border p-3 text-left ${selected ? 'border-good bg-good/10' : 'border-rule bg-void hover:bg-hover'}`}>
          <span className="flex items-center justify-between font-bold text-ink">
            {card.name}{selected && <Check className="size-4 text-good" aria-hidden="true" />}
          </span>
          <span className="mt-1 block font-mono font-bold text-copy">{card.own.label}{card.rival && ' / ' + card.rival.label}</span>
          <span className="mt-1 block text-caption text-muted">
            {best && card.own.score === best.own.score ? <span className="text-good">巩固强图</span>
              : weakest && card.own.score === weakest.own.score ? <span className="text-warn">补练弱图</span>
              : card.own.score === undefined ? '摸底试练' : '备选图'}
            {card.played > 0 && ` · 已练 ${card.played} 场`}
          </span>
        </button>;
      })}
    </div>
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="min-w-0 space-y-2">
        <h3 className="font-bold text-ink">选择陪练</h3>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="circuit-link border border-rule" aria-pressed={partner === closest}
            onClick={() => setPartner(closest.team.id)}>接近{opponent?.shortName ?? '我队'}均分 · {closest.team.shortName}</button>
          {specialist && <button type="button" className="circuit-link border border-rule" aria-pressed={partner === specialist}
            onClick={() => setPartner(specialist.team.id)}>本图最熟 · {specialist.team.shortName}</button>}
        </div>
        <select className="min-h-11 w-full min-w-0 rounded-control border border-rule bg-raised px-2 font-semibold text-ink"
          aria-label="陪练队" value={partner.team.id} onChange={e => setPartner(e.target.value)}>
          {choices.map(c => <option key={c.team.id} value={c.team.id}>
            {c.team.shortName} · {c.team.region} · 均分 {c.rating} · 本图 {c.map.label}
          </option>)}
        </select>
        <p className="text-caption text-muted">陪练按首发均分与{opponent?.shortName ?? '我队'}的差距排序。换支擅长这张图的队，试试能否顶住压力。</p>
      </div>
      <div className="min-w-0 space-y-3 rounded-board bg-void p-3">
        <div className="flex flex-wrap items-center gap-2">
          <TeamBadge team={team} size="sm"/><strong>{team.shortName} · {getTeamAverageRating(team)}</strong>
          <span className="text-muted">对</span><TeamBadge team={partner.team} size="sm"/><strong>{partner.team.shortName} · {partner.rating}</strong>
        </div>
        <p className="wrap-anywhere text-caption text-copy">我队首发 · {team.roster.map(p => p.handle).join(' / ')}</p>
        <div className="flex flex-wrap items-center gap-2">
          <strong className="mr-1">{map.nameZh}</strong>
          {(['attack', 'defense'] as const).map(side => <button type="button" key={side} aria-pressed={start === side}
            className="circuit-link border border-rule" onClick={() => setStart(side)}>{side === 'attack' ? '我队先攻' : '我队先守'}</button>)}
        </div>
        <p className="text-caption leading-5 text-muted">
          {best && selectedScore === best.own.score ? '检验拿手图，看看下场能否主动选。'
            : weakest && selectedScore === weakest.own.score ? '检查攻守哪一侧丢分，下场决定是否先禁。' : '试一张备选图，防止下场强图被禁。'}
          {map.scoreOnly && '该图仅支持比分模拟。'} 约练只生成报告，与专项练图共用训练点。
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="circuit-cta min-h-11 flex-1 px-3"
            onClick={() => onPlay({ token: plan.token, mapId, partnerId: partner.team.id, start })}>确认训练 · 消耗 1 点</button>
          <button type="button" className="circuit-link" onClick={onCancel}>取消</button>
        </div>
      </div>
    </div>
  </div>;
}

function ResultLine({ result, partner }: { result: PracticeResult; partner?: Team }) {
  const { score, teamId, phase } = result.report;
  const firstAttack = score.startingAttackTeamId === teamId;
  const { attack, defense } = regulationSides(result) ?? {};
  const overtime = score.overtimeScore;
  const events: Partial<Record<CareerPhase, string>> = {
    KICKOFF: '启点赛', MASTERS_SANTIAGO: '首站大师赛', MASTERS_LONDON: '第二站大师赛',
    STAGE_1_REGULAR: `第一赛段第 ${result.week} 周`, STAGE_2_REGULAR: `第二赛段第 ${result.week} 周`,
    STAGE_1_PLAYOFFS: '第一赛段季后赛', STAGE_2_PLAYOFFS: '第二赛段季后赛', CHAMPIONS_SHANGHAI: '全球冠军赛',
  };
  return <div className="flex flex-wrap items-center gap-x-4 gap-y-1 py-1.5">
    <strong className={score.winnerId === teamId ? 'text-good' : 'text-warn'}>
      {score.winnerId === teamId ? '胜' : '负'}　{score.teamAScore} : {score.teamBScore}
    </strong>
    <span>{MAPS_BY_ID[result.mapId].nameZh} · 对 {partner?.shortName ?? '未知队伍'}</span>
    {attack && defense && <span className="text-good font-bold">{firstAttack ? '先攻' : '先守'} · 进攻 {attack.teamA}–{attack.teamB} · 防守 {defense.teamA}–{defense.teamB}
      {overtime && ` · 加时 ${overtime.teamA}–${overtime.teamB}`}</span>}
    <span className="text-good">图熟 +{result.masteryGain} · {result.masteryGain ? '专项练图' : '约练仅出报告'}</span>
    <span className="text-caption text-muted">{events[phase]}</span>
  </div>;
}

export function weakerSide({attack,defense}: NonNullable<ReturnType<typeof regulationSides>>) {
  // A shortened second half can have fewer wins but a higher round win rate.
  const difference=attack.teamA*defense.teamB-defense.teamA*attack.teamB;
  return difference===0 ? undefined : difference<0 ? 'attack' : 'defense';
}

export function ScrimPanel({ readOnly = false, onOpenClub }: { readOnly?: boolean; onOpenClub?: () => void }) {
  const state = useCareerStore();
  const [weak,setWeak]=useState<string>();
  const { remainingThisWeek, maxPerWeek } = state.scrimQuota;
  const [editing, setEditing] = useState('');
  const [receipt, setReceipt] = useState<ScrimRecord | null>();
  const panel = useRef<HTMLElement>(null);
  const closing = useRef(false);
  function closePlanner(request?: ScrimRequest) {
    if (closing.current) return;
    closing.current = true;
    setReceipt(request && state.playScrim(request));
    setEditing('');
  }
  useLayoutEffect(() => {
    if (!closing.current || editing) return;
    closing.current = false;
    // Collapsing a long mobile form can leave its report above the viewport.
    panel.current?.focus({ preventScroll: true });
    panel.current?.scrollIntoView({ block: 'nearest' });
  }, [editing]);
  if (readOnly) return <p className="text-sm text-muted">回看期间无法约练，请返回当前赛程。</p>;
  const prepared = getScrimPlan(state);
  const plan = 'reason' in prepared ? null : prepared;
  const history = seasonPractice(state);
  const latest = history[0];
  const results = plan ? fixturePractice(plan, history) : [];
  const advice = plan && nextMatchAdvice(plan, results);
  const open = plan && editing === plan.token;
  const regular = plan?.fixture.stage === 'REGULAR_SEASON';
  const refresh = regular ? '下一周或进入新赛段时补满' : '我队打完本轮或换赛段时补满';
  if (onOpenClub) {
    return <>{advice && <div className="circuit-panel scrim-panel flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-body">
      <p><strong className="text-good">下场备战　</strong>{advice}</p>
      <button type="button" className="circuit-link" onClick={onOpenClub}>查看训练报告</button>
    </div>}</>;
  }
  const sides=latest && regulationSides(latest);
  const weakSide=sides ? weakerSide(sides) : undefined;
  return <section ref={panel} tabIndex={-1} aria-label="赛间训练赛"
    className="circuit-panel scrim-panel min-w-0 scroll-mt-28 px-4 py-3 text-body sm:px-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h2 className="flex flex-wrap items-center gap-2 text-base font-bold">
          <Target aria-hidden="true" className="size-4 text-good"/>赛间训练赛
          {plan && <span className="font-mono text-good">训练点 {remainingThisWeek} / {maxPerWeek}</span>}
        </h2>
        <p className="mt-1 text-caption text-muted">{'reason' in prepared ? prepared.reason : <>
          {regular && `第 ${state.currentWeek} 周 · `}
          {prepared.opponent ? `下场对阵 ${prepared.opponent.shortName} · 首发均分 ${getTeamAverageRating(prepared.opponent)}` : '下场对手待定，可先按本队图池约练'}
          {' · '}{remainingThisWeek === 0 && '本期已用尽，'}{refresh}
        </>}</p>
      </div>
      {plan && remainingThisWeek > 0 && <button type="button" aria-expanded={Boolean(open)}
        className="circuit-cta min-h-11 px-5" onClick={() => { setEditing(open ? '' : plan.token); setReceipt(undefined); }}>
        {open ? '收起训练安排' : '约练拿报告 · 1 点'}
      </button>}
    </div>
    {plan && <LineupCohesion team={plan.team}/>}
    <ScrimLabEntry/>
    {open && <ScrimPlanner plan={plan} results={results} historical={Boolean(state.historical)}
      onCancel={() => closePlanner()} onPlay={closePlanner}/>}
    {receipt === null && <p role="alert" className="mt-2 text-warn">约练条件已变，未扣次数。请重新安排。</p>}
    <div role="status">
      {latest && <div className="mt-3 border-t border-line pt-3">
        <h3 className="flex items-center gap-2 font-bold"><ClipboardList aria-hidden="true" className="size-4 text-muted"/>最近训练报告</h3>
        {receipt === latest && results.includes(latest) && <p className="mt-1 text-good">训练完成 · 本期剩余 {remainingThisWeek} 点</p>}
        <ResultLine result={latest} partner={state.teams[latest.opponentTeamId]}/>
        {plan && sides && remainingThisWeek>0 && plan.maps.includes(latest.mapId) && !MAPS_BY_ID[latest.mapId].scoreOnly &&
          <button type="button" className="circuit-link min-h-11" onClick={()=>setWeak(latest.id)}>专项涨图熟 · 补练{!weakSide?'本图':weakSide==='attack'?'进攻':'防守'} · 1 点</button>}
        {weak===latest.id && <MapPractice key={latest.id} career={state} activeMaps={[latest.mapId]} initialSide={weakSide}/>}
        {advice && <p className="mt-1 border-l-2 border-good pl-3 leading-6 text-copy"><strong className="text-good">下场备战　</strong>{advice}</p>}
        {!advice && plan && <p className="mt-1 text-caption text-muted">对阵或首发已变，本次报告仅供回看。</p>}
      </div>}
    </div>
    {history.length > 1 && <details className="mt-2 border-t border-line">
      <summary className="min-h-11 py-3 font-semibold text-muted">本季更早训练 · 最近 {Math.min(4, history.length - 1)} 场</summary>
      {history.slice(1, 5).map(r => <ResultLine key={r.id} result={r} partner={state.teams[r.opponentTeamId]}/>)}
    </details>}
  </section>;
}
