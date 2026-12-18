import { proRegenId } from '../data/proRegenIds';
import { careerRegenIds } from './regenRegistry';
import { createSeededRng } from '../engine/SeededRng';
import { missingCoreRole, roleFit } from './rosterRoleBalance';
import { localSimulationNationality, withPlayerResidency } from '../data/residency';
import type { Player, Team } from '../types';
import type { CareerState } from './useCareerStore';
import { transferWindow } from './transferWindow';
import { boardWindow } from './aiClubWindow';
import { closeFreeAuctions } from './contractMarket';
import { clubKey } from './dynasty';
import { carryEdits } from './playerEditor';
import { playerKey, playerRegion } from './playerRegions';
import { clubPlayers, contractOf, defaultContract, marketRegion, moveRoster, news, registrationError, replace, reserves, restriction, winRate } from './transferEngine';

const strengths = ['aim','gameSense','clutch','utility','composure'] as const;
type Strength = typeof strengths[number];
type Slot = { team:Team; player:Player; salary:number; value:number; loss:number; rate:number; gap:Strength; roles:ReadonlyMap<Player['role'],number> };

// Five balanced roles can still hide a shared weakness in the other four players.
function lineGap(team:Team, leaving:Player) {
  const others = team.roster.filter(p => p !== leaving);
  const total = (key:Strength) => others.reduce((n,p) => n + p[key],0);
  return strengths.reduce((weak,key) => total(key) < total(weak) ? key : weak);
}
function need(slot: Slot, player: Player, offseason: boolean, protectRoles: boolean) {
  const { team, player: outgoing, rate } = slot;
  const newRole = !slot.roles.has(player.role);
  const opens = Number(player.role !== outgoing.role && outgoing.role !== 'Flex' && slot.loss > 0);
  const fills = Number(player.role !== 'Flex' && newRole);
  if ((protectRoles && fills < opens) || (offseason && player.role === 'Duelist' && outgoing.role !== 'Duelist' &&
    (slot.roles.get('Duelist') ?? 0) >= 2)) return -Infinity;
  const roleRepair = offseason ? fills - opens : 0;
  const gain = .7 * (player.rating - outgoing.rating) + .3 * (player[slot.gap] - outgoing[slot.gap]);
  return gain * (1.18 - .36 * rate) + 10 * roleRepair + (player.role === outgoing.role ? 0
    : (newRole ? 7 : 0) - slot.loss) - (outgoing.id === team.designatedIglId ? 5 : 0);
}
function afford(team: Team, expense: number) {
  // Keep a reserve for operations even after the replacement's first annual payroll.
  return Number.isSafeInteger(expense) && expense >= 0 && team.budget - expense >= Math.max(10000, .08 * team.budget);
}

export function runLeagueWindow(s: CareerState, key: string): Partial<CareerState> {
  if (!s.activeSlotId || !s.userTeamId || s.activeLiveMatch || s.preparation || !transferWindow(s).open) return {};
  const window = (s.transferMarket.window ?? 0) + 1;
  const activity = s.transferMarket.aiActivity ?? 'standard';
  const offseason = transferWindow(s).offseason;
  let next = offseason ? boardWindow(closeFreeAuctions(s,window),window) : s;
  const passes = activity==='active' ? 3 : activity==='conservative' && window%3!==0 ? 0 : 1;
  for (let i = 0; i < passes; i++) {
    const patch = leagueDeals(next, i ? key + ':' + i : key, window, offseason);
    next = { ...next, ...patch };
    if (!patch.teams) break;
  }
  return { transferMarket:{...next.transferMarket,window},
    ...(next.teams !== s.teams ? { teams:next.teams, freeAgents:next.freeAgents, playerPatches:next.playerPatches } : {}) };
}

function leagueDeals(s: CareerState, key: string, window: number, offseason: boolean): Partial<CareerState> {
  let book = { ...s.transferMarket, window };
  // Keep the original standard midseason decision path for existing careers.
  const protectRoles = offseason || book.aiActivity === 'active' || book.aiActivity === 'conservative';
  const blocked = new Set([s.userTeamId, book.loan?.partnerId, book.talk?.sellerId, ...book.inbox.map(b => b.buyerId)]);
  const cooling = (book.news ?? []).filter(n => window - n.window <= (book.aiActivity === 'active' ? 1 : 2));
  const clubs = new Set(cooling.flatMap(n => n.clubs)), players = new Set(cooling.flatMap(n => n.players));
  const roll = createSeededRng('market:' + s.seasonYear + ':' + key + ':' + window);
  const slots: Slot[] = [];
  const teams = { ...s.teams };
  const contracts = { ...book.contracts };
  for (const team of Object.values(teams)) {
    if (blocked.has(team.id) || clubs.has(clubKey(team.id)) || restriction(team)) continue;
    const rate = winRate(s, team);
    const roles = new Map<Player['role'],number>();
    for (const p of team.roster) roles.set(p.role,(roles.get(p.role) ?? 0) + 1);
    for (const player of team.roster) {
      if (player.emergencyCallUp || players.has(playerKey(player)) ||
          (offseason && team.aiClub?.recap?.renewed===player.handle)) continue;
      const { salary, value } = contractOf(book, player);
      const loss = roles.get(player.role)! > 1 ? 0 : 7;
      slots.push({team, player, salary, value, loss, rate, gap:lineGap(team,player), roles});
    }
  }

  // Only make a two-way move when both managers improve their fit. Teams with a
  // surplus at a role can trade a stronger player for coverage and a cash top-up.
  let best: { a:Slot; b:Slot; cash:number; score:number } | undefined;
  for (const [i, a] of slots.entries()) {
    for (let k = 0; k < i; k++) {
      const b = slots[k]!;
      if (a.team === b.team) continue;
      const left = need(a,b.player,offseason,protectRoles), right = need(b,a.player,offseason,protectRoles);
      if (left < .5 || right < .5) continue;
      const cash = Math.round((b.value - a.value) * .7 / 100) * 100; // positive: A pays B
      if (!afford(a.team, b.salary + Math.max(0, cash)) || !afford(b.team, a.salary + Math.max(0,-cash))) continue;
      if (registrationError(s,replace(a.team,a.player,b.player)) || registrationError(s,replace(b.team,b.player,a.player))) continue;
      const score = Math.min(left,right) + (left+right)*.3 - Math.abs(cash)/85000 + roll()*1.8;
      if (!best || best.score < score) best = { a,b,cash,score };
    }
  }
  if (best) {
    const { a,b,cash } = best;
    teams[a.team.id] = { ...replace(a.team,a.player,b.player), budget:a.team.budget - cash - b.salary };
    teams[b.team.id] = { ...replace(b.team,b.player,a.player), budget:b.team.budget + cash - a.salary };
    for (const p of [a.player,b.player])
      contracts[playerKey(p)] = { ...contractOf(book,p), prepaidThrough:s.seasonYear+Number(s.phase==='COMPLETED') };
    blocked.add(a.team.id); blocked.add(b.team.id);
    const fee = cash ? ' · ' + (cash > 0 ? a : b).team.shortName + ' 补差 $' + Math.abs(cash).toLocaleString('zh-CN') : '';
    book = { ...news(book,s.seasonYear,'swap',[a.team,b.team],[a.player,b.player],
      a.team.shortName + ' 签入 ' + b.player.handle + '，' + b.team.shortName + ' 换入 ' + a.player.handle + fee), window };
  }

  let pick: { slot:Slot; incoming:Player; score:number } | undefined;
  for (const incoming of best && book.aiActivity === 'conservative' ? [] : s.freeAgents) {
    // Custom-player auctions have their own settlement; never poach a promised
    // free signing, a custom-creator return option, or a just-released player.
    if (incoming.customProfile || incoming.customRelease || incoming.id === book.talk?.targetId
      || !marketRegion(incoming) || players.has(playerKey(incoming))) continue;
    const salary = defaultContract(incoming,false).salary;
    for (const slot of slots) {
      if (blocked.has(slot.team.id) || !afford(slot.team,salary)) continue;
      const gain = need(slot,incoming,offseason,protectRoles);
      if (gain < 2 || registrationError(s,replace(slot.team,slot.player,incoming))) continue;
      const score = gain + 3*(1-slot.rate) + roll() - salary/slot.team.budget*10;
      if (!pick || pick.score < score) pick = { slot,incoming,score };
    }
  }
  let freeAgents = s.freeAgents;
  if (pick) {
    const { slot: {team,player}, incoming } = pick;
    const released = { ...player, originRegion:playerRegion(player), teamId:'free-agent' };
    const terms = { ...defaultContract(incoming,false), years:1 };
    teams[team.id] = { ...replace(team,player,incoming), budget:team.budget-terms.salary };
    contracts[playerKey(incoming)] = { ...terms, prepaidThrough:s.seasonYear+Number(s.phase==='COMPLETED') };
    contracts[playerKey(player)] = defaultContract(released,true);
    freeAgents = [...freeAgents.filter(p => p.id !== incoming.id), released];
    book = { ...news(book,s.seasonYear,'free',[team],[incoming,player],
      team.shortName + ' 免签 ' + incoming.handle + ' · ' + player.handle + ' 转为自由身'), window };
  }
  const moved = best || pick;
  return {
    ...(moved ? carryEdits({teams,freeAgents},s.playerPatches) : {}),
    transferMarket:{ ...book, contracts },
  };
}

/** Finish AI registrations only at the closing bell. Never spend user's cash,
 * consume an in-flight free-agent quote, or auto-enrol a player for the coach. */

export function completeAiRosters(s:CareerState): Partial<CareerState> {
  const teams={...s.teams}, contracts={...s.transferMarket.contracts};
  let freeAgents=s.freeAgents, book=s.transferMarket, changed=false;
  let names:Set<string>|undefined;
  const held = new Set([...(book.freeAuctions??[]).map(a=>a.playerKey),
    ...(book.news??[]).filter(n=>n.operation==='expiry' && (book.window??0)-n.window<=2).flatMap(n=>n.players)]);
  for(const initial of Object.values(teams)) {
    if(initial.id===s.userTeamId||initial.roster.length>=5) continue;
    let team=initial;
    const add:string[]=[];
    while(team.roster.length<5) {
      const promote = (p: Player) => ({ ...team, roster: [...team.roster, p], reserves: reserves(team).filter(q => q.id !== p.id) });
      const need=missingCoreRole(team.roster);
      const useful=(p:Player)=>!need || !team.roster.some(q=>q.role===p.role) && p.role!=='Flex';
      const compare=(a:Player,b:Player)=>roleFit(team.roster,b.role)-roleFit(team.roster,a.role)||b.rating-a.rating;
      const bench = reserves(team).filter(p=>useful(p)&&!registrationError(s,promote(p))).sort(compare)[0];
      const fallback=freeAgents.filter(p=>!held.has(playerKey(p))&&useful(p)&&!p.customRelease&&p.id!==book.talk?.targetId&&marketRegion(p)&&
        !registrationError(s,moveRoster(team,[],[p])))
        .sort(compare).find(p=>afford(team,defaultContract(p,false).salary));
      if (bench && (!fallback || compare(bench,fallback)<=0 || bench.role===fallback.role)) {
        team = promote(bench); add.push(bench.handle); continue;
      }
      if(fallback) {
        const terms={...defaultContract(fallback,false),years:1};
        team={...moveRoster(team,[],[fallback]),budget:team.budget-terms.salary};
        freeAgents=freeAgents.filter(p=>p.id!==fallback.id);
        contracts[playerKey(fallback)]={...terms,prepaidThrough:s.seasonYear+Number(s.phase==='COMPLETED')};
        add.push(fallback.handle); continue;
      }
      // No solvency or availability gamble: a free, local academy emergency
      // call-up is fictional, cannot be transferred, and costs no club cash.
      const role:Player['role']=need??'Flex';
      const roleAgent={Initiator:'sova',Controller:'omen',Sentinel:'killjoy',Duelist:'jett',Flex:'sage'};
      const used=new Set([...Object.values(teams).flatMap(clubPlayers),...team.roster,...freeAgents].map(playerKey));
      let number=1, key='emergency-'+clubKey(team.id)+'-'+s.seasonYear+'-';
      while(used.has(key+number)) number++;
      const kid = withPlayerResidency<Player>({
        id:team.id+':p:'+key+number,handle:proRegenId(team.region,key+number,names??=careerRegenIds(s)).handle,name:'本区青训临时补位（模拟）',
        teamId:team.id,originRegion:team.region,nationality:localSimulationNationality[team.region], role,agentPool:[roleAgent[role]],traits:[],
        rating:68,aim:68,gameSense:68,clutch:68,utility:68,composure:68,emergencyCallUp:true,
      });
      const filled = { ...team, roster: [...team.roster, kid] };
      if (registrationError(s, filled)) break;
      team = filled;
      contracts[playerKey(kid)]={...defaultContract(kid,false),salary:0,years:1};
      add.push(kid.handle);
    }
    if (team === initial) continue;
    teams[team.id]=team; changed=true;
    book=news(book,s.seasonYear,'free',[team],[],team.shortName+' 名单补齐 · '+add.join('、'));
  }
  return changed ? {...carryEdits({teams,freeAgents},s.playerPatches),transferMarket:{...book,contracts}} : {};
}
