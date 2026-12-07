import type {
  DamagePopupEvent,
  WeaponTracerEvent,
} from '../components/canvas/TacticalMap';
import type {
  ActiveUtilityInstance,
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
import type { SimulationSnapshot } from './SimulationLoop';

export type HighlightType = 'ACE' | 'CLUTCH' | 'ACE_CLUTCH';

export interface ReplayFrame {
  roundElapsedSec: number;
  phase: MatchPhase;
  phaseTimeRemainingSec: number;
  spikePlanted: boolean;
  spikePosition: Point2D | null;
  spikeTimerSec: number;
  defuseProgress: number;
  isFakeDefuse: boolean;
  players: LivePlayerState[];
  activeUtilities: ActiveUtilityInstance[];
  droppedWeapons: DroppedWeapon[];
  tracers: WeaponTracerEvent[];
  damagePopups: DamagePopupEvent[];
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
  heroKills: HighlightKillMoment[];
  allKills: HighlightKillMoment[];
  result: HighlightRoundResult;
  durationSec: number;
  frames: ReplayFrame[];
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
  clutchBySide: Partial<Record<TeamSide, TrackedClutchCandidate>>;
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
  snapshot: SimulationSnapshot,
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
    isFakeDefuse: snapshot.round.isFakeDefuse ?? false,
    players: snapshot.players.map(clonePlayer),
    activeUtilities: snapshot.activeUtilities.map(cloneUtility),
    droppedWeapons: snapshot.droppedWeapons.map(cloneDroppedWeapon),
    tracers: snapshot.tracers.map(cloneTracer),
    damagePopups: snapshot.damagePopups.map(cloneDamagePopup),
  };
}

function lerpAngleRad(from: number, to: number, t: number): number {
  let diff = to - from;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return from + diff * t;
}

export function formatHighlightBadgeLabel(
  type: HighlightType,
  clutchVsCount?: number,
): string {
  const vsText = `1v${Math.max(2, Math.min(5, clutchVsCount ?? 2))} 残局`;
  if (type === 'ACE_CLUTCH') {
    return `五杀 · ${vsText}`;
  }
  if (type === 'ACE') {
    return '五杀 ACE';
  }
  return vsText;
}

export function interpolateReplayFrame(
  frames: ReplayFrame[],
  timeSec: number,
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
    if (!np || !p.alive || !np.alive) {
      return p;
    }
    return {
      ...p,
      position: {
        x: p.position.x + (np.position.x - p.position.x) * alpha,
        y: p.position.y + (np.position.y - p.position.y) * alpha,
      },
      facingRad: lerpAngleRad(p.facingRad, np.facingRad, alpha),
    };
  });

  return {
    ...prev,
    roundElapsedSec: timeSec,
    defuseProgress:
      prev.defuseProgress + (next.defuseProgress - prev.defuseProgress) * alpha,
    players: interpolatedPlayers,
  };
}

/**
 * Pure read-only observer attached outside MatchSimulator.
 * Captures per-round replay frames in memory and retains only ACE / 1vX clutch rounds.
 */
export class HighlightRecorder {
  private clips: HighlightClip[] = [];
  private activeBuffer: ActiveRoundBuffer | null = null;
  private finalizedRoundKeys = new Set<string>();
  private currentMatchId: string | null = null;

  public reset(): void {
    this.clips = [];
    this.activeBuffer = null;
    this.finalizedRoundKeys.clear();
    this.currentMatchId = null;
  }

  public getHighlights(): HighlightClip[] {
    return [...this.clips];
  }

  public getHighlightsForRound(
    mapIndex: number,
    roundNumber: number,
  ): HighlightClip[] {
    return this.clips.filter(
      (c) => c.mapIndex === mapIndex && c.roundNumber === roundNumber,
    );
  }

  public observe(snapshot: SimulationSnapshot): HighlightClip[] {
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

    if (snapshot.phase === 'PRE_MATCH_BP' || snapshot.phase === 'BUY_PHASE') {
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
        clutchBySide: {},
        finalized: false,
      };
    }

    const buf = this.activeBuffer;
    const rawElapsed = snapshot.round.roundElapsedSec ?? 0;
    const elapsedSec =
      buf.frames.length > 0
        ? Math.max(
            rawElapsed,
            buf.frames[buf.frames.length - 1]!.roundElapsedSec,
          )
        : Math.max(0, rawElapsed);

    // 1. Capture new kills belonging to this round
    let newKillDetected = false;
    const roundKills = snapshot.killFeed
      .filter((k) => k.roundNumber === buf.roundNumber)
      .sort((a, b) => a.timestampSec - b.timestampSec);

    for (const k of roundKills) {
      if (!buf.killsById.has(k.id)) {
        const killerState = snapshot.playersById[k.killerId];
        const victimState = snapshot.playersById[k.victimId];
        buf.killsById.set(k.id, {
          event: { ...k },
          replayTimeSec: elapsedSec,
          killerPosition: clonePoint(k.killPosition ?? killerState?.position),
          victimPosition: clonePoint(k.victimPosition ?? victimState?.position),
        });
        newKillDetected = true;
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

      if (newKillDetected || phaseChanged || spikeChanged || cadenceDue) {
        buf.frames.push(buildReplayFrame(snapshot, elapsedSec));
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
    snapshot: SimulationSnapshot,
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
      const p = snapshot.playersById[cs.playerId];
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
    snapshot: SimulationSnapshot,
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

    // Collect qualifying heroes (supports multiple players in the same round)
    const heroQualifiers = new Map<
      string,
      {
        playerId: string;
        handle: string;
        agentId: string;
        teamSide: TeamSide;
        isAce: boolean;
        clutchVsCount?: number;
      }
    >();

    // Condition 1: ACE (5+ kills by the same player in one round)
    for (const [playerId, playerKills] of killsByPlayer.entries()) {
      if (playerKills.length >= 5) {
        const firstKill = playerKills[0]!;
        const pState = snapshot.playersById[playerId];
        heroQualifiers.set(playerId, {
          playerId,
          handle: pState?.handle ?? firstKill.event.killerHandle,
          agentId: pState?.agentId ?? firstKill.event.killerAgentId ?? '',
          teamSide: pState?.teamSide ?? firstKill.event.killerSide,
          isAce: true,
        });
      }
    }

    // Condition 2: 1vX Clutch (sole survivor facing >=2 enemies who wins the round)
    const winningClutch = buf.clutchBySide[winnerSide];
    if (winningClutch && winningClutch.maxEnemyCount >= 2) {
      const existing = heroQualifiers.get(winningClutch.playerId);
      if (existing) {
        existing.clutchVsCount = winningClutch.maxEnemyCount;
      } else {
        heroQualifiers.set(winningClutch.playerId, {
          playerId: winningClutch.playerId,
          handle: winningClutch.handle,
          agentId: winningClutch.agentId,
          teamSide: winningClutch.teamSide,
          isAce: false,
          clutchVsCount: winningClutch.maxEnemyCount,
        });
      }
    }

    if (heroQualifiers.size === 0) {
      buf.frames = [];
      return [];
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

    const created: HighlightClip[] = [];
    for (const hero of heroQualifiers.values()) {
      const type: HighlightType =
        hero.isAce && hero.clutchVsCount
          ? 'ACE_CLUTCH'
          : hero.isAce
            ? 'ACE'
            : 'CLUTCH';
      const clip: HighlightClip = {
        id: `hl-${buf.matchId}-m${buf.mapIndex}-r${buf.roundNumber}-${hero.playerId}`,
        matchId: buf.matchId,
        mapIndex: buf.mapIndex,
        mapId: buf.mapId,
        map: buf.map,
        roundNumber: buf.roundNumber,
        half: buf.half,
        attackingSide: buf.attackingSide,
        teamA: buf.teamA,
        teamB: buf.teamB,
        heroPlayerId: hero.playerId,
        heroHandle: hero.handle,
        heroAgentId: hero.agentId,
        heroSide: hero.teamSide,
        type,
        clutchVsCount: hero.clutchVsCount,
        heroKills: killsByPlayer.get(hero.playerId) ?? [],
        allKills,
        result,
        durationSec,
        frames: sharedFrames,
      };
      this.clips.push(clip);
      created.push(clip);
    }

    return created;
  }
}