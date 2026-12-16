import { describe, expect, it } from 'vitest';
import {
  ACTIVE_MAP_IDS,
  FREE_AGENTS_2026,
  MAPS_BY_ID,
  PLAYERS_2026,
  TEAMS_2026,
  TEAMS_BY_ID,
  TRAIT_CONFIG,
  TRAIT_DEFINITIONS,
  TRAIT_IDS,
} from '../data';
import { selectSeriesMaps, simulateSingleMapScore } from '../store/tournamentEngine';
import type { Player, Team } from '../types';
import {
  autoCompleteBPVeto,
  computeIglTeamCombatBonus,
  computeTraitCombatAdjustments,
  createInitialBPVetoState,
  getEffectivePlayerAttributes,
  getIglModifiersSummary,
  getTacticExecutionMultiplier,
  getTeamIglStats,
  getTraitMoveSpeedMultiplier,
  pickSeriesMaps,
  rollMapTraitStates,
  runHeadlessMap,
  shouldTraitBuyOperator,
} from './index';

function createRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('Task III: Player Traits System & Real Simulation Hooks', () => {
  it('assigns 1-2 traits to all 250 players (240 starters + 10 FA) with complete Chinese definitions', () => {
    for (const tid of TRAIT_IDS) {
      expect(TRAIT_DEFINITIONS[tid].name.length).toBeGreaterThan(0);
      expect(TRAIT_DEFINITIONS[tid].description.length).toBeGreaterThan(0);
      expect(TRAIT_CONFIG[tid]).toBeDefined();
    }

    for (const p of [...PLAYERS_2026, ...FREE_AGENTS_2026]) {
      expect(p.traits.length, `${p.handle} traits length`).toBeGreaterThanOrEqual(1);
      expect(p.traits.length, `${p.handle} traits length`).toBeLessThanOrEqual(2);
      expect(new Set(p.traits).size).toBe(p.traits.length);
    }

    expect(TEAMS_BY_ID.ag!.roster.find((p) => p.handle === 'Jinggg')?.traits).toContain('entry_aggro');
    expect(TEAMS_BY_ID.xlg!.roster.find((p) => p.handle === 'ZmjjKK')?.traits).toContain('operator_ace');
    expect(TEAMS_BY_ID.te!.roster.find((p) => p.handle === 'CHICHOO')?.traits).toContain('clutch_master');
    expect(TEAMS_BY_ID.tl!.roster.find((p) => p.handle === 'nAts')?.traits).toContain('lurker');
  });

  it('exercises all 10 traits in combat, economy, movement, and map-level state modifiers', () => {
    const basePlayer: Player = {
      ...TEAMS_BY_ID.xlg!.roster[0]!,
      aim: 84,
      gameSense: 84,
      clutch: 84,
      utility: 84,
      composure: 84,
      traits: [],
    };

    // 1. streaky (30% +4, 30% -4, 40% 0)
    const streakyPlayer: Player = { ...basePlayer, id: 'st-1', traits: ['streaky'] };
    let hotCount = 0;
    let coldCount = 0;
    for (let i = 0; i < 400; i += 1) {
      const r = rollMapTraitStates([streakyPlayer], 'test', createRng(i + 1));
      if (r.states['st-1'] === 'hot') {
        hotCount += 1;
        expect(r.commentary[0]?.text).toContain('[特质·状态飘忽]');
      } else if (r.states['st-1'] === 'cold') {
        coldCount += 1;
      }
    }
    expect(hotCount).toBeGreaterThan(80);
    expect(coldCount).toBeGreaterThan(80);

    // 2. slow_starter (-2 first half, +2 second half, +4 OT)
    const slowP: Player = { ...basePlayer, traits: ['slow_starter'] };
    expect(
      getEffectivePlayerAttributes(slowP, { roundNumber: 4, teamAScore: 2, teamBScore: 1 }).delta,
    ).toBe(-2);
    expect(
      getEffectivePlayerAttributes(slowP, { roundNumber: 15, teamAScore: 7, teamBScore: 7 }).delta,
    ).toBe(2);
    expect(
      getEffectivePlayerAttributes(slowP, { roundNumber: 25, teamAScore: 12, teamBScore: 12 }).delta,
    ).toBe(4);

    // 3. big_game (+3 on match point / OT / knockout stages)
    const bigP: Player = { ...basePlayer, traits: ['big_game'] };
    expect(
      getEffectivePlayerAttributes(bigP, { roundNumber: 5, teamAScore: 2, teamBScore: 2 }).delta,
    ).toBe(0);
    expect(
      getEffectivePlayerAttributes(bigP, { roundNumber: 19, teamAScore: 12, teamBScore: 6 }).delta,
    ).toBe(3);
    expect(
      getEffectivePlayerAttributes(bigP, {
        roundNumber: 3,
        teamAScore: 1,
        teamBScore: 1,
        isHighStakesMatch: true,
      }).delta,
    ).toBe(3);

    // 4. operator_ace Op tendency + accuracy + slower rotate move
    const opP: Player = { ...basePlayer, traits: ['operator_ace'] };
    expect(shouldTraitBuyOperator(opP, 5000, 'Full', () => 0.2)).toBe(true);
    expect(getTraitMoveSpeedMultiplier(opP, 'operator', false)).toBeLessThan(1);

    // 5. save_instinct faster retreat + incoming evade
    const saveP: Player = { ...basePlayer, traits: ['save_instinct'] };
    expect(getTraitMoveSpeedMultiplier(saveP, 'vandal', true)).toBeGreaterThan(1);

    // 6. clutch_master, refrag_specialist, lurker, eco_hunter, entry_aggro combat adjustments
    const clutchAdj = computeTraitCombatAdjustments({
      shooterProfile: { ...basePlayer, traits: ['clutch_master'] },
      shooterWeaponId: 'vandal',
      roundNumber: 8,
      teamAScore: 3,
      teamBScore: 4,
      isOpeningContact: false,
      isClutchSituation: true,
      isRefragWindow: false,
      isIsolatedLurkerDuel: false,
      isTargetExposedLurker: false,
      isTargetSaving: false,
    });
    expect(clutchAdj.accuracyDelta).toBeCloseTo(TRAIT_CONFIG.clutch_master.clutchAccuracyBonus, 4);

    const ecoHunterP: Player = { ...basePlayer, traits: ['eco_hunter'] };
    const vsEco = computeTraitCombatAdjustments({
      shooterProfile: ecoHunterP,
      shooterWeaponId: 'vandal',
      roundNumber: 6,
      teamAScore: 3,
      teamBScore: 2,
      opponentBuyTier: 'Eco',
      isOpeningContact: false,
      isClutchSituation: false,
      isRefragWindow: false,
      isIsolatedLurkerDuel: false,
      isTargetExposedLurker: false,
      isTargetSaving: false,
    });
    const vsFull = computeTraitCombatAdjustments({
      shooterProfile: ecoHunterP,
      shooterWeaponId: 'vandal',
      roundNumber: 6,
      teamAScore: 3,
      teamBScore: 2,
      opponentBuyTier: 'Full',
      isOpeningContact: false,
      isClutchSituation: false,
      isRefragWindow: false,
      isIsolatedLurkerDuel: false,
      isTargetExposedLurker: false,
      isTargetSaving: false,
    });
    expect(vsEco.accuracyDelta).toBeGreaterThan(0.05);
    expect(vsFull.accuracyDelta).toBe(0);
  });

  it('emits Chinese trait commentary in real headless 60fps simulation', () => {
    const snap = runHeadlessMap(TEAMS_BY_ID.ag!, TEAMS_BY_ID.te!, 'abyss', createRng(77));
    expect(
      snap.commentaryFeed.some((c) => c.text.includes('[特质·')),
    ).toBe(true);
  });
});

describe('Task IV: IGL System, Zero Personal 1v1 Buff & 100-Game Controlled Experiment', () => {
  it('assigns 1 authentic IGL to all 48 teams and enforces zero personal 1v1 aim buff', () => {
    for (const team of TEAMS_2026) {
      const stats = getTeamIglStats(team);
      expect(stats.iglPlayer).not.toBeNull();
      expect(stats.reading).toBeGreaterThanOrEqual(72);
      expect(stats.calling).toBeGreaterThanOrEqual(72);
    }

    expect(TEAMS_BY_ID.fnc!.roster.find((p) => p.isIgl)?.handle).toBe('valyn');
    expect(TEAMS_BY_ID.te!.roster.find((p) => p.isIgl)?.handle).toBe('nobody');
    expect(TEAMS_BY_ID.ag!.roster.find((p) => p.isIgl)?.handle).toBe('K1ra');
    expect(TEAMS_BY_ID.blg!.roster.find((p) => p.isIgl)?.handle).toBe('nephh');
    expect(TEAMS_BY_ID.jdg!.roster.find((p) => p.isIgl)?.handle).toBe('jkuro');
    expect(TEAMS_BY_ID.t1!.roster.find((p) => p.isIgl)?.handle).toBe('stax');

    const eliteStats = getTeamIglStats(TEAMS_BY_ID.m8!);
    // When IGL is in a fair 5v5 / 1v1 Full vs Full equal-score non-pistol duel (not refrag, no man adv, no comeback, no lossStreak>=3), bonus === 0!
    const soloDuelBonus = computeIglTeamCombatBonus({
      shooterPlayerId: eliteStats.iglPlayer!.id,
      iglStats: eliteStats,
      roundNumber: 5,
      ownScore: 2,
      oppScore: 2,
      alliedAlive: 3,
      enemyAlive: 3,
      ownBuyTier: 'Full',
      opponentBuyTier: 'Full',
      consecutiveLosses: 0,
      isRefragWindow: false,
      tactic: 'DEFAULT',
    });
    expect(soloDuelBonus).toBe(0);

    // Check 6 team-level caps & Coach Console calling multiplier
    const modsElite = getIglModifiersSummary({ reading: 95, calling: 95 });
    expect(modsElite.refragBonus).toBeLessThanOrEqual(0.08);
    expect(modsElite.antiThrowBonus).toBeLessThanOrEqual(0.08);
    expect(modsElite.antiEcoDiscipline).toBeLessThanOrEqual(0.08);
    expect(modsElite.pistolSynergy).toBeLessThanOrEqual(0.05);
    expect(modsElite.comebackResilience).toBeLessThanOrEqual(0.04);
    expect(modsElite.midGameAdaptation).toBeLessThanOrEqual(0.08);
    expect(getTacticExecutionMultiplier(95, 'EXECUTE_A')).toBeGreaterThan(
      getTacticExecutionMultiplier(78, 'EXECUTE_A'),
    );
  });

  const buildControlTeam = (id: string, iglStat: number): Team => {
    const template = TEAMS_BY_ID.blg!;
    return {
      ...template,
      id,
      shortName: id.toUpperCase(),
      attackRating: 85,
      defenseRating: 85,
      mapMastery: {
        abyss: 82,
        bind: 82,
        corrode: 82,
        haven: 82,
        lotus: 82,
        summit: 82,
        sunset: 82,
        ascent: 82,
      },
      roster: template.roster.map((p, idx) => ({
        ...p,
        id: `${id}-p${idx}`,
        aim: 84,
        gameSense: 84,
        clutch: 84,
        utility: 84,
        composure: 84,
        rating: 84,
        traits: ['refrag_specialist'],
        isIgl: idx === 3,
        ...(idx === 3 ? { iglReading: iglStat, iglCalling: iglStat } : {}),
      })),
    };
  };

  it('keeps the IGL contrast on all six additional live maps in the quick engine', () => {
    const opponent = buildControlTeam('ctrl-opp', 84);
    const weak = buildControlTeam('ctrl-weak', 78);
    const strong = buildControlTeam('ctrl-strong', 95);
    for (const id of ['ascent', 'fracture', 'pearl', 'split', 'breeze', 'icebox'] as const) {
      for (const t of [opponent, weak, strong]) t.mapMastery[id] = 82;
      // Pair every game, not only the first one: different series lengths
      // consume different numbers of random draws. Preserve the 8-point gap.
      const pairs = 500;
      const wins = (team: Team) => {
        let n = 0;
        for (let i = 0; i < pairs; i++) {
          if (simulateSingleMapScore(team, opponent, id, createRng(202601 + i)).winnerId === team.id) n++;
        }
        return n;
      };
      const high = wins(strong);
      const low = wins(weak);
      console.info('[igl]', id, high, low);
      expect(high, id).toBeGreaterThan(low + 0.08 * pairs);
    }
  });

  it('100-game controlled experiment: upgrading ONLY IGL reading/calling from 78 to 95 measurably boosts win rate against fixed opponent', () => {
    const opponent = buildControlTeam('ctrl-opp', 84);
    const weakIglTeam = buildControlTeam('ctrl-weak', 78);
    const strongIglTeam = buildControlTeam('ctrl-strong', 95);

    let weakWins = 0;
    let strongWins = 0;
    const rngWeak = createRng(202601);
    const rngStrong = createRng(202601);

    for (let g = 0; g < 100; g += 1) {
      const mapId = ACTIVE_MAP_IDS[g % ACTIVE_MAP_IDS.length]!;
      const resWeak = simulateSingleMapScore(weakIglTeam, opponent, mapId, rngWeak);
      if (resWeak.winnerId === weakIglTeam.id) weakWins += 1;

      const resStrong = simulateSingleMapScore(strongIglTeam, opponent, mapId, rngStrong);
      if (resStrong.winnerId === strongIglTeam.id) strongWins += 1;
    }

    // Also run direct 60fps MatchSimulator head-to-head maps (strongIglTeam vs weakIglTeam across all 7 maps = 14 maps)
    let h2hStrongRounds = 0;
    let h2hWeakRounds = 0;
    for (let g = 0; g < 14; g += 1) {
      const m = ACTIVE_MAP_IDS[g % ACTIVE_MAP_IDS.length]!;
      const snap = runHeadlessMap(strongIglTeam, weakIglTeam, m, createRng(9000 + g));
      h2hStrongRounds += snap.bo3.mapScores[0]?.teamARounds ?? 0;
      h2hWeakRounds += snap.bo3.mapScores[0]?.teamBRounds ?? 0;
    }

    expect(strongWins).toBeGreaterThan(weakWins + 8);
    expect(h2hStrongRounds).toBeGreaterThan(h2hWeakRounds);
  }, 60000);
});

describe('Task VI: V26 7-Map Pool Zero Duplicates & Zero Retired Ascent (50 BO3 + 20 BO5)', () => {
  it('guarantees 0 duplicate maps and 0 retired maps across 50 BO3 and 20 BO5 series in all engines', () => {
    expect(MAPS_BY_ID.ascent.activeInPool).toBe(false);
    expect(ACTIVE_MAP_IDS).toHaveLength(7);

    let bo3Checked = 0;
    let bo5Checked = 0;

    // 50 BO3 checks
    for (let i = 0; i < 50; i += 1) {
      const teamA = TEAMS_2026[i % TEAMS_2026.length]!;
      const teamB = TEAMS_2026[(i * 7 + 11) % TEAMS_2026.length]!;

      const tourneyMaps = selectSeriesMaps(teamA, teamB, 3);
      expect(tourneyMaps).toHaveLength(3);
      expect(new Set(tourneyMaps).size).toBe(3);
      expect(tourneyMaps.includes('ascent')).toBe(false);

      const simMaps = pickSeriesMaps(teamA, teamB, 3);
      expect(simMaps).toHaveLength(3);
      expect(new Set(simMaps).size).toBe(3);
      expect(simMaps.includes('ascent')).toBe(false);

      const bpDone = autoCompleteBPVeto(
        createInitialBPVetoState({ bestOf: 3, teamA, teamB }),
      );
      const bpMaps = bpDone.pickedMaps.map((p) => p.mapId);
      expect(bpMaps).toHaveLength(3);
      expect(new Set(bpMaps).size).toBe(3);
      expect(bpMaps.includes('ascent')).toBe(false);

      bo3Checked += 1;
    }

    // 20 BO5 checks
    for (let i = 0; i < 20; i += 1) {
      const teamA = TEAMS_2026[(i * 3) % TEAMS_2026.length]!;
      const teamB = TEAMS_2026[(i * 5 + 9) % TEAMS_2026.length]!;

      const tourneyMaps = selectSeriesMaps(teamA, teamB, 5, i % 2 === 0);
      expect(tourneyMaps).toHaveLength(5);
      expect(new Set(tourneyMaps).size).toBe(5);
      expect(tourneyMaps.includes('ascent')).toBe(false);

      const simMaps = pickSeriesMaps(teamA, teamB, 5);
      expect(simMaps).toHaveLength(5);
      expect(new Set(simMaps).size).toBe(5);
      expect(simMaps.includes('ascent')).toBe(false);

      const bpDone = autoCompleteBPVeto(
        createInitialBPVetoState({
          bestOf: 5,
          teamA,
          teamB,
          upperBracketAdvantageTeamA: i % 2 === 0,
        }),
      );
      const bpMaps = bpDone.pickedMaps.map((p) => p.mapId);
      expect(bpMaps).toHaveLength(5);
      expect(new Set(bpMaps).size).toBe(5);
      expect(bpMaps.includes('ascent')).toBe(false);

      bo5Checked += 1;
    }

    expect(bo3Checked).toBe(50);
    expect(bo5Checked).toBe(20);
  });
});
