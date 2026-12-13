import { beforeEach, describe, expect, it } from 'vitest';
import { packPreparation, preparationKey, restorePreparation } from '../components/bp/preparation';
import { AGENTS_BY_ID, AGENTS, TEAMS_BY_ID, WEAPONS } from '../data';
import { AGENT_CATALOG, canonicalAgentId, canonicalAgentPool } from '../data/agentCatalog';
import { historicalEdition } from '../data/eras/historicalSeasons';
import { EXTENDED_AGENTS, EXTENDED_PLANS, extendedMapFit, extendedQuickFit } from '../data/extendedAgents';
import {
  autoCompleteBPVeto, buildAutoMatchDrafts, createInitialBPVetoState, draftAgentsForMap,
  evaluatePlayerAgentFit,
} from '../engine/BPEngine';
import { MatchSimulator } from '../engine/SimulationLoop';
import { UtilitySystem } from '../engine/UtilitySystem';
import { editOf, readLibrary } from './playerEditor';
import { useCareerStore, liveMatchScope } from './useCareerStore';
import { loadCareerSnapshot, saveCareerSnapshot } from './storage';
import { quickMapRating, simulateSingleMapScore } from './tournamentEngine';

const get = useCareerStore.getState;
const original = TEAMS_BY_ID.edg!;
const opponent = TEAMS_BY_ID.te!;
const starter = original.roster[0]!;

describe('30-agent workshop', () => {
  beforeEach(() => { get().resetStore(); });

  it('registers the full CN list, local icons, four abilities and unchanged economics', () => {
    expect(AGENTS).toHaveLength(30);
    expect(new Set(AGENTS.map(a => a.id)).size).toBe(30);
    const names = {
      Duelist: '捷风 雷兹 不死鸟 芮娜 夜露 霓虹 壹决 幻棱 遐思',
      Initiator: '猎枭 铁臂 斯凯 K/O 黑梦 盖可 钛狐',
      Controller: '炼狱 蝰蛇 幽影 星礈 海神 暮蝶 迷核',
      Sentinel: '贤者 零 奇乐 尚勃勒 钢锁 维斯 禁灭',
    };
    for (const [role, zh] of Object.entries(names)) {
      expect(AGENT_CATALOG.filter(a => a.role === role).map(a => a.nameZh)).toEqual(zh.split(' '));
    }
    for (const agent of AGENTS) {
      expect(agent.iconPath).toMatch(/^data:image\/svg\+xml/);
      expect(agent.color).toMatch(/^#[0-9a-f]{6}$/i);
      expect(canonicalAgentId(agent.nameZh)).toBe(agent.id);
      expect(canonicalAgentId(agent.name)).toBe(agent.id);
      expect(AGENTS_BY_ID[agent.id]).toEqual(agent);
      expect(new Set(agent.abilities.map(a => a.slot))).toEqual(new Set(['C', 'Q', 'E', 'X']));
    }
    expect(WEAPONS.every(w => w.killReward === 200)).toBe(true);
  });

  it('round-trips 30 legal choices with each as signature; keeps raw historical Sage entries', async () => {
    get().startNewCareer('edg', 'all-30-picks');
    const pool = AGENT_CATALOG.map(a => a.id);
    for (const id of pool) {
      const other = pool.filter(a => a !== id);
      await get().savePlayerEdit('slot', starter.id, { ...editOf(starter), agentPool: [id, ...other] });
      const changed = get().teams.edg!.roster[0]!;
      expect(changed.agentPool).toEqual([id, ...other]);
      expect(evaluatePlayerAgentFit(changed, id, 'ascent').isSignature).toBe(true);
    }
    const json = get().exportPlayerLibrary('slot');
    get().returnToLobby();
    expect(await get().loadCareerFromSlot('all-30-picks')).toBe(true);
    expect(get().exportPlayerLibrary('slot')).toBe(json);
    expect(([2024, 2025, 2026] as const).map(year => historicalEdition(year).playableTeams
      .flatMap(t => t.roster).filter(p => p.agentPool.includes('sage')).length)).toEqual([30, 26, 50]);
  });

  it.each(EXTENDED_AGENTS)('$id: draft, live effect, checkpoint, fast simulation, archive', async agent => {
    const slot = 'agent-' + agent.id;
    get().startNewCareer('edg', slot);
    await get().savePlayerEdit('slot', starter.id, { ...editOf(starter), role: agent.role, agentPool: [agent.id] });
    get().returnToLobby();
    expect(await get().loadCareerFromSlot(slot)).toBe(true);
    const teamA = get().teams.edg!;
    const draft = draftAgentsForMap(teamA, 'ascent');
    expect(draft[starter.id]).toBe(agent.id);
    expect(new Set(Object.values(draft)).size).toBe(5);
    const plan = EXTENDED_PLANS[agent.id]!;
    expect(extendedMapFit(agent.id, plan.maps[0]!)).toBeGreaterThan(0);
    expect(extendedQuickFit(agent.id, 'ascent', 80)).toBeGreaterThan(0);
    expect(quickMapRating(teamA, 'ascent')).not.toEqual(quickMapRating(original, 'ascent'));
    let seed = 7;
    const score = simulateSingleMapScore(teamA, opponent, 'ascent', () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296));
    expect([teamA.id, opponent.id]).toContain(score.winnerId);
    const match = new MatchSimulator({
      teamA, teamB: opponent, matchId: slot, bestOf: 3, mapOrder: ['ascent', 'haven', 'bind'],
      mapDrafts: (['ascent', 'haven', 'bind'] as const).map(mapId => ({ mapId, startingAttackSide: 'A', teamAAgents: draft })),
    });
    const live = match.getSnapshot();
    const caster = live.players.find(p => p.playerId === starter.id)!;
    const enemy = live.players.find(p => p.teamSide === 'B')!;
    expect(caster.agentId).toBe(agent.id);
    expect(caster.maxUltPoints).toBeGreaterThan(0);
    // Deterministic close-contact fixture checks a consumed charge and a physical effect,
    // not just the existence of a display label or a solved automatic draft.
    const system = new UtilitySystem();
    caster.utilityCharges = { [plan.defaultSlot]: 1 };
    expect(system.queueAbilityCast({ caster, targetPos: enemy.position, slot: plan.defaultSlot })).toBe(true);
    expect(caster.utilityCharges[plan.defaultSlot]).toBe(0);
    system.tick(0.5, live.map, [caster, enemy]);
    if (['deadlock', 'veto'].includes(agent.id)) {
      expect(enemy.utilitySlow).toBeGreaterThan(0);
    } else {
      expect(system.activeUtilities.some(u => u.agentId === agent.id)).toBe(true);
    }
    if (agent.id === 'sage') {
      expect(enemy.utilitySlow).toBeGreaterThan(0);
      caster.utilityCharges.E = 1;
      caster.hp = 51;
      expect(system.queueAbilityCast({ caster, targetPos: caster.position, slot: 'E' })).toBe(true);
      system.tick(0.5, live.map, [caster, enemy]);
      expect(caster.hp).toBe(76);
    }
    match.fastForwardRound();
    const restored = MatchSimulator.restore(structuredClone(match.exportResumeState(true)!));
    expect(restored.getSnapshot().players.find(p => p.playerId === starter.id)?.agentId).toBe(agent.id);
  });

  it('normalizes legacy names in overlays, rejects duplicate canonical IDs and unknowns', () => {
    const raw = ['瑟符', '尚博勒', 'K/O', 'Sage'];
    const input = { version: 1, players: [{ ...editOf(starter), id: starter.id, agentPool: raw }] };
    expect(readLibrary(input)[starter.id]?.agentPool).toEqual(['cypher', 'chamber', 'kayo', 'sage']);
    expect(canonicalAgentPool(['零', '尚勃勒', 'KAY/O'])).toEqual(['cypher', 'chamber', 'kayo']);
    for (const bad of ['零', 'cypher', 'Chamber', '未知', 'constructor']) {
      raw.push(bad);
      expect(() => readLibrary(input)).toThrow();
      raw.pop();
    }
  });

  it('migrates an old roster, mixed BP and serialized live checkpoints without touching source records', async () => {
    const slot = 'aliases-in-archive';
    get().startNewCareer('xlg', slot);
    get().simulateCurrentRound(() => 0.5);
    const match = get().getNextUserMatch()!;
    const teamA = get().teams[match.teamAId!]!;
    const teamB = get().teams[match.teamBId!]!;
    const initial = createInitialBPVetoState({ teamA, teamB, bestOf: match.bestOf });
    const signature = preparationKey(initial, 'KICKOFF', 1);
    const done = autoCompleteBPVeto(initial);
    const drafts = Object.fromEntries(buildAutoMatchDrafts(done).map((d, i) => [i, {
      teamAAgents: Object.fromEntries(teamA.roster.map((p, j) => [p.id, ['瑟符','尚博勒','sage','miks','hush'][j]!])),
      teamBAgents: d.teamBAgents!,
    }]));
    const scope = liveMatchScope(get());
    const packed = packPreparation(scope, match.id, signature, done, [initial], drafts, {}, 0);
    const resumed = restorePreparation(initial, scope, match.id, signature, packed)!;
    const expected = ['cypher','chamber','sage','miks','hush'];
    expect(Object.values(resumed.drafts[0]!.teamAAgents)).toEqual(expected);
    const live = new MatchSimulator({
      teamA, teamB, matchId: match.id, bestOf: match.bestOf,
      controlledSide: teamA.id === 'xlg' ? 'A' : 'B',
      mapOrder: done.pickedMaps.map(m => m.mapId),
      mapDrafts: buildAutoMatchDrafts(done).map((row, i) => ({ ...row, ...resumed.drafts[i] })),
    });
    const checkpoint = structuredClone(live.exportResumeState(true)!);
    checkpoint.scope = scope;
    checkpoint.players[0]!.agentId = '瑟符';
    checkpoint.preBuyBaselineA[1]!.agentId = '尚博勒';
    checkpoint.teamA.roster[0]!.agentPool = ['瑟符', '尚博勒'];
    checkpoint.mapDrafts![0]!.teamAAgents = drafts[0]!.teamAAgents;
    expect(MatchSimulator.restore(checkpoint).getSnapshot().players[0]!.agentId).toBe('cypher');
    await get().saveCurrentCareer();
    const saved = structuredClone((await loadCareerSnapshot(slot))!);
    saved.teams[teamA.id]!.roster[0]!.agentPool = ['瑟符', '尚博勒'];
    saved.activeLiveMatch = checkpoint;
    await saveCareerSnapshot(saved);
    get().returnToLobby();
    expect(await get().loadCareerFromSlot(slot)).toBe(true);
    expect(get().teams[teamA.id]!.roster[0]!.agentPool).toEqual(['cypher', 'chamber']);
    expect(get().activeLiveMatch?.players[0]?.agentId).toBe('cypher');
    expect(get().activeLiveMatch?.preBuyBaselineA[1]?.agentId).toBe('chamber');
    expect(get().activeLiveMatch?.teamA.roster[0]?.agentPool).toEqual(['cypher', 'chamber']);
    expect(Object.values(get().activeLiveMatch!.mapDrafts![0]!.teamAAgents!)).toEqual(expected);
    expect(saved.teams[teamA.id]!.roster[0]!.agentPool).toEqual(['瑟符', '尚博勒']);
    expect(checkpoint.players[0]!.agentId).toBe('瑟符');
  });
});
