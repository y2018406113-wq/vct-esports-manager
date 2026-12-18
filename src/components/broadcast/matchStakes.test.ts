import { expect,it } from 'vitest';
import { matchStakes,recentMulti } from './matchStakes';
import type { KillFeedEvent } from '../../types';
it('labels map point, series point, and overtime without changing results',()=>{
  const series={bestOf:3,teamAMapsWon:1,teamBMapsWon:0} as const;
  expect(matchStakes(12,11,series)).toMatchObject({point:'A',matchPoint:true,overtime:false});
  expect(matchStakes(12,12,series)).toMatchObject({point:undefined,matchPoint:false,overtime:true});
  expect(matchStakes(12,13,series)).toMatchObject({point:'B',matchPoint:false,overtime:true});
});
it('counts distinct enemy kills within the current round and expires the ribbon',()=>{
  const events=Array.from({length:5},(_,i)=>({killerHandle:'ace',killerId:'a',victimId:String(i),killerSide:'A',victimSide:'B',roundNumber:7,timestampSec:10} as KillFeedEvent));
  expect(recentMulti(events,7,12)).toBe('ace · 五杀 ACE');
  expect(recentMulti(events,7,15)).toBeUndefined();
  expect(recentMulti(events,8,12)).toBeUndefined();
});
