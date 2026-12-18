import type { PlayerRole } from '../types';
import { createSeededRng } from '../engine/SeededRng';

export const PROSPECT_ROLES=['Duelist','Initiator','Controller','Sentinel','Flex'] as const;
export const SCOUT_ROLE_LABELS:Record<PlayerRole,string>={Duelist:'决斗',Initiator:'先锋',Controller:'控场',Sentinel:'哨位',Flex:'自由人'};

const roleBag=(key:string,cycle:number)=>{
  const list:PlayerRole[]=[...PROSPECT_ROLES];
  const rng=createSeededRng('balanced-prospects/'+key+'/'+cycle);
  for(let i=list.length-1;i>0;i--){
    const j=Math.floor(rng()*(i+1));[list[i],list[j]]=[list[j]!,list[i]!];
  }
  return list;
};

/** Within successive natural scout batches each role appears once; avoid boundary runs as well. */
export function balancedProspectRole(key:string,ordinal:number):PlayerRole{
  const cycle=Math.floor(ordinal/PROSPECT_ROLES.length),pos=ordinal%PROSPECT_ROLES.length;
  const bag=roleBag(key,cycle);
  if(cycle>0&&bag[0]===roleBag(key,cycle-1).at(-1)) [bag[0],bag[1]]=[bag[1]!,bag[0]!];
  return bag[pos]!;
}
