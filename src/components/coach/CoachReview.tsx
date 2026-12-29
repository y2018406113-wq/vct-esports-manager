import { useState } from 'react';
import { liveMatchScope, useCareerStore } from '../../store/useCareerStore';
import { execution } from './matchday';
import { NotebookPen } from 'lucide-react';
import './CoachReview.css';
import { MAPS_BY_ID } from '../../data';
import type { CoachMapNote, MapScoreRecord, ScheduleMatch, Team } from '../../types';
import { commandName, reasonName } from './matchday';

function OrderResult({ order, opening, side }: {
  order: CoachMapNote['orders'][number];
  side: CoachMapNote['side'];
  opening?: CoachMapNote['opening'];
}) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1 rounded border border-rule bg-void px-2 py-1">
      <span className="font-mono text-muted">R{order.round}</span>
      {opening && <span className="text-muted">赛前 {commandName(opening, order.attackingSide === side)}{opening !== order.command && ' →'}</span>}
      {opening !== order.command && commandName(order.command, order.attackingSide === side)}
      {order.won === undefined ? <span className="text-muted">未记录单回合结果</span> :
        <b className={order.won ? 'text-good' : 'text-attack'}>{order.won ? '胜' : '负'}</b>}
    </span>
  );
}

type Segment = NonNullable<CoachMapNote['observations']>[number];
const micro = {FALL_BACK:'回撤',AUTO:'自动',LURK:'单摸',AGGRESSIVE_PEEK:'前压',HOLD_ANGLE:'架枪',REFRAG:'补枪'};

function SegmentLine({row:r,side}:{row:Segment;side:CoachMapNote['side']}) {
  return <li>R{r.round} · {r.attack?'攻':'防'} · {r.skipped?'快进跳过':r.missing?'未录制':<>
    <b className={r.won?'text-good':'text-attack'}>{r.won?'胜':'负'}</b>
    {' / '}{r.first ? r.first===side?'首杀':'首死':'无首杀'}
    {' / '}{r.plant ? (r.attack?'我方进点下包':'对方下包'):'未下包'}
    {r.retake && (r.attack?' · 敌回防':' · 回防')}{r.defuse && ' · 拆包'}
    {' / '}{commandName(r.command,r.attack)}
    {r.roles?.map(p=>' · '+p.handle+' '+micro[p.microCommand])}
    {!!r.board?.length && ' · 画板覆盖'}
  </>}</li>;
}

function Chain({note,teamId}:{note:CoachMapNote;teamId:string}) {
  const [status,setStatus]=useState('');
  const career=useCareerStore.getState();
  const rows=note.observations??[];
  const orders=rows.filter(r=>r.roles?.length||r.board?.length||r.command!=='DEFAULT');
  const [round,setRound]=useState<number>();
  const available=(orders.length?orders:rows).filter(r=>!r.skipped&&!r.missing);
  const chosen=available.find(r=>r.round===round)??available[0];
  if(!note.calls?.length&&!orders.length)return null;
  const name=MAPS_BY_ID[note.mapId].nameZh;
  return <div className="coach-chain" data-testid="coach-chain">
    {note.calls?.map(call=>{
      const {before,after,reason}=execution(note,call);
      return <div key={call.start}>
        <strong>暂停诊断 · {call.evidence}</strong>
        <p>建议 {call.suggested} → {call.delegated?'委托':'实选'} {call.selected} · R{call.start} 起</p>
        <div className="coach-pair">
          <div><b>暂停前 {before.length} 局</b><ol>{before.map(r=><SegmentLine key={r.round} row={r} side={note.side}/>)}</ol></div>
          <div><b>执行 {after.length}/3 回合{reason && ' · '+reason}</b><ol>{after.map(r=><SegmentLine key={r.round} row={r} side={note.side}/>)}</ol></div>
        </div>
        <p>仅对照实录，胜负受经济、交火等共同影响。中断后不计入执行期。</p>
      </div>;
    })}
    {!!orders.length && <details><summary>逐局指令 · 教练台 / 单人微操 / 画板</summary>
      <ol>{orders.map(r=><SegmentLine key={r.round} row={r} side={note.side}/>)}</ol></details>}
    {chosen && career.userTeamId===teamId && career.activeSlotId && <div className="flex flex-wrap items-center gap-2">
      <select aria-label="选择回合套路" value={chosen.round} onChange={e=>{setRound(Number(e.target.value));setStatus('');}}>
        {available.map(r=><option key={r.round} value={r.round}>R{r.round} {commandName(r.command,r.attack)}{r.board?.length?' · 画板':''}</option>)}
      </select>
      <button type="button" disabled={status==='已保存套路'} onClick={()=>{
        career.savePlaybook({mapId:note.mapId,name:name+' · R'+chosen.round+' '+commandName(chosen.command,chosen.attack),
          side:chosen.attack?'Attack':'Defense',teamTactic:chosen.command,description:'复盘保存，暂停卡不随套路生效',
          roleAssignments:chosen.roles,whiteboard:chosen.board?.length?chosen.board:undefined,waypoints:[],preferredAgents:[]});
        setStatus('已保存套路');
      }}>保存套路</button>
      <button type="button" onClick={()=>{
        try { localStorage.setItem('scrim-focus:'+liveMatchScope(career),note.mapId); setStatus(name+' 已标记'); }
        catch { setStatus('本机存储不可用'); }
      }}>标为下周约练重点</button>
      <span role="status">{status}</span>
    </div>}
  </div>;
}

function MapReview({ score, note, teamId }: { score: MapScoreRecord; note: CoachMapNote; teamId:string }) {
  const { pickedBy, orders, pivot, side } = note;
  const map = MAPS_BY_ID[score.mapId];
  const by = !pickedBy ? '' : pickedBy === 'DECIDER' ? '决胜图' : pickedBy === side ? '己方选图' : '对方选图';
  const before = pivot?.before;
  const after = pivot?.after;
  const flipped = before && after && (before[0] - before[1]) * (after[0] - after[1]) < 0;
  const wonRun = pivot?.last.winnerSide === side;
  const run = pivot && pivot.end - pivot.start + 1;
  return (
    <li className="mdm-review-row">
      <div className="mdm-review-score">
        <strong>{map.nameZh}</strong>
        <b>{side === 'A' ? score.teamAScore : score.teamBScore}–{side === 'A' ? score.teamBScore : score.teamAScore}</b>
        <span>{by}</span>
      </div>
      <div className="mdm-review-story">
        {note.coachTags?.length ? <div className="flex flex-wrap gap-1">{note.coachTags.map(tag =>
          <span key={tag} className="rounded-full border border-teal-400/30 bg-teal-400/10 px-2 py-1 text-xs text-teal-300">{tag}</span>)}</div> : null}
        {map.scoreOnly ? <span className="text-warn">仅比分，未执行配阵和指令</span> : pivot ? (
          <div className="mdm-review-pivot">
            <span>R{pivot.start}–{pivot.end}</span>
            <strong className={wonRun ? 'text-good' : 'text-attack'}>
              {wonRun ? '我方' : '对方'}{flipped ? '反超' : `连拿 ${run} 分`}
            </strong>
            <b>{before?.join('–')} → {after?.join('–')}</b>
            <span>R{pivot.end} {reasonName[pivot.last.reason]}{pivot.last.clutchPlayerHandle && ` · ${pivot.last.clutchPlayerHandle} 残局`}</span>
          </div>
        ) : <span className="text-muted">暂无可核实的连续得分段</span>}
        {!map.scoreOnly && <Chain note={note} teamId={teamId}/>}
        {!map.scoreOnly && orders.length > 0 && (
          <div className="mdm-review-orders">
            {orders.map(order => <OrderResult key={order.round} order={order} side={side} opening={order.round === 1 ? note.opening : undefined} />)}
          </div>
        )}
      </div>
    </li>
  );
}

export function CoachReview({ scores, teamA, teamB }: { scores: MapScoreRecord[]; teamA: Team; teamB: Team }) {
  const focus = scores.find(score => score.coachNote?.mapId === score.mapId)?.coachNote;
  if (!focus) return null;
  const team = focus.side === 'A' ? teamA : teamB;
  const loss = scores.find(score => score.winnerId !== team.id && !MAPS_BY_ID[score.mapId].scoreOnly &&
    score.coachNote?.mapId === score.mapId && score.coachNote.side === focus.side && score.coachNote.pivot?.last.winnerSide !== focus.side &&
    score.coachNote?.pivot?.last.attackingSide);
  const pivot = loss?.coachNote?.pivot;
  return (
    <section data-testid="coach-review" className="mdm-review">
      <div className="flex flex-wrap items-center justify-between gap-1">
        <h3 className="inline-flex items-center gap-1.5 text-sm font-bold text-good">
          <NotebookPen size={15} />教练复盘 · {team.shortName}
        </h3>
        <span className="text-[11px] text-muted">执教方比分在前 · 仅列已记录回合与最后指令</span>
      </div>
      <ul className="divide-y divide-line">
        {scores.map((score, i) => score.coachNote && score.coachNote.side === focus.side && score.coachNote.mapId === score.mapId
          ? <MapReview teamId={team.id} key={i} score={score} note={score.coachNote} /> : null)}
      </ul>
      {loss && pivot && (
        <p className="rounded-control bg-raised px-2.5 py-2 text-xs leading-relaxed text-copy">
          <strong className="text-warn">下场备战</strong> · {MAPS_BY_ID[loss.mapId].nameZh} R{pivot.end} 我方
          {pivot.last.attackingSide === focus.side
            ? pivot.last.reason === 'TIME_EXPIRED' ? '进攻超时。再遇此图，可试着更早决定进攻点。' : '进攻失分。再遇此图，可对照集中爆弹和默认控图的开局表现。'
            : pivot.last.reason === 'SPIKE_DETONATED' ? '未能及时拆除。再遇此图，可提前标点集结回防。' : '防守失分。再遇此图，可对照默认站位和重防单点的开局表现。'}
        </p>
      )}
    </section>
  );
}

export function SavedCoachReview({ match, teamA, teamB }: { match: ScheduleMatch; teamA?: Team; teamB?: Team }) {
  if (match.status !== 'COMPLETED' || !teamA || !teamB || match.historicalMapPoolId === null ||
      !match.mapResults.some(r => r.coachNote)) return null;
  return (
    <details className="mt-1 w-full text-left">
      <summary className="min-h-11 cursor-pointer py-3 text-xs font-bold text-good">查看教练复盘</summary>
      <CoachReview scores={match.mapResults} teamA={teamA} teamB={teamB} />
    </details>
  );
}
