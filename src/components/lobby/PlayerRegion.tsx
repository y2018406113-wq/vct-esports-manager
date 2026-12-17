import { importCount, isImport, MAX_IMPORTS } from '../../store/playerRegions';
import { playerResidency } from '../../data/residency';
import { useCareerStore } from '../../store/useCareerStore';
import type { Player, Team } from '../../types';

export function RegionBadge({ player, team, showLocal = false }: { player: Player; team: Team; showLocal?: boolean }) {
  const region = playerResidency(player);
  if (!region) return <span className="text-caption text-warn">国家/地区归属待核 · 暂占外援</span>;
  if (!isImport(player, team)) return showLocal ? <span className="text-caption text-muted">本土 · {region}</span> : null;
  return <span className="inline-block whitespace-nowrap rounded border border-info/40 bg-info/10 px-1.5 py-0.5 text-caption font-semibold text-info">
    外援 · {region}
  </span>;
}

export function ImportSlots({ team }: { team: Team }) {
  const academy = useCareerStore(s => s.youthAcademy.reserves);
  const count = importCount(team, academy.map(slot => slot.player));
  return <span className={count >= MAX_IMPORTS ? 'text-warn' : 'text-copy'}>外援 {count}/{MAX_IMPORTS}</span>;
}
