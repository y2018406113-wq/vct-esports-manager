import { AGENTS_BY_ID } from './agents';
import { MAPS_BY_ID } from './maps';
import type { MapId, Team } from '../types';
import { playerKey } from '../utils/playerKey';

export function knownPresetAgent(id: unknown): id is string {
  return typeof id === 'string' && Object.prototype.hasOwnProperty.call(AGENTS_BY_ID, id);
}

export function makeMapAgentPreset(team: Team, picks: Record<string, string>): Record<string, string> | undefined {
  if (team.roster.length !== 5 || Object.keys(picks).length !== 5) return;
  const entries = team.roster.map(p => [playerKey(p), Object.prototype.hasOwnProperty.call(picks, p.id) ? picks[p.id] : undefined] as const);
  if (new Set(entries.map(([key]) => key)).size !== 5) return;
  const agents = entries.map(([, id]) => id);
  if (!agents.every(knownPresetAgent) || new Set(agents).size !== 5) return;
  return Object.fromEntries(entries) as Record<string, string>;
}

// An empty lock set still means a preset existed for this map, but the entire lineup changed.
export function mapPresetLocks(team: Team, mapId: MapId): Record<string, string> | undefined {
  const stored = team.mapAgentPresets?.[mapId];
  if (!stored || MAPS_BY_ID[mapId]?.scoreOnly || typeof stored !== 'object' || Array.isArray(stored) ||
      !Object.values(stored).some(knownPresetAgent)) return;
  const used = new Set<string>();
  return Object.fromEntries(team.roster.flatMap(p => {
    const key = playerKey(p);
    const agent = Object.prototype.hasOwnProperty.call(stored, key) ? stored[key] : undefined;
    if (!knownPresetAgent(agent) || used.has(agent)) return [];
    used.add(agent);
    return [[p.id, agent]];
  }));
}

export function presetPoolConflicts(team: Team, mapId: MapId, picks: Record<string, string>) {
  const locks = mapPresetLocks(team, mapId);
  if (!locks) return [];
  const used = new Set(Object.values(picks));
  return team.roster.filter(p => picks[p.id] && picks[p.id] !== locks[p.id] &&
    !p.agentPool.includes(picks[p.id]!) && !p.agentPool.some(id => knownPresetAgent(id) && !used.has(id)));
}
