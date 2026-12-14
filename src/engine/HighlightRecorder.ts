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

export type HighlightType =
  | 'ACE'
  | 'CLUTCH'
  | 'ACE_CLUTCH'
  | 'FOUR_KILL'
  | 'FAST_TRIPLE'
  | 'SNIPER_MULTI'
  | 'ENTRY_DOUBLE'
  | 'ABILITY_PLAY';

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
  /** 精彩度分值（越高越靠前）：击杀数、残局人数、极速三杀速度、大狙与破点首杀加权 */
  excitementScore: number;
  /** 中文标签集合（如 四杀 / 5秒极速三杀 / 冥驹多杀），同一英雄同一回合同回合只生成一条clip */
  tags: string[];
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
        abilityTags: new Map(),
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

      if (newKillDetected || newAction || phaseChanged || spikeChanged || cadenceDue) {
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
      const pState = snapshot.playersById[playerId];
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
      const p = snapshot.playersById[playerId];
      if (!p) continue;
      heroFeats.set(playerId, {
        playerId, handle: p.handle, agentId: p.agentId, teamSide: p.teamSide,
        kills: killsByPlayer.get(playerId) ?? [], isAce: false, isFourKill: false,
        fastTriple: false, fastSpanSec: null, operatorKills: 0, firstBloodDouble: false,
        sniperQuality: false, heroWonRound: p.teamSide === winnerSide,
      });
    }

    if (heroFeats.size === 0) {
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
        excitementScore,
        tags,
        heroKills: hero.kills,
        allKills,
        result,
        durationSec,
        frames: sharedFrames,
      };
      if (this.clips.some((c) => c.id === clip.id)) continue;
      this.clips.push(clip);
      created.push(clip);
    }

    return created;
  }
}
