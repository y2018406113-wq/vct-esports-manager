import type { Player } from '../types';

/** Transfers and yearly editions can rename ID prefixes but never the underlying player key. */
export const playerKey = (player: Pick<Player, 'id'>) => player.id.split(':p:').at(-1) ?? player.id;
