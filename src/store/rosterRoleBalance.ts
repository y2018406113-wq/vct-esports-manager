import type { Player, PlayerRole } from '../types';

const essential = ['Controller', 'Initiator', 'Sentinel', 'Duelist'] as const;
export const missingCoreRole = (roster: readonly Player[]) => essential.find(role=>!roster.some(p=>p.role===role));

export function roleFit(roster: readonly Player[], role: PlayerRole): number {
  const same = roster.reduce((n,p)=>n + Number(p.role===role),0);
  // Fix a missing smoke/recon/sentinel seat before stacking a third duelist.
  return role === 'Flex' ? 0 : same === 0 ? 90 - 8 * essential.indexOf(role) : -same * (role === 'Duelist' ? 14 : 9);
}

export function missingRoleCount(roster: readonly Player[]) {
  return essential.reduce((n,role)=>n + Number(!roster.some(p=>p.role===role)),0);
}
