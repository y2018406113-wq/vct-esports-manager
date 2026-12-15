import { describe, expect, it, vi } from 'vitest';
import type { HoloFrame } from './projection';
import { followPose, followSeat } from './pov';
import { visualKey } from './framePacing';

const player = (playerId: string, teamSide: 'A' | 'B', alive: boolean) => Object.freeze({
  playerId, teamSide, alive, facingRad: 0, position: Object.freeze({ x: 155, y: 243 }),
});

describe('只读低机位 POV', () => {
  it('跟随指定选手，不随攻守互换而换队；阵亡跳过敌人及阵亡队友，按席位循环', () => {
    const foe = player('red', 'B', true);
    const seats = Object.freeze([player('a1', 'A', true), player('a2', 'A', false), foe,
      player('a3', 'A', false), player('a4', 'A', true)]);
    expect(followSeat(seats, 'red')).toBe(foe);
    expect(followSeat(seats, 'a2')).toBe(seats[4]);
    expect(followSeat([...seats.slice(0,4), player('a4', 'A', false)], 'a4')).toBe(seats[0]);
  });

  it('团灭保留最后机位，不跳敌队；下回合恢复；没有可选座位时不崩溃', () => {
    const wiped = [player('a', 'A', false), player('b', 'B', true)];
    expect(followSeat(wiped, 'a')).toBe(wiped[0]);
    expect(followSeat(wiped, null)).toBe(wiped[1]);
    expect(followSeat([player('a','A',true), ...wiped.slice(1)], 'a')?.alive).toBe(true);
    expect(followSeat([], null)).toBeUndefined();
  });

  const frame = Object.freeze({ roundNumber: 5, roundElapsedSec: 20, replayRevision: 2 });
  const left = Object.freeze({ ...player('a','A',true), facingRad: Math.PI - .01 });
  const right = Object.freeze({ ...player('b','B',true), facingRad: -Math.PI + .01, position: { x: 355, y: 443 } });
  const initial = followPose(undefined, left, frame, 0, false);

  it('换人走最短角，暂停时也在 360ms 内结束，不留下无限飞行', () => {
    const start = followPose(initial, right, frame, 10, true);
    expect(start.x).toBe(155);
    const half = followPose(start, right, frame, 190, true);
    expect(half.x).toBeCloseTo(255);
    expect(half.heading).toBeCloseTo(Math.PI);
    const final = followPose(half, right, frame, 370, true);
    expect(final.flight).toBeUndefined();
    expect(final).toMatchObject({ x: 355, y: 443, heading: right.facingRad });
  });

  it('位置与朝向独立跟随；换回合、回放 seek 和瞬移不横穿地图', () => {
    const p = { ...left, position: { x: 160, y: 243 }, facingRad: 1.2 };
    const eased = followPose(initial, p, frame, 16, false);
    expect(eased.x).toBeGreaterThan(155);
    expect(eased.x).toBeLessThan(160);
    expect(eased.heading).toBeGreaterThan(1.2);
    expect(eased.heading).toBeLessThan(left.facingRad);
    for (const event of [{ roundNumber: 6 }, { roundElapsedSec: 13 }, { replayRevision: 3 }, { positionCuts: { a: 1 } }]) {
      expect(followPose(initial, p, { ...frame, ...event }, 16, false)).toMatchObject({ x: 160, heading: 1.2 });
    }
    expect(followPose(initial, p, frame, 20, true)).toMatchObject({ x: 160, heading: 1.2 });
  });

  it('不取随机数、不修改快照；同一选手进入/退出 POV 必须唤醒一次，克隆快照不唤醒', () => {
    const f = { ...frame, players: [left], map: { id: 'lotus' }, povPlayerId: 'a', paused: true } as HoloFrame;
    const before = structuredClone(f);
    const spy = vi.spyOn(Math, 'random');
    try {
      const seat = followSeat(f.players, f.povPlayerId)!;
      followPose(undefined, seat, f, 0, true);
      expect(spy).not.toHaveBeenCalled();
    } finally { spy.mockRestore(); }
    expect(f).toEqual(before);
    const key = visualKey({ ...f, following: true });
    expect(key).not.toBe(visualKey(f));
    expect(key).toBe(visualKey({ ...before, following: true }));
  });
});
