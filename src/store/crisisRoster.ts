import { CRISIS_SIGNING_MAX_SALARY, isFinanceCrisis, isSeasonRescue } from './financeCrisis';
import { contractOf } from './transferEngine';
import { academyPlayers, manageAcademy, type AcademyAction } from './youthAcademy';
import { playableFive } from './transferWindow';
import { playerKey } from './playerRegions';
import type { CareerState } from './useCareerStore';

/** Assemble only missing seats. Existing contracts, paid signings and starters are untouched. */
export function repairCrisisRoster(state: CareerState): Partial<CareerState> | null {
  const teamId = state.userTeamId;
  if (!teamId || !state.activeSlotId || state.activeLiveMatch || state.preparation ||
      (!isFinanceCrisis(state.clubFinance.balance) && !isSeasonRescue(state.clubFinance,state.seasonYear,teamId))) return null;
  let next = state, patch: Partial<CareerState> = {};
  for (let i=0;i<5;i++) {
    const owner = next.teams[teamId];
    if (!owner) return null;
    if (playableFive(owner)) return patch;
    if (owner.roster.length >= 5) return null;
    const reserves = [...(owner.reserves ?? []), ...next.youthAcademy.reserves.map(x=>x.player).filter(p=>p.teamId===teamId)];
    const academy = academyPlayers(next.youthAcademy,teamId)
      .filter(p=>!next.youthAcademy.listed.includes(p.id) && contractOf(next.transferMarket,p).salary<=CRISIS_SIGNING_MAX_SALARY);
    const options: AcademyAction[] = [
      ...reserves.map(p=>({kind:'restore' as const,id:p.id,outgoing:''})),
      ...academy.map(p=>({kind:'promote' as const,id:p.id,outgoing:''})),
      {kind:'callup'},
    ];
    let move: Partial<CareerState> | undefined;
    for (const option of options) {
      const change = manageAcademy(next, option).patch;
      const incoming = change?.teams?.[teamId]?.roster.at(-1);
      if (!change || !incoming) continue;
      if (option.kind==='callup') {
        const book=change.transferMarket ?? next.transferMarket, key=playerKey(incoming);
        const terms=contractOf(book,incoming);
        change.transferMarket={...book,contracts:{...book.contracts,[key]:{...terms,
          salary:Math.min(terms.salary,CRISIS_SIGNING_MAX_SALARY), years:1}}};
      }
      move=change;
      break;
    }
    if (!move) return null;
    patch={...patch,...move};
    next={...next,...move};
  }
  return playableFive(next.teams[teamId]) ? patch : null;
}
