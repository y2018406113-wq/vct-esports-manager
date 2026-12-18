import { AGENTS, AGENTS_BY_ID } from '../data/agents';
import { draftMapLineup } from '../engine/BPEngine';
import { normalizeHeadCoach } from '../engine/HeadCoach';
import { legalMapLineup, resolveMapTeam, validDraftAgents } from '../engine/MapLineups';
import { playerKey } from '../utils/playerKey';
import type { MatchMapDraftConfig, Player, TacticalPlaybook, Team } from '../types';

const owned = (obj: object, key: string) => Object.prototype.hasOwnProperty.call(obj, key);
const knownAgent = (id: unknown): id is string => typeof id === 'string' && owned(AGENTS_BY_ID, id);
const rating = (value: number | undefined, fallback = 70) =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 100 ? value : fallback;
const roles = ['Duelist', 'Initiator', 'Controller', 'Sentinel', 'Flex'];

function safePlayer(p: Player): Player {
  const base = rating(p.rating);
  const role = roles.includes(p.role) ? p.role : 'Flex';
  const pool = Array.isArray(p.agentPool) ? [...new Set(p.agentPool.filter(knownAgent))] : [];
  const agentPool = pool.length ? pool : AGENTS.filter(a => role === 'Flex' || a.role === role).slice(0, 5).map(a => a.id);
  const attrs = { rating: base, aim: rating(p.aim, base), gameSense: rating(p.gameSense, base),
    clutch: rating(p.clutch, base), utility: rating(p.utility, base), composure: rating(p.composure, base),
    iglReading: p.iglReading === undefined ? undefined : rating(p.iglReading, base),
    iglCalling: p.iglCalling === undefined ? undefined : rating(p.iglCalling, base),
    role, handle: typeof p.handle === 'string' && p.handle.trim() ? p.handle : p.id,
    agentPool, traits: Array.isArray(p.traits) ? p.traits.filter(t => typeof t === 'string') : [] };
  return Object.entries(attrs).every(([k,v]) => k === 'agentPool' ? Array.isArray(p.agentPool) &&
    p.agentPool.join('|') === agentPool.join('|') : k === 'traits' ? Array.isArray(p.traits) &&
    p.traits.length === attrs.traits.length : p[k as keyof Player] === v) ? p : { ...p, ...attrs };
}

/** Ephemeral match input. Never silently sign a player, rewrite a historical roster, or change a checkpoint's seats. */
export function sanitizeMatchEntryState(team: Team): Team {
  const seen = new Set<string>();
  const listed = (rows: Player[] | undefined) => (Array.isArray(rows) ? rows : []).flatMap(p => {
    if (!p || typeof p.id !== 'string' || !p.id.trim() || p.teamId !== team.id) return [];
    const key = playerKey(p);
    if (seen.has(key)) return [];
    seen.add(key);
    return [safePlayer(p)];
  });
  const roster = listed(team.roster);
  const reserves = listed(team.reserves);
  // Absent staff is intentionally neutral. Generating a named coach here would change old match balance.
  const headCoach = team.headCoach == null || normalizeHeadCoach(team.headCoach) ? team.headCoach : null;
  const igl = roster.some(p => p.id === team.designatedIglId) ? team.designatedIglId : undefined;
  const matches = (a: Player[], b: Player[] = []) => a.length === b.length && a.every((p,i) => p === b[i]);
  if (Array.isArray(team.roster) && matches(roster,team.roster) && matches(reserves,team.reserves) &&
      igl === team.designatedIglId && headCoach === team.headCoach && team.mapMastery) return team;
  return {...team, roster, reserves, designatedIglId:igl, headCoach, mapMastery: team.mapMastery ?? {} as Team['mapMastery']};
}

export function repairMapDraft<T extends Pick<MatchMapDraftConfig,'teamALineup'|'teamBLineup'|'teamAAgents'|'teamBAgents'>>(
  row:T, a:Team, b:Team, map:MatchMapDraftConfig['mapId'],
):T {
  const repair = (team:Team, lineup?:string[], agents?:Record<string,string>) => {
    const ids = lineup !== undefined && legalMapLineup(team,lineup) ? lineup : undefined;
    const selected = resolveMapTeam(team,ids);
    return [ids, validDraftAgents(selected,agents) ? agents : draftMapLineup(selected,map)] as const;
  };
  const [teamALineup,teamAAgents] = repair(a,row.teamALineup,row.teamAAgents);
  const [teamBLineup,teamBAgents] = repair(b,row.teamBLineup,row.teamBAgents);
  return {...row,teamALineup,teamBAgents,teamAAgents,teamBLineup};
}

export function matchPlaybooks(list:TacticalPlaybook[], team:Team):TacticalPlaybook[] {
  const ids = new Set([...team.roster,...(team.reserves??[])].map(p=>p.id));
  return list.map(book=>({...book,
    roleAssignments:book.roleAssignments?.filter(a=>a && (!a.playerId || ids.has(a.playerId))),
    whiteboard:book.whiteboard?.filter(a=>a && ids.has(a.playerId)),
  }));
}
