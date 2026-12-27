import {expect,it} from 'vitest'
import {cards,draw,byGrade,pool} from './pool'
import {profileFor,ultimateRating} from './ratings'
import {attributes,buildSide} from './roster'
import {getTeamIglStats,getIglModifiersSummary} from '../engine/IglModifiers'
import {average,lineupIssue,rentals} from './duel/model'
import {activeBonds,available,atRisk,initial,stageOf,solve,checks} from './club'

it('all ninety-six approved profile identities are complete, five-dimensional and UT OVR is exactly weighted',()=>{
 expect(pool).toHaveLength(96)
 expect(new Set(pool.map(p=>p.id)).size).toBe(96)
 for(const c of pool){
  const profile=profileFor(c.id)
  expect(c.ovr).toBe(ultimateRating(c));expect(c.ovr).toBe(profile.ovr)
  expect([c.aim,c.gameSense,c.clutch,c.utility,c.composure,c.iglReading,c.iglCalling].every(v=>Number.isInteger(v)&&v>=1&&v<=99)).toBe(true)
  expect(attributes(c,[])).toEqual({aim:c.aim,gameSense:c.gameSense,clutch:c.clutch,utility:c.utility,composure:c.composure})
 }
 expect(cards['23东京Alfajer']!.ovr).toBe(96)
 expect(cards['23洛杉矶Ethan']).toMatchObject({ovr:93,grade:'SSR'})
 expect(cards['24首尔ZmjjKK']!.composure).toBeGreaterThan(cards['23洛杉矶Demon1']!.composure)
 expect(cards['24首尔ZmjjKK']!.ovr).toBe(96)
 expect(cards['23洛杉矶Demon1']!.ovr).toBe(96)
})
it('actual FNC injection elects Boaster from approved leadership stats, not gun score; bonds once',()=>{
 const ids=pool.filter(c=>c.team==='FNC').slice(0,5).map(c=>c.id)
 const home=buildSide('test','A',ids,'FNC')
 const captain=getTeamIglStats(home.team)
 expect(captain.iglPlayer?.handle).toBe('Boaster')
 expect(captain.reading).toBe(98);expect(captain.calling).toBe(99)
 expect(home.team.roster.filter(p=>p.isIgl).length).toBe(1)
 expect(getIglModifiersSummary(captain).antiThrowBonus).toBeCloseTo(.045)
 for(const p of home.team.roster){const c=cards[home.versions[p.id]!]!
  expect(p.rating).toBe(c.ovr);expect(p.iglReading).toBe(c.iglReading);expect(p.iglCalling).toBe(c.iglCalling)
  expect(p).toMatchObject(attributes(c,activeBonds(ids)))
 }
 expect(captain.iglPlayer?.aim).toBe(86)
})
it('fair rental and top S + cheap captain are counted by actual rating and fixed rarity',()=>{
 expect(average(rentals.fair)).toBe(82.8)
 expect(lineupIssue([...rentals.fair],true)).toBe('')
 const variants=[
 ['24首尔ZmjjKK','Boo','Life','Biank','leaf'],
 ['23洛杉矶Demon1','Laz','Karon','FengF','trent'],
 ['24首尔ZmjjKK','ANGE1','Less','d4v41','leaf']
 ]
 for(const ids of variants){
  expect(lineupIssue(ids,true)).toBe('')
  const {team}=buildSide('fair','A',ids,'fair')
  expect(getTeamIglStats(team).iglPlayer?.handle).toBe(ids[1])
 }
 expect(lineupIssue(['24首尔ZmjjKK','23洛杉矶Demon1','Boo','Laz','mindfreak'],true)).not.toBe('')
})
import {edition} from './development'
it('guaranteed hero uses rarity before overall score, no exceptional SSR filler, SBC protection/level checks',()=>{
 expect(byGrade.SSR.some(c=>c.id==='23洛杉矶Ethan')).toBe(true)
 for(const roll of [0,.01,.2,.9999])for(const pack of ['basic','gold','legend'] as const){
  const [hero,...fill]=draw(pack,()=>roll)
  expect(fill.every(id=>['SR','R'].includes(cards[id]!.grade))).toBe(true)
  if(pack==='gold')expect(['SSR','S']).toContain(edition(hero!)!.grade)
 }
 const c={...initial(),owned:Object.fromEntries(pool.map(p=>[p.id,2]))}
 expect(available(c,stageOf(c,'cycle')!,'23洛杉矶Ethan')).toBe(0)
 expect(atRisk({...c,owned:{'23洛杉矶Ethan':1}},['23洛杉矶Ethan'])).toEqual(['23洛杉矶Ethan'])
 const target={...c,progress:{...c.progress,demon:2}}
 const s=stageOf(target,'demon')!, chosen=solve(target,s)
 expect(chosen).toHaveLength(5)
 expect(checks(target,s,chosen).every(x=>x[1])).toBe(true)
 expect(chosen.some(id=>['S','SSR'].includes(cards[id]!.grade)&&cards[id]!.ovr>=88)).toBe(true)
})