import { careerRegenIds } from './regenRegistry';
import type { Player, Team } from '../types';
import type { FreeAuction, TransferBook } from '../types/transfer';
import { currentRequests, requestFor } from './departureRequests';
import { clubKey } from './dynasty';
import { profile, rookie } from './playerDevelopment';
import { playerKey, playerRegion } from './playerRegions';
import { carryEdits } from './playerEditor';
import { contractOf, defaultContract, marketRegion, news, openWindowOffers, registrationError, replace, teamSales } from './transferEngine';
import type { CareerState } from './useCareerStore';
import { academyRenewalPlayer, developmentContract, renewalRoster } from './contractRenewal';

const round = (n:number) => Math.round(n/100)*100;
const windows = {conservative:1, standard:2, active:4};
const season = (s:CareerState) => s.seasonYear+Number(s.phase==='COMPLETED');

/** Date a new registration just once, not on every read. Legacy saves get a
 * negotiation window, never a retroactive cut or an extension past a known date. */
export function dateContracts(s:CareerState, previous?:CareerState) {
  const book = s.transferMarket;
  const legacy = !previous && !!s.lastSavedAt;
  let contracts = book.contracts;
  for (const team of Object.values(s.teams)) {
    const prior = previous?.teams[team.id];
    if (prior && prior.roster===team.roster && prior.reserves===team.reserves &&
      previous?.youthAcademy.reserves===s.youthAcademy.reserves && previous?.youthAcademy.players===s.youthAcademy.players) continue;
    for (const player of renewalRoster(s,team)) {
      const key = playerKey(player);
      const c = contractOf(book,player);
      if (c.expiresAfter!==undefined) continue;
      const terms = c.years>0 ? c : defaultContract(player,false,team);
      const academyProspect = s.youthAcademy.players.some(p=>p.id===player.id);
      const lower=developmentContract(s,team,player);
      const years = legacy && !terms.prepaidThrough && !lower ? Math.max(2,terms.years) : academyProspect ? 1 : terms.years;
      if (contracts===book.contracts) contracts = {...contracts};
      contracts[key] = {...terms,years,expiresAfter:Math.max(terms.prepaidThrough??0,season(s)+years-1)};
    }
  }
  const dated = contracts===book.contracts ? book : {...book,contracts};
  if (!book.requests || (previous && previous.teams===s.teams && previous.youthAcademy===s.youthAcademy)) return dated;
  const requests = currentRequests(s,dated);
  return Object.keys(requests??{}).length===Object.keys(book.requests).length ? dated : {...dated,requests};
}

function vacancy(s:CareerState,t:Team,p:Player) {
  if (t.roster.length!==5 || !marketRegion(p) || t.id===s.userTeamId) return;
  return t.roster.filter(q=>q.role===p.role && q.rating<p.rating && !q.emergencyCallUp &&
    q.handle!==t.aiClub?.recap?.renewed && !registrationError(s,replace(t,q,p)))
    .sort((a,b)=>a.rating-b.rating)[0];
}

function bidding(s:CareerState,teams:Record<string,Team>,origin:string,p:Player):FreeAuction {
  const wage = defaultContract(p,false).salary;
  const activity = windows[s.transferMarket.aiActivity ?? 'standard'];
  const bids = Object.values(teams).flatMap(t=>{
    if (clubKey(t.id)===origin) return [];
    const outgoing = vacancy(s,t,p);
    if (!outgoing) return [];
    const priority = t.aiClub?.recap?.plan;
    const interest = priority==='challenge' ? .14 : priority==='rebuild' ? -.09 : 0;
    const salary = round(wage*(1 + interest + Math.min(.24,(p.rating-outgoing.rating)*.018) +
      Math.min(.10,t.budget/10000000)));
    return salary>=wage && t.budget-salary>=100000 ? [{club:clubKey(t.id),salary}] : [];
  }).sort((a,b)=>b.salary-a.salary || a.club.localeCompare(b.club)).slice(0,activity);
  return {playerKey:playerKey(p),origin,bids};
}

/** Pay the final fixture first, then release out-of-contract professionals.
 * No automatic user renewal, no fee for emergency cover, no executed AI bid
 * until the coach has finished the offseason. */

export function expireSeasonContracts(s:CareerState, timing:'all'|'final-whistle'|'academy-rollover'='all'):Partial<CareerState> {
  if (!s.userTeamId || s.phase!=='COMPLETED' || s.activeLiveMatch || s.preparation) return {};
  const year = s.seasonYear;
  const home=s.teams[s.userTeamId];
  if (timing==='academy-rollover' && (!home || !renewalRoster(s,home).some(p=>
      academyRenewalPlayer(s,home,p) && (contractOf(s.transferMarket,p).expiresAfter??Infinity)<=year))) return {};
  const teams = {...s.teams};
  const freeAgents = [...s.freeAgents];
  let book:TransferBook = {...s.transferMarket,contracts:{...s.transferMarket.contracts},inbox:[]};
  const released:{origin:string;p:Player}[] = [];
  const academy = {...s.youthAcademy,reserves:[...s.youthAcademy.reserves],players:[...s.youthAcademy.players]};
  const patches = {...s.playerPatches};
  let used: Set<string>|undefined;
  const quota = windows[book.aiActivity ?? 'standard']*2;
  let cuts = 0;
  for (const original of Object.values(teams)) {
    const managed = original.id===s.userTeamId;
    const pending = renewalRoster(s,original).filter(p=>{
      if ((contractOf(book,p).expiresAfter??Infinity)>year) return false;
      const academy=academyRenewalPlayer(s,original,p);
      return timing==='all' || (timing==='final-whistle' ? !academy : academy);
    });
    if (!pending.length) continue;
    const board = original.aiClub?.recap;
    const top = Math.max(...original.roster.map(p=>p.rating));
    let team = original;
    let lost = false;
    for (const [i,p] of pending.entries()) {
      const key = playerKey(p);
      const current = contractOf(book,p);
      const academyOnly = academy.players.some(q=>q.id===p.id) &&
        !teamSales(s,original).some(q=>playerKey(q)===key);
      const age = profile(p,year).age;
      const starter = team.roster.includes(p);
      const keepCore = p.rating===top && board?.plan!=='rebuild';
      const wage = round(defaultContract(p,false).salary*(keepCore?1.16:age>=28?.9:1.03));
      const bonus = round(wage*(keepCore?.50:.16));
      const replaceable = !starter || board?.listed===key || age>=27 ||
        (p.rating>=85 && board?.plan!=='challenge' && !board?.met);
      // Routine renewals are real offers paid by the club, not a blanket one-year rollover.
      const decline = requestFor(book,p)?.reason==='expiry' || !keepCore && (replaceable || wage<current.salary*.86) && !lost && cuts<quota;
      if (!managed && !decline && (team.budget>=bonus+wage+10000 || lost)) {
        const fee = Math.min(bonus,Math.max(0,team.budget-10000));
        const years = keepCore ? 3 : age>=29 ? 1 : 2;
        book.contracts[key] = {...current,years,salary:wage,expiresAfter:year+years,
          clause:Math.max(current.clause,round(current.value*(keepCore?2.4:1.55)))};
        team = {...team,budget:team.budget-fee};
        if (keepCore && team.aiClub && board)
          team.aiClub = {...team.aiClub,recap:{...board,renewed:p.handle}};
        continue;
      }
      const free = {...p,teamId:'free-agent',originRegion:playerRegion(p)};
      freeAgents.push(free);
      book.contracts[key] = defaultContract(free,true);
      released.push({origin:clubKey(team.id),p:free});
      if (!managed) cuts++;
      lost = true;
      const slot = academy.reserves.find(x=>playerKey(x.player)===key);
      if (slot?.edit) patches[p.id]=slot.edit;
      academy.reserves = academy.reserves.filter(x=>playerKey(x.player)!==key);
      if (academyOnly) {
        academy.players = academy.players.filter(q=>playerKey(q)!==key);
        academy.listed = academy.listed.filter(id=>id!==p.id);
        if (academy.secondTeam?.[key]) {
          academy.secondTeam = {...academy.secondTeam};
          delete academy.secondTeam[key];
        }
      }
      const bench = (team.reserves??[]).filter(q=>q!==p);
      let detail = academyOnly ? '已离开青训名单' : '替补名额已释放';
      if (starter) {
        const reserve = bench.filter(q=>!pending.includes(q)).sort((a,b)=>
          Number(b.role===p.role)-Number(a.role===p.role) || b.rating-a.rating)[0];
        const graduate = academy.players.filter(q=>q.teamId===team.id && marketRegion(q)===team.region &&
          !academy.listed.includes(q.id) && (contractOf(book,q).expiresAfter??Infinity)>year && !contractOf(book,q).renewal).sort((a,b)=>Number(b.role===p.role)-Number(a.role===p.role) || b.rating-a.rating)[0];
        const incoming = reserve ?? graduate ?? rookie(team,p.role,year+1,60+i,used??=careerRegenIds(s));
        if (reserve) bench.splice(bench.indexOf(reserve),1);
        else {
          if (graduate) academy.players.splice(academy.players.indexOf(graduate),1);
          const terms = defaultContract(incoming,false);
          book.contracts[playerKey(incoming)] = {...terms,salary:round(terms.salary*.5),prepaidThrough:year+1,years:1,expiresAfter:year+1};
        }
        team = replace(team,p,incoming);
        detail = (reserve?'替补递补 ':'本土青训应急补位 · 首年免薪 ')+incoming.handle;
      }
      team = {...team,reserves:bench};
      const headline = team.shortName+' · '+p.handle+' 合同到期成为自由人，'+detail;
      if (!managed && team.aiClub && board?.plan==='rebuild')
        team.aiClub = {...team.aiClub,recap:{...team.aiClub.recap!,listed:undefined,move:headline}};
      book = news(book,year,'free',[team],[p],headline,'expiry');
    }
    teams[team.id]=team;
  }
  book.freeAuctions = [...(timing==='academy-rollover'?s.transferMarket.freeAuctions??[]:[]),
    ...released.map(({origin,p})=>bidding(s,teams,origin,p))];
  const roster = carryEdits({teams,freeAgents},patches);
  // Final-whistle offers would otherwise target players who have just left.
  const transferMarket = openWindowOffers({...s,...roster,transferMarket:book,youthAcademy:academy});
  return {...roster,transferMarket,youthAcademy:academy};
}

/** Bids are offers, not guaranteed moves. Recheck the budget, registrations,
 * outstanding user negotiations and final destination against the current save. */
export function closeFreeAuctions(s:CareerState,window:number):CareerState {
  const auctions = s.transferMarket.freeAuctions;
  if (!auctions?.length) return s;
  let book:TransferBook = {...s.transferMarket,freeAuctions:[],window,contracts:{...s.transferMarket.contracts}};
  const teams = {...s.teams}, byClub = new Map(Object.values(teams).map(t=>[clubKey(t.id),t.id]));
  const blocked = new Set([s.userTeamId,book.loan?.partnerId,book.talk?.sellerId,...book.inbox.map(b=>b.buyerId)]);
  const freeAgents = [...s.freeAgents];
  const players = new Map(freeAgents.map(p=>[playerKey(p),p]));
  const sorted = [...auctions].sort((a,b)=>(players.get(b.playerKey)?.rating??0)-(players.get(a.playerKey)?.rating??0));
  for (const auction of sorted) {
    const p = players.get(auction.playerKey);
    if (!p || p.id===book.talk?.targetId) continue;
    for (const bid of auction.bids) {
      const id = byClub.get(bid.club);
      if (!id || blocked.has(id) || bid.club===auction.origin) continue;
      const t = teams[id]!;
      const out = vacancy(s,t,p);
      if (!out || t.budget-bid.salary<100000) continue;
      let signed = replace(t,out,p);
      const bench = [...(t.reserves??[]),out];
      const retained = {...signed,reserves:bench};
      freeAgents.splice(freeAgents.indexOf(p),1);
      if (!registrationError(s,retained)) signed = retained;
      else {
        const cut = {...out,teamId:'free-agent',originRegion:playerRegion(out)};
        freeAgents.push(cut);
        book.contracts[playerKey(out)] = defaultContract(cut,true);
      }
      teams[id] = {...signed,budget:t.budget-bid.salary};
      const year = season(s);
      book.contracts[playerKey(p)] = {...defaultContract(p,false,t),years:2,salary:bid.salary,prepaidThrough:year,expiresAfter:year+1};
      const headline = t.shortName+' 以年薪 $'+bid.salary.toLocaleString('zh-CN')+' 从 '+auction.bids.length+' 份报价中签下 '+p.handle;
      book = news(book,year,'free',[t],[p],headline,'auction');
      players.delete(auction.playerKey);
      blocked.add(id);
      break;
    }
  }
  return {...s,...carryEdits({teams,freeAgents},s.playerPatches),transferMarket:book};
}
