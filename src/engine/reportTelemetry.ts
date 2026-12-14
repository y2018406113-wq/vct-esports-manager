import type { MapReportPlayer, MapReportStats, Team, TeamSide } from '../types';

/** ACS kill component. Damage and (when recorded) non-damage assists are additive. */
export function killCombatPoints(enemiesAliveBefore: number, previousRoundKills: number) {
  return 150 - 20 * (5 - Math.max(1, Math.min(5, enemiesAliveBefore))) + (previousRoundKills > 0 ? 50 : 0);
}

function reportRng(seed: string) {
  let state = 2166136261;
  for (let i = 0; i < seed.length; i++) state = Math.imul(state ^ seed.charCodeAt(i), 16777619);
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let x = Math.imul(state ^ (state >>> 15), state | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

type QuickRow = Required<MapReportPlayer> & { aim: number };
function rows(team: Team): QuickRow[] {
  return team.roster.map(player => ({
    playerId: player.id, aim: player.aim, roundsPlayed: 0, kills: 0, deaths: 0, assists: 0,
    damageDealt: 0, shotHits: 0, headshotHits: 0, firstKills: 0, firstDeaths: 0, acsPoints: 0,
  }));
}

/** Sidecar for newly generated rounds. Never receives the RNG that decides scores or balance. */
export function quickReport(teamA: Team, teamB: Team, seed: string) {
  const rng = reportRng(seed), rosters = { A: rows(teamA), B: rows(teamB) };
  const players = [...rosters.A, ...rosters.B];
  const pick = <T,>(list: T[]) => list[Math.floor(rng() * list.length)]!;
  function addHit(player: QuickRow, damage: number, head = false) {
    player.shotHits++;
    if (head) player.headshotHits++;
    player.damageDealt += damage;
    player.acsPoints += damage;
  }
  function round(winner: TeamSide) {
    const loser = winner === 'A' ? 'B' : 'A';
    const alive = { A: [...rosters.A], B: [...rosters.B] };
    const target = {
      [winner]: Math.min(alive[loser].length, 3 + Math.floor(rng() * 3)),
      [loser]: Math.min(Math.max(0, alive[winner].length - 1), Math.floor(rng() * 5)),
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
      const a = pick(alive[side]), b = pick(alive[side]);
      return [rng() < 0.66 && a.aim < b.aim ? b : a, pick(alive[enemy])];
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
    finish: (): MapReportStats => ({
      source: 'quick',
      players: players.map(({ aim: _aim, ...player }) => player),
    }),
  };
}
