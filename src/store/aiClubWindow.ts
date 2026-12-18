import { championRenewalPremium } from './contractRenewal';
import { careerRegenIds } from './regenRegistry';
import type { AiClubSeason, Player, Team } from '../types';
import type { CareerState } from './useCareerStore';
import { clubKey } from './dynasty';
import { carryEdits } from './playerEditor';
import { playerKey, playerRegion } from './playerRegions';
import { profile, rookie } from './playerDevelopment';
import { missingCoreRole } from './rosterRoleBalance';
import { contractOf, defaultContract, marketRegion, news, registrationError, replace, restriction } from './transferEngine';

type Board = NonNullable<AiClubSeason['recap']>;
type Bid = { team:Team; outgoing:Player; cash:number };
const money = (n:number) => Math.round(n/100)*100;
const review = (team:Team) => team.aiClub!.recap!;
const runway = (team:Team) => Math.max(120000, Math.round(team.budget*.20));

function decision(team:Team, patch:Partial<Board>):Team {
  return {...team,aiClub:{...team.aiClub!,recap:{...review(team),...patch}}};
}

/** Annual, not per fixture. Both classic (December close) and historical (January
 * close) use the same completed board review. All choices use this save's
 * salaries, cash and ratings; no club name, wall-clock or simulation RNG. */
export function boardWindow(s:CareerState, window:number):CareerState {
  let used: Set<string>|undefined;
  const year = s.seasonYear + Number(s.phase==='COMPLETED');
  const teams = {...s.teams};
  let freeAgents = [...s.freeAgents];
  let book = {...s.transferMarket,contracts:{...s.transferMarket.contracts},window};
  const activity = book.aiActivity ?? 'standard';
  const limit = { conservative:1, standard:3, active:6 }[activity];
  const reserved = new Set([s.userTeamId,book.talk?.sellerId,book.loan?.partnerId,...book.inbox.map(b=>b.buyerId)]);
  const recent = (book.news ?? []).filter(n=>n.operation!=='expiry' && window-n.window <= (activity==='active'?1:2));
  const cooling = new Set(recent.flatMap(n=>n.clubs)), locked = new Set(recent.flatMap(n=>n.players));
  for (const row of book.news??[]) {
    if (row.operation==='expiry' && window-row.window<=2) for (const p of row.players) locked.add(p);
  }
  const clubs = Object.values(teams).filter(t=>!reserved.has(t.id) && !restriction(t) &&
    t.aiClub?.recap?.year===year-1 && !t.aiClub.recap.move && !cooling.has(clubKey(t.id)));
  const challengers = clubs.filter(t=>review(t).plan==='challenge')
    .sort((a,b)=>b.aiClub!.reputation-a.aiClub!.reputation || b.budget-a.budget);
  const sellers = clubs.filter(t=>review(t).plan==='rebuild').flatMap(team=>{
    const player = team.roster.find(p=>playerKey(p)===review(team).listed);
    if (!player || locked.has(playerKey(player)) || player.emergencyCallUp) return [];
    return [{team,player}];
  }).sort((a,b)=>b.player.rating-a.player.rating || a.team.budget-b.team.budget);

  // Retention has first call on operating funds. A signing bonus is paid now;
  // normal salary remains due as quarterly instalments rather than being charged twice.
  let changed = false;
  for (const t of challengers) {
    const core = t.roster.filter(p=>!p.emergencyCallUp).sort((a,b)=>b.rating-a.rating)[0];
    if (!core || review(t).renewed || locked.has(playerKey(core))) continue;
    const c = contractOf(book,core);
    if (c.years>1+Number(s.phase==='COMPLETED')) continue;
    const salary = money(Math.min(defaultContract(core,false).salary*1.6,c.salary*1.1)*(1+championRenewalPremium(s,t,core)/100));
    const bonus = money(salary*.55);
    if (salary<c.salary || t.budget-bonus-salary<runway(t)) continue;
    book.contracts[playerKey(core)] = {...c,years:3,expiresAfter:year+2,salary,promise:'core',clause:Math.max(c.clause,money(c.value*2.4))};
    teams[t.id] = decision({...t,budget:t.budget-bonus},{renewed:core.handle});
    changed = true;
  }

  function release(p:Player) {
    const free = {...p,teamId:'free-agent',originRegion:playerRegion(p)};
    freeAgents.push(free);
    locked.add(playerKey(p));
    book.contracts[playerKey(p)] = defaultContract(free,true);
  }
  function bidFor(p:Player) {
    const value = contractOf(book,p).value, salary = defaultContract(p,false).salary;
    let best:Bid|undefined;
    if (p.rating<83 || !marketRegion(p)) return;
    for (const original of challengers) {
      const team = teams[original.id]!;
      if (review(team).move) continue;
      const repairsGap = missingCoreRole(team.roster)===p.role;
      const outgoing = team.roster.filter(q=>(q.role===p.role || repairsGap &&
        (q.role==='Flex'||team.roster.filter(a=>a.role===q.role).length>1)) && !locked.has(playerKey(q)) &&
        q.handle!==review(team).renewed && !q.emergencyCallUp).sort((a,b)=>a.rating-b.rating)[0];
      if (!outgoing || p.rating-outgoing.rating<(repairsGap?0:2) || registrationError(s,replace(team,outgoing,p))) continue;
      // The richer bid wins, subject to a full season of retained operating cash.
      const willingness = 1 + Math.min(.32,(p.rating-outgoing.rating)*.022) + team.aiClub!.reputation/1000;
      const cash = Math.min(money(value*willingness), team.budget-runway(team)-salary, money(team.budget*.36));
      if (cash>=value && (!best || cash>best.cash)) best = {team,outgoing,cash};
    }
    return best;
  }

  // Outside Relaxed, contenders scout the free pool before paying a transfer
  // fee. One move per club per window; never consume a held offer or auction.
  const faLimit = s.careerDifficulty==='hardcore'?Math.min(2,limit):s.careerDifficulty==='standard'?1:0;
  const auctions = new Set((book.freeAuctions??[]).map(a=>a.playerKey));
  let freePicks=0;
  for (const original of challengers) {
    if(freePicks>=faLimit)break;
    const team=teams[original.id]!;
    if(review(team).move||team.roster.length!==5)continue;
    const missing=missingCoreRole(team.roster);
    const roleCounts=new Map<Player['role'],number>();
    for(const p of team.roster)roleCounts.set(p.role,(roleCounts.get(p.role)??0)+1);
    let best:{incoming:Player;outgoing:Player;salary:number;score:number}|undefined;
    for(const incoming of freeAgents) {
      const key=playerKey(incoming);
      const minOvr=s.careerDifficulty==='hardcore'?81:83;
      if(incoming.rating<minOvr||!marketRegion(incoming)||incoming.customRelease||incoming.customProfile||incoming.emergencyCallUp||
        incoming.id===book.talk?.targetId||locked.has(key)||auctions.has(key))continue;
      const salary=defaultContract(incoming,false,team).salary;
      if(team.budget-salary<runway(team))continue;
      for(const outgoing of team.roster) {
        if(outgoing.handle===review(team).renewed||locked.has(playerKey(outgoing)))continue;
        const coversGap=incoming.role===missing&&incoming.role!==outgoing.role&&
          (outgoing.role==='Flex'||(roleCounts.get(outgoing.role)??0)>1);
        const improvement=incoming.rating-outgoing.rating;
        if((!coversGap&&incoming.role!==outgoing.role)||improvement<(coversGap?0:2))continue;
        if(registrationError(s,replace(team,outgoing,incoming)))continue;
        const score=improvement+(coversGap?12:0)+incoming.rating*.20-salary/50000;
        if(!best||score>best.score)best={incoming,outgoing,salary,score};
      }
    }
    if(!best)continue;
    const {incoming,outgoing,salary}=best;
    const title=team.shortName+' 免签补强：'+incoming.handle+' 加盟，'+outgoing.handle+' 进入自由市场';
    teams[team.id]=decision({...replace(team,outgoing,incoming),budget:team.budget-salary},{move:title});
    freeAgents=freeAgents.filter(p=>playerKey(p)!==playerKey(incoming));
    release(outgoing);
    locked.add(playerKey(incoming));
    book.contracts[playerKey(incoming)]={...defaultContract(incoming,false,team),salary,
      years:2,expiresAfter:year+1,prepaidThrough:year,promise:'starter'};
    book={...news(book,year,'free',[team],[incoming,outgoing],title,'challenge'),window};
    freePicks++;
    changed=true;
  }

  let purchases = 0, cuts = 0;
  for (const {team,player} of sellers) {
    const bid = purchases<limit ? bidFor(player) : undefined;
    const oldSalary = contractOf(book,player).salary;
    const veteran = profile(player,s.seasonYear).age>=26;
    // No giveaway of a valuable young player when no offer clears the asking price.
    if (!bid && (cuts>=limit || !veteran || (player.rating>=86 && team.budget>=110000))) continue;
    const balance = team.budget + (bid?.cash ?? 0);
    const maxSalary = Math.min(balance-10000,Math.floor(oldSalary*.85));
    const cheap = freeAgents.filter(q=>!q.customRelease && !q.customProfile && q.id!==book.talk?.targetId &&
      !locked.has(playerKey(q)) && q.role===player.role && marketRegion(q)===team.region &&
      defaultContract(q,false).salary<=maxSalary && profile(q,year).age<=22)
      .sort((p,q)=>q.rating-p.rating)[0];
    const replacement = cheap ?? rookie(team,player.role,year,40,used??=careerRegenIds(s));
    const terms = defaultContract(replacement,false);
    const wage = cheap ? terms.salary : money(terms.salary*.52);
    const rebuilt = replace(team,player,replacement);
    if (wage>maxSalary || registrationError(s,rebuilt)) continue;
    if (cheap) freeAgents = freeAgents.filter(q=>q!==cheap);
    book.contracts[playerKey(replacement)] = {...terms,salary:wage,prepaidThrough:year,years:2,expiresAfter:year+1};
    const rebuild = team.shortName+' 失利后重建，'+(bid ? '出售 ' : '放走 ')+player.handle+
      '，'+(cheap ? '低薪签下 ' : '提拔青训 ')+replacement.handle;
    teams[team.id] = decision({...rebuilt,budget:balance-wage},{listed:undefined,move:rebuild});
    if (bid) {
      const buyer = bid.team;
      const deal = defaultContract(player,false,buyer);
      const upgrade = buyer.shortName+' 重金补强冲冠，花费 $'+bid.cash.toLocaleString('zh-CN')+' 签下 '+player.handle;
      book.contracts[playerKey(player)] = {...deal,years:3,prepaidThrough:year,expiresAfter:year+2,promise:'core'};
      teams[buyer.id] = decision({...replace(buyer,bid.outgoing,player),budget:buyer.budget-bid.cash-deal.salary},{move:upgrade});
      release(bid.outgoing);
      book = {...news(book,year,'sign',[buyer,team],[player,bid.outgoing],upgrade,'challenge'),window};
      purchases++;
    } else {
      release(player);
      cuts++;
    }
    book = {...news(book,year,bid?'sale':'free',[team],[player,replacement],rebuild,'rebuild'),window};
    changed = true;
  }
  return changed ? {...s,...carryEdits({teams,freeAgents},s.playerPatches),transferMarket:book} : s;
}
