import { AGENTS_BY_ID } from '../data';
import { EXTENDED_PLANS } from '../data/extendedAgents';
import { attackSmokeSpots } from '../data/maps/smokes';
import type {
  ActiveUtilityInstance,
  LivePlayerState,
  Point2D,
  SiteId,
  SmokeSpot,
  TacticalMapData,
  TeamSide,
} from '../types';
import {
  checkLineOfSight,
  distance,
  isPointWalkable,
  pointToSegmentDistance,
} from './Navigation';

export interface PendingUtilityCast {
  id: string;
  ownerPlayerId: string;
  ownerSide: TeamSide;
  agentId: string;
  abilityId: string;
  abilitySlot: 'C' | 'Q' | 'E' | 'X';
  utilityType: string;
  origin: Point2D;
  targetPos: Point2D;
  endPos?: Point2D;
  angleRad?: number;
  radius: number;
  durationSec: number;
  remainingDelaySec: number;
  isUltimate: boolean;
  label: string;
}

export interface UtilityEventNotification {
  kind:
    | 'SMOKE_DEPLOYED'
    | 'FLASH_POPPED'
    | 'RECON_SCAN'
    | 'SUPPRESS_HIT'
    | 'LOCKDOWN_CANCELLED'
    | 'LOCKDOWN_DETONATED'
    | 'ULT_CAST';
  ownerPlayerId: string;
  ownerSide: TeamSide;
  agentId: string;
  label: string;
  affectedCount: number;
  position: Point2D;
}

function normalizeAngle(rad: number): number {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function toMapRadius(radiusMeters: number, utilityType: string): number {
  if (utilityType === 'lockdown') {
    return Math.max(150, Math.min(200, radiusMeters * 5.8));
  }
  if (utilityType === 'recon') {
    return Math.max(125, Math.min(185, radiusMeters * 7.5));
  }
  if (utilityType === 'suppress') {
    return Math.max(145, Math.min(260, radiusMeters * 8.5));
  }
  if (utilityType === 'flash') {
    return Math.max(70, Math.min(165, radiusMeters * 14));
  }
  if (utilityType === 'molly') {
    return Math.max(36, Math.min(58, radiusMeters * 9.5));
  }
  return Math.max(40, Math.min(54, radiusMeters * 9.5));
}

export class UtilitySystem {
  constructor(private readonly onDamage?: (owner: LivePlayerState, victim: LivePlayerState, damage: number) => void) {}

  public activeUtilities: ActiveUtilityInstance[] = [];
  public pendingCasts: PendingUtilityCast[] = [];
  public lockdownOwners: Map<string, string> = new Map(); // utilityId -> ownerPlayerId
  public lastUtilityDamageByVictim: Map<
    string,
    {
      ownerPlayerId: string;
      ownerSide: TeamSide;
      agentId: string;
      utilityId: string;
      abilityId?: string;
      abilityNameZh?: string;
    }
  > = new Map();
  private uidCounter = 0;

  public resetRound(): void {
    this.activeUtilities = [];
    this.pendingCasts = [];
    this.lockdownOwners.clear();
    this.lastUtilityDamageByVictim.clear();
  }

  private nextId(prefix: string): string {
    this.uidCounter += 1;
    return `${prefix}-${this.uidCounter}`;
  }

  public canCastAbility(
    player: LivePlayerState,
    slot: 'C' | 'Q' | 'E' | 'X',
  ): boolean {
    if (!player.alive) return false;
    if ((player.silencedTimer ?? 0) > 0) return false;

    if (slot === 'X') {
      return player.ultPoints >= player.maxUltPoints;
    }
    const charges = player.utilityCharges?.[slot] ?? 0;
    return charges > 0;
  }

  /** 不跨阵营或用途兜底；没有对应通道时留烟。 */
  public selectSmokePositions(
    map: TacticalMapData,
    side: 'Attack' | 'Defense',
    targetSite: SiteId | 'Mid',
    maxCount = 2,
    mode: 'standard' | 'split' | 'retake' = 'standard',
  ): SmokeSpot[] {
    const spots = side === 'Attack'
      ? attackSmokeSpots(map, targetSite, mode === 'split')
      : map.smokeSpots.filter(s => s.side === side && s.targetSite === targetSite &&
          s.purpose === (mode === 'retake' ? 'retake' : 'delay'))
        .sort((a, b) => a.priority - b.priority);
    return spots.slice(0, maxCount);
  }

  public queueControllerSmoke(params: {
    map: TacticalMapData;
    spot: SmokeSpot;
    allies: LivePlayerState[];
    casters: LivePlayerState[];
    objective: Point2D;
    label?: string;
  }): LivePlayerState | undefined {
    const { map, spot, allies, casters, objective } = params;
    const { position, radius } = spot;
    if (!isPointWalkable(map, position, 4) || distance(position, objective) <= radius) return;
    // 既不盖在队友脚下，也不切断队友已经建立的包点视线。
    if (allies.some(p => p.alive && (distance(position, p.position) <= radius ||
      (pointToSegmentDistance(position, p.position, objective) <= radius &&
        checkLineOfSight(map, p.position, objective) === 'clear')))) return;
    const overlaps = (center: Point2D, r: number) => distance(position, center) < Math.max(radius, r);
    if (this.pendingCasts.some(c => c.utilityType === 'smoke' && overlaps(c.targetPos, c.radius)) ||
        this.activeUtilities.some(u => u.utilityType === 'smoke' && u.remainingSec > 0 &&
          overlaps(u.position, u.radius))) return;

    for (const caster of casters) {
      const agent = AGENTS_BY_ID[caster.agentId];
      if (agent?.role !== 'Controller') continue;
      // 蝰蛇是 Q 瘴云而非 E 毒幕，不能按角色硬编码技能槽。
      const smoke = agent.abilities.find(a => a.utilityType === 'smoke' && a.slot !== 'X');
      if (smoke && this.queueAbilityCast({
        caster, slot: smoke.slot, targetPos: position, overrideRadius: radius,
        delaySec: spot.purpose === 'delay' ? 0.2 : 0.25, label: params.label ?? spot.nameZh,
      })) return caster;
    }
  }

  public queueAbilityCast(params: {
    caster: LivePlayerState;
    slot: 'C' | 'Q' | 'E' | 'X';
    targetPos: Point2D;
    endPos?: Point2D;
    delaySec?: number;
    overrideUtilityType?: string;
    overrideRadius?: number;
    overrideDurationSec?: number;
    label?: string;
  }): boolean {
    const { caster, slot, targetPos, endPos } = params;
    if (!this.canCastAbility(caster, slot)) return false;

    const agent = AGENTS_BY_ID[caster.agentId];
    const ability = agent?.abilities.find((a) => a.slot === slot);
    if (!ability) return false;

    if (slot === 'X') {
      caster.ultPoints = 0;
    } else {
      const charges = caster.utilityCharges ?? {};
      charges[slot] = Math.max(0, (charges[slot] ?? 0) - 1);
      caster.utilityCharges = charges;
    }

    const utilType =
      params.overrideUtilityType ??
      (ability.id === 'sova-huntersfury' ? 'hunters_fury' : ability.utilityType);

    const radius =
      params.overrideRadius ?? toMapRadius(ability.radiusMeters, utilType);
    const durationSec = params.overrideDurationSec ?? ability.durationSec;
    const angleRad = Math.atan2(
      targetPos.y - caster.position.y,
      targetPos.x - caster.position.x,
    );

    const castDelay =
      params.delaySec ??
      (utilType === 'flash'
        ? 0.45
        : utilType === 'smoke'
          ? 0.25
          : utilType === 'suppress'
            ? 0.35
            : utilType === 'recon'
              ? 0.35
              : 0.2);

    this.pendingCasts.push({
      id: this.nextId(utilType),
      ownerPlayerId: caster.playerId,
      ownerSide: caster.teamSide,
      agentId: caster.agentId,
      abilityId: ability.id,
      abilitySlot: slot,
      utilityType: utilType,
      origin: { ...caster.position },
      targetPos: { ...targetPos },
      endPos: endPos ? { ...endPos } : undefined,
      angleRad,
      radius,
      durationSec,
      remainingDelaySec: castDelay,
      isUltimate: slot === 'X',
      label: params.label ?? ability.nameZh,
    });

    return true;
  }

  /**
   * Immediately suppresses targets in radius, cancelling enemy Lockdown / traps / pending casts.
   */
  public applySuppressionPulse(params: {
    origin: Point2D;
    radius: number;
    ownerSide: TeamSide;
    ownerPlayerId: string;
    agentId: string;
    silenceDurationSec: number;
    players: LivePlayerState[];
  }): { silencedCount: number; cancelledLockdowns: number } {
    const {
      origin,
      radius,
      ownerSide,
      ownerPlayerId,
      agentId,
      silenceDurationSec,
      players,
    } = params;

    let silencedCount = 0;
    const silencedPlayerIds = new Set<string>();

    for (const p of players) {
      if (!p.alive || p.teamSide === ownerSide) continue;
      if (distance(origin, p.position) <= radius) {
        p.silencedTimer = Math.max(p.silencedTimer ?? 0, silenceDurationSec);
        silencedPlayerIds.add(p.playerId);
        silencedCount += 1;
      }
    }

    // Cancel pending casts from silenced players
    this.pendingCasts = this.pendingCasts.filter(
      (cast) => !silencedPlayerIds.has(cast.ownerPlayerId),
    );

    // Cancel active lockdown or traps owned by silenced enemies (or within suppression knife radius)
    let cancelledLockdowns = 0;
    this.activeUtilities = this.activeUtilities.filter((util) => {
      if (util.ownerSide === ownerSide) return true;
      const ownedBySilenced = silencedPlayerIds.has(util.ownerPlayerId);
      const inRadius = distance(origin, util.position) <= radius;

      if (
        (util.utilityType === 'lockdown' || util.utilityType === 'trap') &&
        (ownedBySilenced || inRadius)
      ) {
        if (util.utilityType === 'lockdown') {
          cancelledLockdowns += 1;
        }
        return false;
      }
      return true;
    });

    // Visual suppress pulse ring
    this.activeUtilities.push({
      id: this.nextId('suppress-fx'),
      ownerPlayerId,
      ownerSide,
      agentId,
      utilityType: 'suppress',
      position: { ...origin },
      radius,
      remainingSec: 1.4,
      totalSec: 1.4,
    });

    return { silencedCount, cancelledLockdowns };
  }

  public tick(
    dt: number,
    map: TacticalMapData,
    players: LivePlayerState[],
    onKnownEnemy?: (
      observingSide: TeamSide,
      enemyId: string,
      pos: Point2D,
    ) => void,
  ): UtilityEventNotification[] {
    const notifications: UtilityEventNotification[] = [];

    // 1. Decay player utility status timers
    for (const p of players) {
      if (!p.alive) {
        p.blindTimer = 0;
        p.revealedTimer = 0;
        p.silencedTimer = 0;
        continue;
      }
      if (p.utilitySlow) p.utilitySlow = Math.max(0, p.utilitySlow - dt);
      if (p.utilityHaste) p.utilityHaste = Math.max(0, p.utilityHaste - dt);
      if ((p.blindTimer ?? 0) > 0) {
        p.blindTimer = Math.max(0, (p.blindTimer ?? 0) - dt);
      }
      if ((p.revealedTimer ?? 0) > 0) {
        p.revealedTimer = Math.max(0, (p.revealedTimer ?? 0) - dt);
      }
      if ((p.silencedTimer ?? 0) > 0) {
        p.silencedTimer = Math.max(0, (p.silencedTimer ?? 0) - dt);
      }
    }

    // 2. Advance pending utility casts
    const readyToDetonate: PendingUtilityCast[] = [];
    const stillPending: PendingUtilityCast[] = [];
    for (const cast of this.pendingCasts) {
      const owner = players.find((p) => p.playerId === cast.ownerPlayerId);
      if (owner && (owner.silencedTimer ?? 0) > 0 && !cast.isUltimate) {
        // Silenced mid-cast aborts non-deployed utility
        continue;
      }
      cast.remainingDelaySec -= dt;
      if (cast.remainingDelaySec <= 0) {
        readyToDetonate.push(cast);
      } else {
        stillPending.push(cast);
      }
    }
    this.pendingCasts = stillPending;

    for (const cast of readyToDetonate) {
      const owner = players.find((p) => p.playerId === cast.ownerPlayerId);
      if (cast.utilityType === 'smoke') {
        this.activeUtilities.push({
          id: cast.id,
          ownerPlayerId: cast.ownerPlayerId,
          ownerSide: cast.ownerSide,
          agentId: cast.agentId,
          utilityType: 'smoke',
          position: { ...cast.targetPos },
          radius: cast.radius,
          remainingSec: cast.durationSec,
          totalSec: cast.durationSec,
          label: cast.label,
        });
        notifications.push({
          kind: 'SMOKE_DEPLOYED',
          ownerPlayerId: cast.ownerPlayerId,
          ownerSide: cast.ownerSide,
          agentId: cast.agentId,
          label: cast.label,
          affectedCount: 1,
          position: cast.targetPos,
        });
      } else if (cast.utilityType === 'flash') {
        let flashedEnemies = 0;
        const flashRange = Math.max(155, cast.radius * 1.45);
        for (const p of players) {
          if (!p.alive || p.teamSide === cast.ownerSide) continue;
          const dist = distance(cast.targetPos, p.position);
          if (dist > flashRange) continue;
          const los = checkLineOfSight(map, cast.targetPos, p.position, []);
          if (los === 'wall') continue;

          const angleToFlash = Math.atan2(
            cast.targetPos.y - p.position.y,
            cast.targetPos.x - p.position.x,
          );
          const diff = Math.abs(normalizeAngle(angleToFlash - p.facingRad));
          // Facing within ~105° gets full blind; looking away still gets tiny partial turn flash
          const blindSec =
            diff <= Math.PI * 0.58
              ? cast.durationSec
              : Math.min(0.5, cast.durationSec * 0.25);
          p.blindTimer = Math.max(p.blindTimer ?? 0, blindSec);
          flashedEnemies += 1;
        }
        this.activeUtilities.push({
          id: cast.id,
          ownerPlayerId: cast.ownerPlayerId,
          ownerSide: cast.ownerSide,
          agentId: cast.agentId,
          utilityType: 'flash',
          position: { ...cast.targetPos },
          radius: 68,
          remainingSec: 1.15,
          totalSec: 1.15,
        });
        notifications.push({
          kind: 'FLASH_POPPED',
          ownerPlayerId: cast.ownerPlayerId,
          ownerSide: cast.ownerSide,
          agentId: cast.agentId,
          label: cast.label,
          affectedCount: flashedEnemies,
          position: cast.targetPos,
        });
      } else if (cast.utilityType === 'recon') {
        let scannedCount = 0;
        for (const p of players) {
          if (!p.alive || p.teamSide === cast.ownerSide) continue;
          if (distance(cast.targetPos, p.position) > cast.radius) continue;
          if (checkLineOfSight(map, cast.targetPos, p.position, []) === 'wall') {
            continue;
          }
          p.revealedTimer = Math.max(p.revealedTimer ?? 0, 3.0);
          scannedCount += 1;
          onKnownEnemy?.(cast.ownerSide, p.playerId, p.position);
        }
        this.activeUtilities.push({
          id: cast.id,
          ownerPlayerId: cast.ownerPlayerId,
          ownerSide: cast.ownerSide,
          agentId: cast.agentId,
          utilityType: 'recon',
          position: { ...cast.targetPos },
          radius: cast.radius,
          remainingSec: Math.max(2.5, Math.min(4.5, cast.durationSec)),
          totalSec: Math.max(2.5, Math.min(4.5, cast.durationSec)),
        });
        notifications.push({
          kind: 'RECON_SCAN',
          ownerPlayerId: cast.ownerPlayerId,
          ownerSide: cast.ownerSide,
          agentId: cast.agentId,
          label: cast.label,
          affectedCount: scannedCount,
          position: cast.targetPos,
        });
      } else if (cast.utilityType === 'suppress') {
        const res = this.applySuppressionPulse({
          origin: cast.targetPos,
          radius: cast.radius,
          ownerSide: cast.ownerSide,
          ownerPlayerId: cast.ownerPlayerId,
          agentId: cast.agentId,
          silenceDurationSec: cast.durationSec,
          players,
        });
        // Also reveal enemies tagged by KAY/O ZERO/point knife
        if (cast.agentId === 'kayo' && cast.abilitySlot === 'E') {
          for (const p of players) {
            if (!p.alive || p.teamSide === cast.ownerSide) continue;
            if (distance(cast.targetPos, p.position) <= cast.radius) {
              p.revealedTimer = Math.max(p.revealedTimer ?? 0, 2.0);
              onKnownEnemy?.(cast.ownerSide, p.playerId, p.position);
            }
          }
        }
        notifications.push({
          kind: 'SUPPRESS_HIT',
          ownerPlayerId: cast.ownerPlayerId,
          ownerSide: cast.ownerSide,
          agentId: cast.agentId,
          label: cast.label,
          affectedCount: res.silencedCount,
          position: cast.targetPos,
        });
        if (res.cancelledLockdowns > 0) {
          notifications.push({
            kind: 'LOCKDOWN_CANCELLED',
            ownerPlayerId: cast.ownerPlayerId,
            ownerSide: cast.ownerSide,
            agentId: cast.agentId,
            label: '聚光陷阱被沉默打断',
            affectedCount: res.cancelledLockdowns,
            position: cast.targetPos,
          });
        }
      } else if (cast.utilityType === 'molly') {
        this.activeUtilities.push({
          id: cast.id,
          ownerPlayerId: cast.ownerPlayerId,
          ownerSide: cast.ownerSide,
          agentId: cast.agentId,
          utilityType: 'molly',
          position: { ...cast.targetPos },
          radius: cast.radius,
          remainingSec: Math.max(2.5, Math.min(6.5, cast.durationSec)),
          totalSec: Math.max(2.5, Math.min(6.5, cast.durationSec)),
          label: `${cast.abilityId}::${cast.label}`,
        });
      } else if (cast.utilityType === 'wall') {
        const ang = cast.angleRad ?? 0;
        const wallEnd = cast.endPos ?? {
          x: cast.targetPos.x + Math.cos(ang + Math.PI / 2) * 140,
          y: cast.targetPos.y + Math.sin(ang + Math.PI / 2) * 140,
        };
        this.activeUtilities.push({
          id: cast.id,
          ownerPlayerId: cast.ownerPlayerId,
          ownerSide: cast.ownerSide,
          agentId: cast.agentId,
          utilityType: 'wall',
          position: { ...cast.targetPos },
          endPosition: wallEnd,
          radius: Math.max(6, Math.min(14, cast.radius)),
          remainingSec: Math.max(4, cast.durationSec),
          totalSec: Math.max(4, cast.durationSec),
          label: cast.label,
        });
      } else if (cast.utilityType === 'lockdown') {
        const channelTime = cast.agentId === 'killjoy' ? 8.5 : cast.durationSec;
        this.activeUtilities.push({
          id: cast.id,
          ownerPlayerId: cast.ownerPlayerId,
          ownerSide: cast.ownerSide,
          agentId: cast.agentId,
          utilityType: 'lockdown',
          position: { ...cast.targetPos },
          radius: cast.radius,
          remainingSec: channelTime,
          totalSec: channelTime,
        });
        notifications.push({
          kind: 'ULT_CAST',
          ownerPlayerId: cast.ownerPlayerId,
          ownerSide: cast.ownerSide,
          agentId: cast.agentId,
          label: cast.label,
          affectedCount: 0,
          position: cast.targetPos,
        });
      } else if (
        cast.utilityType === 'hunters_fury' ||
        cast.utilityType === 'projectile'
      ) {
        const ang = cast.angleRad ?? 0;
        const beamEnd = cast.endPos ?? {
          x: cast.origin.x + Math.cos(ang) * 760,
          y: cast.origin.y + Math.sin(ang) * 760,
        };
        let hitCount = 0;
        for (const p of players) {
          if (!p.alive || p.teamSide === cast.ownerSide) continue;
          const distToBeam = pointToSegmentDistance(
            p.position,
            cast.origin,
            beamEnd,
          );
          if (distToBeam <= 28) {
            const dmg = 80;
            const absorbed = Math.min(p.armor, Math.round(dmg * 0.66));
            const effective = p.hp > 0 ? Math.min(p.hp, dmg - absorbed) + absorbed : 0;
            p.armor = Math.max(0, p.armor - absorbed);
            p.hp = Math.max(0, p.hp - (dmg - absorbed));
            p.damageDealt = (p.damageDealt ?? 0);
            if (owner) {
              owner.damageDealt = (owner.damageDealt ?? 0) + dmg;
              if (effective > 0) this.onDamage?.(owner, p, effective);
            }
            if (effective > 0) this.lastUtilityDamageByVictim.set(p.playerId, {
              ownerPlayerId: cast.ownerPlayerId,
              ownerSide: cast.ownerSide,
              agentId: cast.agentId,
              utilityId: cast.utilityType,
              abilityId: cast.abilityId,
              abilityNameZh: AGENTS_BY_ID[cast.agentId]?.abilities.find((a) => a.id === cast.abilityId)?.nameZh ?? cast.label,
            });
            p.revealedTimer = Math.max(p.revealedTimer ?? 0, 2.0);
            onKnownEnemy?.(cast.ownerSide, p.playerId, p.position);
            hitCount += 1;
          }
        }
        // Hunter's Fury also destroys enemy Killjoy Lockdown along beam
        this.activeUtilities = this.activeUtilities.filter((util) => {
          if (util.utilityType !== 'lockdown' || util.ownerSide === cast.ownerSide) {
            return true;
          }
          const hitDevice =
            pointToSegmentDistance(util.position, cast.origin, beamEnd) <= 32;
          if (hitDevice) {
            notifications.push({
              kind: 'LOCKDOWN_CANCELLED',
              ownerPlayerId: cast.ownerPlayerId,
              ownerSide: cast.ownerSide,
              agentId: cast.agentId,
              label: '狂猎之怒摧毁聚光陷阱',
              affectedCount: 1,
              position: util.position,
            });
          }
          return !hitDevice;
        });

        this.activeUtilities.push({
          id: cast.id,
          ownerPlayerId: cast.ownerPlayerId,
          ownerSide: cast.ownerSide,
          agentId: cast.agentId,
          utilityType: 'hunters_fury',
          position: { ...cast.origin },
          endPosition: beamEnd,
          angleRad: ang,
          radius: 26,
          remainingSec: 1.4,
          totalSec: 1.4,
        });
        notifications.push({
          kind: 'ULT_CAST',
          ownerPlayerId: cast.ownerPlayerId,
          ownerSide: cast.ownerSide,
          agentId: cast.agentId,
          label: cast.label,
          affectedCount: hitCount,
          position: cast.origin,
        });
      } else if (Object.hasOwn(EXTENDED_PLANS, cast.agentId) &&
           (cast.utilityType === 'heal' || cast.utilityType === 'mobility' || cast.utilityType === 'shield')) {
        if (!owner?.alive) continue;
        const target = cast.utilityType !== 'heal' || cast.agentId === 'reyna' ? owner :
          players.filter(p => p.alive && p.teamSide === cast.ownerSide && distance(p.position, cast.targetPos) < cast.radius &&
            checkLineOfSight(map, owner.position, p.position, this.activeUtilities) !== 'wall')
            .sort((a, b) => a.hp - b.hp)[0];
        if (!target || target.hp <= 0) continue;
        if (cast.utilityType === 'heal') {
          target.hp = Math.min(100, target.hp + (cast.isUltimate ? 45 : 25));
        } else if (cast.utilityType === 'mobility') {
          target.utilityHaste = Math.max(target.utilityHaste ?? 0, cast.durationSec);
        } else {
          target.armor = Math.min(50, target.armor + 15);
          target.maxArmor = Math.max(target.maxArmor ?? 0, target.armor);
        }
        this.activeUtilities.push({
          id: cast.id, ownerPlayerId: cast.ownerPlayerId, ownerSide: cast.ownerSide, agentId: cast.agentId,
          utilityType: cast.utilityType, position: { ...target.position }, radius: 23,
          remainingSec: 0.75, totalSec: 0.75, label: cast.label,
        });
      } else if (cast.utilityType === 'trap' && Object.hasOwn(EXTENDED_PLANS, cast.agentId) && cast.durationSec < 30) {
        this.activeUtilities.push({
          id: cast.id, ownerPlayerId: cast.ownerPlayerId, ownerSide: cast.ownerSide, agentId: cast.agentId,
          utilityType: 'slow', position: { ...cast.targetPos }, radius: cast.radius,
          remainingSec: cast.durationSec, totalSec: cast.durationSec, label: cast.label,
        });
      } else if (cast.utilityType === 'trap') {
        this.activeUtilities.push({
          id: cast.id,
          ownerPlayerId: cast.ownerPlayerId,
          ownerSide: cast.ownerSide,
          agentId: cast.agentId,
          utilityType: 'trap',
          position: { ...cast.targetPos },
          radius: 34,
          remainingSec: 90,
          totalSec: 90,
        });
      }
    }

    // 3. Tick active utilities (molly DOT, trap triggers, lockdown detonation)
    const remainingActive: ActiveUtilityInstance[] = [];
    for (const util of this.activeUtilities) {
      const nextRemaining = util.remainingSec - dt;

      if (util.utilityType === 'molly') {
        const owner = players.find((p) => p.playerId === util.ownerPlayerId);
        for (const p of players) {
          if (!p.alive || p.teamSide === util.ownerSide) continue;
          if (distance(util.position, p.position) <= util.radius) {
            const dps = 38;
            const dmg = dps * dt;
            const absorbed = Math.min(p.armor, dmg * 0.4);
            const effective = p.hp > 0 ? Math.min(p.hp, dmg - absorbed) + absorbed : 0;
            p.armor = Math.max(0, p.armor - absorbed);
            p.hp = Math.max(0, p.hp - (dmg - absorbed));
            // 面板仍累计原有名义值；仅实际扣血/扣甲能参与助攻及击杀归属。
            if (owner) owner.damageDealt = (owner.damageDealt ?? 0) + dmg;
            if (effective <= 0) continue;
            if (owner) this.onDamage?.(owner, p, effective);
            const [rawAbId, rawAbLabel] = (util.label ?? '').split('::');
            const agentAb = AGENTS_BY_ID[util.agentId]?.abilities.find((a) => a.id === rawAbId);
            this.lastUtilityDamageByVictim.set(p.playerId, {
              ownerPlayerId: util.ownerPlayerId,
              ownerSide: util.ownerSide ?? 'A',
              agentId: util.agentId,
              utilityId: util.utilityType,
              abilityId: agentAb?.id ?? (rawAbId || undefined),
              abilityNameZh: agentAb?.nameZh ?? (rawAbLabel || undefined),
            });
          }
        }
      }

      if (util.utilityType === 'slow') {
        for (const p of players) {
          if (p.alive && p.teamSide !== util.ownerSide && distance(util.position, p.position) <= util.radius) {
            p.utilitySlow = Math.max(p.utilitySlow ?? 0, 0.35);
          }
        }
      }

      if (util.utilityType === 'trap') {
        let triggered = false;
        for (const p of players) {
          if (!p.alive || p.teamSide === util.ownerSide) continue;
          if (distance(util.position, p.position) <= util.radius) {
            if (util.agentId === 'deadlock' || util.agentId === 'veto') {
              p.utilitySlow = Math.max(p.utilitySlow ?? 0, 1.4);
            }
            p.revealedTimer = Math.max(p.revealedTimer ?? 0, 2.5);
            onKnownEnemy?.(
              util.ownerSide ?? 'B',
              p.playerId,
              p.position,
            );
            triggered = true;
            break;
          }
        }
        if (triggered) {
          continue;
        }
      }

      if (nextRemaining <= 0) {
        if (util.utilityType === 'lockdown' && util.agentId === 'killjoy') {
          let detained = 0;
          for (const p of players) {
            if (!p.alive || p.teamSide === util.ownerSide) continue;
            if (distance(util.position, p.position) <= util.radius) {
              p.silencedTimer = Math.max(p.silencedTimer ?? 0, 6.0);
              p.blindTimer = Math.max(p.blindTimer ?? 0, 2.5);
              detained += 1;
            }
          }
          notifications.push({
            kind: 'LOCKDOWN_DETONATED',
            ownerPlayerId: util.ownerPlayerId,
            ownerSide: util.ownerSide ?? 'A',
            agentId: util.agentId,
            label: '聚光陷阱完成蓄力禁锢',
            affectedCount: detained,
            position: util.position,
          });
        }
        continue;
      }

      util.remainingSec = nextRemaining;
      remainingActive.push(util);
    }

    this.activeUtilities = remainingActive;
    return notifications;
  }
}
