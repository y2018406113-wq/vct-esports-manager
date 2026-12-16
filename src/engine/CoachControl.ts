import { AGENTS_BY_ID, WEAPONS } from '../data';
import type {
  CoachDefault, CoachLoadout, CoachOrder, CoachPlan, CoachPose, LivePlayerState,
  Player, PlayerBuyDetail, Point2D, TacticalMapData,
} from '../types';
import {
  HEAVY_ARMOR_COST, LIGHT_ARMOR_COST, MAX_CREDITS, getWeaponCost, initializeAbilityCharges,
  canAcquireOperators, openingInventory, operatorBuyPolicy, shareSavedPrimaries, withDropCost,
  type OperatorBuyPolicy,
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
  operators: OperatorBuyPolicy;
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
  baseline: LivePlayerState[], rosterById: Readonly<Record<string, Player>>,
  ai: CoachDefault[] | undefined, orders: CoachOrder[], live = false, preferredSniper?: string,
): CoachBoard {
  const prep = attacking ? map.buyBarriers.attackPrepSpots : map.buyBarriers.defensePrepSpots;
  const unsettled = live && roundNumber !== 13 && roundNumber < 25;
  // 局中只预估上限，不假设保枪成功。落定后和自动购买共用同一转交规则。
  const inventory = baseline.map(p => ({
    ...p, ...openingInventory(unsettled ? { ...p, alive: false, credits: MAX_CREDITS } : p, roundNumber),
  }));
  shareSavedPrimaries(inventory, rosterById, preferredSniper);
  return {
    operators: operatorBuyPolicy(inventory, rosterById),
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
    ...(detail?.primaryPayerId && { primaryPayerId: detail.primaryPayerId }),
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
  const payer = buy.primaryPayerId;
  if (payer !== undefined && (!primary || primary.id === stock.weaponId ||
    typeof payer !== 'string' || !payer || payer === p.playerId)) return null;
  const weaponSpent = (!payer && primary && primary.id !== stock.weaponId ? primary.cost : 0) +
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
    ...(payer && { primaryPayerId: payer }),
    utilityPurchased: { ...quantities }, utilityTotalCharges: charges,
    weaponSpent, armorSpent, utilitySpent, creditsSpent, creditsRemaining: stock.credits - creditsSpent,
  };
}

function retainedPrimary(p: CoachPlayer) {
  return WEAPONS.find(w => w.id === p.stock.weaponId && w.category !== 'Sidearm')?.id ?? null;
}

function quoteRetained(p: CoachPlayer) {
  const armor = p.stock.armor;
  return quoteBuy(p, {
    ...loadoutFrom(), primaryWeaponId: retainedPrimary(p), sidearmId: p.stock.sidearmId,
    armorTier: armor >= 35 ? 'HEAVY' : armor > 0 ? 'LIGHT' : 'NONE', keepArmor: armor > 0,
  });
}

function buysOperator(board: CoachBoard, order: CoachOrder): boolean {
  return order.buy?.primaryWeaponId === 'operator' &&
    board.players.some(p => p.playerId === order.playerId && p.stock.weaponId !== 'operator');
}

export function manualOperatorOrdersFit(board: CoachBoard, orders: CoachOrder[]): boolean {
  return canAcquireOperators(board.operators, orders.filter(o => buysOperator(board, o)).map(o => o.playerId));
}

// 编辑器与引擎共用一份整队报价。每次都从无发枪的 AI 底单重算，手动单优先，绝不叠扣。
export function quoteTeam(board: CoachBoard, orders: CoachOrder[]): Map<string, PlayerBuyDetail> | null {
  const result = new Map<string, PlayerBuyDetail>();
  const manual = new Map(orders.filter(o => o.buy).map(o => [o.playerId, o.buy!]));
  const newOperators = orders.filter(o => buysOperator(board, o)).map(o => o.playerId);
  if (!canAcquireOperators(board.operators, newOperators)) return null;
  const replaced = new Set<string>();
  const gifts = board.players.filter(p => p.autoBuy?.autoBuyFallback);
  for (const p of board.players) {
    const buy = manual.get(p.playerId);
    let detail = buy ? quoteBuy(p, buy) : p.autoBuy?.autoBuyFallback ?? p.autoBuy ?? quoteRetained(p);
    if (!buy && detail?.primaryWeaponId === 'operator' && p.stock.weaponId !== 'operator') {
      if (canAcquireOperators(board.operators, [...newOperators, p.playerId])) {
        newOperators.push(p.playerId);
      } else {
        // Older checkpoints have no alternate AI quote. Retain their real
        // primary, if any, and price the unchanged armour/utilities from stock.
        detail = detail.operatorFallback ?? quoteBuy(p, {
          ...loadoutFrom(detail), primaryWeaponId: retainedPrimary(p), primaryPayerId: undefined,
        });
        replaced.add(p.playerId);
      }
    }
    if (!detail || detail.creditsRemaining < 0) return null;
    result.set(p.playerId, detail);
  }
  for (const { autoBuy } of gifts) {
    const id = autoBuy!.primaryPayerId!;
    if (!manual.has(id) && !replaced.has(id) && result.has(id)) {
      result.set(id, withDropCost(result.get(id)!, -getWeaponCost(autoBuy!.primaryWeaponId!)));
    }
  }
  const charge = (buy: Pick<CoachLoadout, 'primaryWeaponId' | 'primaryPayerId'>) => {
    const id = buy.primaryPayerId!;
    const payer = result.get(id);
    const cost = getWeaponCost(buy.primaryWeaponId!);
    if (!payer || cost <= 0 || payer.creditsRemaining < cost) return false;
    result.set(id, withDropCost(payer, cost));
    return true;
  };
  const payers = new Set<string>();
  for (const buy of manual.values()) {
    if (!buy.primaryPayerId) continue;
    if (!charge(buy)) return null;
    payers.add(buy.primaryPayerId);
  }
  for (const { playerId, autoBuy } of gifts) {
    if (!manual.has(playerId) && !payers.has(playerId) && !manual.has(autoBuy!.primaryPayerId!) && charge(autoBuy!)) {
      result.set(playerId, autoBuy!);
    }
  }
  return result;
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
): { orders: CoachOrder[]; skipped: string[]; quotes: Map<string, PlayerBuyDetail> } | null {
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
  if (skipped.length && !allowPartial) return null;
  if (allowPartial && !manualOperatorOrdersFit(board, accepted)) {
    // When a saved gun fills a previously estimated slot, keep poses and
    // other legal kits. Existing self-paid orders take priority over gifts.
    const list = accepted.filter(o => buysOperator(board, o))
      .sort((a, b) => Number(!!a.buy?.primaryPayerId) - Number(!!b.buy?.primaryPayerId));
    const bought: string[] = [];
    for (const o of list) {
      if (canAcquireOperators(board.operators, [...bought, o.playerId])) bought.push(o.playerId);
      else {
        skipped.push(board.players.find(p => p.playerId === o.playerId)!.handle + ' 冥驹名额');
        delete o.buy;
      }
    }
  }
  const effective = accepted.filter(o => o.buy || o.pose);
  const quotes = quoteTeam(board, effective);
  if (quotes) return { orders: effective, skipped, quotes };
  if (!allowPartial) return null;

  // 预案结算时余额可能已变；失效代买整笔退回 AI，仍保留站位和其他自购项目。
  const fallback = effective.filter(o => {
    if (!o.buy?.primaryPayerId) return true;
    skipped.push(board.players.find(p => p.playerId === o.playerId)!.handle + ' 队友发枪');
    delete o.buy;
    return !!o.pose;
  });
  const retry = quoteTeam(board, fallback);
  return retry ? { orders: fallback, skipped, quotes: retry } : null;
}

export function applyOpening(
  players: LivePlayerState[], defaults: CoachDefault[], orders: CoachOrder[], quotes: Map<string, PlayerBuyDetail>,
) {
  for (const p of players) {
    const ai = defaults.find(d => d.playerId === p.playerId)!;
    const order = orders.find(o => o.playerId === p.playerId);
    const detail = quotes.get(p.playerId)!;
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
