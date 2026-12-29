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

function MapReview({ score, note }: { score: MapScoreRecord; note: CoachMapNote }) {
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
          ? <MapReview key={i} score={score} note={score.coachNote} /> : null)}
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
