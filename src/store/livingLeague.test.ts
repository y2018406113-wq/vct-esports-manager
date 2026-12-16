import { afterEach, expect, it } from 'vitest';
import { createSeededRng } from '../engine/SeededRng';
import { createSnapshotFromState, useCareerStore } from './useCareerStore';
import { importCount, playerKey } from './playerRegions';
import { clubPlayers, contractOf, dealTerms } from './transferEngine';
import { parseSaveTransfer } from './saveTransfer';
import { loadCareerSnapshot, saveCareerSnapshot } from './storage';
import { runLeagueWindow } from './leagueTransfers';
import { boardWindow } from './aiClubWindow';
import { renewalQuote } from './contractRenewal';

const get = useCareerStore.getState;
const set = useCareerStore.setState;
const clubs = () => Object.values(get().teams).filter(t=>t.id!==get().userTeamId);
const mean = () => clubs().flatMap(t=>t.roster).reduce((n,p)=>n+p.rating,0)/(clubs().length*5);
const simulate = createSeededRng('v340-living-league');
function finish(rng?:()=>number) {
  for (let n=0;n<12 && get().phase!=='COMPLETED';n++) get().simulateCurrentStage(rng);
  expect(get().phase).toBe('COMPLETED');
}
function legal() {
  const everybody = [...Object.values(get().teams).flatMap(clubPlayers), ...get().freeAgents].map(playerKey);
  expect(new Set(everybody).size).toBe(everybody.length);
  for (const team of clubs()) {
    expect(team.roster).toHaveLength(5);
    expect(clubPlayers(team).length).toBeLessThanOrEqual(7);
    expect(importCount(team)).toBeLessThanOrEqual(2);
    expect(team.budget).toBeGreaterThan(0);
    expect(Number.isSafeInteger(team.budget)).toBe(true);
  }
}
afterEach(()=>get().resetStore());

it('plays three actual seasons, pays AI teams once, preserves club continuity and funds contention and rebuilds', {timeout:45000},async()=>{
  get().startNewCareer('edg','v340-ecosystem');
  const opening = mean();
  let bought=0,rebuilt=0,renewals=0;
  for (const year of [2026,2027,2028]) {
    expect(get().seasonYear).toBe(year);
    expect(get().teams.edg!.aiClub).toBeUndefined();
    finish(simulate);
    legal();
    const accounts = clubs().map(t=>t.aiClub!);
    expect(accounts).toHaveLength(47);
    expect(accounts.every(a=>a.year===year && a.played>0 && a.settled.length===4 &&
      new Set(a.settled).size===4 && a.sponsor>0 && a.expenses>0)).toBe(true);
    expect(accounts.some(a=>a.prize>=95000 && a.internationalWins>0)).toBe(true);
    expect(accounts.some(a=>a.recap?.plan==='challenge')).toBe(true);
    expect(accounts.some(a=>a.recap?.plan==='rebuild')).toBe(true);
    const before = clubs().map(t=>[t.id,t.budget,t.aiClub]);
    const auctions = get().transferMarket.freeAuctions;
    await get().saveCurrentCareer();
    get().returnToLobby();
    expect(await get().loadCareerFromSlot('v340-ecosystem')).toBe(true);
    expect(clubs().map(t=>[t.id,t.budget,t.aiClub])).toEqual(before);
    expect(get().transferMarket.freeAuctions).toEqual(auctions);
    get().startNextSeason();
    expect(get().seasonYear).toBe(year+1);
    legal();
    const t = get().transferMarket;
    const acted = t.news!.filter(n=>n.window===t.window);
    const buys = acted.filter(n=>n.operation==='challenge'), rebuilds=acted.filter(n=>n.operation==='rebuild');
    const kept = clubs().filter(t=>t.aiClub?.recap?.renewed).length;
    for (const n of [...buys,...rebuilds]) expect(get().leagueNews.some(a=>a.title===n.headline)).toBe(true);
    bought+=buys.length;rebuilt+=rebuilds.length;renewals+=kept;
    expect(mean()).toBeGreaterThan(opening-5);
    console.log('V3.4 league',year,JSON.stringify({
      meanOVR:+mean().toFixed(2),minBudget:Math.min(...clubs().map(t=>t.budget)),
      upgrades:buys.length,rebuilds:rebuilds.length,renewals:kept,auctionWins:acted.filter(n=>n.operation==='auction').length,
      deals:buys.map(n=>n.headline),rebuild:rebuilds[0]?.headline,
    }));
  }
  expect(bought).toBeGreaterThan(0);
  expect(rebuilt).toBeGreaterThan(0);
  expect(renewals).toBeGreaterThan(0);
});

it('a missed core renewal enters the open market; bids wait for the player and only one solvent club can win', {timeout:18000},async()=>{
  get().startNewCareer('xlg','v340-expiring');
  const s=get(), star=s.teams.xlg!.roster.find(p=>p.handle==='ZmjjKK')!, key=playerKey(star);
  set({transferMarket:{...s.transferMarket,contracts:{...s.transferMarket.contracts,
    [key]:{...contractOf(s.transferMarket,star),years:1,expiresAfter:s.seasonYear}}}});
  finish();
  const open=get(), auction=open.transferMarket.freeAuctions!.find(a=>a.playerKey===key)!;
  const free=open.freeAgents.find(p=>playerKey(p)===key)!;
  expect(free.teamId).toBe('free-agent');
  expect(contractOf(open.transferMarket,free).years).toBe(0);
  expect(open.teams.xlg!.roster).toHaveLength(5);
  expect(Object.values(open.teams).flatMap(clubPlayers).some(p=>playerKey(p)===key)).toBe(false);
  expect(auction.bids.length).toBeGreaterThanOrEqual(2);
  const portable = await parseSaveTransfer(JSON.stringify(createSnapshotFromState(open)));
  expect(portable.transferMarket!.freeAuctions).toContainEqual(auction);
  const result = runLeagueWindow(open,'close');
  const winner = Object.values(result.teams!).filter(t=>clubPlayers(t).some(p=>playerKey(p)===key));
  expect(winner).toHaveLength(1);
  expect(winner[0]!.id).not.toBe('xlg');
  expect(result.freeAgents!.some(p=>playerKey(p)===key)).toBe(false);
  expect(result.transferMarket!.news!.some(n=>n.operation==='auction'&&n.players.includes(key))).toBe(true);
  expect(get().negotiateTransfer({type:'start',kind:'free',sellerId:null,targetId:free.id,seat:{starterId:open.teams.xlg!.roster[0]!.id}}).ok).toBe(true);
  const terms = dealTerms(get(),free);
  expect(terms.salary).toBeGreaterThanOrEqual(auction.bids[0]!.salary);
  const send = (salary:number) => get().negotiateTransfer({type:'personal',id:get().transferMarket.talk!.id,...terms,promise:'core',salary});
  expect(send(auction.bids[0]!.salary-100).ok).toBe(false);
  expect(send(80000).ok).toBe(true);
  expect(get().transferMarket.freeAuctions!.some(a=>a.playerKey===key)).toBe(false);
  expect(get().teams.xlg!.roster.some(p=>playerKey(p)===key)).toBe(true);
  expect(get().transferMarket.contracts[key]!.expiresAfter).toBe(2028);
  get().startNextSeason();
  legal();
  expect(get().transferMarket.contracts[key]!.years).toBe(2);
  expect(get().teams.xlg!.roster.some(p=>playerKey(p)===key)).toBe(true);
});

it('old EDG saves initialize without back-pay and the AI market does not touch a frozen fixture', async()=>{
  get().startNewCareer('hist-2024:edg','hist-2024:v340-old');
  await get().saveCurrentCareer();
  const snapshot=(await loadCareerSnapshot(get().activeSlotId!))!;
  for(const team of Object.values(snapshot.teams)) delete team.aiClub;
  for(const c of Object.values(snapshot.transferMarket!.contracts)) delete c.expiresAfter;
  const before=Object.values(snapshot.teams).map(t=>[t.id,t.budget,t.roster.map(playerKey)]);
  await saveCareerSnapshot(snapshot);
  get().returnToLobby();
  expect(await get().loadCareerFromSlot(snapshot.slotId)).toBe(true);
  expect(Object.values(get().teams).map(t=>[t.id,t.budget,t.roster.map(playerKey)])).toEqual(before);
  expect(clubs().every(t=>t.aiClub?.year===2024 && !t.aiClub.prize && !t.aiClub.expenses)).toBe(true);
  const s=get();
  expect(runLeagueWindow({...s,activeLiveMatch:{} as NonNullable<typeof s.activeLiveMatch>},'frozen')).toEqual({});
  for(let i=0;i<4 && !get().getNextUserMatch();i++) get().simulateCurrentRound(()=>.42);
  expect(get().simulateNextUserMatch(()=>.42)?.status).toBe('COMPLETED');
});

it('requires real funds for a competing transfer, boosts the buyer and protects reserved teams',()=>{
  get().startNewCareer('edg','v340-contract-rights');
  const s=get();
  const teams=Object.fromEntries(Object.values(s.teams).map(t=>[t.id,t.aiClub ? {...t,aiClub:{...t.aiClub,
    recap:{year:2026,plan:t.id==='prx'?'rebuild' as const:'challenge' as const,met:t.id!=='prx',
      listed:t.id==='prx'?playerKey(t.roster.reduce((a,b)=>a.rating>b.rating?a:b)):undefined}}}:t]));
  const before={...s,teams,phase:'COMPLETED' as const};
  const moved=boardWindow(before,1), report=moved.transferMarket.news!.find(n=>n.operation==='challenge')!;
  expect(report).toBeDefined();
  const team=report.clubs[0]!;
  expect(teams[team]!.budget).toBeGreaterThan(moved.teams[team]!.budget);
  expect(teams.prx!.budget).toBeLessThan(moved.teams.prx!.budget);
  const power=(t:typeof teams[string])=>t.roster.reduce((n,p)=>n+p.rating,0);
  expect(power(moved.teams[team]!)).toBeGreaterThan(power(teams[team]!));
  expect(moved.teams.edg).toEqual(s.teams.edg);
  const broke=Object.fromEntries(Object.values(teams).map(t=>[t.id,{...t,budget:100}]));
  expect(boardWindow({...before,teams:broke},1).transferMarket.news?.some(n=>n.operation==='challenge')).toBe(false);
});

it('keeps a manually renewed starter out of the expiry auction and activates the prepaid deal only after rollover', {timeout:18000},async()=>{
  get().startNewCareer('xlg','v340-renew-with-league');
  const initial=get(), star=initial.teams.xlg!.roster.find(p=>p.handle==='ZmjjKK')!, key=playerKey(star);
  const current=contractOf(initial.transferMarket,star), year=initial.seasonYear;
  set({transferMarket:{...initial.transferMarket,contracts:{...initial.transferMarket.contracts,
    [key]:{...current,expiresAfter:year,years:1,prepaidThrough:0}}}});
  const quote=renewalQuote(get(),star.id,2,'core')!;
  expect((await get().renewPlayerContract({playerId:star.id,years:2,promise:'core',salary:quote.floor,quoteId:quote.quoteId})).ok).toBe(true);
  finish();
  const completed=get(), pending=completed.transferMarket.contracts[key]!;
  expect(pending).toMatchObject({salary:current.salary,prepaidThrough:0,expiresAfter:year+2,renewal:{startsSeason:year+1}});
  expect(completed.transferMarket.freeAuctions?.some(a=>a.playerKey===key)).not.toBe(true);
  expect(completed.freeAgents.some(p=>playerKey(p)===key)).toBe(false);
  get().startNextSeason();
  const next=get(), active=next.transferMarket.contracts[key]!;
  expect(next.seasonYear).toBe(year+1);
  expect(next.teams.xlg!.roster.some(p=>playerKey(p)===key)).toBe(true);
  expect(active).toMatchObject({salary:quote.floor,years:2,prepaidThrough:year+2,expiresAfter:year+2});
  expect(active.renewal).toBeUndefined();
  expect(next.clubFinance.ledger.filter(row=>row.id.startsWith('renewal:')&&row.amount===-2*quote.floor)).toHaveLength(1);
});
