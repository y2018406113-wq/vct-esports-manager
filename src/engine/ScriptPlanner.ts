import { scriptFor, type ScriptSide, type TacticScript } from '../data/tacticScripts';
import type { MapId, Team, AttackCallId, DefenseCallId } from '../types';
import type { AttackerTacticalRole } from './TacticalAI';
import { isKeyBuyRound } from './EconomyManager';

export const attackOpen = { rush: 'execute', mid: 'split', info: 'spread', hold: 'quiet' } satisfies Record<string, AttackCallId>;
export const defenseOpen = { rush: 'probe', mid: 'cover', info: 'probe', hold: 'cover' } satisfies Record<string, DefenseCallId>;

// Keep a complete role distribution by swapping responsibilities, not player/agent identities.
// One player leads each assignment; other players with the same preference keep their pace bias.
export function leadDuties(roles: Map<string, AttackerTacticalRole>, script: TacticScript) {
  const duties = { entry: 'ENTRY', lurk: 'LURK', anchor: 'SUPPORT' } as const;
  const players = Array.from(roles.keys());
  for (const duty of ['entry', 'lurk', 'anchor'] as const) {
    const lead = players.find(id => script.duties[id] === duty);
    if (!lead || roles.get(lead) === duties[duty]) continue;
    const former = players.find(id => roles.get(id) === duties[duty]);
    if (former) roles.set(former, roles.get(lead)!);
    roles.set(lead, duties[duty]);
  }
}

// Score-only matches have no positions or individual wallets. Compile roster fit once per
// half, in team-rating points. A poor fit costs points; no free bonus for filling the form.
export function quickScript(team: Team, map: MapId, side: ScriptSide) {
  const script = scriptFor(team, map, side);
  if (!script || !team.roster.length) return;
  const { opening, mid, post, risk, sniper, duties } = script;
  const fit = (v: number) => Math.max(-1, Math.min(1, (v - 81) / 12));
  let openFit = 0, midFit = 0, postFit = 0, dutyFit = 0, sniperFit = 0;
  const seen = new Set<string>();
  for (const p of team.roster) {
    if (opening !== 'auto') openFit += fit(opening === 'rush' ? p.aim : opening === 'mid' ? p.utility :
      opening === 'info' ? p.gameSense : p.composure);
    if (mid !== 'auto') midFit += fit(mid === 'burst' ? p.utility : mid === 'rotate' ? p.gameSense : p.composure);
    if (post !== 'auto') postFit += fit(post === 'hunt' ? p.aim : post === 'flank' ? p.gameSense : p.clutch);
    if (p.id === sniper) sniperFit = fit(p.aim + (p.traits.includes('operator_ace') ? 6 : -5));
    const duty = duties[p.id];
    if (!duty) continue;
    const skill = duty === 'entry' ? p.aim : duty === 'lurk' ? p.gameSense : p.clutch;
    dutyFit += seen.has(duty) ? -0.65 : fit(skill);
    seen.add(duty);
  }
  return {
    fit: Math.max(-1.5, Math.min(1.5, (openFit * .55 + midFit * .75 + postFit * .45) / team.roster.length + dutyFit * .23)),
    sniper: sniperFit * (side === 'attack' ? .2 : .4),
    risk,
  };
}

export function scriptRoundEdge(plan: ReturnType<typeof quickScript>, round: number, losses: number,
  ownScore: number, oppScore: number) {
  if (!plan) return 0;
  const halfRound = (round - 1) % 12;
  const adjustment = plan.risk === 'force' ? 1 : plan.risk === 'eco' ? -1 : 0;
  // The first loss creates a marginal buy. Forcing helps now, saving helps the following buy.
  const economy = losses && halfRound >= 3 && round < 25 && !isKeyBuyRound({ roundNumber: round, ownScore, oppScore })
    ? adjustment * (losses % 2 === 1 ? 1.5 : -1.75) : 0;
  return plan.fit + (round >= 25 || (halfRound >= 2 && !losses) ? plan.sniper : 0) + economy;
}
