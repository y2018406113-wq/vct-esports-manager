import { useCareerStore } from '../../store';
import { currentPlayerSeasonStats, playerSeasonAcsText } from '../../store/seasonPlayerStats';
import { playerKey } from '../../utils/playerKey';
import type { Player } from '../../types';

export function PlayerSeasonAcs({ player }: { player:Pick<Player,'id'> }) {
  const row=useCareerStore(s=>currentPlayerSeasonStats(s).get(playerKey(player)));
  return <span data-testid="player-season-acs" className="block min-w-0 text-xs leading-snug text-copy tabular-nums">
    {playerSeasonAcsText(row)}
  </span>;
}
