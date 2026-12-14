import { AGENTS_BY_ID, WEAPONS } from '../data';
import type {
  CoachDefault, CoachLoadout, CoachOrder, CoachPlan, CoachPose, LivePlayerState,
  PlayerBuyDetail, Point2D, TacticalMapData,
} from '../types';
import {
  HEAVY_ARMOR_COST, LIGHT_ARMOR_COST, MAX_CREDITS, initializeAbilityCharges, openingInventory, shareSavedPrimaries,
} from './EconomyManager';
import {
  distance, findNearestWalkablePoint, isPointWalkable, isSegmentWalkable, segmentsIntersect,
} from './Navigation';

export const OPENING_HOLD_SEC = 4;
export const BUY_SLOTS = ['C', 'Q', 'E'] as const;

export interface CoachPlayer {
  playerId: string;
  agentId: string;
  handle: string;
  stock: ReturnType<typeof openingInventory>;
  autoBuy?: PlayerBuyDetail;
  autoPose: CoachPose;
}

export interface CoachBoard extends CoachPlan {
  next: boolean;
  unsettled: boolean;
  players: CoachPlayer[];
}

export function defaultOpening(players: LivePlayerState[]): CoachDefault[] {
  return players.map(p => ({
    playerId: p.playerId, position: { ...p.position }, facingRad: p.facingRad,
    intentLabel: p.intentLabel, buyDetail: structuredClone(p.buyDetail!),
  }));
}

export function makeCoachBoard(
  map: TacticalMapData, attacking: boolean, roundNumber: number,
  baseline: LivePlayerState[], ai: CoachDefault[] | undefined, orders: CoachOrder[],
  live = false,
): CoachBoard {
  const prep = attacking ? map.buyBarriers.attackPrepSpots : map.buyBarriers.defensePrepSpots;
  const unsettled = live && roundNumber !== 13 && roundNumber < 25;
  // 局中只预估上限，不假设保枪成功。落定后和自动购买共用同一转交规则。
  const inventory = baseline.map(p => ({
    ...p, ...openingInventory(unsettled ? { ...p, alive: false, credits: MAX_CREDITS } : p, roundNumber),
  }));
  shareSavedPrimaries(inventory);
  return {
    mapId: map.id, roundNumber, attacking, next: !ai, unsettled,
    orders: structuredClone(orders),
    players: baseline.map((p, i) => {
      const defaults = ai?.find(d => d.playerId === p.playerId);
      const spot = defaults ?? prep[i % prep.length]!;
      const { credits, weaponId, sidearmId, armor } = inventory[i]!;
      return {
        playerId: p.playerId, handle: p.handle, agentId: p.agentId,
        stock: { credits, weaponId, sidearmId, armor },
        autoBuy: defaults?.buyDetail,
        autoPose: { position: { ...spot.position }, facingRad: spot.facingRad },
      };
    }),
  };
}

export function loadoutFrom(detail?: PlayerBuyDetail): CoachLoadout {
  return {
    primaryWeaponId: detail?.primaryWeaponId ?? null, sidearmId: detail?.sidearmId ?? 'classic',
    armorTier: detail?.armorTier ?? 'NONE', keepArmor: !!detail?.armorAmount && !detail.armorSpent,
    utilityPurchased: detail ? { ...detail.utilityPurchased } : { C: 0, Q: 0, E: 0 },
  };
}

// 返回负余额仅供预览，提交前整单校验；不接受外界传入的价格或总额。
export function quoteBuy(p: CoachPlayer, buy: CoachLoadout): PlayerBuyDetail | null {
  const { primaryWeaponId, sidearmId, armorTier, utilityPurchased: quantities } = buy;
  const primary = WEAPONS.find(w => w.id === primaryWeaponId && w.category !== 'Sidearm');
  const pistol = WEAPONS.find(w => w.id === sidearmId && w.category === 'Sidearm');
  const agent = AGENTS_BY_ID[p.agentId];
  if (!agent || (!primary && primaryWeaponId !== null) || !pistol ||
      !['NONE', 'LIGHT', 'HEAVY'].includes(armorTier) || !quantities ||
      Object.keys(quantities).some(slot => !BUY_SLOTS.some(s => s === slot))) return null;
  const { stock } = p;
  const weaponSpent = (primary && primary.id !== stock.weaponId ? primary.cost : 0) +
    (pistol.id === stock.sidearmId ? 0 : pistol.cost);
  const tier = stock.armor >= 35 ? 'HEAVY' : stock.armor > 0 ? 'LIGHT' : 'NONE';
  if (buy.keepArmor && (stock.armor <= 0 || armorTier !== tier)) return null;
  const armorAmount = buy.keepArmor ? stock.armor : armorTier === 'HEAVY' ? 50 : armorTier === 'LIGHT' ? 25 : 0;
  const armorSpent = armorAmount === stock.armor || !armorAmount ? 0
    : armorTier === 'HEAVY' ? HEAVY_ARMOR_COST : LIGHT_ARMOR_COST;
  const free = initializeAbilityCharges(p.agentId);
  const charges = { C: 0, Q: 0, E: 0 };
  let utilitySpent = 0;
  for (const slot of BUY_SLOTS) {
    const n = quantities[slot];
    const ab = agent.abilities.find(a => a.slot === slot);
    charges[slot] = n + (free[slot] ?? 0);
    if (!Number.isInteger(n) || n < 0 || charges[slot] > (ab?.charges ?? 0)) return null;
    utilitySpent += n * (ab?.cost ?? 0);
  }
  const creditsSpent = weaponSpent + armorSpent + utilitySpent;
  return {
    startingCredits: stock.credits, primaryWeaponId, sidearmId, armorTier, armorAmount,
    utilityPurchased: { ...quantities }, utilityTotalCharges: charges,
    weaponSpent, armorSpent, utilitySpent, creditsSpent, creditsRemaining: stock.credits - creditsSpent,
  };
}

// 仅开放己方出生与备战点周围可直达、未越屏障的地面；与编辑器共用同一判定。
export function openingArea(map: TacticalMapData, attacking: boolean) {
  const { buyBarriers, spawnZones } = map;
  const spawn = attacking ? spawnZones.attack : spawnZones.defense;
  const own = attacking ? buyBarriers.attackPrepSpots : buyBarriers.defensePrepSpots;
  const enemy = attacking ? buyBarriers.defensePrepSpots : buyBarriers.attackPrepSpots;
  const anchors = [...spawn.defaultPositions, ...own.map(s => s.position)]
    .map(pt => findNearestWalkablePoint(map, pt, 3)).filter((pt): pt is Point2D => !!pt);
  const barriers = [...buyBarriers.attack, ...buyBarriers.defense];
  return (pos: Point2D) => !!pos && Number.isFinite(pos.x) && Number.isFinite(pos.y) &&
    isPointWalkable(map, pos, 3) && anchors.some(origin => {
      const d = distance(origin, pos);
      return d <= 105 && !enemy.some(s => distance(s.position, pos) < d) &&
        !barriers.some(b => segmentsIntersect(origin, pos, b.from, b.to)) &&
        isSegmentWalkable(map, origin, pos, 3);
    });
}

export function validateOpening(
  map: TacticalMapData, board: CoachBoard, orders: CoachOrder[], allowPartial = false,
): { orders: CoachOrder[]; skipped: string[] } | null {
  if (!Array.isArray(orders) || orders.length > board.players.length) return null;
  const valid = openingArea(map, board.attacking);
  const accepted: CoachOrder[] = [];
  const skipped: string[] = [];
  const seen = new Set<string>();
  for (const order of orders) {
    const p = board.players.find(row => row.playerId === order?.playerId);
    if (!p || p.agentId !== order.agentId || seen.has(p.playerId) || (!order.buy && !order.pose)) return null;
    seen.add(p.playerId);
    const next: CoachOrder = { playerId: p.playerId, agentId: p.agentId };
    if (order.buy) {
      const cost = quoteBuy(p, order.buy);
      if (cost && cost.creditsRemaining >= 0) next.buy = loadoutFrom(cost);
      else skipped.push(p.handle + ' 配装');
    }
    if (order.pose) {
      const { position, facingRad } = order.pose;
      if (valid(position) && Number.isFinite(facingRad) && Math.abs(facingRad) <= Math.PI + 0.001) {
        next.pose = { position: { x: position.x, y: position.y }, facingRad };
      } else skipped.push(p.handle + ' 站位');
    }
    if (next.buy || next.pose) accepted.push(next);
  }
  return skipped.length && !allowPartial ? null : { orders: accepted, skipped };
}

export function applyOpening(
  players: LivePlayerState[], defaults: CoachDefault[], board: CoachBoard, orders: CoachOrder[],
) {
  for (const p of players) {
    const ai = defaults.find(d => d.playerId === p.playerId)!;
    const order = orders.find(o => o.playerId === p.playerId);
    const row = board.players.find(r => r.playerId === p.playerId)!;
    const detail = order?.buy ? quoteBuy(row, order.buy)! : ai.buyDetail;
    const pose = order?.pose ?? ai;
    p.position = { ...pose.position };
    p.facingRad = pose.facingRad;
    p.intentLabel = order?.pose ? '教练布置 · 开局架枪' : ai.intentLabel;
    p.credits = detail.creditsRemaining;
    p.weaponId = detail.primaryWeaponId ?? detail.sidearmId;
    p.sidearmId = detail.sidearmId;
    p.armor = detail.armorAmount;
    p.maxArmor = p.armor > 25 ? 50 : p.armor > 0 ? 25 : 0;
    p.utilityCharges = { ...detail.utilityTotalCharges };
    p.buyDetail = structuredClone(detail);
  }
}
