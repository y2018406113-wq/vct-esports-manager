import { describe, expect, it } from 'vitest';
import { ALL_MAPS, MAPS_BY_ID } from '../data';
import type { LivePlayerState, TeamSide } from '../types';
import { checkLineOfSight, distance, findPath, isPointWalkable } from './Navigation';
import { TacticalAI } from './TacticalAI';
import { UtilitySystem } from './UtilitySystem';

const map = MAPS_BY_ID.abyss;
const site = map.siteZones.find(z => z.site === 'B')!;
const guards = site.defenseHoldPositions!;

describe('幽邃地窟 B 点默认防守', () => {
  it('两侧各看住同一入口并保留包点视线，不占安包区，不改变其他既有图', () => {
    expect(ALL_MAPS.flatMap(m => m.siteZones.flatMap(z => z.defenseHoldPositions ? [m.id + ':' + z.site] : [])))
      .toEqual(['abyss:B', 'breeze:A', 'breeze:B', 'icebox:A', 'icebox:B']);
    expect(guards).toHaveLength(2);
    const [north, south] = guards;
    expect(north!.position.y).toBeLessThan(site.plantPoint.y);
    expect(south!.position.y).toBeGreaterThan(site.plantPoint.y);
    expect(distance(north!.position, south!.position)).toBeGreaterThan(100);
    for (const [i, { position, watch }] of guards.entries()) {
      expect(watch).toEqual(map.navNodes.find(n => n.id === 'b-choke')!.position);
      expect(isPointWalkable(map, position, 4)).toBe(true);
      expect(findPath(map, map.buyBarriers.defensePrepPositions[3 + i]!, position, { margin: 2 })).not.toEqual([]);
      expect(checkLineOfSight(map, position, watch)).toBe('clear');
      for (const smoke of map.smokeSpots.filter(s => s.targetSite === 'B')) {
        expect(distance(position, smoke.position)).toBeGreaterThan(smoke.radius);
        expect(checkLineOfSight(map, position, site.plantPoint, [smoke])).toBe('clear');
      }
      for (const prep of map.buyBarriers.attackPrepPositions) {
        expect(checkLineOfSight(map, position, prep)).toBe('wall');
      }
    }
  });

  it.each(['AUTO', 'HOLD_ANGLE'] as const)('按默认站位分散，教练架枪位置优先（%s）', command => {
    const player = (id: string, teamSide: TeamSide, prepIndex: number): LivePlayerState => ({
      playerId: id, handle: id, teamSide, agentId: 'jett', hp: 100, armor: 0, credits: 0,
      alive: true, kills: 0, deaths: 0, assists: 0, weaponId: 'classic', hasSpike: false,
      ultPoints: 0, maxUltPoints: 8,
      position: { ...(teamSide === 'A' ? map.attackerSpawn : map.buyBarriers.defensePrepPositions[prepIndex]!) },
      facingRad: 0, microCommand: teamSide === 'A' ? 'HOLD_ANGLE' : 'AUTO', utilityCharges: {},
    });
    const [attacker, ...defenders] = [player('atk', 'A', 0), ...Array.from({ length: 5 }, (_, i) => player('def-' + i, 'B', i))];
    const fifth = defenders[4]!;
    const coachSpot = { ...fifth.position };
    fifth.microCommand = command;
    const players = [attacker!, ...defenders];
    const ai = new TacticalAI();
    const utilities = new UtilitySystem();
    const plan = ai.initRound({
      players, map, attackingSide: 'A', rosterById: {}, roundNumber: 3,
      overrideTargets: { targetSite: 'B', secondarySite: 'A', defaultDurationSec: 60 },
    });
    for (let i = 0; i < 240; i++) {
      ai.step({ players, map, utilities, attackingSide: 'A', dt: 1 / 60, roundTimeSec: 5 + i / 60,
        phaseTimeRemainingSec: 65, spikePlanted: false, spikeSite: null, spikePosition: null,
        spikeTimerSec: 0, tacticalMarkers: [] });
    }
    expect(plan.defenderAssignedSites.get(defenders[3]!.playerId)).toBe('B');
    expect(plan.defenderAssignedSites.get(fifth.playerId)).toBe('B');
    expect(distance(defenders[3]!.position, guards[0]!.position)).toBeLessThan(2);
    if (command === 'HOLD_ANGLE') {
      expect(fifth.position).toEqual(coachSpot);
      expect(fifth.intentLabel).toBe('教练微操：稳健架枪卡点');
    } else {
      expect(distance(fifth.position, guards[1]!.position)).toBeLessThan(2);
    }
  });
});
