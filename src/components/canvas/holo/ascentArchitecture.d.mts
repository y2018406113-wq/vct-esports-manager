import type { CollisionPolygon, TacticalMapData } from '../../../types';

export function ascentBlock(map:TacticalMapData,poly:CollisionPolygon,material:unknown,
  shadow?:(x:number,z:number,width:number,depth:number,height:number)=>void):unknown;
export function ascentIsland(space:number,material:unknown):unknown;
