import { describe, expect, it } from 'vitest';
import { MAPS_BY_ID, TEAMS_2026 } from '../data';
import type { KillFeedEvent, LivePlayerState, RoundHistoryEntry } from '../types';
import {
  HighlightRecorder,
  formatHighlightBadgeLabel,
  interpolateReplayFrame,
  type ReplayFrame,
} from './HighlightRecorder';
import type { SimulationSnapshot } from './SimulationLoop';

function makeMockPlayers(): LivePlayerState[] {
  const teamA = TEAMS_2026[0]!;
  const teamB = TEAMS_2026[1]!;
  const players: LivePlayerState[] = [];

  for (let i = 0; i < 5; i++) {
    const pA = teamA.roster[i]!;
    players.push({
      playerId: pA.id,
      handle: pA.handle,
      teamSide: 'A',
      agentId: pA.agentPool[0] ?? 'jett',
      hp: 100,
      armor: 50,
      credits: 3900,
      alive: true,
      kills: 0,
      deaths: 0,
      assists: 0,
      weaponId: 'vandal',
      hasSpike: i === 0,
      ultPoints: 3,
      maxUltPoints: 7,
      position: { x: 200 + i * 20, y: 200 + i * 10 },
      facingRad: 0,
      microCommand: 'AUTO',
    });
  }

  for (let i = 0; i < 5; i++) {
    const pB = teamB.roster[i]!;
    players.push({
      playerId: pB.id,
      handle: pB.handle,
      teamSide: 'B',
      agentId: pB.agentPool[0] ?? 'omen',
      hp: 100,
      armor: 50,
      credits: 3900,
      alive: true,
      kills: 0,
      deaths: 0,
      assists: 0,
      weaponId: 'phantom',
      hasSpike: false,
      ultPoints: 2,
      maxUltPoints: 7,
      position: { x: 750 - i * 20, y: 750 - i * 10 },
      facingRad: Math.PI,
      microCommand: 'AUTO',
    });
  }

  return players;
}

function makeSnapshot(overrides: {
  matchId?: string;
  mapIndex?: number;
  roundNumber?: number;
  half?: 1 | 2 | 'OT';
  phase?: SimulationSnapshot['phase'];
  roundElapsedSec?: number;
  players?: LivePlayerState[];
  killFeed?: KillFeedEvent[];
  roundHistory?: RoundHistoryEntry[];
  lastRoundBanner?: SimulationSnapshot['lastRoundBanner'];
  teamARounds?: number;
  teamBRounds?: number;
}): SimulationSnapshot {
  const teamA = TEAMS_2026[0]!;
  const teamB = TEAMS_2026[1]!;
  const map = MAPS_BY_ID.haven;
  const players = overrides.players ?? makeMockPlayers();
  const playersById: Record<string, LivePlayerState> = {};
  for (const p of players) {
    playersById[p.playerId] = p;
  }

  return {
    matchId: overrides.matchId ?? 'test-match-1',
    teamA,
    teamB,
    controlledSide: 'A',
    initialAttackingSide: 'A',
    map,
    phase: overrides.phase ?? 'LIVE_ROUND',
    simSpeed: 1,
    paused: false,
    povPlayerId: players[0]?.playerId ?? null,
    manualPovOverride: false,
    coachBuyOrder: 'AUTO',
    nextRoundBuyOrder: 'AUTO',
    teamTactic: 'DEFAULT',
    timeout: {
      teamATimeoutsLeft: 2,
      teamBTimeoutsLeft: 2,
      activeTimeoutTeam: null,
      selectedBuff: null,
      remainingPauseSec: 0,
    },
    tacticalMarkers: [],
    bo3: {
      seriesId: overrides.matchId ?? 'test-match-1',
      bestOf: 3,
      currentMapIndex: overrides.mapIndex ?? 0,
      mapOrder: ['haven', 'bind', 'sunset'],
      teamAMapsWon: 0,
      teamBMapsWon: 0,
      mapScores: [],
    },
    round: {
      roundNumber: overrides.roundNumber ?? 1,
      half: overrides.half ?? 1,
      attackingSide: 'A',
      phaseTimeRemainingSec: 80,
      roundElapsedSec: overrides.roundElapsedSec ?? 0,
      spikePlanted: false,
      spikeSite: null,
      spikePosition: null,
      spikeTimerSec: 45,
      winProbabilityTeamA: 0.5,
      roundHistory: overrides.roundHistory ?? [],
      clutchState: null,
    },
    teamARounds: overrides.teamARounds ?? 0,
    teamBRounds: overrides.teamBRounds ?? 0,
    players,
    playersById,
    activeUtilities: [],
    droppedWeapons: [],
    killFeed: overrides.killFeed ?? [],
    commentaryFeed: [],
    tracers: [],
    damagePopups: [],
    telestratorRoutes: [],
    lastRoundBanner: overrides.lastRoundBanner ?? null,
    seriesTotals: [],
    mapScoreRecords: [],
    heatmapPoints: [],
  };
}

function makeKill(
  id: string,
  roundNumber: number,
  timestampSec: number,
  killer: LivePlayerState,
  victim: LivePlayerState,
): KillFeedEvent {
  return {
    id,
    roundNumber,
    timestampSec,
    killerId: killer.playerId,
    killerHandle: killer.handle,
    killerSide: killer.teamSide,
    victimId: victim.playerId,
    victimHandle: victim.handle,
    victimSide: victim.teamSide,
    weaponId: killer.weaponId,
    headshot: true,
    throughSmoke: false,
    killerAgentId: killer.agentId,
    victimAgentId: victim.agentId,
    killPosition: { ...killer.position },
    victimPosition: { ...victim.position },
  };
}

describe('HighlightRecorder', () => {
  it('records an ACE when one player gets 5 kills in a round without mutating snapshots', () => {
    const recorder = new HighlightRecorder();
    const players = makeMockPlayers();
    const hero = players[0]!;
    const enemies = players.filter((p) => p.teamSide === 'B');
    const killFeed: KillFeedEvent[] = [];

    const startSnap = makeSnapshot({ players, roundElapsedSec: 1.0 });
    const originalX = startSnap.players[0]!.position.x;
    recorder.observe(startSnap);

    for (let i = 0; i < 5; i++) {
      const victim = enemies[i]!;
      victim.alive = false;
      victim.hp = 0;
      killFeed.unshift(makeKill(`k-${i}`, 1, 5 + i * 3, hero, victim));
      recorder.observe(
        makeSnapshot({
          players,
          roundElapsedSec: 5 + i * 3,
          killFeed: [...killFeed],
        }),
      );
    }

    const emitted = recorder.observe(
      makeSnapshot({
        players,
        phase: 'ROUND_END',
        roundElapsedSec: 20,
        killFeed: [...killFeed],
        teamARounds: 1,
        roundHistory: [
          {
            roundNumber: 1,
            winnerSide: 'A',
            reason: 'ELIMINATION',
            teamABuyTier: 'Full',
            teamBBuyTier: 'Full',
          },
        ],
        lastRoundBanner: {
          roundNumber: 1,
          winnerSide: 'A',
          winnerShortName: TEAMS_2026[0]!.shortName,
          reason: 'ELIMINATION',
          badge: 'ACE',
        },
      }),
    );

    expect(startSnap.players[0]!.position.x).toBe(originalX);
    expect(emitted).toHaveLength(1);
    expect(emitted[0]!.type).toBe('ACE');
    expect(emitted[0]!.heroPlayerId).toBe(hero.playerId);
    expect(emitted[0]!.heroKills).toHaveLength(5);
    expect(formatHighlightBadgeLabel(emitted[0]!.type)).toBe('五杀 ACE');
  });

  it('records a 1v3 clutch with peak enemy count when sole survivor wins the round', () => {
    const recorder = new HighlightRecorder();
    const players = makeMockPlayers();
    const teamA = players.filter((p) => p.teamSide === 'A');
    const teamB = players.filter((p) => p.teamSide === 'B');
    const hero = teamA[0]!;
    const killFeed: KillFeedEvent[] = [];

    // Initial 5v5
    recorder.observe(makeSnapshot({ players, roundElapsedSec: 2 }));

    // 4 teammates die, 2 enemies die -> 1v3 clutch begins
    for (let i = 1; i < 5; i++) {
      teamA[i]!.alive = false;
      teamA[i]!.hp = 0;
    }
    teamB[0]!.alive = false;
    teamB[1]!.alive = false;
    recorder.observe(makeSnapshot({ players, roundElapsedSec: 12 }));

    // Hero kills remaining 3 enemies one by one (1v3 -> 1v2 -> 1v1 -> win)
    for (let i = 2; i < 5; i++) {
      const victim = teamB[i]!;
      victim.alive = false;
      victim.hp = 0;
      killFeed.unshift(makeKill(`cl-${i}`, 1, 15 + i * 2, hero, victim));
      recorder.observe(
        makeSnapshot({
          players,
          roundElapsedSec: 15 + i * 2,
          killFeed: [...killFeed],
        }),
      );
    }

    const emitted = recorder.observe(
      makeSnapshot({
        players,
        phase: 'ROUND_END',
        roundElapsedSec: 25,
        killFeed: [...killFeed],
        teamARounds: 1,
        roundHistory: [
          {
            roundNumber: 1,
            winnerSide: 'A',
            reason: 'ELIMINATION',
            teamABuyTier: 'Full',
            teamBBuyTier: 'Full',
          },
        ],
      }),
    );

    expect(emitted).toHaveLength(1);
    expect(emitted[0]!.type).toBe('CLUTCH');
    expect(emitted[0]!.clutchVsCount).toBe(3);
    expect(
      formatHighlightBadgeLabel(emitted[0]!.type, emitted[0]!.clutchVsCount),
    ).toBe('1v3 残局');
  });

  it('does NOT record a clutch when the 1v3 player loses the round or in a 1v1', () => {
    const recorder = new HighlightRecorder();
    const players = makeMockPlayers();
    const teamA = players.filter((p) => p.teamSide === 'A');
    const teamB = players.filter((p) => p.teamSide === 'B');

    recorder.observe(makeSnapshot({ players, roundElapsedSec: 2 }));
    for (let i = 1; i < 5; i++) teamA[i]!.alive = false;
    teamB[0]!.alive = false;
    teamB[1]!.alive = false;
    // 1v3 active
    recorder.observe(makeSnapshot({ players, roundElapsedSec: 10 }));
    // Lone survivor dies -> Team B wins
    teamA[0]!.alive = false;
    const emitted = recorder.observe(
      makeSnapshot({
        players,
        phase: 'ROUND_END',
        roundElapsedSec: 14,
        teamBRounds: 1,
        roundHistory: [
          {
            roundNumber: 1,
            winnerSide: 'B',
            reason: 'ELIMINATION',
            teamABuyTier: 'Full',
            teamBBuyTier: 'Full',
          },
        ],
      }),
    );

    expect(emitted).toHaveLength(0);
    expect(recorder.getHighlights()).toHaveLength(0);
  });

  it('merges ACE + 1vX clutch for the same player into ACE_CLUTCH', () => {
    const recorder = new HighlightRecorder();
    const players = makeMockPlayers();
    const teamA = players.filter((p) => p.teamSide === 'A');
    const teamB = players.filter((p) => p.teamSide === 'B');
    const hero = teamA[0]!;
    const killFeed: KillFeedEvent[] = [];

    recorder.observe(makeSnapshot({ players, roundElapsedSec: 1 }));

    // Hero gets 2 kills early
    for (let i = 0; i < 2; i++) {
      teamB[i]!.alive = false;
      killFeed.unshift(makeKill(`early-${i}`, 1, 4 + i, hero, teamB[i]!));
    }
    // 4 teammates fall -> 1v3
    for (let i = 1; i < 5; i++) teamA[i]!.alive = false;
    recorder.observe(
      makeSnapshot({ players, roundElapsedSec: 10, killFeed: [...killFeed] }),
    );

    // Hero cleans up remaining 3 -> 5 kills + 1v3 clutch
    for (let i = 2; i < 5; i++) {
      teamB[i]!.alive = false;
      killFeed.unshift(makeKill(`late-${i}`, 1, 14 + i, hero, teamB[i]!));
      recorder.observe(
        makeSnapshot({
          players,
          roundElapsedSec: 14 + i,
          killFeed: [...killFeed],
        }),
      );
    }

    const emitted = recorder.observe(
      makeSnapshot({
        players,
        phase: 'ROUND_END',
        roundElapsedSec: 22,
        killFeed: [...killFeed],
        roundHistory: [
          {
            roundNumber: 1,
            winnerSide: 'A',
            reason: 'ELIMINATION',
            teamABuyTier: 'Full',
            teamBBuyTier: 'Full',
          },
        ],
      }),
    );

    expect(emitted).toHaveLength(1);
    expect(emitted[0]!.type).toBe('ACE_CLUTCH');
    expect(emitted[0]!.clutchVsCount).toBe(3);
    expect(
      formatHighlightBadgeLabel(emitted[0]!.type, emitted[0]!.clutchVsCount),
    ).toBe('五杀 · 1v3 残局');
  });

  it('supports multiple qualifying players in the same round and overtime rounds', () => {
    const recorder = new HighlightRecorder();
    const players = makeMockPlayers();
    const teamA = players.filter((p) => p.teamSide === 'A');
    const teamB = players.filter((p) => p.teamSide === 'B');
    const acePlayer = teamA[0]!;
    const clutchPlayer = teamB[4]!;
    const killFeed: KillFeedEvent[] = [];

    // Overtime round 25
    recorder.observe(
      makeSnapshot({
        players,
        roundNumber: 25,
        half: 'OT',
        roundElapsedSec: 1,
      }),
    );

    // Ace player kills 4 of Team B -> Team B's last player is in 1v5 post-plant
    for (let i = 0; i < 4; i++) {
      teamB[i]!.alive = false;
      killFeed.unshift(makeKill(`ot-${i}`, 25, 6 + i, acePlayer, teamB[i]!));
    }
    recorder.observe(
      makeSnapshot({
        players,
        roundNumber: 25,
        half: 'OT',
        phase: 'POST_PLANT',
        roundElapsedSec: 12,
        killFeed: [...killFeed],
      }),
    );

    // Ace player kills the 5th enemy just before spike detonates -> Team B wins by SPIKE_DETONATED
    clutchPlayer.alive = false;
    killFeed.unshift(makeKill('ot-4', 25, 16, acePlayer, clutchPlayer));
    recorder.observe(
      makeSnapshot({
        players,
        roundNumber: 25,
        half: 'OT',
        phase: 'POST_PLANT',
        roundElapsedSec: 16,
        killFeed: [...killFeed],
      }),
    );

    const emitted = recorder.observe(
      makeSnapshot({
        players,
        roundNumber: 25,
        half: 'OT',
        phase: 'ROUND_END',
        roundElapsedSec: 17,
        killFeed: [...killFeed],
        roundHistory: [
          {
            roundNumber: 25,
            winnerSide: 'B',
            reason: 'SPIKE_DETONATED',
            teamABuyTier: 'Full',
            teamBBuyTier: 'Full',
          },
        ],
      }),
    );

    expect(emitted).toHaveLength(2);
    expect(emitted.every((c) => c.half === 'OT' && c.roundNumber === 25)).toBe(
      true,
    );
    expect(emitted[0]!.frames).toBe(emitted[1]!.frames);
    expect(emitted.some((c) => c.type === 'ACE')).toBe(true);
    expect(
      emitted.some((c) => c.type === 'CLUTCH' && c.clutchVsCount === 5),
    ).toBe(true);
  });

  it('smoothly interpolates player coordinates between recorded frames', () => {
    const p1 = makeMockPlayers();
    const p2 = makeMockPlayers();
    p1[0]!.position = { x: 100, y: 200 };
    p2[0]!.position = { x: 200, y: 400 };

    const frames: ReplayFrame[] = [
      {
        roundElapsedSec: 0,
        phase: 'LIVE_ROUND',
        phaseTimeRemainingSec: 100,
        spikePlanted: false,
        spikePosition: null,
        spikeTimerSec: 45,
        defuseProgress: 0,
        isFakeDefuse: false,
        players: p1,
        activeUtilities: [],
        droppedWeapons: [],
        tracers: [],
        damagePopups: [],
      },
      {
        roundElapsedSec: 2,
        phase: 'LIVE_ROUND',
        phaseTimeRemainingSec: 98,
        spikePlanted: false,
        spikePosition: null,
        spikeTimerSec: 45,
        defuseProgress: 0,
        isFakeDefuse: false,
        players: p2,
        activeUtilities: [],
        droppedWeapons: [],
        tracers: [],
        damagePopups: [],
      },
    ];

    const mid = interpolateReplayFrame(frames, 1);
    expect(mid).not.toBeNull();
    expect(mid!.players[0]!.position.x).toBeCloseTo(150);
    expect(mid!.players[0]!.position.y).toBeCloseTo(300);
  });
});