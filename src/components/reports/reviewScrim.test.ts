import { expect,it } from 'vitest';
import type { MatchReport } from '../../types';
import { reviewScrimTarget } from './DeepMatchReview';

it('uses the worst known map for either side and leaves unidentified games alone',()=>{
  const report:MatchReport={id:'x',year:2090,teamA:{id:'A',name:'A',shortName:'A'},teamB:{id:'B',name:'B',shortName:'B'},
    score:[1,2],maps:[['ascent',13,4,'live'],['bind',9,13,'live'],['lotus',4,13,'live']],players:[]};
  expect(reviewScrimTarget(report,'A')).toEqual({map:'lotus',opponentId:'B'});
  expect(reviewScrimTarget(report,'B')).toEqual({map:'ascent',opponentId:'A'});
  expect(reviewScrimTarget(report,null)).toBeUndefined();
  expect(reviewScrimTarget({...report,maps:[]},'A')).toBeUndefined();
});
