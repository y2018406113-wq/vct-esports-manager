import { expect, it } from 'vitest';
import { exactVctLineup } from './BPEngine';
import { useCareerStore } from '../store/useCareerStore';
import { mapAdvisor } from '../store/smartAdvisor';
import { vctComposition } from '../data/vctMapMeta';

it('uses the exact named Abyss lineup for 2026 SEN and distinguishes the full template from the current roster',()=>{
  useCareerStore.getState().startNewCareer('hist-2026:sen','hist-2026:sen:career:v424-qa');
  try {
    const state=useCareerStore.getState();
    const team=state.teams[state.userTeamId!]!, opponent=state.teams['hist-2026:g2']!;
    expect(state.seasonYear).toBe(2026);
    expect(team.shortName).toBe('SEN');
    const advice=mapAdvisor(team,opponent,'abyss',true);
    const exact=exactVctLineup(team,'abyss','双烟控窄口')!;
    expect(new Set(Object.values(exact.agents))).toEqual(new Set(['yoru','omen','astra','sova','cypher']));
    expect(exact.score).toBe(100);
    expect(exactVctLineup(team,'abyss',exact.setup.name)).toEqual(exact);
    expect(advice.suggested?.setup.name).toBe('双烟控窄口');
    expect(new Set(Object.values(advice.agents))).toEqual(new Set(advice.suggested!.setup.agents));
    expect(vctComposition(Object.values(advice.agents),'abyss').score).toBe(advice.suggested!.score);
    expect(advice.facts.join('')).toContain('满配 100/100');
    expect(exactVctLineup({...team,roster:team.roster.slice(0,4)},'abyss',exact.setup.name)).toBeUndefined();
  } finally { useCareerStore.getState().resetStore(); }
});
