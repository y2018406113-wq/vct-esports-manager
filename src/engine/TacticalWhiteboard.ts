import { AGENTS_BY_ID } from '../data';
import type {
  AgentAbility, Point2D, TacticalMapData, TacticalPlaybook, WhiteboardMark, WhiteboardOrder,
  WhiteboardPlan, WhiteboardSlot, WhiteboardUtility,
} from '../types';
import { MAP_UNITS_TO_METERS } from './CombatResolver';
import { distance, findPath, isPointWalkable, isSegmentWalkable } from './Navigation';

export const WHITEBOARD_LEGS = 3;
export const WHITEBOARD_HOLD_SEC = 4;
export const WB_MAP_MARGIN = 1;
const SNAP_DISTANCE = 28;

export interface WhiteboardPlayer {
  playerId: string;
  agentId: string;
  handle: string;
  position: Point2D;
  utilityCharges?: Record<string, number>;
}

export interface WhiteboardState extends WhiteboardPlan {
  next: boolean;
  players: WhiteboardPlayer[];
}

export type BoardAbility = AgentAbility & { slot: WhiteboardSlot; utilityType: WhiteboardUtility | 'suppress' };
export const whiteboardAbilityKind = (ab: BoardAbility): WhiteboardUtility =>
  ab.utilityType === 'suppress' ? 'recon' : ab.utilityType;

export function whiteboardAbilities(agentId: string): BoardAbility[] {
  return (AGENTS_BY_ID[agentId]?.abilities ?? []).filter((ab): ab is BoardAbility =>
    ab.slot !== 'X' && (ab.utilityType === 'smoke' || ab.utilityType === 'flash' ||
      ab.utilityType === 'recon' || (ab.utilityType === 'suppress' && ab.id === 'kayo-zeropoint')));
}

export interface ResolvedBoardMark extends WhiteboardMark {
  ability: BoardAbility;
  target: Point2D;
  anchor?: { id: string; name: string; radius?: number };
}

export interface ResolvedBoardOrder {
  order: WhiteboardOrder;
  legs: Point2D[][];
  marks: ResolvedBoardMark[];
}

function inBounds(map: TacticalMapData, point: Point2D): boolean {
  const limit = map.coordinateSpace;
  return !!point && Number.isFinite(point.x) && Number.isFinite(point.y) &&
    point.x >= 0 && point.x <= limit && point.y >= 0 && point.y <= limit;
}

/** Keep the click untouched. Only a nearby, legal anchor in the same lane replaces the landing. */
export function resolveWhiteboardMark(
  map: TacticalMapData, attacking: boolean, mark: WhiteboardMark, ability: BoardAbility,
): ResolvedBoardMark | null {
  if (!inBounds(map, mark.point) || typeof mark.snap !== 'boolean') return null;
  const kind = whiteboardAbilityKind(ability);
  const legal = (p: Point2D) => isPointWalkable(map, p, 2);
  const canKeep = legal(mark.point);
  const anchors = kind === 'smoke'
    ? map.smokeSpots.filter(spot => spot.side === (attacking ? 'Attack' : 'Defense'))
      .map(spot => ({ id: spot.id, name: spot.nameZh, position: spot.position, radius: spot.radius }))
    : map.navNodes.filter(node => node.zone !== 'AttackerSpawn' && node.zone !== 'DefenderSpawn')
      .map(node => ({ id: node.id, name: node.calloutZh, position: node.position, radius: undefined }));
  if (mark.snap) {
    const nearest = anchors.map(a => ({ ...a, d: distance(a.position, mark.point) }))
      .filter(a => a.d <= SNAP_DISTANCE && legal(a.position) &&
        (!canKeep || isSegmentWalkable(map, mark.point, a.position, 0)))
      .sort((a, b) => a.d - b.d)[0];
    if (nearest) {
      const { id, name, radius, position } = nearest;
      return { ...mark, ability, target: { ...position }, anchor: { id, name, radius } };
    }
  }
  return canKeep ? { ...mark, ability, target: { ...mark.point } } : null;
}

export function whiteboardMarkInRange(mark: ResolvedBoardMark, from: Point2D) {
  return distance(from, mark.target) <= mark.ability.rangeMeters / MAP_UNITS_TO_METERS;
}

export function resolveWhiteboardOrder(
  map: TacticalMapData, attacking: boolean, player: WhiteboardPlayer, order: WhiteboardOrder, beforeLive = true,
): ResolvedBoardOrder | string {
  const { route, marks, watch } = order;
  if (order.agentId !== player.agentId || !Array.isArray(route) || route.length > WHITEBOARD_LEGS ||
      !Array.isArray(marks) || marks.length > 12 || (!route.length && !marks.length && !watch)) {
    return '选手特工、路线或技能标记不符合当前阵容。';
  }
  if (order.sync && (!Array.isArray(order.sync) || order.sync.some((leg,i) =>
      !Number.isInteger(leg) || leg < 1 || leg > route.length || (i>0 && order.sync![i-1]! >= leg))))
    return '同步点必须按路线顺序设置。';
  const legs: Point2D[][] = [];
  let point = player.position;
  for (const [i, goal] of route.entries()) {
    if (!inBounds(map, goal) || !isPointWalkable(map, goal, WB_MAP_MARGIN)) return '路线点必须落在可走区。';
    if (beforeLive && distance(point, goal) < 3) return '相邻的路线点太近。';
    const leg = findPath(map, point, goal, { margin: WB_MAP_MARGIN });
    if (!leg.length) return '第 ' + (i + 1) + ' 段在这张图上不连通，请另选路线点。';
    legs.push(leg);
    point = goal;
  }
  if (watch && (!inBounds(map, watch) || distance(point, watch) < 3)) return '请点选有效的架枪方向。';

  const available = whiteboardAbilities(player.agentId);
  const resolved: ResolvedBoardMark[] = [];
  for (const mark of marks) {
    const ability = available.find(ab => ab.slot === mark?.slot);
    if (!ability || !Number.isInteger(mark.after) || mark.after < 0 || mark.after > route.length)
      return '请选择该特工的有效技能槽和释放时机。';
    if (resolved.filter(m => m.slot === mark.slot).length >= ability.charges)
      return '超过「' + ability.nameZh + '」的技能槽容量。';
    const release = mark.after ? route[mark.after - 1]! : player.position;
    const result = resolveWhiteboardMark(map, attacking, mark, ability);
    if (!result || (beforeLive && !whiteboardMarkInRange(result, release)))
      return '「' + ability.nameZh + '」落点不可用或超出释放距离，请调整落点或选较近的路线段。';
    if (resolved.some(m => m.slot === mark.slot && m.after === mark.after &&
        distance(m.target, result.target) < 3)) return '同一时机已有相同标记。';
    resolved.push(result);
  }
  return { order, legs, marks: resolved };
}

export function validateWhiteboard(
  map: TacticalMapData, board: WhiteboardState, orders: WhiteboardOrder[],
): string | null {
  if (!Array.isArray(orders) || orders.length > board.players.length) return '无效的画板方案。';
  const seen = new Set<string>();
  for (const order of orders) {
    const player = board.players.find(p => p.playerId === order?.playerId);
    if (!player || seen.has(player.playerId)) return '画板只能给每位己方选手下达一组指令。';
    const result = resolveWhiteboardOrder(map, board.attacking, player, order);
    if (typeof result === 'string') return player.handle + ' · ' + result;
    seen.add(player.playerId);
  }
  return null;
}

export function whiteboardPlaybooks(playbooks: TacticalPlaybook[], board: WhiteboardState) {
  return playbooks.filter(p => Array.isArray(p.whiteboard) && p.whiteboard.length &&
    p.mapId === board.mapId && p.side === (board.attacking ? 'Attack' : 'Defense'));
}

/** The route belongs to a player, not the old agent; changed kits do not inherit old casts. */
export function adaptWhiteboardPlaybook(playbook: TacticalPlaybook, board: WhiteboardState) {
  if (!whiteboardPlaybooks([playbook], board).length) return null;
  const skipped: string[] = [];
  const orders = playbook.whiteboard!.flatMap(order => {
    const player = board.players.find(p => p.playerId === order?.playerId);
    if (!player) {
      skipped.push('未上场的选手指令');
      return [];
    }
    if (player.agentId === order.agentId) return [order];
    if (order.marks?.length) skipped.push(player.handle + ' 的原特工道具');
    return order.route?.length || order.watch ? [{ ...order, agentId: player.agentId, marks: [] }] : [];
  });
  return orders.length ? { orders, skipped } : null;
}
