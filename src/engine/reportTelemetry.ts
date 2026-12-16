import { createSeededRng } from './SeededRng';
import { compareCombatPlayers, killCombatPoints } from './CombatScore';
import type { MapReportPlayer, MapReportStats, PlayerRole, Team, TeamSide } from '../types';

// Estimated opportunities, not bonus points. A role shifts involvement by only
// two OVR points either way; a high-rated support can still lead the scoreboard.
const roleOffset: Record<PlayerRole, number> = {
  Duelist: 2, Controller: -2, Initiator: -2, Sentinel: 0, Flex: 0,
};
type QuickRow = Required<Omit<MapReportPlayer, 'clutchesWon'>> & { aim: number; weight: number };
function rows(team: Team): QuickRow[] {
  return team.roster.map(player => ({
    playerId: player.id, aim: player.aim, roundsPlayed: 0, kills: 0, deaths: 0, assists: 0,
    // Smooth odds: +10 OVR is ~1.42x at equal aim, not an abrupt rank jump.
    weight: Math.exp(0.035 * (player.rating + roleOffset[player.role]) + 0.005 * player.aim),
    damageDealt: 0, shotHits: 0, headshotHits: 0, firstKills: 0, firstDeaths: 0, acsPoints: 0,
  }));
}

/** Sidecar for newly generated rounds. Never receives the RNG that decides scores or balance. */
export function quickReport(teamA: Team, teamB: Team, seed: string) {
  const rng = createSeededRng(seed), rosters = { A: rows(teamA), B: rows(teamB) };
  const players = [...rosters.A, ...rosters.B];
  const draw = (n: number) => Math.floor(rng() * n);
  const pick = (list: QuickRow[]) => list[draw(list.length)]!;
  function addHit(player: QuickRow, damage: number, head = false) {
    player.shotHits++;
    if (head) player.headshotHits++;
    player.damageDealt += damage;
    player.acsPoints += damage;
  }
  function round(winner: TeamSide) {
    const loser = winner === 'A' ? 'B' : 'A';
    const alive = { A: [...rosters.A], B: [...rosters.B] };
    // More contested rounds: 4.44 + 2.50 expected eliminations in a 5v5,
    // still allowing a clean win or an objective win with opponents alive.
    const target = {
      [winner]: Math.min(alive[loser].length, 3 + Math.max(draw(3), draw(3))),
      [loser]: Math.min(Math.max(0, alive[winner].length - 1), Math.max(draw(5), draw(4))),
    } as Record<TeamSide, number>;
    const kills = new Map<string, number>();
    let first = true;
    for (const player of players) player.roundsPlayed++;
    while ((target.A > 0 && alive.A.length && alive.B.length) ||
           (target.B > 0 && alive.B.length && alive.A.length)) {
      const side = !target.A ? 'B' : !target.B || rng() < 0.52 ? 'A' : 'B';
      const enemy = side === 'A' ? 'B' : 'A';
      // If a wipe is due, leave its last elimination until all return kills have resolved.
      if (alive[enemy].length === 1 && target[enemy] > 0) {
        const [shooter, victim] = select(enemy, side);
        settle(enemy, side, shooter, victim);
      } else {
        const [shooter, victim] = select(side, enemy);
        settle(side, enemy, shooter, victim);
      }
    }
    // Non-lethal contact on survivors. No phantom assists or deaths.
    for (const side of ['A', 'B'] as const) {
      const enemy = side === 'A' ? 'B' : 'A';
      for (let i = 0; i < alive[enemy].length; i++) {
        if (alive[side].length && rng() < 0.45) addHit(pick(alive[side]), 12 + Math.floor(rng() * 48));
      }
    }
    function select(side: TeamSide, enemy: TeamSide): [QuickRow, QuickRow] {
      const candidates = alive[side];
      let ticket = rng() * candidates.reduce((sum, p) => sum + p.weight, 0);
      const shooter = candidates.find(p => (ticket -= p.weight) < 0) ?? candidates.at(-1)!;
      return [shooter, pick(alive[enemy])];
    }
    function settle(side: TeamSide, enemy: TeamSide, shooter: QuickRow, victim: QuickRow) {
      const hp = 100 + (rng() < 0.7 ? 50 : 25);
      const helpers = alive[side].filter(p => p !== shooter);
      const assist = helpers.length && rng() < 0.36 ? pick(helpers) : undefined;
      const chipped = assist ? 50 + Math.floor(rng() * 20) : 0;
      if (assist) {
        assist.assists++;
        addHit(assist, chipped);
      }
      const head = rng() < 0.20 + Math.max(0, shooter.aim - 70) / 170;
      if (!head) addHit(shooter, Math.floor((hp - chipped) / 3));
      addHit(shooter, hp - chipped - (head ? 0 : Math.floor((hp - chipped) / 3)), head);
      shooter.acsPoints += killCombatPoints(alive[enemy].length, kills.get(shooter.playerId) ?? 0);
      kills.set(shooter.playerId, (kills.get(shooter.playerId) ?? 0) + 1);
      shooter.kills++;
      victim.deaths++;
      if (first) {
        shooter.firstKills++;
        victim.firstDeaths++;
        first = false;
      }
      alive[enemy].splice(alive[enemy].indexOf(victim), 1);
      target[side]--;
    }
  }
  return {
    round,
    winnerMvp(side: TeamSide) {
      return rosters[side].map(p => ({ ...p, acsRounds: p.roundsPlayed }))
        .sort(compareCombatPlayers)[0]?.playerId ?? '';
    },
    finish: (): MapReportStats => ({
      source: 'quick',
      players: players.map(({ aim: _aim, weight: _weight, ...player }) => player),
    }),
  };
}
