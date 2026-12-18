import { canonicalSavedAgents } from '../data/agentMigration';
import { MAPS_BY_ID } from '../data';
import { applyBPVetoAction, buildBPSteps, type BPVetoSessionState } from '../engine/BPEngine';
import { hasMapRotation, registerForMaps, resolveMapTeam, validDraftAgents, validMapRotation } from '../engine/MapLineups';
import { repairMapDraft } from './matchEntry';
import type { MatchMapDraftConfig, MatchPreparation } from '../types';

export { preparationKey } from './benchRotation';

export function packPreparation(
  scope: string, matchId: string, signature: string, veto: BPVetoSessionState,
  trail: BPVetoSessionState[], drafts: MatchPreparation['drafts'],
  openings: MatchPreparation['openings'], activeMap: number,
): MatchPreparation {
  // The decider is appended to the last final action, not selected twice.
  const actions = veto.steps.slice(0, veto.currentStepIndex).map(step => {
    const entry = veto.vetoLog.find(row => row.stepIndex === step.index)!;
    return step.kind === 'SIDE' ? { stance: entry.stance } : { mapId: entry.mapId };
  });
  return { scope, matchId, signature, actions, undoSteps: trail.map(s => s.currentStepIndex),
    ...(veto.bestOf === 5 && veto.steps[1]?.actor === 'A' ? { bo5FirstPick: veto.steps[2]!.actor } : {}),
    activeMap, drafts, openings };
}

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
      // Both bans in old saves keep their owners and the decider side.
      const steps = buildBPSteps(5);
      if (legacyUpper) steps[10] = buildBPSteps(5, true, 'B')[10]!;
      veto = { ...initial, steps };
    } else if (final && saved.bo5FirstPick === 'B') {
      veto = { ...initial, steps: buildBPSteps(5, true, 'B') };
    }
    const trail: BPVetoSessionState[] = [];
    for (const [i, action] of saved.actions.entries()) {
      if (saved.undoSteps[trail.length] === i) {
        trail.push(legacy && i < 2 ? { ...veto, steps: initial.steps } : veto);
      }
      if (initial.steps[i]?.kind === 'SIDE' && action.stance !== 'ATTACK' && action.stance !== 'DEFEND') return;
      veto = applyBPVetoAction(veto, action);
    }
    if (trail.length !== saved.undoSteps.length || !Number.isInteger(saved.activeMap) ||
      saved.activeMap < 0 || saved.activeMap >= (veto.completed ? veto.bestOf : 1)) return;
    const drafts = {...canonicalSavedAgents(saved.drafts)};
    if (!drafts || Object.keys(drafts).length !== (veto.completed ? veto.bestOf : 0)) return;
    const openings: MatchPreparation['openings'] = {};
    if (veto.completed) for (const [index, {mapId}] of veto.pickedMaps.entries()) {
      const row = drafts[index];
      if (!row || (veto.userSide==='A' ? row.teamBLineup!==undefined : row.teamALineup!==undefined)) return;
      const stale = (team:typeof initial.teamA, ids?:string[]) => Array.isArray(ids) && ids.length===5 &&
        new Set(ids).size===5 && ids.some(id=>typeof id==='string' && !registerForMaps(team).some(p=>p.id===id));
      if (stale(initial.teamA,row.teamALineup) || stale(initial.teamB,row.teamBLineup)) {
        drafts[index] = repairMapDraft(row,initial.teamA,initial.teamB,mapId);
      } else if (!validMapRotation(initial.teamA,initial.teamB,row) ||
        !validDraftAgents(resolveMapTeam(initial.teamA,row.teamALineup),row.teamAAgents) ||
        !validDraftAgents(resolveMapTeam(initial.teamB,row.teamBLineup),row.teamBAgents)) return;
      const order = saved.openings?.[mapId];
      const map = MAPS_BY_ID[mapId];
      if (!map.scoreOnly && (order === 'AGGRO_INFO' || order === 'EXECUTE_A' || order === 'EXECUTE_B' ||
        (order === 'EXECUTE_C' && map.sites.includes('C')))) openings[mapId] = order;
    }
    return { veto, trail, drafts, openings, activeMap: saved.activeMap };
  } catch {
    // Corrupt selection data cannot stop an old career from being opened.
    return;
  }
}

export function mapPlans(
  veto:BPVetoSessionState,drafts:MatchPreparation['drafts'],
): MatchMapDraftConfig[] | undefined {
  if (!veto.completed || veto.pickedMaps.length!==veto.bestOf) return;
  return veto.pickedMaps.map(({mapId,startingAttackSide},i)=>({mapId,startingAttackSide:startingAttackSide??'A',...drafts[i]}));
}

export const hasRotationDraft = (draft?:MatchPreparation) => Object.values(draft?.drafts ?? {}).some(hasMapRotation);
