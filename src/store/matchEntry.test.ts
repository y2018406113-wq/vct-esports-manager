import { describe, expect, it } from 'vitest';
import { TEAMS_2026 } from '../data';
import { draftMapLineup } from '../engine/BPEngine';
import { validDraftAgents } from '../engine/MapLineups';
import { matchPlaybooks, repairMapDraft, sanitizeMatchEntryState } from './matchEntry';
import type { Player, TacticalPlaybook, Team } from '../types';

describe('V4.2.2 match-entry repair',()=>{
  const a=TEAMS_2026[0]!, b=TEAMS_2026[1]!;
  it('does not replace a healthy team or manufacture new starters',()=>{
    expect(sanitizeMatchEntryState(a)).toBe(a);
    const team=sanitizeMatchEntryState({...a,roster:[...a.roster.slice(0,4),null as unknown as Player]});
    expect(team.roster).toHaveLength(4);
    expect(sanitizeMatchEntryState({...a,roster:[...a.roster.slice(0,4),a.roster[0]!]}).roster).toHaveLength(4);
  });
  it('repairs missing skill/agent/staff fields and a stale IGL without touching source data',()=>{
    const p={...a.roster[0],aim:NaN,gameSense:undefined,agentPool:['constructor','stale'],traits:null} as unknown as Player;
    const src={...a,headCoach:{id:'malformed'} as Team['headCoach'],designatedIglId:'former',roster:[p,...a.roster.slice(1)]};
    const team=sanitizeMatchEntryState(src);
    expect(team.roster[0]).toMatchObject({aim:p.rating,gameSense:p.rating,traits:[]});
    expect(team.roster[0]!.agentPool.length).toBeGreaterThan(0);
    expect(team.headCoach).toBeNull();
    expect(team.designatedIglId).toBeUndefined();
    expect(Number.isNaN(p.aim)).toBe(true);
  });
  it('clears an unregistered map substitution and repairs only the affected draft',()=>{
    const away=draftMapLineup(b,'haven');
    const row={teamALineup:[...a.roster.slice(0,4).map(p=>p.id),'sold'],teamAAgents:{sold:'jett'},teamBAgents:away};
    const clean=repairMapDraft(row,a,b,'haven');
    expect(clean.teamALineup).toBeUndefined();
    expect(validDraftAgents(a,clean.teamAAgents)).toBe(true);
    expect(clean.teamBAgents).toBe(away);
  });
  it('drops departed whiteboard and player-specific instructions, not anonymous role assignments',()=>{
    const id=a.roster[0]!.id;
    const book={roleAssignments:[{playerId:id},{playerId:'left'},{}],whiteboard:[{playerId:id},{playerId:'left'}]} as TacticalPlaybook;
    const [clean]=matchPlaybooks([book],a);
    expect(clean!.roleAssignments).toHaveLength(2);
    expect(clean!.whiteboard).toHaveLength(1);
    expect(book.whiteboard).toHaveLength(2);
  });
});
