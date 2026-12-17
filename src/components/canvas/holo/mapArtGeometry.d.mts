import type { CollisionPolygon, MapId, TacticalMapData } from '../../../types';
import { themes } from './diorama.mjs';
import type { MiniatureArt } from './mapArtRegistry.mjs';

export function artBlock(map:TacticalMapData,poly:CollisionPolygon,index:number,material:unknown,p:typeof themes[MapId],art:MiniatureArt,
  shadow:(x:number,z:number,w:number,d:number,h:number)=>void):any;
export function artLandscape(map:TacticalMapData,material:unknown,p:typeof themes[MapId],art:MiniatureArt):any;
