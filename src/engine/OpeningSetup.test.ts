import {expect,it} from 'vitest';
import {ALL_MAPS} from '../data/maps';
import {formationOrders,openingRegion,halfOpeningKey} from './OpeningSetup';
import {distance,isPointWalkable,pointInPolygon} from './Navigation';

it('closes all 13 authenticated buy regions: no overlap, all defense sites and no attack plant zone',()=>{
  for(const map of ALL_MAPS){
    const a=openingRegion(map,true),d=openingRegion(map,false);
    expect(a.cells.length,map.id).toBeGreaterThan(100);
    expect(d.cells.length,map.id).toBeGreaterThan(100);
    expect(a.mask.some((v,i)=>!!v&&!!d.mask[i]),map.id).toBe(false);
    expect(a.contains(map.defenderSpawn),map.id).toBe(false);
    expect(d.contains(map.attackerSpawn),map.id).toBe(false);
    for(const zone of map.siteZones){
      const p=d.snap(zone.plantPoint);
      expect(p&&d.contains(p)&&pointInPolygon(p,zone.plantPolygon),map.id+':'+zone.site).toBe(true);
      expect(distance(p!,zone.plantPoint),map.id).toBeLessThan(15);
      expect(a.contains(zone.plantPoint),map.id).toBe(false);
    }
    for(const i of a.cells){
      const p={x:(i%250)*4+2,y:Math.floor(i/250)*4+2};
      expect(map.siteZones.some(z=>pointInPolygon(p,z.plantPolygon)),map.id).toBe(false);
    }
    for(const [region,click] of [[a,map.defenderSpawn],[d,map.attackerSpawn]] as const){
      const p=region.snap(click);expect(p&&region.contains(p)&&isPointWalkable(map,p,3),map.id).toBe(true);
    }
  }
},90000);

it('all tactical formations are deterministic with five separated legal poses and half-scope isolation',()=>{
  const players=Array.from({length:5},(_,i)=>({playerId:'p'+i,agentId:'jett'}));
  for(const map of ALL_MAPS)for(const attacking of [true,false]){
    const r=openingRegion(map,attacking);
    const presets=attacking?['control','rush-a','rush-b','split'] as const:['standard','one-three','stack-a','stack-b'] as const;
    for(const p of presets){
      const orders=formationOrders(map,attacking,players,p);
      expect(formationOrders(map,attacking,players,p)).toEqual(orders);
      expect(orders.every(o=>!!o.pose&&r.contains(o.pose.position)),map.id+':'+p).toBe(true);
      for(let i=0;i<orders.length;i++)for(let j=0;j<i;j++)expect(distance(orders[i]!.pose!.position,orders[j]!.pose!.position)).toBeGreaterThanOrEqual(20);
    }
  }
  expect(halfOpeningKey('slot','match','ascent',1,true)).toEqual(halfOpeningKey('slot','match','ascent',12,true));
  expect(halfOpeningKey('slot','match','ascent',1,true)).not.toEqual(halfOpeningKey('slot','match','ascent',13,false));
  expect(halfOpeningKey('slot','other','ascent',1,true)).not.toEqual(halfOpeningKey('slot','match','ascent',1,true));
},90000);
