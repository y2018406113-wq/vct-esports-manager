import { AGENTS_BY_ID } from '../data';
import { mapPresetLocks } from '../data/mapAgentPresets';
import { draftAgentsForMap, type BPVetoSessionState } from '../engine/BPEngine';
import type { MapId, MatchPreparation, Team } from '../types';

export interface RotationSession {
  scope: string;
  matchId: string;
  initial: BPVetoSessionState;
  maps: MapId[]; // Empty until the full veto is complete.
}

// Shared with the v1 preparation reader. Never parse or patch serialized IDs in-place.
export function preparationKey(initial: BPVetoSessionState, phase: string, week: number) {
  const side = (team: Team) => [team.id, ...team.roster.map(p => p.id)];
  return JSON.stringify([1, phase, week, initial.bestOf, initial.userSide, initial.upperBracketAdvantageTeamA,
    initial.availableMaps, side(initial.teamA), side(initial.teamB)]);
}

export function rotatePreparation(saved: MatchPreparation, session: RotationSession, phase: string, week: number,
  team: Team, incomingId: string, outgoingId: string): MatchPreparation | undefined {
  const {initial,maps} = session;
  const side = initial.userSide === 'A' ? 'teamA' : 'teamB';
  const field = side === 'teamA' ? 'teamAAgents' : 'teamBAgents';
  const incoming = team.roster.find(p => p.id === incomingId);
  if (!incoming || initial[side].id !== team.id || saved.matchId !== session.matchId ||
    saved.scope !== session.scope || saved.signature !== preparationKey(initial,phase,week) ||
    (maps.length && maps.length !== initial.bestOf) || Object.keys(saved.drafts ?? {}).length !== maps.length) return;

  const drafts: MatchPreparation['drafts'] = {};
  for (const [index,mapId] of maps.entries()) {
    const row = saved.drafts[index];
    if (!row?.[field]) return;
    const agents = {...row[field]}, previous = agents[outgoingId];
    if (!previous || !Object.prototype.hasOwnProperty.call(AGENTS_BY_ID,previous)) return;
    delete agents[outgoingId];
    // Keep the other four manual picks. Prefer a practiced, available agent;
    // if the pool is exhausted, the vacated legal pick is always available.
    const taken = new Set(Object.values(agents));
    const recommended = draftAgentsForMap(team,mapId)[incomingId];
    const trained = [previous,recommended,...incoming.agentPool].find(id => id && Object.prototype.hasOwnProperty.call(AGENTS_BY_ID,id)
      && incoming.agentPool.includes(id) && !taken.has(id));
    const preset = mapPresetLocks(team,mapId)?.[incomingId];
    agents[incomingId] = (preset && !taken.has(preset) ? preset : trained) ?? previous;
    if (Object.keys(agents).length !== 5 || new Set(Object.values(agents)).size !== 5 ||
      !team.roster.every(p => Object.prototype.hasOwnProperty.call(AGENTS_BY_ID,agents[p.id]!))) return;
    drafts[index] = {...row,[field]:agents};
  }
  return {...saved, drafts, signature:preparationKey({...initial,[side]:team},phase,week)};
}
