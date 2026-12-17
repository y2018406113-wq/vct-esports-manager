import { expect, it } from 'vitest';
import { MAPS_BY_ID, TEAMS_BY_ID } from '../data';
import type { Point2D } from '../types';
import { checkLineOfSight, distance, findPath, getLedgeJump, isPointWalkable, isSegmentWalkable } from './Navigation';
import { MatchSimulator } from './SimulationLoop';

const map = MAPS_BY_ID.abyss;
const island = { x: 556, y: 946 };
const east = { x: 612, y: 946 };
const west = { x: 496, y: 946 };
const voids = [{ x: 445, y: 212 }, { x: 427, y: 449 }, { x: 598, y: 830 },
  { x: 518, y: 946 }, { x: 596, y: 946 }, { x: 554, y: 986 }];

it('opens only the Abyss B Danger island and recognizes two authored leaps in either direction', () => {
  expect(isPointWalkable(map, island, 5)).toBe(true);
  for (const p of voids) expect(isPointWalkable(map, p)).toBe(false);
  for (const { from, to } of map.ledgeJumps!) {
    expect(isPointWalkable(map, from, 2)).toBe(true);
    expect(isPointWalkable(map, to, 2)).toBe(true);
    expect(checkLineOfSight(map, from, to)).toBe('clear');
    expect(isSegmentWalkable(map, from, to)).toBe(false);
    expect(getLedgeJump(map, from, to)).toMatchObject({ from, to });
    expect(getLedgeJump(map, to, from)).toMatchObject({ from: to, to: from });
    expect(getLedgeJump(map, { x: from.x, y: from.y + 4 }, to)).toBeUndefined();
  }
  expect(findPath(map, east, { x: 596, y: 946 })).toEqual([]);
  const bridge = findPath(map, east, west, { margin: 1 });
  expect(bridge.length).toBeGreaterThan(2);
  for (let i = 1; i < bridge.length; i++) {
    expect(isSegmentWalkable(map, bridge[i - 1]!, bridge[i]!, 1)).toBe(true);
  }
});

it.each([[east, west], [west, east]])(
  'real whiteboard traversal from %j to %j lands cleanly through both sanctioned gaps',
  (from: Point2D, goal: Point2D) => {
    const sim = new MatchSimulator({
      matchId: 'abyss-danger-replay', teamA: TEAMS_BY_ID.edg!, teamB: TEAMS_BY_ID.xlg!,
      mapOrder: ['abyss', 'bind', 'lotus'], bestOf: 3, controlledSide: 'A', seed: 'abyss-danger-regression',
    });
    const saved = sim.exportSessionState(false)!;
    const actorId = saved.players.find(p => p.teamSide === 'A')!.playerId;
    for (const list of [saved.players, saved.preBuyBaselineA, saved.preBuyBaselineB]) for (const p of list) {
      p.position = p.playerId === actorId ? { ...from } : map.navNodes.find(n => n.id ===
        (p.teamSide === 'A' ? 'b-lobby' : 'a-site'))!.position;
      p.microCommand = p.teamSide === 'B' ? 'HOLD_ANGLE' : 'AUTO';
    }
    const restored = MatchSimulator.restore(saved);
    const board = restored.getWhiteboard()!;
    const actor = board.players.find(p => p.playerId === actorId)!;
    const orders = [{ playerId: actorId, agentId: actor.agentId, route: [island, goal], marks: [] }];
    expect(restored.setWhiteboard({ ...board, orders })).toBeNull();
    restored.skipBuyPhase();

    let landed = 0, airborneVoid = 0, previous = from;
    let prevJump: number | undefined;
    for (let tick = 0; tick < 360; tick++) {
      restored.stepFixedTick();
      const p = restored.getSnapshot().playersById[actorId]!;
      expect(p.alive).toBe(true);
      expect(distance(previous, p.position)).toBeLessThan(3);
      if (p.ledgeJump) {
        const { from: a, to: b, progress } = p.ledgeJump;
        expect(getLedgeJump(map, a, b)).toBeDefined();
        expect(p.position.y).toBe(946);
        expect(p.position.x).toBeCloseTo(a.x + progress * (b.x - a.x), 8);
        expect(progress).toBeGreaterThan(prevJump ?? 0);
        expect(progress).toBeLessThan(1);
        if (!isPointWalkable(map, p.position)) airborneVoid++;
        prevJump = progress;
      } else {
        expect(isPointWalkable(map, p.position, 1)).toBe(true);
        if (prevJump !== undefined) landed++;
        prevJump = undefined;
      }
      previous = p.position;
      if (distance(p.position, goal) < 0.01) break;
    }
    expect(previous).toEqual(goal);
    expect(landed).toBe(2);
    expect(airborneVoid).toBeGreaterThan(10);
  },
);
