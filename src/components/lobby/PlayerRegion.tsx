import { useCareerStore } from '../../store';
import { registrationSummary } from '../../store/transferEngine';
import { importCount, isImport, MAX_IMPORTS, playerRegion } from '../../store/playerRegions';
import type { Player, Team } from '../../types';

export function RegionBadge({ player, team, showLocal = false }: { player: Player; team: Team; showLocal?: boolean }) {
  const region = playerRegion(player);
  if (!region) return <span className="text-caption text-muted">所属赛区待核</span>;
  if (!isImport(player, team)) return showLocal ? <span className="text-caption text-muted">本土 · {region}</span> : null;
  return <span className="inline-block whitespace-nowrap rounded border border-info/40 bg-info/10 px-1.5 py-0.5 text-caption font-semibold text-info">
    外援 · {region}
  </span>;
}

export function ImportSlots({ team }: { team: Team }) {
  const count = useCareerStore(s => s.activeSlotId && s.userTeamId === team.id ?
    registrationSummary(s,team).imports : importCount({...team,roster:[...team.roster,...team.reserves??[]]}));
  return <span className={count >= MAX_IMPORTS ? 'text-warn' : 'text-copy'}>外援 {count}/{MAX_IMPORTS}</span>;
}
