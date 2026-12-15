import type {
  DamagePopupEvent,
  WeaponTracerEvent,
} from '../components/canvas/TacticalMap';
import type {
  ActiveUtilityInstance,
  DefuseCue,
  DroppedWeapon,
  KillFeedEvent,
  LivePlayerState,
  MapId,
  MatchPhase,
  Point2D,
  RoundHistoryEntry,
  TacticalMapData,
  Team,
  TeamSide,
} from '../types';
import { blendPose, canBlendPose, roundEffectsAt } from './BroadcastPresentation';
import type { SimulationSnapshot } from './SimulationLoop';

export type ReplayObservation = Pick<SimulationSnapshot,
  'matchId' | 'map' | 'teamA' | 'teamB' | 'phase' | 'players' | 'activeUtilities' |
  'droppedWeapons' | 'killFeed' | 'abilityHighlights' | 'tracers' | 'damagePopups' |
  'lastRoundBanner' | 'teamARounds' | 'teamBRounds' | 'presentation'> & {
    bo3: Pick<SimulationSnapshot['bo3'], 'currentMapIndex'>;
    round: Pick<SimulationSnapshot['round'], 'roundNumber' | 'roundElapsedSec' | 'half' |
      'attackingSide' | 'phaseTimeRemainingSec' | 'spikePlanted' | 'spikePosition' | 'spikeTimerSec' |
      'defuseProgress' | 'defusingPlayerId' | 'defuseCue' | 'isFakeDefuse' | 'clutchState' | 'roundHistory'>;
  };

interface ReplayEffects {
  tracers: WeaponTracerEvent[];
  damagePopups: DamagePopupEvent[];
}

export type HighlightType =
  | 'ACE'
  | 'CLUTCH'
  | 'ACE_CLUTCH'
  | 'FOUR_KILL'
  | 'FAST_TRIPLE'
  | 'SNIPER_MULTI'
  | 'ENTRY_DOUBLE'
  | 'ABILITY_PLAY'
  | 'FULL_ROUND';

export interface ReplayFrame {
  roundElapsedSec: number;
  phase: MatchPhase;
  phaseTimeRemainingSec: number;
  spikePlanted: boolean;
  spikePosition: Point2D | null;
  spikeTimerSec: number;
  defuseProgress: number;
  defusingPlayerId?: string | null;
  defuseCue?: DefuseCue;
  isFakeDefuse: boolean;
  players: LivePlayerState[];
  activeUtilities: ActiveUtilityInstance[];
  droppedWeapons: DroppedWeapon[];
  tracers: WeaponTracerEvent[];
  damagePopups: DamagePopupEvent[];
  positionCuts?: Readonly<Record<string, number>>;
}

// Record the first frame of each call, including events between cadence ticks.
// Legacy clips have no cue and continue to replay without generated events.
export function replayDefuseMoments(frames: readonly ReplayFrame[]) {
  return frames.flatMap((frame, i) => {
    const cue = frame.defuseCue;
    if (!cue || cue.atSec === frames[i - 1]?.defuseCue?.atSec) return [];
    return [{ cue, timeSec: frame.roundElapsedSec }];
  });
}

/** 烟幕时间带来自已记录的生效/移除边界；重叠时合并，不叠出虚假延长。 */
export function replaySmokeWindows(frames: readonly ReplayFrame[]): { start: number; end: number }[] {
  const windows: { start: number; end: number }[] = [];
  let active = new Map<string, { start: number; end: number }>();
  for (const frame of frames) {
    const now = frame.roundElapsedSec;
    const next = new Map<string, { start: number; end: number }>();
    for (const util of frame.activeUtilities) {
      if (util.utilityType !== 'smoke' || util.remainingSec <= 0) continue;
      const interval = active.get(util.id) ?? { start: now, end: now + util.remainingSec };
      next.set(util.id, interval);
    }
    for (const [id, interval] of active) {
      if (!next.has(id)) windows.push({ ...interval, end: Math.min(now, interval.end) });
    }
    active = next;
  }
  const last = frames.at(-1)?.roundElapsedSec ?? 0;
  for (const interval of active.values()) windows.push({ ...interval, end: Math.min(last, interval.end) });
  const merged: typeof windows = [];
  for (const window of windows.sort((a, b) => a.start - b.start)) {
    if (window.end <= window.start) continue;
    const prior = merged.at(-1);
    if (prior && prior.end >= window.start) prior.end = Math.max(prior.end, window.end);
    else merged.push(window);
  }
  return merged;
}

export interface HighlightKillMoment {
  event: KillFeedEvent;
  replayTimeSec: number;
  killerPosition: Point2D | null;
  victimPosition: Point2D | null;
}

export interface HighlightRoundResult {
  winnerSide: TeamSide;
  winnerShortName: string;
  reason: RoundHistoryEntry['reason'];
  teamARoundsAfter: number;
  teamBRoundsAfter: number;
}

export interface HighlightClip {
  id: string;
  matchId: string;
  mapIndex: number;
  mapId: MapId;
  map: TacticalMapData;
  roundNumber: number;
  half: 1 | 2 | 'OT';
  attackingSide: TeamSide;
  teamA: Team;
  teamB: Team;
  heroPlayerId: string;
  heroHandle: string;
  heroAgentId: string;
  heroSide: TeamSide;
  type: HighlightType;
  clutchVsCount?: number;
  /** 精彩度分值（越高越靠前）：击杀数、残局人数、极速三杀速度、大狙与破点首杀加权 */
  excitementScore: number;
  /** 中文标签集合（如 四杀 / 5秒极速三杀 / 冥驹多杀），同一英雄同一回合同回合只生成一条clip */
  tags: string[];
  heroKills: HighlightKillMoment[];
  allKills: HighlightKillMoment[];
  result: HighlightRoundResult;
  durationSec: number;
  frames: ReplayFrame[];
  /** 独立于关键帧的固定步事件；旧的回放内存对象可以没有。 */
  effects?: ReplayEffects;
}

interface TrackedClutchCandidate {
  playerId: string;
  handle: string;
  agentId: string;
  teamSide: TeamSide;
  maxEnemyCount: number;
}

interface ActiveRoundBuffer {
  matchId: string;
  mapIndex: number;
  mapId: MapId;
  map: TacticalMapData;
  roundNumber: number;
  half: 1 | 2 | 'OT';
  attackingSide: TeamSide;
  teamA: Team;
  teamB: Team;
  frames: ReplayFrame[];
  lastSampledElapsedSec: number;
  lastPhase: MatchPhase | null;
  lastSpikePlanted: boolean;
  killsById: Map<string, HighlightKillMoment>;
  effectIds: Set<string>;
  effects: ReplayEffects;
  clutchBySide: Partial<Record<TeamSide, TrackedClutchCandidate>>;
  abilityTags: Map<string, string[]>;
  finalized: boolean;
}

const FRAME_SAMPLE_INTERVAL_SEC = 0.08;
const MIN_REPLAYABLE_FRAMES = 2;

function clonePoint(pt: Point2D | null | undefined): Point2D | null {
  return pt ? { x: pt.x, y: pt.y } : null;
}

function clonePlayer(p: LivePlayerState): LivePlayerState {
  return {
    ...p,
    position: { x: p.position.x, y: p.position.y },
    utilityCharges: p.utilityCharges ? { ...p.utilityCharges } : undefined,
  };
}

function cloneUtility(u: ActiveUtilityInstance): ActiveUtilityInstance {
  return {
    ...u,
    position: { x: u.position.x, y: u.position.y },
    endPosition: u.endPosition
      ? { x: u.endPosition.x, y: u.endPosition.y }
      : undefined,
  };
}

function cloneDroppedWeapon(w: DroppedWeapon): DroppedWeapon {
  return {
    ...w,
    position: { x: w.position.x, y: w.position.y },
  };
}

function cloneTracer(t: WeaponTracerEvent): WeaponTracerEvent {
  return {
    ...t,
    from: { x: t.from.x, y: t.from.y },
    to: { x: t.to.x, y: t.to.y },
  };
}

function cloneDamagePopup(d: DamagePopupEvent): DamagePopupEvent {
  return {
    ...d,
    position: { x: d.position.x, y: d.position.y },
  };
}

function buildReplayFrame(
  snapshot: ReplayObservation,
  elapsedSec: number,
): ReplayFrame {
  return {
    roundElapsedSec: elapsedSec,
    phase: snapshot.phase,
    phaseTimeRemainingSec: snapshot.round.phaseTimeRemainingSec,
    spikePlanted: snapshot.round.spikePlanted,
    spikePosition: clonePoint(snapshot.round.spikePosition),
    spikeTimerSec: snapshot.round.spikeTimerSec,
    defuseProgress: snapshot.round.defuseProgress ?? 0,
    defusingPlayerId: snapshot.round.defusingPlayerId,
    defuseCue: snapshot.round.defuseCue && { ...snapshot.round.defuseCue },
    isFakeDefuse: snapshot.round.isFakeDefuse ?? false,
    players: snapshot.players.map(clonePlayer),
    activeUtilities: [...snapshot.activeUtilities, ...(snapshot.presentation?.warnings ?? [])].map(cloneUtility),
    positionCuts: snapshot.presentation && { ...snapshot.presentation.positionCuts },
    droppedWeapons: snapshot.droppedWeapons.map(cloneDroppedWeapon),
    tracers: [],
    damagePopups: [],
  };
}

function collectEffects(buf: ActiveRoundBuffer, snap: ReplayObservation, seconds: number): void {
  for (const tracer of snap.tracers) {
    if (buf.effectIds.has(tracer.id)) continue;
    buf.effectIds.add(tracer.id);
    buf.effects.tracers.push(cloneTracer({
      ...tracer, createdAtMs: 0, createdAtRoundSec: tracer.createdAtRoundSec ?? seconds,
    }));
  }
  for (const popup of snap.damagePopups) {
    if (buf.effectIds.has(popup.id)) continue;
    buf.effectIds.add(popup.id);
    buf.effects.damagePopups.push(cloneDamagePopup({
      ...popup, createdAtMs: 0, createdAtRoundSec: popup.createdAtRoundSec ?? seconds,
    }));
  }
}

function importantSceneChange(prev: ReplayFrame, snap: ReplayObservation): boolean {
  if (prev.defuseCue?.atSec !== snap.round.defuseCue?.atSec ||
      prev.defusingPlayerId !== snap.round.defusingPlayerId ||
      prev.isFakeDefuse !== Boolean(snap.round.isFakeDefuse)) return true;
  const warns = snap.presentation?.warnings ?? [];
  if (prev.activeUtilities.length !== snap.activeUtilities.length + warns.length ||
      snap.activeUtilities.some((u, i) => u.id !== prev.activeUtilities[i]?.id) ||
      warns.some((u, i) => u.id !== prev.activeUtilities[snap.activeUtilities.length + i]?.id) ||
      prev.droppedWeapons.length !== snap.droppedWeapons.length ||
      snap.droppedWeapons.some((w, i) => w.id !== prev.droppedWeapons[i]?.id)) return true;
  return snap.players.some((p, i) => {
    const old = prev.players[i];
    return !old || old.playerId !== p.playerId || old.alive !== p.alive || old.deaths !== p.deaths ||
      old.hp !== p.hp || old.armor !== p.armor || old.weaponId !== p.weaponId ||
      old.hasSpike !== p.hasSpike || old.ultimateAmmo !== p.ultimateAmmo ||
      Boolean(old.ultimateSec) !== Boolean(p.ultimateSec) ||
      Boolean(old.blindTimer) !== Boolean(p.blindTimer) ||
      Boolean(old.silencedTimer) !== Boolean(p.silencedTimer) ||
      old.duelAgainst !== p.duelAgainst ||
      prev.positionCuts?.[p.playerId] !== snap.presentation?.positionCuts[p.playerId];
  });
}

export function formatHighlightBadgeLabel(
  type: HighlightType,
  clutchVsCount?: number,
  tags?: string[],
): string {
  const vsText = `1v${Math.max(2, Math.min(5, clutchVsCount ?? 2))} 残局`;
  let base: string;
  switch (type) {
    case 'ACE_CLUTCH':
      base = `五杀 · ${vsText}`;
      break;
    case 'ACE':
      base = '五杀 ACE';
      break;
    case 'CLUTCH':
      base = vsText;
      break;
    case 'FOUR_KILL':
      base = '四杀';
      break;
    case 'FAST_TRIPLE':
      base = '5秒极速三杀';
      break;
    case 'SNIPER_MULTI':
      base = '冥驹大狙关键多杀';
      break;
    case 'ENTRY_DOUBLE':
      base = '破点首杀双杀';
      break;
    case 'FULL_ROUND':
      base = '单回合回看';
      break;
    case 'ABILITY_PLAY':
      base = '技能高光';
      break;
    default:
      base = vsText;
      break;
  }
  if (!tags?.length) return base;
  const extras = tags.filter((t) => !base.includes(t));
  return extras.length > 0 ? `${base} · ${extras.join(' · ')}` : base;
}

function compareHighlightExcitement(a: HighlightClip, b: HighlightClip): number {
  return (
    (b.excitementScore ?? 0) - (a.excitementScore ?? 0) ||
    b.roundNumber - a.roundNumber ||
    b.mapIndex - a.mapIndex ||
    a.id.localeCompare(b.id)
  );
}

export function interpolateReplayFrame(
  frames: ReplayFrame[],
  timeSec: number,
  map?: TacticalMapData,
): ReplayFrame | null {
  if (frames.length === 0) return null;
  const first = frames[0]!;
  if (frames.length === 1 || timeSec <= first.roundElapsedSec) {
    return first;
  }
  const last = frames[frames.length - 1]!;
  if (timeSec >= last.roundElapsedSec) {
    return last;
  }

  let lo = 0;
  let hi = frames.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    const midFrame = frames[mid]!;
    if (midFrame.roundElapsedSec <= timeSec) {
      lo = mid;
    } else {
      hi = mid;
    }
  }

  const prev = frames[lo]!;
  const next = frames[hi]!;
  const span = next.roundElapsedSec - prev.roundElapsedSec;
  if (span <= 0.0001) {
    return prev;
  }

  const alpha = Math.max(0, Math.min(1, (timeSec - prev.roundElapsedSec) / span));
  const nextById = new Map<string, LivePlayerState>();
  for (const p of next.players) {
    nextById.set(p.playerId, p);
  }

  const interpolatedPlayers: LivePlayerState[] = prev.players.map((p) => {
    const np = nextById.get(p.playerId);
    if (!np || !canBlendPose(p, np, span, map, prev.positionCuts?.[p.playerId], next.positionCuts?.[p.playerId])) return p;
    return { ...p, ...blendPose(p, np, alpha) };
  });

  return {
    ...prev,
    roundElapsedSec: timeSec,
    defuseProgress: prev.isFakeDefuse === next.isFakeDefuse &&
      prev.defusingPlayerId === next.defusingPlayerId && next.defuseProgress >= prev.defuseProgress
      ? prev.defuseProgress + (next.defuseProgress - prev.defuseProgress) * alpha
      : prev.defuseProgress,
    activeUtilities: prev.activeUtilities
      .map(u => ({ ...u, remainingSec: u.remainingSec - (timeSec - prev.roundElapsedSec) }))
      .filter(u => u.remainingSec > 0),
    players: interpolatedPlayers,
  };
}

export function sampleReplayClip(clip: HighlightClip, timeSec: number): ReplayFrame | null {
  const frame = interpolateReplayFrame(clip.frames, timeSec, clip.map);
  if (!frame || !clip.effects) return frame;
  return {
    ...frame,
    tracers: roundEffectsAt(clip.effects.tracers, timeSec, 240),
    damagePopups: roundEffectsAt(clip.effects.damagePopups, timeSec, 1100),
  };
}

/** 只读观察器：固定步收事件，保留稀疏姿态关键帧。同一回合的高光共用一份记录。 */
export class HighlightRecorder {
  private clips: HighlightClip[] = [];
  private latestRound: HighlightClip | null = null;
  private activeBuffer: ActiveRoundBuffer | null = null;
  private finalizedRoundKeys = new Set<string>();
  private currentMatchId: string | null = null;

  public reset(): void {
    this.clips = [];
    this.latestRound = null;
    this.activeBuffer = null;
    this.finalizedRoundKeys.clear();
    this.currentMatchId = null;
  }

  public getHighlights(): HighlightClip[] {
    return [...this.clips].sort(compareHighlightExcitement);
  }

  public getHighlightsForRound(
    mapIndex: number,
    roundNumber: number,
  ): HighlightClip[] {
    return this.clips
      .filter((c) => c.mapIndex === mapIndex && c.roundNumber === roundNumber)
      .sort(compareHighlightExcitement);
  }

  public getLatestRound(): HighlightClip | null {
    return this.latestRound;
  }

  public discardUnfinishedRound(): void {
    if (!this.activeBuffer) return;
    this.finalizedRoundKeys.add(`${this.activeBuffer.mapIndex}:${this.activeBuffer.roundNumber}`);
    this.activeBuffer = null;
  }

  public observe(snapshot: ReplayObservation): HighlightClip[] {
    if (this.currentMatchId !== snapshot.matchId) {
      this.reset();
      this.currentMatchId = snapshot.matchId;
    }

    const mapIndex = snapshot.bo3.currentMapIndex;
    const roundNumber = snapshot.round.roundNumber;
    const roundKey = `${mapIndex}:${roundNumber}`;

    // If round/map advanced while previous buffer was not finalized, check if the
    // previous round settled in roundHistory on the same map before rotating buffers.
    let emitted: HighlightClip[] = [];
    if (
      this.activeBuffer &&
      (this.activeBuffer.mapIndex !== mapIndex ||
        this.activeBuffer.roundNumber !== roundNumber)
    ) {
      if (
        !this.activeBuffer.finalized &&
        this.activeBuffer.mapIndex === mapIndex
      ) {
        const settledEntry = snapshot.round.roundHistory.find(
          (h) => h.roundNumber === this.activeBuffer!.roundNumber,
        );
        if (settledEntry) {
          emitted = emitted.concat(
            this.finalizeBuffer(this.activeBuffer, snapshot, settledEntry),
          );
        }
      }
      this.activeBuffer = null;
    }

    if (this.finalizedRoundKeys.has(roundKey)) {
      return emitted;
    }

    if (snapshot.map.scoreOnly || snapshot.phase === 'PRE_MATCH_BP' || snapshot.phase === 'BUY_PHASE' ||
        snapshot.phase === 'TACTICAL_TIMEOUT') {
      return emitted;
    }

    if (!this.activeBuffer) {
      this.activeBuffer = {
        matchId: snapshot.matchId,
        mapIndex,
        mapId: snapshot.map.id,
        map: snapshot.map,
        roundNumber,
        half: snapshot.round.half,
        attackingSide: snapshot.round.attackingSide,
        teamA: snapshot.teamA,
        teamB: snapshot.teamB,
        frames: [],
        lastSampledElapsedSec: -1,
        lastPhase: null,
        lastSpikePlanted: false,
        killsById: new Map(),
        effectIds: new Set(),
        effects: { tracers: [], damagePopups: [] },
        clutchBySide: {},
        abilityTags: new Map(),
        finalized: false,
      };
    }

    const buf = this.activeBuffer;
    const rawElapsed = snapshot.presentation?.roundSec ?? snapshot.round.roundElapsedSec ?? 0;
    const elapsedSec =
      buf.frames.length > 0
        ? Math.max(
            rawElapsed,
            buf.frames[buf.frames.length - 1]!.roundElapsedSec,
          )
        : Math.max(0, rawElapsed);

    // 1. Capture new kills belonging to this round
    collectEffects(buf, snapshot, elapsedSec);
    let newKillDetected = false;
    const roundKills = snapshot.killFeed
      .filter((k) => k.roundNumber === buf.roundNumber && !buf.killsById.has(k.id))
      .reverse();

    for (const k of roundKills) {
      if (!buf.killsById.has(k.id)) {
        const killerState = snapshot.players.find(p => p.playerId === k.killerId);
        const victimState = snapshot.players.find(p => p.playerId === k.victimId);
        buf.killsById.set(k.id, {
          event: { ...k },
          replayTimeSec: elapsedSec,
          killerPosition: clonePoint(k.killPosition ?? killerState?.position),
          victimPosition: clonePoint(k.victimPosition ?? victimState?.position),
        });
        newKillDetected = true;
      }
    }

    let newAction = false;
    for (const { playerId, label } of snapshot.abilityHighlights ?? []) {
      const labels = buf.abilityTags.get(playerId) ?? [];
      if (labels.includes(label)) continue;
      labels.push(label);
      buf.abilityTags.set(playerId, labels);
      newAction = true;
    }
    // 复活令 1vX 暂时结束时，不能将随后多人赢下的团战计为单人残局。
    for (const side of ['A', 'B'] as const) {
      if (buf.clutchBySide[side] && snapshot.players.filter(p => p.teamSide === side && p.alive).length > 1) {
        delete buf.clutchBySide[side];
      }
    }

    // 2. Track 1vX clutch candidates during active combat phases
    if (snapshot.phase === 'LIVE_ROUND' || snapshot.phase === 'POST_PLANT') {
      this.updateClutchTracking(buf, snapshot);
    }

    // 3. Record frame on cadence or state/kill transitions
    const isCombatOrEnd =
      snapshot.phase === 'LIVE_ROUND' ||
      snapshot.phase === 'POST_PLANT' ||
      snapshot.phase === 'ROUND_END' ||
      snapshot.phase === 'MATCH_END';

    if (isCombatOrEnd) {
      const phaseChanged = buf.lastPhase !== snapshot.phase;
      const spikeChanged = buf.lastSpikePlanted !== snapshot.round.spikePlanted;
      const cadenceDue =
        buf.frames.length === 0 ||
        elapsedSec - buf.lastSampledElapsedSec >= FRAME_SAMPLE_INTERVAL_SEC;

      const previous = buf.frames.at(-1);
      if (newKillDetected || newAction || phaseChanged || spikeChanged || cadenceDue ||
          (previous && importantSceneChange(previous, snapshot))) {
        const frame = buildReplayFrame(snapshot, elapsedSec);
        if (previous?.roundElapsedSec === elapsedSec) buf.frames[buf.frames.length - 1] = frame;
        else buf.frames.push(frame);
        buf.lastSampledElapsedSec = elapsedSec;
        buf.lastPhase = snapshot.phase;
        buf.lastSpikePlanted = snapshot.round.spikePlanted;
      }
    }

    // 4. Finalize when round settles
    const historyEntry = snapshot.round.roundHistory.find(
      (h) => h.roundNumber === buf.roundNumber,
    );
    const bannerMatches =
      snapshot.lastRoundBanner?.roundNumber === buf.roundNumber;
    const roundSettled =
      snapshot.phase === 'ROUND_END' ||
      snapshot.phase === 'MATCH_END' ||
      Boolean(historyEntry) ||
      bannerMatches;

    if (roundSettled && (historyEntry || bannerMatches)) {
      emitted = emitted.concat(
        this.finalizeBuffer(buf, snapshot, historyEntry ?? null),
      );
      this.activeBuffer = null;
    }

    return emitted;
  }

  private updateClutchTracking(
    buf: ActiveRoundBuffer,
    snapshot: ReplayObservation,
  ): void {
    const aliveA = snapshot.players.filter(
      (p) => p.teamSide === 'A' && p.alive,
    );
    const aliveB = snapshot.players.filter(
      (p) => p.teamSide === 'B' && p.alive,
    );

    if (aliveA.length === 1 && aliveB.length >= 2) {
      const loneA = aliveA[0]!;
      this.recordClutchCandidate(
        buf,
        'A',
        loneA.playerId,
        loneA.handle,
        loneA.agentId,
        aliveB.length,
      );
    }

    if (aliveB.length === 1 && aliveA.length >= 2) {
      const loneB = aliveB[0]!;
      this.recordClutchCandidate(
        buf,
        'B',
        loneB.playerId,
        loneB.handle,
        loneB.agentId,
        aliveA.length,
      );
    }

    // Cross-check engine's clutchState in case a sub-frame kill dropped enemies to 1
    const cs = snapshot.round.clutchState;
    if (cs && cs.active && cs.enemyCount >= 2) {
      const p = snapshot.players.find(p => p.playerId === cs.playerId);
      if (p) {
        this.recordClutchCandidate(
          buf,
          cs.teamSide,
          cs.playerId,
          cs.playerHandle,
          p.agentId,
          cs.enemyCount,
        );
      }
    }
  }

  private recordClutchCandidate(
    buf: ActiveRoundBuffer,
    side: TeamSide,
    playerId: string,
    handle: string,
    agentId: string,
    enemyCount: number,
  ): void {
    const clampedEnemy = Math.max(2, Math.min(5, enemyCount));
    const existing = buf.clutchBySide[side];
    if (!existing) {
      buf.clutchBySide[side] = {
        playerId,
        handle,
        agentId,
        teamSide: side,
        maxEnemyCount: clampedEnemy,
      };
      return;
    }
    if (existing.playerId === playerId) {
      existing.maxEnemyCount = Math.max(existing.maxEnemyCount, clampedEnemy);
    }
  }

  private finalizeBuffer(
    buf: ActiveRoundBuffer,
    snapshot: ReplayObservation,
    historyEntry: RoundHistoryEntry | null,
  ): HighlightClip[] {
    const roundKey = `${buf.mapIndex}:${buf.roundNumber}`;
    if (buf.finalized || this.finalizedRoundKeys.has(roundKey)) {
      return [];
    }
    buf.finalized = true;
    this.finalizedRoundKeys.add(roundKey);

    // Discard rounds without enough trajectory frames (e.g. instant fast-forward)
    if (buf.frames.length < MIN_REPLAYABLE_FRAMES) {
      buf.frames = [];
      return [];
    }

    const banner =
      snapshot.lastRoundBanner?.roundNumber === buf.roundNumber
        ? snapshot.lastRoundBanner
        : null;

    const winnerSide: TeamSide | null =
      historyEntry?.winnerSide ?? banner?.winnerSide ?? null;
    if (!winnerSide) {
      buf.frames = [];
      return [];
    }

    const reason: RoundHistoryEntry['reason'] =
      historyEntry?.reason ?? banner?.reason ?? 'ELIMINATION';
    const winnerShortName =
      banner?.winnerShortName ??
      (winnerSide === 'A' ? buf.teamA.shortName : buf.teamB.shortName);

    const allKills = Array.from(buf.killsById.values()).sort(
      (a, b) =>
        a.replayTimeSec - b.replayTimeSec ||
        a.event.timestampSec - b.event.timestampSec,
    );

    // Count kills per killer (excluding self-kills)
    const killsByPlayer = new Map<string, HighlightKillMoment[]>();
    for (const km of allKills) {
      if (km.event.killerId === km.event.victimId) continue;
      const list = killsByPlayer.get(km.event.killerId) ?? [];
      list.push(km);
      killsByPlayer.set(km.event.killerId, list);
    }

    // Collect qualifying heroes (supports multiple players in the same round).
    // 同一英雄同一回合只保留一份 feat 记录（去重），多项荣誉合并为单个 clip + tags。
    interface HeroFeat {
      playerId: string;
      handle: string;
      agentId: string;
      teamSide: TeamSide;
      kills: HighlightKillMoment[];
      isAce: boolean;
      isFourKill: boolean;
      fastTriple: boolean;
      fastSpanSec: number | null;
      operatorKills: number;
      firstBloodDouble: boolean;
      sniperQuality: boolean;
      heroWonRound: boolean;
      clutchVsCount?: number;
    }
    const heroFeats = new Map<string, HeroFeat>();
    const roundFirstKillId = allKills.find(
      (k) => k.event.killerId !== k.event.victimId,
    )?.event.id;

    for (const [playerId, playerKills] of killsByPlayer.entries()) {
      const firstKill = playerKills[0]!;
      const pState = snapshot.players.find(p => p.playerId === playerId);
      const teamSide = pState?.teamSide ?? firstKill.event.killerSide;
      const heroWonRound = winnerSide === teamSide;
      // 5 秒极速三杀：任意连续三杀时间跨度 <= 5s（按击杀事件时间戳）
      let fastSpanSec: number | null = null;
      for (let i = 0; i + 2 < playerKills.length; i++) {
        const span =
          playerKills[i + 2]!.event.timestampSec - playerKills[i]!.event.timestampSec;
        if (fastSpanSec === null || span < fastSpanSec) fastSpanSec = span;
      }
      const fastTriple = fastSpanSec !== null && fastSpanSec <= 5.0;
      const operatorKills = playerKills.filter(
        (k) => k.event.weaponId === 'operator',
      ).length;
      const firstBloodDouble =
        playerKills.length >= 2 && firstKill.event.id === roundFirstKillId;
      // 冥驹/大狙关键多杀：大狙多杀且回合关键（本队获胜或 3+ 大狙），或大狙破点首杀双杀
      const sniperQuality =
        (operatorKills >= 2 && (heroWonRound || operatorKills >= 3)) ||
        (firstBloodDouble && operatorKills >= 1 && heroWonRound);

      const qualifiesByKills =
        playerKills.length >= 5 ||
        playerKills.length === 4 ||
        fastTriple ||
        sniperQuality ||
        firstBloodDouble;
      if (!qualifiesByKills) continue;
      heroFeats.set(playerId, {
        playerId,
        handle: pState?.handle ?? firstKill.event.killerHandle,
        agentId: pState?.agentId ?? firstKill.event.killerAgentId ?? '',
        teamSide,
        kills: playerKills,
        isAce: playerKills.length >= 5,
        isFourKill: playerKills.length === 4,
        fastTriple,
        fastSpanSec,
        operatorKills,
        firstBloodDouble,
        sniperQuality,
        heroWonRound,
      });
    }

    // 1vX Clutch (sole survivor facing >=2 enemies who wins the round)
    const winningClutch = buf.clutchBySide[winnerSide];
    if (winningClutch && winningClutch.maxEnemyCount >= 2) {
      const existing = heroFeats.get(winningClutch.playerId);
      if (existing) {
        existing.clutchVsCount = winningClutch.maxEnemyCount;
      } else {
        heroFeats.set(winningClutch.playerId, {
          playerId: winningClutch.playerId,
          handle: winningClutch.handle,
          agentId: winningClutch.agentId,
          teamSide: winningClutch.teamSide,
          kills: killsByPlayer.get(winningClutch.playerId) ?? [],
          isAce: false,
          isFourKill: false,
          fastTriple: false,
          fastSpanSec: null,
          operatorKills: 0,
          firstBloodDouble: false,
          sniperQuality: false,
          heroWonRound: true,
          clutchVsCount: winningClutch.maxEnemyCount,
        });
      }
    }

    for (const [playerId, labels] of buf.abilityTags) {
      if (heroFeats.has(playerId) || labels.length === 0) continue;
      const p = snapshot.players.find(p => p.playerId === playerId);
      if (!p) continue;
      heroFeats.set(playerId, {
        playerId, handle: p.handle, agentId: p.agentId, teamSide: p.teamSide,
        kills: killsByPlayer.get(playerId) ?? [], isAce: false, isFourKill: false,
        fastTriple: false, fastSpanSec: null, operatorKills: 0, firstBloodDouble: false,
        sniperQuality: false, heroWonRound: p.teamSide === winnerSide,
      });
    }

    const lastFrame = buf.frames[buf.frames.length - 1]!;
    const durationSec = Math.max(0.5, lastFrame.roundElapsedSec);
    const sharedFrames = buf.frames;

    const result: HighlightRoundResult = {
      winnerSide,
      winnerShortName,
      reason,
      teamARoundsAfter: snapshot.teamARounds,
      teamBRoundsAfter: snapshot.teamBRounds,
    };

    const roundClip = {
      matchId: buf.matchId, mapIndex: buf.mapIndex, mapId: buf.mapId, map: buf.map,
      roundNumber: buf.roundNumber, half: buf.half, attackingSide: buf.attackingSide,
      teamA: buf.teamA, teamB: buf.teamB, allKills, result, durationSec,
      frames: sharedFrames, effects: buf.effects,
    };
    // 续档、接管快进时不能把未录制的前半段当成完整回合。
    if (sharedFrames[0]!.roundElapsedSec <= 0.1) {
      this.latestRound = {
        ...roundClip, id: `round-${buf.matchId}-m${buf.mapIndex}-r${buf.roundNumber}`,
        type: 'FULL_ROUND', heroPlayerId: '', heroAgentId: '', heroHandle: '', heroSide: winnerSide,
        heroKills: allKills, tags: [], excitementScore: 0,
      };
    }

    const created: HighlightClip[] = [];
    for (const hero of heroFeats.values()) {
      const type: HighlightType =
        hero.isAce && hero.clutchVsCount
          ? 'ACE_CLUTCH'
          : hero.isAce
            ? 'ACE'
            : hero.clutchVsCount
              ? 'CLUTCH'
              : hero.isFourKill
                ? 'FOUR_KILL'
                : hero.fastTriple
                  ? 'FAST_TRIPLE'
                  : hero.sniperQuality
                    ? 'SNIPER_MULTI'
                    : hero.firstBloodDouble ? 'ENTRY_DOUBLE' : 'ABILITY_PLAY';

      const tags: string[] = [];
      if (hero.isAce) tags.push('五杀');
      if (hero.clutchVsCount) tags.push(`1v${hero.clutchVsCount}残局`);
      if (hero.isFourKill) tags.push('四杀');
      if (hero.fastTriple) tags.push('5秒极速三杀');
      if (hero.sniperQuality) {
        tags.push(hero.operatorKills >= 2 ? '关键多杀' : '大狙破点首杀双杀');
      } else if (hero.firstBloodDouble) {
        tags.push('破点首杀双杀');
      }
      const skillTags = buf.abilityTags.get(hero.playerId) ?? [];
      tags.push(...skillTags);
      const excitementScore =
        12 * skillTags.length +
        hero.kills.length * 20 +
        (hero.clutchVsCount ? (hero.clutchVsCount - 1) * 30 : 0) +
        (hero.fastTriple
          ? 25 + Math.max(0, 5 - (hero.fastSpanSec ?? 5)) * 4
          : 0) +
        hero.operatorKills * 12 +
        (hero.firstBloodDouble ? 15 : 0) +
        (hero.heroWonRound ? 10 : 0);

      const clip: HighlightClip = {
        id: `hl-${buf.matchId}-m${buf.mapIndex}-r${buf.roundNumber}-${hero.playerId}`,
        ...roundClip,
        heroPlayerId: hero.playerId,
        heroHandle: hero.handle,
        heroAgentId: hero.agentId,
        heroSide: hero.teamSide,
        type,
        clutchVsCount: hero.clutchVsCount,
        excitementScore,
        tags,
        heroKills: hero.kills,
      };
      if (this.clips.some((c) => c.id === clip.id)) continue;
      this.clips.push(clip);
      created.push(clip);
    }

    return created;
  }
}
