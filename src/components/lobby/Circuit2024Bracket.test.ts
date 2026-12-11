import { describe, expect, it } from 'vitest';
import { build2024FourTeamBracket, advance2024FourTeamBracket, kickoff2024 } from '../../store/format2024';
import { historicalStartData } from '../../data/eras/historicalSeasons';
import { circuitPlayoffLayout, kickoffGroupLayout } from './Circuit2024Bracket';
import type { ScheduleMatch } from '../../types';

describe('2024 tournament trees', () => {
  it('draws all six-team playoffs cards, with first round losers out and the real crossovers', () => {
    const matches=build2024FourTeamBracket('STAGE_PLAYOFFS','STAGE_2_PLAYOFFS','qa','A','B',['C','D','E','F']);
    const result=circuitPlayoffLayout(matches,true);
    const id=(slot:ScheduleMatch['bracketSlot'])=>matches.find(m=>m.bracketSlot===slot)!.id;
    expect(result.nodes).toHaveLength(8);
    expect(result.nodes.find(n=>n.match.id===id('UB_QF1'))?.loser).toBe('淘汰');
    expect(result.edges.filter(e=>e.from===id('UB_QF1'))).toEqual([{from:id('UB_QF1'),to:id('UB_SF1'),loser:false}]);
    expect(result.edges).toContainEqual({from:id('UB_F'),to:id('LB_F'),loser:true});
    expect(result.edges).toContainEqual({from:id('LB_F'),to:id('GF'),loser:false});
    const advanced=advance2024FourTeamBracket(matches.map(m=> m.id===id('UB_QF1') ?
      {...m,status:'COMPLETED',winnerId:'D',loserId:'C'} : m));
    expect(circuitPlayoffLayout(advanced,true).nodes.find(n=>n.match.id===id('UB_SF1'))?.match.teamBId).toBe('D');
  });
  it('shows Madrid as a separate four-team tree without a fictitious opener', () => {
    const matches=build2024FourTeamBracket('MASTERS_PLAYOFFS','MASTERS_SANTIAGO','qa','A','B');
    const result=circuitPlayoffLayout(matches,false);
    expect(result.nodes).toHaveLength(6);
    expect(result.columns).toHaveLength(4);
    expect(result.nodes.every(n=>n.match.bracketSlot!=='UB_QF1')).toBe(true);
  });
  it('keeps the three-team kickoff bye route, not the four-team lower match', () => {
    const teams=historicalStartData("hist-2024:edg")!.teams;
    const groups=kickoff2024(Object.fromEntries(teams.map(t=>[t.id,t]))).CN;
    expect(kickoffGroupLayout(groups,0).nodes).toHaveLength(5);
    const c=kickoffGroupLayout(groups,2);
    expect(c.nodes).toHaveLength(3);
    expect(c.nodes.find(n=>n.title==='胜者战')?.match.teamAId).toBe('hist-2024:edg');
    expect(c.edges).toContainEqual({from:'hist-2024:ko-CN-2-open1',to:'hist-2024:ko-CN-2-decider',loser:true});
  });
});
