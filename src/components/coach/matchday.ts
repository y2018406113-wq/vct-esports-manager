import { diagnose, timeoutNames } from '../../engine/CoachTimeout';
import { decodeReview } from '../../engine/MatchReviewTelemetry';
import type { MatchSimulator, SimulationSnapshot } from '../../engine/SimulationLoop';
import type {
  CoachMapNote, MapScoreRecord, RoundHistoryEntry, SerializedLiveMatchState, TeamSide, TeamTacticCommand,
} from '../../types';

export function commandName(command: TeamTacticCommand, attacking: boolean) {
  if (command === 'EXECUTE_A' || command === 'EXECUTE_B' || command === 'EXECUTE_C') {
    const site = command.slice(-1);
    return attacking ? `${site} 区爆弹` : `重防 ${site} 区`;
  }
  return { DEFAULT: '默认控图', AGGRO_INFO: '前压抢信息', SAVE: '保枪', FAKE_ROTATE: '假打转点' }[command];
}

export const reasonName = {
  ELIMINATION: '全歼', SPIKE_DETONATED: '引爆', SPIKE_DEFUSED: '拆除', TIME_EXPIRED: '时间耗尽',
};

// 优先找由落后到反超的连续得分段，再找最长连胜。同一档次取较晚发生的一段。
// 比分一律按执教方在前。缺回合时不推断比分。
export function turningPoint(history: RoundHistoryEntry[], side: TeamSide) {
  let best: CoachMapNote['pivot'];
  let rank = 0;
  let ours = 0;
  let other = 0;
  let start = 0;
  let before: [number, number] = [0, 0];
  for (const [i, row] of history.entries()) {
    if (row.roundNumber !== i + 1) return;
    if (row.winnerSide !== history[i - 1]?.winnerSide) {
      start = row.roundNumber;
      before = [ours, other];
    }
    if (row.winnerSide === side) ours++;
    else other++;
    const length = row.roundNumber - start + 1;
    const flipped = (before[0] - before[1]) * (ours - other) < 0;
    if (length < 2) continue;
    const score = length + (flipped ? history.length : 0);
    if (score >= rank) {
      best = { start, end: row.roundNumber, before, after: [ours, other], last: row };
      rank = score;
    }
  }
  return best;
}

export function withNotes(scores: MapScoreRecord[], notes: CoachMapNote[]) {
  return scores.map((score, i) => {
    const note = notes[i];
    return note?.mapId === score.mapId && (note.pickedBy || note.pivot || note.orders.length || note.calls?.length || note.observations?.some(r=>r.roles?.length || r.board?.length))
      ? { ...score, coachNote: note } : score;
  });
}

/** 一个模拟实例一本笔记。断点只携带已完成回合，恢复时以引擎回滚后的指令为准。 */
export class MatchNotebook {
  notes: CoachMapNote[];
  private mapIndex: number;
  private pending?: CoachMapNote['orders'][number];
  private observed = 0;
  private current?: NonNullable<CoachMapNote['observations']>[number];
  private boards = new Map<number, NonNullable<CoachMapNote['observations']>[number]['board']>();
  private resumed = false;

  board(sim: MatchSimulator) {
    const plan = sim.getWhiteboard();
    if (plan) this.boards.set(plan.roundNumber, plan.orders);
  }

  timeout(preview: SimulationSnapshot, selected: keyof typeof timeoutNames) {
    const index = preview.bo3.currentMapIndex;
    const note = this.notes[index];
    const start = preview.timeout.orderRound;
    if (!note || !start || preview.timeout.activeTimeoutTeam !== note.side) return;
    const attacking = preview.timeout.orderAttack === note.side;
    const history = preview.round.roundHistory;
    const {card, evidence} = diagnose(history, note.side, attacking);
    const call = {start, attacking, evidence, suggested: timeoutNames[card],
      selected: timeoutNames[selected], before: history.length};
    this.notes[index] = {...note, calls: [...note.calls ?? [], call]};
  }

  // Only completed rounds go to the career. Never reconstruct action from the final score.
  private observe(s: SimulationSnapshot, skip: boolean) {
    const i = this.mapIndex;
    let note = this.notes[i]!;
    const {roundNumber: round, attackingSide, roundHistory: rows} = s.round;
    const active = note.side==='A'?s.timeout.teamABuff:s.timeout.teamBBuff;
    if (active?.startsAt && active.delegated && !note.calls?.some(c=>c.start===active.startsAt)) {
      const history=rows.filter(r=>r.roundNumber<active.startsAt!);
      const attacking=attackingSide===note.side;
      const {card,evidence}=diagnose(history,note.side,attacking);
      this.notes[i]=note={...note,calls:[...note.calls??[],{start:active.startsAt,attacking,
        evidence,suggested:timeoutNames[card],selected:timeoutNames[active.buff],delegated:true,before:history.length}]};
    }
    if (this.resumed) {
      this.resumed = false;
      const calls = note.calls?.map(call => call.start+3>round && !call.interrupted
        ? {...call, interrupted:round} : call);
      if (calls) this.notes[i] = note = {...note,calls};
    }
    if (round > rows.length && s.phase !== 'MATCH_END') {
      if (this.current?.round !== round) {
        this.current = {round, attack: attackingSide===note.side, won:false, command:s.teamTactic};
      }
      const r = this.current;
      if (skip) r.skipped = true;
      r.command = s.teamTactic;
      r.board = this.boards.get(round);
      if (s.round.spikePlanted) r.plant = true;
      if (s.round.tacticalPhase==='RETAKE') r.retake = true;
      if (s.round.defuseProgress) r.defuse = true;
      if (s.players.some(p=>p.teamSide===note.side && p.microCommand!=='AUTO')) {
        const roles = s.players.filter(p=>p.teamSide===note.side).flatMap((p,slotIndex)=>
          p.microCommand==='AUTO'?[]:[{slotIndex,playerId:p.playerId,handle:p.handle,microCommand:p.microCommand}]);
        r.roles = roles;
      }
    }
    if (rows.length<=this.observed) return;
    const observations = [...note.observations ?? []];
    for (const row of rows.slice(this.observed)) {
      if (observations.some(r=>r.round===row.roundNumber)) continue;
      const current = this.current?.round===row.roundNumber ? this.current : undefined;
      const trace = row.reviewRow && decodeReview([s.players.map(p=>[p.playerId,p.teamSide]),[row.reviewRow]])[0];
      const first = trace ? trace.kills.find(k=>k.first)?.killer[1] : undefined;
      observations.push({command:'DEFAULT', ...current, round:row.roundNumber,
        attack:row.attackingSide===note.side, won:row.winnerSide===note.side, first,
        ...(skip && {skipped:true}), ...((!current || !trace) && {missing:true}),
        ...(row.reason==='SPIKE_DEFUSED' && {defuse:true,retake:true,plant:true}),
        ...(row.reason==='SPIKE_DETONATED' && {plant:true})});
    }
    this.notes[i] = {...note,observations};
  }

  constructor(prepared?: CoachMapNote[], checkpoint?: SerializedLiveMatchState) {
    this.resumed = !!checkpoint;
    this.notes = [...(checkpoint ? checkpoint.coachNotes ?? [] : prepared ?? [])];
    this.mapIndex = checkpoint?.bo3.currentMapIndex ?? -1;
  }

  private recordOrder(winner?: TeamSide) {
    const note = this.notes[this.mapIndex];
    const order = this.pending;
    if (!note || !order || order.round <= this.observed) return;
    if (order.command === 'DEFAULT' && !(note.opening && order.round === 1)) return;
    this.notes[this.mapIndex] = {
      ...note, orders: [...note.orders, { ...order, won: winner ? winner === note.side : undefined }],
    };
  }

  // 整图和单局快进均在结算、换图两侧读同一本笔记，避免跨图丢掉最后一分。
  advanceSlice(sim: MatchSimulator) {
    sim.stepFastForwardSlice(8);
    sim.consumeAudioCues();
    return this.read(sim,true);
  }

  read(sim: MatchSimulator, skip=false): SimulationSnapshot {
    let snap = sim.getSnapshot();
    const { currentMapIndex: index } = snap.bo3;
    const side = snap.controlledSide;
    let note = this.notes[index];
    if (!note || note.mapId !== snap.map.id || note.side !== side) {
      note = { mapId: snap.map.id, side, orders: [] };
      this.notes[index] = note;
    }
    if (this.mapIndex !== index) {
      // 跳图后上图逐回合记录已清空。保留所见指令，不能由整图胜负推断该回合战果。
      this.recordOrder();
      this.current = undefined;
      this.boards.clear();
      this.mapIndex = index;
      this.pending = undefined;
      this.observed = 0;
      if (note.opening && snap.phase === 'BUY_PHASE' && snap.round.roundNumber === 1 &&
          !snap.map.scoreOnly && snap.teamTactic === 'DEFAULT') {
        sim.setTeamTactic(side, note.opening);
        snap = sim.getSnapshot();
      }
    }
    this.observe(snap,skip);
    const { roundHistory, roundNumber } = snap.round;
    if (roundHistory.length > this.observed) {
      const finished = roundHistory.find(row => row.roundNumber === this.pending?.round);
      this.recordOrder(finished?.winnerSide);
      const coachTags = [...new Set(roundHistory.flatMap(r=>r.coachTags ?? []))];
      this.notes[index] = { ...this.notes[index]!, pivot: turningPoint(roundHistory, side),
        ...(coachTags.length && {coachTags}) };
      this.observed = roundHistory.length;
    }
    if (snap.phase !== 'ROUND_END' && snap.phase !== 'MATCH_END') {
      this.pending = { round: roundNumber, command: snap.teamTactic, attackingSide: snap.round.attackingSide };
    }
    return snap;
  }
}

type Call = NonNullable<CoachMapNote['calls']>[number];
export function execution(note: CoachMapNote, call: Call) {
  const rows = note.observations ?? [];
  const before = rows.filter(r=>r.round<=call.before && r.round>call.before-3);
  const after: typeof rows = [];
  let reason = '';
  for (let n=call.start; n<call.start+3; n++) {
    const row = rows.find(r=>r.round===n);
    if (call.interrupted && n>=call.interrupted) { reason='断点恢复，后续另计'; break; }
    if (!row) { reason='图结束或换图'; break; }
    if (row.attack!==call.attacking) { reason='换边结束'; break; }
    if (row.skipped) { reason='快进跳过'; break; }
    if (row.missing) { reason='未录制'; break; }
    if (row.board?.length) { reason='画板覆盖'; break; }
    after.push(row);
  }
  return {before,after,reason};
}
