import { useMemo } from 'react';
import type { CoachBoard } from '../../engine/CoachControl';
import { openingRegion } from '../../engine/OpeningSetup';
import type { CoachOrder, LivePlayerState, Point2D, TacticalMapData } from '../../types';
import { HoloMap } from '../canvas/holo/HoloMap';

type Props={
  map:TacticalMapData; board:CoachBoard; orders:readonly CoachOrder[];
  selectedId:string; onMove:(id:string,p:Point2D)=>void;
  onSelect:(id:string)=>void; onUnavailable:()=>void;
};
export default function OpeningSetupHolo({map,board,orders,selectedId,onMove,onSelect,onUnavailable}:Props) {
  const region=useMemo(()=>openingRegion(map,board.attacking),[map,board.attacking]);
  const players:LivePlayerState[]=board.players.map(p=>{
    const pose=orders.find(o=>o.playerId===p.playerId)?.pose??p.autoPose;
    return {playerId:p.playerId,handle:p.handle,agentId:p.agentId,teamSide:board.attacking?'A':'B',
      position:{...pose.position},facingRad:pose.facingRad,alive:true,hp:100,armor:p.stock.armor,credits:p.stock.credits,
      weaponId:p.stock.weaponId,sidearmId:p.stock.sidearmId,kills:0,deaths:0,assists:0,ultPoints:0,maxUltPoints:8,
      hasSpike:false,microCommand:'AUTO',utilityCharges:{}};
  });
  return <div className="opening-holo-board" data-testid="opening-holo-board">
    <HoloMap frame={{map,players,attackingSide:'A',roundPhase:'BUY_PHASE',roundNumber:board.roundNumber,paused:true,
      openingSetup:{attacking:board.attacking,rects:region.rects,selectedId,onMove,onSelect,snap:region.snap}}} onUnavailable={onUnavailable}/>
  </div>;
}
