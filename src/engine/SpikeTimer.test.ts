import { expect, it } from 'vitest';
import { MAPS_BY_ID, TEAMS_BY_ID } from '../data';
import type { LivePlayerState, MatchPhase, Point2D } from '../types';
import { checkLineOfSight, isPointWalkable } from './Navigation';
import { DEFUSE_DURATION_SEC } from './PostPlant';
import { FIXED_DT, MatchSimulator, SPIKE_DURATION_SEC } from './SimulationLoop';

const map = MAPS_BY_ID.ascent;
const site = map.siteZones[0]!;
const spike = site.plantPoint;
const near = [0, 1, 2, 3, 4, 5, 6, 7].map(i => ({
  x: spike.x + 36 * Math.cos(i * Math.PI / 4), y: spike.y + 36 * Math.sin(i * Math.PI / 4),
})).find(p => isPointWalkable(map, p, 5) && checkLineOfSight(map, p, spike) === 'clear')!;

const setup = () => {
  const sim = new MatchSimulator({
    matchId: 'retake-five-seconds', teamA: TEAMS_BY_ID.xlg!, teamB: TEAMS_BY_ID.edg!,
    bestOf: 3, mapOrder: ['ascent'], mapDrafts: [{ mapId: 'ascent', startingAttackSide: 'A' }],
    seed: 'retake-five-seconds', roundEndDurationSec: 2,
  });
  sim.skipBuyPhase();
  // Arrange the two survivors only. Time, movement, defuse and settlement use the real loop.
  const frame = sim as unknown as {
    players: LivePlayerState[]; phase: MatchPhase; spikePlanted: boolean; spikeTimerSec: number;
    spikePosition: Point2D; spikeSite: typeof site.site; phaseTimeRemainingSec: number;
  };
  const atk = frame.players.find(p => p.teamSide === 'A')!;
  const def = frame.players.find(p => p.teamSide === 'B')!;
  for (const p of frame.players) {
    p.alive = p === atk || p === def;
    p.hp = p.alive ? 100 : 0;
    p.utilityCharges = {};
    p.hasSpike = false;
  }
  atk.position = { ...map.attackerSpawn };
  def.position = { ...near };
  sim.setPlayerMicroCommand(atk.playerId, 'HOLD_ANGLE');
  return { sim, frame, atk, def };
};

it('a real plant starts the configured fuse and shows the same time in the live announcement', () => {
  const { sim, frame, atk, def } = setup();
  def.position = { ...map.defenderSpawn };
  sim.setPlayerMicroCommand(def.playerId, 'HOLD_ANGLE');
  sim.setPlayerMicroCommand(atk.playerId, 'AUTO');
  atk.position = { ...spike };
  atk.hasSpike = true;
  frame.phaseTimeRemainingSec = 12;
  for (let n = 0; n < 300 && !sim.getSnapshot().round.spikePlanted; n++) sim.stepFixedTick(FIXED_DT);
  const snap = sim.getSnapshot();
  expect(snap.phase).toBe('POST_PLANT');
  expect(snap.round.spikeTimerSec).toBe(SPIKE_DURATION_SEC);
  expect(snap.commentaryFeed.some(row => row.text.includes(SPIKE_DURATION_SEC + ' 秒倒计时'))).toBe(true);
});

it('five seconds of delayed access changes a viable late retake into a real detonation', () => {
  const retake = (delay: number) => {
    const { sim, frame, def } = setup();
    frame.phase = 'POST_PLANT';
    frame.spikePlanted = true;
    frame.spikeSite = site.site;
    frame.spikePosition = { ...spike };
    frame.spikeTimerSec = DEFUSE_DURATION_SEC + 3.5;
    sim.setPlayerMicroCommand(def.playerId, 'HOLD_ANGLE');
    for (let tick = 0; tick < delay / FIXED_DT; tick++) sim.stepFixedTick(FIXED_DT);
    expect(sim.getSnapshot().round.defuseProgress).toBe(0);
    sim.setPlayerMicroCommand(def.playerId, 'AUTO');
    for (let tick = 0; tick < 700 && !sim.getSnapshot().round.roundHistory.length; tick++) {
      sim.stepFixedTick(FIXED_DT);
    }
    return sim.getSnapshot();
  };
  expect(retake(0).round.roundHistory[0]).toMatchObject({ reason: 'SPIKE_DEFUSED', winnerSide: 'B' });
  const delayed = retake(5);
  expect(delayed.round.roundHistory[0]).toMatchObject({ reason: 'SPIKE_DETONATED', winnerSide: 'A' });
  expect(delayed.round.spikeTimerSec).toBe(0);
});

it('a safe carrier starts immediately with 5.6 seconds left but cannot extend an expired round', () => {
  for (const time of [5.6, 3.5]) {
    const {sim,frame,atk,def}=setup();
    def.position={...map.defenderSpawn};
    sim.setPlayerMicroCommand(def.playerId,'HOLD_ANGLE');
    sim.setPlayerMicroCommand(atk.playerId,'AUTO');
    atk.position={...spike};atk.hasSpike=true;
    frame.phaseTimeRemainingSec=time;
    for(let i=0;i<400&&!sim.getSnapshot().round.spikePlanted&&!sim.getSnapshot().round.roundHistory.length;i++)sim.stepFixedTick(FIXED_DT);
    const snap=sim.getSnapshot();
    if(time>4)expect(snap.round.spikePlanted).toBe(true);
    else expect(snap.round.roundHistory[0]).toMatchObject({reason:'TIME_EXPIRED',winnerSide:'B'});
  }
});
