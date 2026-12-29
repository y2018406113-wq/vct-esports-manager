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
    return note?.mapId === score.mapId && (note.pickedBy || note.pivot || note.orders.length)
      ? { ...score, coachNote: note } : score;
  });
}

/** 一个模拟实例一本笔记。断点只携带已完成回合，恢复时以引擎回滚后的指令为准。 */
export class MatchNotebook {
  notes: CoachMapNote[];
  private mapIndex: number;
  private pending?: CoachMapNote['orders'][number];
  private observed = 0;

  constructor(prepared?: CoachMapNote[], checkpoint?: SerializedLiveMatchState) {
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
    return this.read(sim);
  }

  read(sim: MatchSimulator): SimulationSnapshot {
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
      this.mapIndex = index;
      this.pending = undefined;
      this.observed = 0;
      if (note.opening && snap.phase === 'BUY_PHASE' && snap.round.roundNumber === 1 &&
          !snap.map.scoreOnly && snap.teamTactic === 'DEFAULT') {
        sim.setTeamTactic(side, note.opening);
        snap = sim.getSnapshot();
      }
    }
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
