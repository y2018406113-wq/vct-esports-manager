import { describe, expect, it } from 'vitest';
import { CN_2027_ROSTER, PENDING_2027_HOTFIX } from './cn2027Roster';
import { normalizeCountryRegion } from '../residency';
describe('CN 2027 roster manifest',()=>{
 it('lists 12 qualification slots with exactly 5 starters per club and unique known player IDs',()=>{
  expect(CN_2027_ROSTER).toHaveLength(12);
  expect(CN_2027_ROSTER.filter(c=>c.qualification==='partner')).toHaveLength(8);
  expect(CN_2027_ROSTER.filter(c=>c.qualification==='temporary')).toHaveLength(2);
  expect(CN_2027_ROSTER.filter(c=>c.qualification==='national')).toHaveLength(2);
  const players=CN_2027_ROSTER.flatMap(c=>[...c.starters,...(c.reserves??[])]);
  const ids=players.flatMap(p=>p[1]===null?[]:[p[1]]);
  expect(players).toHaveLength(66);
  expect(ids).toHaveLength(65);
  expect(CN_2027_ROSTER.find(c=>c.id==='xlg')!.starters[4]).toEqual(['Zeus',46135,'PH']);
  expect(PENDING_2027_HOTFIX).not.toHaveProperty('xlgFifth');
  expect(new Set(ids).size).toBe(ids.length);
  expect(CN_2027_ROSTER.every(c=>c.starters.length===5&&c.coaches.length>=1)).toBe(true);
  expect(CN_2027_ROSTER.find(c=>c.id==='nova')!.starters).toBe(PENDING_2027_HOTFIX.novaStarters);
  expect(players.every(p=>!p[2]||normalizeCountryRegion(p[2])===p[2])).toBe(true);
 });
});
