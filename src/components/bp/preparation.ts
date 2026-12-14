import { canonicalSavedAgents } from '../../data/agentMigration';
import { AGENTS_BY_ID, MAPS_BY_ID } from '../../data';
import { applyBPVetoAction, buildBPSteps, type BPVetoSessionState } from '../../engine/BPEngine';
import type { MatchPreparation, Team } from '../../types';

export function preparationKey(initial: BPVetoSessionState, phase: string, week: number) {
  const side = (team: Team) => [team.id, ...team.roster.map(p => p.id)];
  return JSON.stringify([1, phase, week, initial.bestOf, initial.userSide, initial.upperBracketAdvantageTeamA,
    initial.availableMaps, side(initial.teamA), side(initial.teamB)]);
}

export function packPreparation(
  scope: string, matchId: string, signature: string, veto: BPVetoSessionState,
  trail: BPVetoSessionState[], drafts: MatchPreparation['drafts'],
  openings: MatchPreparation['openings'], activeMap: number,
): MatchPreparation {
  // 决胜图会在同一步附加日志。只保存每步原始操作，不把自动入选的图再选一次。
  const actions = veto.steps.slice(0, veto.currentStepIndex).map(step => {
    const entry = veto.vetoLog.find(row => row.stepIndex === step.index)!;
    return step.kind === 'SIDE' ? { stance: entry.stance } : { mapId: entry.mapId };
  });
  return { scope, matchId, signature, actions, undoSteps: trail.map(s => s.currentStepIndex),
    ...(veto.bestOf === 5 && veto.steps[1]?.actor === 'A' ? { bo5FirstPick: veto.steps[2]!.actor } : {}),
    activeMap, drafts, openings };
}

function validAgents(team: Team, agents: Record<string, string>) {
  const ids = team.roster.map(p => agents[p.id]);
  return ids.length === Object.keys(agents).length && ids.length === new Set(ids).size &&
    ids.every(id => id && Object.hasOwn(AGENTS_BY_ID, id));
}

/** 用当前规则重放 BP；旧阵容、坏数据、其他存档均不参与本场。 */
export function restorePreparation(
  initial: BPVetoSessionState, scope: string, matchId: string, signature: string, saved?: MatchPreparation, legacyUpper = initial.upperBracketAdvantageTeamA,
) {
  if (!saved || saved.scope !== scope || saved.matchId !== matchId || saved.signature !== signature ||
    !Array.isArray(saved.actions) || !saved.actions.length || saved.actions.length > initial.steps.length ||
    !Array.isArray(saved.undoSteps) || !saved.undoSteps.length || saved.undoSteps.length > saved.actions.length) return;
  try {
    let veto = initial;
    const final = initial.bestOf === 5 && initial.upperBracketAdvantageTeamA;
    const legacy = final && !saved.bo5FirstPick && saved.actions.length >= 2;
    if (legacy) {
      // Both bans were already submitted under 015. Preserve their owners and the decider side.
      const steps = buildBPSteps(5);
      if (legacyUpper) steps[10] = buildBPSteps(5, true, 'B')[10]!;
      veto = { ...initial, steps };
    } else if (final && saved.bo5FirstPick === 'B') {
      veto = { ...initial, steps: buildBPSteps(5, true, 'B') };
    }
    const trail: BPVetoSessionState[] = [];
    for (const [i, action] of saved.actions.entries()) {
      if (saved.undoSteps[trail.length] === i) {
        // Undoing the second ban or restarting the veto opts into the new rule.
        trail.push(legacy && i < 2 ? { ...veto, steps: initial.steps } : veto);
      }
      if (initial.steps[i]?.kind === 'SIDE' && action.stance !== 'ATTACK' && action.stance !== 'DEFEND') return;
      veto = applyBPVetoAction(veto, action);
    }
    if (trail.length !== saved.undoSteps.length || !Number.isInteger(saved.activeMap) ||
      saved.activeMap < 0 || saved.activeMap >= (veto.completed ? veto.bestOf : 1)) return;
    const drafts = canonicalSavedAgents(saved.drafts);
    const count = Object.keys(drafts).length;
    if (count !== (veto.completed ? veto.bestOf : 0)) return;
    const openings: MatchPreparation['openings'] = {};
    if (veto.completed) for (const [index, {mapId}] of veto.pickedMaps.entries()) {
      const row = drafts[index];
      if (!row || !validAgents(initial.teamA, row.teamAAgents) || !validAgents(initial.teamB, row.teamBAgents)) return;
      const order = saved.openings[mapId];
      const map = MAPS_BY_ID[mapId];
      if (!map.scoreOnly && (order === 'AGGRO_INFO' || order === 'EXECUTE_A' || order === 'EXECUTE_B' ||
        (order === 'EXECUTE_C' && map.sites.includes('C')))) openings[mapId] = order;
    }
    return { veto, trail, drafts, openings, activeMap: saved.activeMap };
  } catch {
    // 不让一条损坏的选图记录阻止载入其余赛季。
    return;
  }
}
