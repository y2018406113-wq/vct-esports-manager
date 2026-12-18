import { beforeEach, describe, expect, it } from 'vitest';
import { TEAMS_2026 } from '../data';
import type { CareerSaveSnapshot, PlayerTraitId } from '../types';
import {
  applyMoraleModifiersToPlayer,
  computeMoraleAttributeModifiers,
  resolveTeamMoraleModifiers,
  setMoraleModifierProvider,
} from '../engine/MoraleModifiers';
import {
  MORALE_RULES,
  applyMoraleAfterMatch,
  applyWeeklyMoraleRegression,
  computeMatchPerformance,
  createClubhouseForRoster,
  createDefaultPlayerMorale,
  deriveTeamChemistry,
  normalizeClubhouseState,
  pickTopLockerRoomChanges,
  resetClubhouseForNewSeason,
  celebrateTitle,
  type MoraleMatchInput,
  type MoraleRosterMember,
} from './moraleSystem';
import { saveCareerSnapshot, useCareerStore } from './index';

function member(
  id: string,
  rating: number,
  traits: PlayerTraitId[] = [],
): MoraleRosterMember {
  return { id, handle: id.toUpperCase(), rating, traits };
}

const BASE_ROSTER: MoraleRosterMember[] = [
  member('p1', 95),
  member('p2', 90),
  member('p3', 85),
  member('p4', 80),
  member('p5', 75),
];

function makeInput(overrides: Partial<MoraleMatchInput> = {}): MoraleMatchInput {
  return {
    matchId: 'm1',
    teamId: 'xlg',
    roster: BASE_ROSTER,
    playedPlayerIds: BASE_ROSTER.map((m) => m.id),
    won: true,
    isPlayoffOrInternational: false,
    wentToDecider: false,
    hadOvertime: false,
    rounds: 50,
    performances: [],
    now: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('moraleSystem 赛后结算规则', () => {
  it('胜负：获胜全队出场选手 +3，落败 -3', () => {
    const club = createClubhouseForRoster('xlg', BASE_ROSTER);

    const win = applyMoraleAfterMatch(club, makeInput({ won: true }));
    for (const change of win.report.changes) {
      expect(change.moraleDelta).toBe(3);
      expect(change.moraleAfter).toBe(73);
    }

    const loss = applyMoraleAfterMatch(club, makeInput({ won: false }));
    for (const change of loss.report.changes) {
      expect(change.moraleDelta).toBe(-3);
      expect(change.moraleAfter).toBe(67);
    }
  });

  it('连胜/连败：达到 3 场后额外 ±2', () => {
    let club = createClubhouseForRoster('xlg', BASE_ROSTER);

    club = applyMoraleAfterMatch(club, makeInput({ won: true })).clubhouse;
    expect(club.teams.xlg?.winStreak).toBe(1);
    club = applyMoraleAfterMatch(club, makeInput({ won: true })).clubhouse;
    expect(club.teams.xlg?.winStreak).toBe(2);

    const third = applyMoraleAfterMatch(club, makeInput({ won: true }));
    expect(third.clubhouse.teams.xlg?.winStreak).toBe(3);
    for (const change of third.report.changes) {
      expect(change.moraleDelta).toBe(5); // +3 胜场 +2 连胜
      expect(change.reasons.some((r) => r.includes('3 连胜'))).toBe(true);
    }

    // 连败同理
    let losing = createClubhouseForRoster('xlg', BASE_ROSTER);
    losing = applyMoraleAfterMatch(losing, makeInput({ won: false })).clubhouse;
    losing = applyMoraleAfterMatch(losing, makeInput({ won: false })).clubhouse;
    const thirdLoss = applyMoraleAfterMatch(losing, makeInput({ won: false }));
    for (const change of thirdLoss.report.changes) {
      expect(change.moraleDelta).toBe(-5);
    }
    expect(thirdLoss.clubhouse.teams.xlg?.lossStreak).toBe(3);
    expect(thirdLoss.clubhouse.teams.xlg?.winStreak).toBe(0);
  });

  it('板凳：连续 2 场未出场后每场扣士气，核心选手扣得更多', () => {
    const roster = [...BASE_ROSTER, member('p6', 70)];
    const played = BASE_ROSTER.map((m) => m.id);
    const club = createClubhouseForRoster('xlg', roster);

    // 第 1 场未出场：尚未触发
    const first = applyMoraleAfterMatch(
      club,
      makeInput({ roster, playedPlayerIds: played }),
    );
    expect(first.clubhouse.players.p6?.consecutiveBench).toBe(1);
    expect(first.clubhouse.players.p6?.morale).toBe(70);

    // 第 2 场未出场：普通选手 -2
    const second = applyMoraleAfterMatch(
      first.clubhouse,
      makeInput({ roster, playedPlayerIds: played }),
    );
    expect(second.clubhouse.players.p6?.morale).toBe(68);
    expect(second.clubhouse.players.p6?.consecutiveStarts).toBe(0);
    const benchChange = second.report.changes.find((c) => c.playerId === 'p6');
    expect(benchChange?.reasons.some((r) => r.includes('未出场'))).toBe(true);

    // 核心选手（rating 队内前 5）坐板凳：-3
    const coreRoster = [member('p1', 99), ...BASE_ROSTER.slice(1), member('p6', 60)];
    const corePlayed = coreRoster.slice(1).map((m) => m.id);
    let coreClub = createClubhouseForRoster('xlg', coreRoster);
    coreClub = applyMoraleAfterMatch(
      coreClub,
      makeInput({ roster: coreRoster, playedPlayerIds: corePlayed }),
    ).clubhouse;
    const coreSecond = applyMoraleAfterMatch(
      coreClub,
      makeInput({ roster: coreRoster, playedPlayerIds: corePlayed }),
    );
    expect(coreSecond.clubhouse.players.p1?.morale).toBe(67);
    expect(
      coreSecond.report.changes
        .find((c) => c.playerId === 'p1')
        ?.reasons.some((r) => r.includes('核心选手')),
    ).toBe(true);
  });

  it('特性联动：big_game 大赛获胜收益 ×1.5', () => {
    const roster = [member('p1', 95, ['big_game']), ...BASE_ROSTER.slice(1)];
    const club = createClubhouseForRoster('xlg', roster);

    const regular = applyMoraleAfterMatch(
      club,
      makeInput({ roster, isPlayoffOrInternational: false }),
    );
    expect(regular.clubhouse.players.p1?.morale).toBe(73);

    const playoff = applyMoraleAfterMatch(
      club,
      makeInput({ roster, isPlayoffOrInternational: true }),
    );
    expect(playoff.clubhouse.players.p1?.morale).toBe(74.5);
    expect(
      playoff.report.changes.find((c) => c.playerId === 'p1')?.reasons,
    ).toContain('大心脏：大赛获胜收益 ×1.5');
  });

  it('特性联动：clutch_master 决胜图/加时获胜额外 +2', () => {
    const roster = [member('p1', 95, ['clutch_master']), ...BASE_ROSTER.slice(1)];
    const club = createClubhouseForRoster('xlg', roster);

    const normal = applyMoraleAfterMatch(club, makeInput({ roster }));
    expect(normal.clubhouse.players.p1?.morale).toBe(73);

    const decider = applyMoraleAfterMatch(
      club,
      makeInput({ roster, wentToDecider: true }),
    );
    expect(decider.clubhouse.players.p1?.morale).toBe(75);

    const overtime = applyMoraleAfterMatch(
      club,
      makeInput({ roster, hadOvertime: true }),
    );
    expect(overtime.clubhouse.players.p1?.morale).toBe(75);

    // 落败不触发
    const lost = applyMoraleAfterMatch(
      club,
      makeInput({ roster, won: false, wentToDecider: true }),
    );
    expect(lost.clubhouse.players.p1?.morale).toBe(67);
  });

  it('特性联动：streaky 状态波动 ×1.5、slow_starter 赛季前 3 场减半', () => {
    const perf = [{ playerId: 'p1', kills: 20, deaths: 10 }];
    // 净击杀 10 / 50 回合 => 表现分 80
    expect(computeMatchPerformance(20, 10, 50)).toBe(80);

    const seeded = (traits: PlayerTraitId[], appearances: number) => {
      const roster = [member('p1', 95, traits), ...BASE_ROSTER.slice(1)];
      const club = createClubhouseForRoster('xlg', roster);
      club.players.p1 = {
        ...createDefaultPlayerMorale(),
        seasonPerfSum: 60 * appearances,
        seasonAppearances: appearances,
      };
      return applyMoraleAfterMatch(
        club,
        makeInput({ roster, performances: perf }),
      );
    };

    // 基线 60，表现 80 => 原始 20 * 0.15 = 3（封顶 ±3）
    const plain = seeded([], 3);
    expect(plain.report.changes.find((c) => c.playerId === 'p1')?.formDelta).toBe(3);

    const streaky = seeded(['streaky'], 3);
    expect(streaky.report.changes.find((c) => c.playerId === 'p1')?.formDelta).toBe(4.5);

    const slow = seeded(['slow_starter'], 1);
    expect(slow.report.changes.find((c) => c.playerId === 'p1')?.formDelta).toBe(1.5);

    const slowLater = seeded(['slow_starter'], 3);
    expect(slowLater.report.changes.find((c) => c.playerId === 'p1')?.formDelta).toBe(3);

    // 赛季首秀没有均值基准，form 不变
    const firstMatch = seeded([], 0);
    expect(firstMatch.report.changes.find((c) => c.playerId === 'p1')?.formDelta).toBe(0);
    expect(firstMatch.clubhouse.players.p1?.seasonAppearances).toBe(1);
  });

  it('form 由最近 5 场滚动派生，并被夹在 -10…+10', () => {
    let club = createClubhouseForRoster('xlg', BASE_ROSTER);
    club.players.p1 = {
      ...createDefaultPlayerMorale(),
      seasonPerfSum: 0,
      seasonAppearances: 1,
    };

    for (let i = 0; i < 6; i += 1) {
      club = applyMoraleAfterMatch(
        club,
        makeInput({
          performances: [{ playerId: 'p1', kills: 25, deaths: 5 }],
        }),
      ).clubhouse;
    }

    const state = club.players.p1!;
    expect(state.recentFormDeltas).toHaveLength(MORALE_RULES.formWindow);
    expect(state.form).toBeLessThanOrEqual(MORALE_RULES.formMax);
    expect(state.form).toBeGreaterThanOrEqual(MORALE_RULES.formMin);
  });

  it('化学反应由阵容稳定性与平均士气派生，不设独立涨跌', () => {
    expect(deriveTeamChemistry(0, 70)).toBe(60);
    expect(deriveTeamChemistry(1, 70)).toBe(60);
    expect(deriveTeamChemistry(5, 70)).toBe(72);
    expect(deriveTeamChemistry(99, 70)).toBe(75); // 稳定性封顶 +15
    expect(deriveTeamChemistry(1, 100)).toBe(75);
    expect(deriveTeamChemistry(1, 40)).toBe(45);

    const club = createClubhouseForRoster('xlg', BASE_ROSTER);
    const afterOne = applyMoraleAfterMatch(club, makeInput({ won: true }));
    expect(afterOne.report.chemistryBefore).toBe(60);
    // 首战阵容稳定性为 0，平均士气 73 => 60 + 1.5 => 62（rounding）
    expect(afterOne.report.chemistryAfter).toBe(62);
  });

  it('每周向 70 回归 10%', () => {
    const club = createClubhouseForRoster('xlg', BASE_ROSTER);
    club.players.p1 = { ...createDefaultPlayerMorale(), morale: 100 };

    const oneWeek = applyWeeklyMoraleRegression(club, 1);
    expect(oneWeek.players.p1?.morale).toBe(97);

    const fourWeeks = applyWeeklyMoraleRegression(club, 4);
    // 70 + 30 * 0.9^4 = 89.68
    expect(fourWeeks.players.p1?.morale).toBeCloseTo(89.7, 1);

    expect(applyWeeklyMoraleRegression(club, 0)).toBe(club);
  });

  it('新赛季清理赛季内滚动数据但保留士气', () => {
    const club = createClubhouseForRoster('xlg', BASE_ROSTER);
    club.players.p1 = {
      ...createDefaultPlayerMorale(),
      morale: 88,
      form: 6,
      recentFormDeltas: [2, 4],
      seasonAppearances: 5,
      seasonPerfSum: 400,
      consecutiveStarts: 5,
    };
    club.teams.xlg = { ...club.teams.xlg!, winStreak: 4, lineupMatches: 9 };

    const next = resetClubhouseForNewSeason(club);
    expect(next.players.p1?.morale).toBe(88);
    expect(next.players.p1?.form).toBe(0);
    expect(next.players.p1?.recentFormDeltas).toHaveLength(0);
    expect(next.players.p1?.seasonAppearances).toBe(0);
    expect(next.teams.xlg?.winStreak).toBe(0);
    expect(next.teams.xlg?.lineupMatches).toBe(0);
  });

  it.each([['regionalTitle',65],['mastersTitle',80],['championsTitle',85]] as const)(
    '整队 %s 获胜即从 0 恢复到 %s（含替补）', (kind,floor) => {
      const club=createClubhouseForRoster('xlg',BASE_ROSTER);
      for(const member of BASE_ROSTER) club.players[member.id]!.morale=0;
      const game=applyMoraleAfterMatch(club,makeInput({won:true,playedPlayerIds:['p1']}));
      expect(game.clubhouse.players.p1!.morale).toBeGreaterThanOrEqual(6);
      const champion=celebrateTitle(game.clubhouse,club,'xlg',BASE_ROSTER,kind);
      for(const member of BASE_ROSTER) expect(champion.players[member.id]?.morale).toBe(floor);
      expect(resetClubhouseForNewSeason(club).players.p1?.morale).toBe(55);
    });

  it('取本场变化最大的 3 人', () => {
    const club = createClubhouseForRoster('xlg', BASE_ROSTER);
    const { report } = applyMoraleAfterMatch(club, makeInput({ won: true }));
    const top = pickTopLockerRoomChanges(report, 3);
    expect(top).toHaveLength(3);
    expect(pickTopLockerRoomChanges(null, 3)).toEqual([]);
  });
});

describe('moraleSystem 老存档兼容', () => {
  it('字段缺失或结构异常时回落到默认值', () => {
    expect(normalizeClubhouseState(undefined)).toEqual({
      version: 1,
      players: {},
      teams: {},
      lastReport: null,
    });
    expect(normalizeClubhouseState(null).players).toEqual({});
    expect(normalizeClubhouseState('garbage').teams).toEqual({});

    const partial = normalizeClubhouseState({
      version: 1,
      players: { p1: { morale: 150, form: -99, recentFormDeltas: [1, 'x', 2] } },
      teams: { xlg: { chemistry: 'bad', rosterIds: ['p1', 42] } },
    });
    expect(partial.players.p1?.morale).toBe(100);
    expect(partial.players.p1?.form).toBe(-10);
    expect(partial.players.p1?.recentFormDeltas).toEqual([1, 2]);
    expect(partial.teams.xlg?.chemistry).toBe(60);
    expect(partial.teams.xlg?.rosterIds).toEqual(['p1']);
  });

  it('无 clubhouse 字段的存档可以正常加载并初始化', async () => {
    useCareerStore.getState().resetStore();

    const legacySnapshot: CareerSaveSnapshot = {
      version: 1,
      slotId: 'legacy-no-clubhouse',
      seasonYear: 2026,
      phase: 'COMPLETED',
      userTeamId: 'xlg',
      currentWeek: 2,
      teams: Object.fromEntries(TEAMS_2026.slice(0, 16).map((t) => [t.id, t])),
      regularSchedule: [],
      playoffsBracket: [],
      championTeamId: 'xlg',
      clubFinance: {
        balance: 900000,
        prizeMoneyEarned: 0,
        weeklyUpkeep: 28000,
        ledger: [],
      },
      scrimQuota: { remainingThisWeek: 3, maxPerWeek: 3, history: [] },
      freeAgents: [],
      customPlaybooks: [],
      matchHeatmaps: {},
      updatedAt: new Date().toISOString(),
    };

    await saveCareerSnapshot(legacySnapshot);
    const loaded = await useCareerStore
      .getState()
      .loadCareerFromSlot('legacy-no-clubhouse');
    expect(loaded).toBe(true);

    const state = useCareerStore.getState();
    expect(state.clubhouse).toBeDefined();
    expect(state.clubhouse.players).toEqual({});
    expect(state.clubhouse.teams).toEqual({});
    await useCareerStore.getState().deleteSaveSlot('legacy-no-clubhouse');
  });
});

describe('生涯 store 集成', () => {
  beforeEach(() => {
    useCareerStore.getState().resetStore();
  });

  it('新开生涯时为用户队建立默认更衣室记录', () => {
    useCareerStore.getState().startNewCareer('xlg', 'slot-morale-init');
    const state = useCareerStore.getState();
    const team = state.teams.xlg!;
    expect(state.clubhouse.teams.xlg?.chemistry).toBe(60);
    for (const player of team.roster) {
      expect(state.clubhouse.players[player.id]?.morale).toBe(70);
      expect(state.clubhouse.players[player.id]?.form).toBe(0);
    }
  });

  it('用户队比赛落账后更新士气，AI 队伍比赛不产生影响', () => {
    const store = useCareerStore.getState();
    store.startNewCareer('xlg', 'slot-morale-match');

    // XLG 为 CN 头号种子，首轮轮空；先推进一轮让用户队对阵产生
    store.simulateCurrentRound(() => 0.5);

    const state = useCareerStore.getState();
    const userMatch = state.getNextUserMatch();
    expect(userMatch).not.toBeNull();

    const updated = store.simulateMatch(userMatch!.id, () => 0.5);
    expect(updated).not.toBeNull();

    const after = useCareerStore.getState();
    const userTeamId = after.userTeamId!;
    const won = updated!.winnerId === userTeamId;
    const expected = won ? 73 : 67;
    for (const player of after.teams[userTeamId]!.roster) {
      expect(after.clubhouse.players[player.id]?.morale).toBe(expected);
    }
    expect(after.clubhouse.lastReport?.matchId).toBe(userMatch!.id);

    // AI vs AI 比赛不应写入更衣室报告
    const otherMatch = after.kickoffBrackets!.Pacific.find(
      (m) => m.status === 'PENDING' && m.teamAId && m.teamBId,
    );
    if (otherMatch) {
      store.simulateMatch(otherMatch.id, () => 0.5);
      expect(useCareerStore.getState().clubhouse.lastReport?.matchId).toBe(
        userMatch!.id,
      );
    }
  });
});

describe('MoraleModifiers 运行时属性修正', () => {
  it('修正公式与封顶符合规格', () => {
    // morale 100 => +1；form 10 => 3.33 封顶 3；chemistry 100 => +1
    const high = computeMoraleAttributeModifiers({
      morale: 100,
      form: 10,
      chemistry: 100,
    });
    expect(high.aim).toBe(4);
    expect(high.gameSense).toBe(2);
    expect(high.clutch).toBe(3);
    expect(high.utility).toBe(1);
    expect(high.composure).toBe(1);

    // morale 0 => -2.33；form -10 => -3；chemistry 0 => -1.5
    const low = computeMoraleAttributeModifiers({
      morale: 0,
      form: -10,
      chemistry: 0,
    });
    expect(low.aim).toBe(-5.3);
    expect(low.gameSense).toBe(-3.8);
    expect(low.clutch).toBe(-3);
    expect(low.utility).toBe(-1.5);
    expect(low.composure).toBe(-2.3);

    // 默认值（士气 70 / 状态 0 / 化学反应 60）零修正
    const neutral = computeMoraleAttributeModifiers({
      morale: 70,
      form: 0,
      chemistry: 60,
    });
    expect(neutral).toEqual({
      aim: 0,
      gameSense: 0,
      clutch: 0,
      utility: 0,
      composure: 0,
    });
  });

  it('修正只作用于运行时副本，不写回基础数据', () => {
    const player = TEAMS_2026[0]!.roster[0]!;
    const baseAim = player.aim;
    const mods = computeMoraleAttributeModifiers({
      morale: 100,
      form: 0,
      chemistry: 60,
    });

    const adjusted = applyMoraleModifiersToPlayer(player, mods);
    expect(adjusted).not.toBe(player);
    expect(adjusted.aim).toBe(baseAim + 1);
    expect(player.aim).toBe(baseAim);
    expect(adjusted.id).toBe(player.id);
    expect(adjusted.rating).toBe(player.rating);

    // 零修正时返回同一对象
    expect(applyMoraleModifiersToPlayer(player, null)).toBe(player);
    expect(
      applyMoraleModifiersToPlayer(
        player,
        computeMoraleAttributeModifiers({ morale: 70, form: 0, chemistry: 60 }),
      ),
    ).toBe(player);
  });

  it('未注入 provider 时返回空修正', () => {
    setMoraleModifierProvider(null);
    expect(
      resolveTeamMoraleModifiers({ matchId: 'm', teamId: 'xlg', playerIds: ['p1'] }),
    ).toEqual({});

    setMoraleModifierProvider(() => {
      throw new Error('boom');
    });
    expect(
      resolveTeamMoraleModifiers({ matchId: 'm', teamId: 'xlg', playerIds: ['p1'] }),
    ).toEqual({});
    setMoraleModifierProvider(null);
  });
});
