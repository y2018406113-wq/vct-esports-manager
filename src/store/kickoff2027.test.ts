import { describe, expect, it } from 'vitest';
import { REGION_IDS } from '../data/regions';
import { createSeededRng } from '../engine/SeededRng';
import type { ScheduleMatch, Team } from '../types';
import { kickoff2027 } from './historicalKickoff';
import { extractBracketTopPlacements, propagateBracketWinners } from './tournamentEngine';

const cn = ['jdg', 'tyloo', 'xlg', 'edg', 'drg', 'aq', 'te', 'nova', 'wbg', 'blg', 'ag', 'at'];
const testTeams = (year: number) => Object.fromEntries(REGION_IDS.flatMap(region =>
  (region === 'CN' ? cn : Array.from({length:12}, (_,i) => region.toLowerCase() + i)).map(club => {
    const id = `hist-${year}:${club}`;
    return [id,{id,region} as Team];
  })));

describe('2027 Kickoff routing', () => {
  it('uses the official CN draw and four seeded byes', () => {
    const matches = kickoff2027(2027,testTeams(2027),[],true).CN;
    const key = (id: string | null) => id?.split(':')[1];
    expect(matches.slice(0,4).map(m => [key(m.teamAId),key(m.teamBId)])).toEqual([
      ['nova','wbg'],['drg','at'],['te','blg'],['aq','ag'],
    ]);
    expect(matches.slice(4,8).map(m => key(m.teamAId))).toEqual(['jdg','edg','tyloo','xlg']);
    expect(matches.filter(m => m.bestOf===5).map(m => m.bracketSlot)).toEqual(['UB_F','MB_F','LB_F','GF']);
    expect(matches).toHaveLength(31);
  });

  it.each([2027,2028])('advances %i with three unique qualifiers and exactly three losses for eliminated teams', year => {
    for (let seed=0; seed<64; seed++) {
      const rng = createSeededRng('kickoff:'+seed);
      let matches = kickoff2027(year,testTeams(year),[],year===2027).CN;
      const losses = new Map<string, number>();
      const matchBySlot = (slot: string) => matches.find(m => m.bracketSlot===slot)!;
      while (matches.some(m=>m.status==='PENDING')) {
        const next = matches.find(m => m.status==='PENDING' && m.teamAId && m.teamBId);
        expect(next).toBeDefined();
        const {teamAId:a,teamBId:b} = next!;
        expect(a).not.toEqual(b);
        const win = rng()<.5 ? a! : b!;
        const lose = win===a ? b! : a!;
        if(next!.bracketSlot!=='GF') {
          expect(losses.get(a!)??0).toBeLessThan(3);
          expect(losses.get(b!)??0).toBeLessThan(3);
          losses.set(lose,(losses.get(lose)??0)+1);
        }
        const completed: ScheduleMatch = {...next!,status:'COMPLETED',winnerId:win,loserId:lose};
        matches=propagateBracketWinners(matches.map(m=>m.id===completed.id?completed:m));
      }
      const placements=extractBracketTopPlacements(matches);
      expect(placements.first).toBe(matchBySlot('GF').winnerId);
      expect(placements.second).toBe(matchBySlot('GF').loserId);
      expect(placements.third).toBe(matchBySlot('LB_F').winnerId);
      const qualified=[placements.first,placements.second,placements.third];
      expect(new Set(qualified).size).toBe(3);
      for(const key of cn) {
        const id=`hist-${year}:${key}`;
        if(!qualified.includes(id))expect(losses.get(id)).toBe(3);
      }
    }
  });
});
