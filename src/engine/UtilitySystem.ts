import { MAP_UNITS_TO_METERS } from './SimulationCalibration';
import { AGENTS_BY_ID } from '../data';
import { areaDose, areaFalloff, areaImpact, areaWarningSec, triggeredPool } from './AreaEffects';
import { PRO_KITS } from './ProAbilities';
import { UtilityAssists } from './UtilityAssists';
import { attackSmokeSpots } from '../data/maps/smokes';
import type {
  ActiveUtilityInstance,
  LivePlayerState,
  Player,
  Point2D,
  SiteId,
  SmokeSpot,
  TacticalMapData,
  TeamSide,
  WhiteboardSlot,
} from '../types';
import {
  checkLineOfSight,
  distance,
  findNearestWalkablePoint,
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
  targetPlayerId?: string;
  angleRad?: number;
  radius: number;
  durationSec: number;
  remainingDelaySec: number;
  totalDelaySec: number;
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
    | 'REVIVED'
    | 'HEALED'
    | 'RELOCATED'
    | 'ULT_CAST';
  ownerPlayerId: string;
  ownerSide: TeamSide;
  agentId: string;
  label: string;
  affectedCount: number;
  turnedCount?: number;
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
    return Math.max(1, radiusMeters / MAP_UNITS_TO_METERS);
  }
  return Math.max(40, Math.min(54, radiusMeters * 9.5));
}

// A short warning is easier to read obliquely than face-on. The roll belongs to the match RNG.
export function turnFlashChance(player: Pick<Player, 'gameSense' | 'composure'>, angle: number) {
  const awareness = 0.55 * player.gameSense + 0.45 * player.composure;
  return Math.min(0.72, Math.max(0.04, 0.24 + (awareness - 80) * 0.016 + angle * 0.09));
}

export class UtilitySystem {
  constructor(
    private readonly onDamage?: (owner: LivePlayerState, victim: LivePlayerState, damage: number) => void,
    private readonly matchEventId?: (prefix: string) => string,
    private readonly onUltimate?: (player:LivePlayerState, name:string) => void,
  ) {}

  public activeUtilities: ActiveUtilityInstance[] = [];
  public readonly utilityAssists = new UtilityAssists();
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
  private readonly returns = new Map<string, Point2D>();
  private readonly whiteboardReserve = new Map<string, Partial<Record<WhiteboardSlot, number>>>();

  public resetRound(): void {
    this.activeUtilities = [];
    this.pendingCasts = [];
    this.lockdownOwners.clear();
    this.lastUtilityDamageByVictim.clear();
    this.returns.clear();
    this.whiteboardReserve.clear();
    this.utilityAssists.clear();
  }

  public flashSlot(p: LivePlayerState) {
    return AGENTS_BY_ID[p.agentId]?.abilities.find(a =>
      a.slot !== 'X' && a.utilityType === 'flash' && this.canCastAbility(p, a.slot))?.slot;
  }

  public reserveWhiteboardSlots(playerId: string, slots: readonly WhiteboardSlot[]): void {
    if (!slots.length) {
      this.whiteboardReserve.delete(playerId);
      return;
    }
    const reserve: Partial<Record<WhiteboardSlot, number>> = {};
    for (const slot of slots) reserve[slot] = (reserve[slot] ?? 0) + 1;
    this.whiteboardReserve.set(playerId, reserve);
  }

  private nextId(prefix: string): string {
    if (this.matchEventId) return this.matchEventId(prefix);
    this.uidCounter += 1;
    return `${prefix}-${this.uidCounter}`;
  }

  public returnToMark(player: LivePlayerState): boolean {
    const mark = this.returns.get(player.playerId);
    if (!mark) return false;
    this.returns.delete(player.playerId);
    player.position = mark;
    player.hp = 100;
    player.ultimateSec = 0;
    this.lastUtilityDamageByVictim.delete(player.playerId);
    return true;
  }

  public canCastAbility(
    player: LivePlayerState,
    slot: 'C' | 'Q' | 'E' | 'X',
    fromWhiteboard = false,
  ): boolean {
    const selfRevive = slot === 'X' && PRO_KITS[player.agentId]?.trigger === 'ownDeath';
    if (selfRevive ? player.alive : !player.alive) return false;
    if ((player.silencedTimer ?? 0) > 0) return false;

    if (slot === 'X') {
      return player.maxUltPoints > 0 && player.ultPoints >= player.maxUltPoints && !player.ultimateSec;
    }
    const charges = player.utilityCharges?.[slot] ?? 0;
    if (!(charges > 0)) return false;
    return fromWhiteboard || !this.whiteboardReserve.size ||
      charges > (this.whiteboardReserve.get(player.playerId)?.[slot] ?? 0);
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
    targetPlayerId?: string;
    delaySec?: number;
    overrideUtilityType?: string;
    overrideRadius?: number;
    overrideDurationSec?: number;
    label?: string;
    fromWhiteboard?: boolean;
  }): boolean {
    const { caster, slot, targetPos, endPos } = params;
    if (!this.canCastAbility(caster, slot, params.fromWhiteboard)) return false;

    const agent = AGENTS_BY_ID[caster.agentId];
    const ability = agent?.abilities.find((a) => a.slot === slot);
    if (!ability) return false;

    // 捷风自施装备可续刀的临时攻击模式；保留既有指定落点的一次性齐射接口，不能同时装备。
    const aimedVolley = ability.id === 'jett-bladestorm' && distance(caster.position, targetPos) > 0;
    const effect = slot === 'X' && !aimedVolley ? PRO_KITS[caster.agentId]?.effect : undefined;
    if (slot === 'X') {
      caster.ultPoints = 0;
      if (effect === 'arm') {
        caster.ultimateSec = ability.durationSec;
        caster.ultimateAmmo = ability.charges;
        this.onUltimate?.(caster,ability.nameZh);
        return true;
      }
    } else {
      const charges = caster.utilityCharges ?? {};
      charges[slot] = Math.max(0, (charges[slot] ?? 0) - 1);
      caster.utilityCharges = charges;
    }

    const utilType =
      params.overrideUtilityType ?? effect ??
      (ability.id === 'sova-huntersfury' ? 'hunters_fury' : ability.utilityType);

    const radius =
      params.overrideRadius ?? toMapRadius(ability.radiusMeters, utilType);
    const durationSec = params.overrideDurationSec ?? ability.durationSec;
    const angleRad = Math.atan2(
      targetPos.y - caster.position.y,
      targetPos.x - caster.position.x,
    );

    const activating = params.delaySec === 0 && triggeredPool(ability.id);
    const castDelay = utilType === 'molly' && !activating
      ? Math.max(params.delaySec ?? 0, areaWarningSec(ability.id))
      : params.delaySec ??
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
      targetPlayerId: params.targetPlayerId,
      angleRad,
      radius,
      durationSec,
      remainingDelaySec: castDelay,
      totalDelaySec: castDelay,
      isUltimate: slot === 'X',
      label: utilType === 'molly' ? ability.nameZh : params.label ?? ability.nameZh,
    });
    if(slot==='X') this.onUltimate?.(caster,ability.nameZh);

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
        this.utilityAssists.affected(p, ownerPlayerId, ownerSide, silenceDurationSec);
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

  private applyAreaDamage(zone: ActiveUtilityInstance, dose: number, map: TacticalMapData, players: LivePlayerState[]) {
    if (dose <= 0) return;
    const owner = players.find(p => p.playerId === zone.ownerPlayerId);
    if (!owner) return;
    for (const victim of players) {
      if (!victim.alive || victim.teamSide === owner.teamSide) continue;
      const amount = dose * areaFalloff(distance(zone.position, victim.position), zone.radius);
      if (amount <= 0 || checkLineOfSight(map, zone.position, victim.position, this.activeUtilities) === 'wall') continue;
      // Keep the historic exposure statistic for persistent zones. The assist/ACS ledger
      // below only receives effective damage, and no second tick can steal a lethal hit.
      const persistent = zone.utilityType === 'molly';
      if (persistent) owner.damageDealt = (owner.damageDealt ?? 0) + amount;
      if (victim.hp <= 0) continue;
      const absorbed = Math.min(victim.armor, amount * 0.4);
      const hpLost = Math.min(victim.hp, amount - absorbed);
      victim.armor -= absorbed;
      victim.hp -= hpLost;
      if (!persistent) owner.damageDealt = (owner.damageDealt ?? 0) + absorbed + hpLost;
      this.onDamage?.(owner, victim, absorbed + hpLost);
      this.lastUtilityDamageByVictim.set(victim.playerId, {
        ownerPlayerId: owner.playerId, ownerSide: owner.teamSide, agentId: zone.agentId,
        utilityId: zone.id, abilityId: zone.abilityId, abilityNameZh: zone.label,
      });
    }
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
    context?: { roster: Record<string, Player>; rng: () => number },
  ): UtilityEventNotification[] {
    const notifications: UtilityEventNotification[] = [];
    this.utilityAssists.tick(dt);

    // 1. Decay player utility status timers
    for (const p of players) {
      if (!p.alive) {
        p.blindTimer = 0;
        p.ultimateSec = 0;
        p.ultimateAmmo = 0;
        p.duelAgainst = undefined;
        p.focusShieldSec = 0;
        p.revealedTimer = 0;
        p.silencedTimer = 0;
        continue;
      }
      if (p.ultimateSec) {
        p.ultimateSec = Math.max(0, p.ultimateSec - dt);
        if (!p.ultimateSec && this.returnToMark(p)) {
          notifications.push({
            kind: 'RELOCATED', ownerPlayerId: p.playerId, ownerSide: p.teamSide, agentId: p.agentId,
            label: '再战结束，返回标记', affectedCount: 1, position: p.position,
          });
        }
      }
      if (p.duelAgainst && !players.some(o => o.playerId === p.duelAgainst && o.alive &&
          o.duelAgainst === p.playerId && (p.agentId === 'iso' ? p.ultimateSec : o.ultimateSec))) {
        p.duelAgainst = undefined;
      }
      if (p.disarmedSec) p.disarmedSec = Math.max(0, p.disarmedSec - dt);
      if (p.focusShieldSec) p.focusShieldSec = Math.max(0, p.focusShieldSec - dt);
      if (p.damageRecoverySec) p.damageRecoverySec = Math.max(0, p.damageRecoverySec - dt);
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
      if (cast.remainingDelaySec <= (cast.utilityType === 'molly' ? 1e-8 : 0)) {
        readyToDetonate.push(cast);
      } else {
        stillPending.push(cast);
      }
    }
    this.pendingCasts = stillPending;

    for (const cast of readyToDetonate) {
      const owner = players.find((p) => p.playerId === cast.ownerPlayerId);
      if (cast.isUltimate && cast.utilityType === PRO_KITS[cast.agentId]?.effect && owner) {
        const emit = (kind: UtilityEventNotification['kind'], label: string, affectedCount = 1) => {
          notifications.push({ kind, label, affectedCount, ownerPlayerId: owner.playerId, ownerSide: owner.teamSide,
            agentId: owner.agentId, position: cast.targetPos });
        };
        const zone = (utilityType: string, radius: number, seconds: number) => {
          this.activeUtilities.push({
            id: cast.id, ownerPlayerId: owner.playerId, ownerSide: owner.teamSide, agentId: owner.agentId,
            utilityType, position: { ...cast.targetPos }, radius, remainingSec: seconds, totalSec: seconds,
            label: cast.label,
          });
        };
        const effect = cast.utilityType;
        const enemies = players.filter(p => p.alive && p.hp > 0 && p.teamSide !== owner.teamSide);
        if (effect === 'revive') {
          const self = owner.agentId === 'clove';
          const target = self ? owner : players.find(p =>
            p.teamSide === owner.teamSide && p !== owner && !p.alive &&
            (cast.targetPlayerId ? p.playerId === cast.targetPlayerId : distance(p.position, cast.targetPos) <= 28));
          if (!target || target.alive || !isPointWalkable(map, target.position, 0)) continue;
          if (!self && (!owner.alive || owner.hp <= 0 || owner.silencedTimer ||
            distance(owner.position, target.position) > 180 ||
            checkLineOfSight(map, owner.position, target.position, this.activeUtilities) !== 'clear')) continue;
          // 不复制此前掉落的枪/包，不抹掉已经结算的击杀、死亡、经济或助攻。
          Object.assign(target, {
            alive: true, hp: self ? 70 : 100, armor: 0, maxArmor: 0, weaponId: 'classic', sidearmId: 'classic',
            hasSpike: false, blindTimer: 0, silencedTimer: 0, revealedTimer: 0, utilityHaste: 0, utilitySlow: 0,
            ultimateSec: 0, ultimateAmmo: 0, duelAgainst: undefined, disarmedSec: 0,
            focusShieldSec: 0, damageRecoverySec: 0,
            aiState: 'DEFAULT', holdingAngle: false,
          });
          this.lastUtilityDamageByVictim.delete(target.playerId);
          zone('heal', 32, 1);
          emit('REVIVED', self ? '再接再厉 · 重返战局' : '复活 ' + target.handle);
        } else if (effect === 'blast') {
          if (checkLineOfSight(map, cast.origin, cast.targetPos) === 'wall') continue;
          let hits = 0;
          for (const victim of enemies) {
            const d = distance(victim.position, cast.targetPos);
            if (d >= cast.radius || checkLineOfSight(map, cast.targetPos, victim.position) === 'wall') continue;
            const dmg = Math.round(165 * Math.min(1, (1 - d / cast.radius) * 1.45));
            const absorbed = Math.min(victim.armor, Math.round(dmg * 0.66));
            const applied = Math.min(victim.hp, dmg - absorbed);
            victim.armor -= absorbed;
            victim.hp -= applied;
            victim.damageRecoverySec = 1;
            owner.damageDealt = (owner.damageDealt ?? 0) + absorbed + applied;
            this.onDamage?.(owner, victim, absorbed + applied);
            this.lastUtilityDamageByVictim.set(victim.playerId, {
              ownerPlayerId: owner.playerId, ownerSide: owner.teamSide, agentId: owner.agentId,
              utilityId: cast.id, abilityId: cast.abilityId, abilityNameZh: cast.label,
            });
            hits++;
          }
          zone('blast', cast.radius, 0.45);
          emit('ULT_CAST', cast.label + '清角 · 命中 ' + hits + ' 人', hits);
        } else if (effect === 'mist') {
          zone('smoke', 118, Math.min(cast.durationSec, 26));
        } else if (effect === 'return' || effect === 'stim' || effect === 'duel' || effect === 'warp') {
          if (!owner.alive || owner.hp <= 0 || owner.silencedTimer) continue;
          if (effect === 'warp') {
            const landing = findNearestWalkablePoint(map, cast.targetPos, 3);
            if (!landing) continue;
            owner.position = landing;
            emit('RELOCATED', cast.label + ' · 完成转点');
          } else if (effect === 'duel') {
            const opponent = enemies.find(p => p.playerId === cast.targetPlayerId && !p.duelAgainst);
            if (!opponent || owner.duelAgainst) continue;
            owner.duelAgainst = opponent.playerId;
            opponent.duelAgainst = owner.playerId;
            owner.ultimateSec = cast.durationSec;
          } else {
            owner.ultimateSec = cast.durationSec;
            if (effect === 'return') this.returns.set(owner.playerId, { ...owner.position });
            else {
              owner.utilityHaste = cast.durationSec;
              if (owner.agentId === 'veto') owner.hp = 100;
            }
          }
        } else {
          const seek = effect === 'seek';
          const targets = seek ? enemies.sort((a, b) => distance(a.position, owner.position) -
            distance(b.position, owner.position)).slice(0, 3) : enemies;
          let hits = 0;
          for (const p of targets) {
            if (effect !== 'scan' && !seek && distance(p.position, cast.targetPos) > cast.radius) continue;
            if (effect === 'seize' && owner.agentId === 'deadlock' && hits > 0) break;
            const reveals = effect === 'scan' || seek || effect === 'decay' || owner.agentId === 'harbor';
            if (reveals) {
              p.revealedTimer = Math.max(p.revealedTimer ?? 0, 3);
              onKnownEnemy?.(owner.teamSide, p.playerId, p.position);
            }
            if (effect === 'jam') p.disarmedSec = cast.durationSec;
            if (effect === 'decay') p.hp = Math.max(1, p.hp - 25);
            if (effect === 'seize') p.silencedTimer = Math.max(p.silencedTimer ?? 0, 3);
            if (effect === 'hinder' || effect === 'seize' || effect === 'stun') {
              p.utilitySlow = Math.max(p.utilitySlow ?? 0, Math.min(4, cast.durationSec));
            }
            if (seek || effect === 'seize' || effect === 'stun') p.blindTimer = Math.max(p.blindTimer ?? 0, 1.5);
            const affectedSec = Math.max(reveals || effect === 'seize' ? 3 : 0,
              effect === 'jam' ? cast.durationSec : 0,
              effect === 'hinder' || effect === 'seize' || effect === 'stun' ? Math.min(4, cast.durationSec) : 0);
            this.utilityAssists.affected(p, cast.ownerPlayerId, cast.ownerSide, affectedSec);
            hits++;
          }
          zone(seek || effect === 'scan' ? 'recon' : 'suppress', cast.radius, 1);
          emit('ULT_CAST', cast.label + ' · 影响 ' + hits + ' 人', hits);
        }
        continue;
      }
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
        let turnedCount = 0;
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
          const profile = context?.roster[p.playerId];
          const turned = diff > Math.PI * 0.58 || (!!context && !!profile && !p.blindTimer &&
            context.rng() < turnFlashChance(profile, diff));
          if (turned) turnedCount++;
          const blindSec = turned ? Math.min(0.5, cast.durationSec * 0.25) : cast.durationSec;
          p.blindTimer = Math.max(p.blindTimer ?? 0, blindSec);
          this.utilityAssists.affected(p, cast.ownerPlayerId, cast.ownerSide, blindSec);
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
          affectedCount: flashedEnemies, turnedCount,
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
          this.utilityAssists.affected(p, cast.ownerPlayerId, cast.ownerSide, 3);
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
              this.utilityAssists.affected(p, cast.ownerPlayerId, cast.ownerSide, 2);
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
        const impact = areaImpact(cast.abilityId);
        const seconds = impact ? 0.32 : Math.max(0.1, Math.min(6.5, cast.durationSec));
        const zone: ActiveUtilityInstance = {
          id: cast.id, ownerPlayerId: cast.ownerPlayerId, ownerSide: cast.ownerSide,
          agentId: cast.agentId, abilityId: cast.abilityId, utilityType: impact ? 'blast' : 'molly',
          position: { ...cast.targetPos }, radius: cast.radius, totalSec: seconds,
          // The active loop below advances by dt. Credit the fraction spent waiting, not a free damage tick.
          remainingSec: seconds + dt + Math.min(0, cast.remainingDelaySec),
          label: AGENTS_BY_ID[cast.agentId]?.abilities.find(a => a.id === cast.abilityId)?.nameZh ?? cast.label,
        };
        if (impact) this.applyAreaDamage(zone, impact, map, players);
        this.activeUtilities.push(zone);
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
        const beamEnd = cast.endPos ?? (cast.utilityType === 'projectile' ? cast.targetPos : undefined) ?? {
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
          // 只有猎枭的大招允许贯穿；指向型技能不能穿墙或沿整条射线命中多人。
          if (cast.utilityType !== 'hunters_fury' && (distance(p.position, cast.targetPos) > 28 ||
              checkLineOfSight(map, cast.origin, p.position) === 'wall' || hitCount > 0)) continue;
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
          if (cast.utilityType !== 'hunters_fury' || util.utilityType !== 'lockdown' || util.ownerSide === cast.ownerSide) {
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
          utilityType: cast.utilityType,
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
      } else if (cast.utilityType === 'heal' || cast.utilityType === 'mobility' || cast.utilityType === 'shield') {
        if (!owner?.alive) continue;
        const target = cast.utilityType !== 'heal' || cast.agentId === 'reyna' ? owner :
          players.filter(p => p.alive && p.teamSide === cast.ownerSide &&
            (cast.targetPlayerId ? p.playerId === cast.targetPlayerId && distance(owner.position, p.position) < 235
              : distance(p.position, cast.targetPos) < cast.radius) &&
            (owner === p || checkLineOfSight(map, owner.position, p.position, this.activeUtilities) === 'clear'))
            .sort((a, b) => a.hp - b.hp)[0];
        if (!target || target.hp <= 0) continue;
        if (cast.utilityType === 'heal') {
          const amount = Math.min(100 - target.hp, owner.agentId === 'sage' && owner !== target ? 60 : 25);
          if (amount <= 0) continue;
          target.hp += amount;
          this.utilityAssists.healed(target, owner);
          notifications.push({
            kind: 'HEALED', ownerPlayerId: owner.playerId, ownerSide: owner.teamSide, agentId: owner.agentId,
            label: cast.label + ' · ' + target.handle + ' +' + Math.round(amount) + ' 生命',
            position: target.position, affectedCount: 1,
          });
        } else if (cast.utilityType === 'mobility') {
          target.utilityHaste = Math.max(target.utilityHaste ?? 0, Math.min(8, cast.durationSec));
        } else {
          target.focusShieldSec = cast.durationSec;
        }
        this.activeUtilities.push({
          id: cast.id, ownerPlayerId: cast.ownerPlayerId, ownerSide: cast.ownerSide, agentId: cast.agentId,
          utilityType: cast.utilityType, position: { ...target.position }, radius: 23,
          remainingSec: 0.75, totalSec: 0.75, label: cast.label,
        });
      } else if (cast.utilityType === 'trap' && cast.durationSec < 30) {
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
        const start = Math.max(0, util.totalSec - util.remainingSec);
        const end = Math.min(util.totalSec, util.totalSec - nextRemaining);
        this.applyAreaDamage(util, areaDose(util.abilityId ?? '', start, end, util.totalSec), map, players);
      }

      if (util.utilityType === 'slow') {
        for (const p of players) {
          if (p.alive && p.teamSide !== util.ownerSide && distance(util.position, p.position) <= util.radius) {
            p.utilitySlow = Math.max(p.utilitySlow ?? 0, 0.35);
            this.utilityAssists.affected(p, util.ownerPlayerId, util.ownerSide, 0.35);
          }
        }
      }

      if (util.utilityType === 'trap') {
        let triggered = false;
        for (const p of players) {
          if (!p.alive || p.teamSide === util.ownerSide) continue;
          if (distance(util.position, p.position) <= util.radius) {
            if (['deadlock', 'veto', 'chamber', 'cypher'].includes(util.agentId)) {
              p.utilitySlow = Math.max(p.utilitySlow ?? 0, 1.4);
            }
            p.revealedTimer = Math.max(p.revealedTimer ?? 0, 2.5);
            this.utilityAssists.affected(p, util.ownerPlayerId, util.ownerSide, 2.5);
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
              this.utilityAssists.affected(p, util.ownerPlayerId, util.ownerSide, 6);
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
