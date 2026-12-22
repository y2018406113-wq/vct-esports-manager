import { createSeededRng } from './SeededRng';
import type { Player, Team, TeamSide } from '../types';

export interface SkirmishResult {
  a: [id:string,handle:string];
  b: [id:string,handle:string];
  score: [number,number];
  winner: TeamSide;
}
export function bestSkirmishPlayer(team:Team):Player|undefined {
  return [...team.roster].sort((a,b)=>b.aim-a.aim||b.composure-a.composure||a.id.localeCompare(b.id))[0];
}
/** First to five; independent deterministic stream, never advances the series RNG. */
export function playSkirmish(matchId:string, teamA:Team, teamB:Team, selectedA?:string, selectedB?:string):SkirmishResult {
  const a=selectedA?teamA.roster.find(p=>p.id===selectedA):bestSkirmishPlayer(teamA);
  const b=selectedB?teamB.roster.find(p=>p.id===selectedB):bestSkirmishPlayer(teamB);
  if(!a||!b)throw new Error('Skirmish requires two registered starters');
  const rng=createSeededRng('skirmish:'+matchId);
  const rate=Math.max(.2,Math.min(.8,.5+(a.aim-b.aim)*.009+(a.composure-b.composure)*.0015));
  let x=0,y=0;
  while(x<5&&y<5) { if(rng()<rate)x++;else y++; }
  return {a:[a.id,a.handle],b:[b.id,b.handle],score:[x,y],winner:x===5?'A':'B'};
}
