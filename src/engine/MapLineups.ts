import { AGENTS_BY_ID } from '../data/agents';
import { playerResidency } from '../data/residency';
import type { MapLineupOverrides, MapParticipants, MapScoreRecord, MatchMapDraftConfig, Player, SerializedLiveMatchState, Team, TeamSide } from '../types';
import { playerKey } from '../utils/playerKey';
import { reconcileCohesion } from '../store/lineupCohesion';
import { pinTeamIgl } from './IglModifiers';

export const lineupField = (side:TeamSide) => side === 'A' ? 'teamALineup' as const : 'teamBLineup' as const;
export const hasMapRotation = (draft?:MapLineupOverrides) => draft?.teamALineup !== undefined || draft?.teamBLineup !== undefined;
export const registerForMaps = (team:Team) => [...team.roster, ...(team.reserves ?? [])];
export const defaultFive = (team:Team) => team.roster.map(p=>p.id);

function five(ids:unknown): ids is string[] {
  return Array.isArray(ids) && ids.length===5 && ids.every(id=>typeof id==='string' && id.length>0) &&
    new Set(ids.map(id=>playerKey({id}))).size===5;
}

export function legalMapLineup(team:Team, ids:unknown): Player[]|undefined {
  if (!five(ids)) return;
  const registered=registerForMaps(team);
  const base = new Set(defaultFive(team));
  // Legacy over-cap registrations can still load and play their original five.
  // Only a new map assignment goes through today's registration limits.
  if (registered.length>7 || new Set(registered.map(playerKey)).size!==registered.length ||
      registered.filter(p=>playerResidency(p)!==team.region).length>2) return;
  const roster=ids.map(id=>registered.find(p=>p.id===id && p.teamId===team.id));
  if (roster.every((p):p is Player=>!!p && (base.has(p.id) || !p.emergencyCallUp && !!playerResidency(p)))) return roster;
}

export function resolveMapTeam(team:Team, ids?:readonly string[]): Team {
  if (ids===undefined) return team;
  const roster=legalMapLineup(team,ids);
  if (!roster || roster.every((p,i)=>p===team.roster[i])) return team;
  // Benching the default captain cannot mutate the registered IGL. This map alone gets an acting IGL.
  return reconcileCohesion(team,pinTeamIgl({...team,roster,reserves:registerForMaps(team).filter(p=>!roster.includes(p))}));
}

export function validDraftAgents(team:Team, agents?:Record<string,string>) {
  if (!agents || typeof agents!=='object' || Array.isArray(agents)) return false;
  const ids=team.roster.map(p=>agents[p.id]);
  return ids.length === Object.keys(agents).length && ids.length === new Set(ids).size &&
    ids.every(id=>id && Object.prototype.hasOwnProperty.call(AGENTS_BY_ID,id));
}

export function validMapRotation(a:Team,b:Team,draft:MapLineupOverrides &
  {teamAAgents?:Record<string,string>;teamBAgents?:Record<string,string>}) {
  return (draft.teamALineup===undefined || (!!legalMapLineup(a,draft.teamALineup) &&
    validDraftAgents(resolveMapTeam(a,draft.teamALineup),draft.teamAAgents))) &&
    (draft.teamBLineup===undefined || (!!legalMapLineup(b,draft.teamBLineup) &&
    validDraftAgents(resolveMapTeam(b,draft.teamBLineup),draft.teamBAgents)));
}

export function selectedMapPlayers(a:Team,b:Team,drafts?:readonly MatchMapDraftConfig[]) {
  const registered=[...a.roster,...b.roster];
  const ids=new Set(registered.map(p=>p.id));
  for (const row of drafts ?? []) for (const [team,selection] of [[a,row.teamALineup],[b,row.teamBLineup]] as const) {
    if (!selection) continue;
    for (const p of legalMapLineup(team,selection) ?? []) if (!ids.has(p.id)) {
      ids.add(p.id);
      registered.push(p);
    }
  }
  return registered;
}

export const mapParticipants = (a:Team,b:Team): MapParticipants => ({A:defaultFive(a),B:defaultFive(b)});

export function sameParticipants(a:MapParticipants,b:unknown) {
  if (!b || typeof b!=='object') return false;
  const other=b as MapParticipants;
  return (['A','B'] as const).every(side=>five(other[side]) && a[side].every((id,i)=>id===other[side][i]));
}

/** Combined played-map data, never a preview of the whole BO3/5 plan. */
export function roundsByParticipant(
  lists:readonly MapParticipants[],
  rounds:readonly number[],
) {
  if (!Array.isArray(lists) || !lists.length || lists.length!==rounds.length) return;
  const out=new Map<string,{side:TeamSide;rounds:number}>();
  const identities=new Map<string,string>();
  for (const [index,lineup] of lists.entries()) {
    const n=rounds[index]!;
    if (!lineup || !five(lineup.A) || !five(lineup.B) || !Number.isSafeInteger(n) || n<=0) return;
    for (const side of ['A','B'] as const) for (const id of lineup[side]) {
      const key=playerKey({id}), old=out.get(id), witness=identities.get(key);
      if (old && old.side!==side || witness && witness!==id) return;
      identities.set(key,id);
      out.set(id,{side,rounds:(old?.rounds??0)+n});
    }
  }
  if ((['A','B'] as const).some(side=>[...out.values()].filter(p=>p.side===side).length>7)) return;
  return out;
}

/** No rotation metadata is needed for legacy matches with the fixed five. */
export function playedMapParticipants(maps:readonly MapScoreRecord[],a:Team,b:Team) {
  if (!maps.some(m=>m.participants)) return;
  const original=mapParticipants(a,b);
  const lists=maps.map(m=>m.participants ?? original);
  if (lists.some((m,i)=>maps[i]?.participants && (!legalMapLineup(a,m.A) && !sameFive(m.A,original.A) ||
      !legalMapLineup(b,m.B) && !sameFive(m.B,original.B)))) return;
  return roundsByParticipant(lists,maps.map(m=>m.teamAScore+m.teamBScore)) ? lists : undefined;
}

const sameFive=(a:readonly string[],b:readonly string[])=>five(a)&&a.every((id,i)=>id===b[i]);

/** The plan and completed map evidence must agree, including across refresh. */
export function validCheckpointRotations(live:SerializedLiveMatchState,registered?:{a:Team;b:Team}) {
  const drafts=live.mapDrafts;
  if (!drafts?.some(hasMapRotation)) return !live.mapScoreRecords?.some(m=>m.participants);
  const {teamA:a,teamB:b}=live;
  const side=live.controlledSide;
  if (!drafts.every(d=>d && (side==='A' ? d.teamBLineup===undefined : d.teamALineup===undefined) &&
      validMapRotation(a,b,d) && (!registered || validMapRotation(registered.a,registered.b,d)))) return false;
  const lineup=(i:number)=>mapParticipants(resolveMapTeam(a,drafts[i]?.teamALineup),resolveMapTeam(b,drafts[i]?.teamBLineup));
  const base=mapParticipants(a,b);
  for (const [i,score] of live.mapScoreRecords.entries()) {
    const actual=lineup(i);
    if (!sameParticipants(actual,score.participants ?? base)) return false;
  }
  return !live.players.length || sameParticipants(lineup(live.bo3.currentMapIndex),{
    A: live.players.filter(p=>p.teamSide==='A').map(p=>p.playerId),
    B: live.players.filter(p=>p.teamSide==='B').map(p=>p.playerId),
  });
}

export function equalRotationDrafts(a?: readonly MatchMapDraftConfig[],b?:readonly MatchMapDraftConfig[]) {
  if (!a?.some(hasMapRotation) && !b?.some(hasMapRotation)) return true;
  return JSON.stringify(a?.map(d=>[d.mapId,d.teamALineup,d.teamBLineup])) === JSON.stringify(b?.map(d=>[d.mapId,d.teamALineup,d.teamBLineup]));
}
