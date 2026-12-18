import { afterEach, expect, it } from 'vitest';
import { ALL_MAP_IDS, hasTacticalLayout } from '../data/maps';
import type { CareerDifficulty } from '../data/careerDifficulty';
import { createSeededRng } from '../engine/SeededRng';
import { vctPayroll } from './clubFinance';
import { playerKey } from './playerRegions';
import { exportSaveJson, parseSaveTransfer } from './saveTransfer';
import { saveCareerSnapshot } from './storage';
import { contractOf } from './transferEngine';
import { createSnapshotFromState, useCareerStore } from './useCareerStore';

const get = useCareerStore.getState;
const maps = ALL_MAP_IDS.filter(hasTacticalLayout);
afterEach(() => get().resetStore());

it('starts old saves on Standard, persists all three modes per slot and never settles debts when switching', async () => {
  const slot = 'hist-2024:edg:career:v430-difficulty';
  get().startNewCareer('hist-2024:edg', slot);
  const legacy = createSnapshotFromState(get())!;
  delete legacy.careerDifficulty;
  await saveCareerSnapshot(legacy);
  get().returnToLobby();
  expect(await get().loadCareerFromSlot(slot)).toBe(true);
  expect(get().careerDifficulty).toBe('standard');
  const balance = get().clubFinance.balance;
  for (const level of ['relaxed','hardcore','standard'] as const) {
    get().setCareerDifficulty(level);
    expect(get().clubFinance.balance).toBe(balance);
    const save = await parseSaveTransfer(await exportSaveJson(createSnapshotFromState(get())!));
    expect(save.careerDifficulty).toBe(level);
    await get().saveCurrentCareer();
    get().returnToLobby();
    expect(await get().loadCareerFromSlot(slot)).toBe(true);
    expect(get().careerDifficulty).toBe(level);
  }
});

function finishVct() {
  const rng=createSeededRng(4302026);
  for(let i=0;i<12&&get().phase!=='COMPLETED';i++) {
    const phase=get().phase;
    get().simulateCurrentStage(rng);
    expect(get().phase, phase).not.toBe(phase);
  }
  expect(get().phase).toBe('COMPLETED');
}
const taxPaid = () => get().clubFinance.ledger.filter(r=>r.kind==='luxuryTax').reduce((n,r)=>n-r.amount,0);

it('plays three complete PRX seasons from the same max-map/high-payroll stress fixture in all modes', {timeout:180000}, () => {
  const results = (['relaxed','standard','hardcore'] as const).map((mode: CareerDifficulty) => {
    get().resetStore();
    get().startNewCareer('hist-2026:prx','hist-2026:prx:career:v430-'+mode);
    const s=get(), id=s.userTeamId!, team=s.teams[id]!;
    const contracts = {...s.transferMarket.contracts};
    for (const p of [...team.roster,...team.reserves??[]]) {
      contracts[playerKey(p)]={...contractOf(s.transferMarket,p),salary:50_000,years:3,expiresAfter:2028};
    }
    useCareerStore.setState({transferMarket:{...s.transferMarket,contracts},
      teams:{...s.teams,[id]:{...team,mapMastery:{...team.mapMastery,...Object.fromEntries(maps.map(m=>[m,100]))}}}});
    get().setCareerDifficulty(mode);
    const opening=s.clubFinance.balance;
    const years=[];
    for (let year=2026;year<=2028;year++) {
      get().signSponsor('steady');
      finishVct();
      const now=get(), home=now.teams[now.userTeamId!]!;
      const scores=maps.map(m=>home.mapMastery[m]??0);
      const tax=taxPaid();
      expect(now.clubFinance.balance).toBe(now.clubFinance.ledger.reduce((n,r)=>n+r.amount,0));
      years.push({year, balance:now.clubFinance.balance, tax, settledTaxRows:now.clubFinance.ledger.filter(r=>r.kind==='luxuryTax').length, max:Math.max(...scores),
        average:(scores.reduce((n,x)=>n+x,0)/scores.length).toFixed(2), strong:scores.filter(n=>n>=85).length, scores});
      if (year < 2028) {
        expect(now.openDynastyOffseason()).toBe(true);
        expect(get().seasonYear).toBe(year+1);
        expect(get().completeDynastyOffseason()).toBe(true);
      }
    }
    return {mode,opening,years,delta:get().clubFinance.balance-opening,totalTax:taxPaid()};
  });
  console.log('V430_DYNASTY',JSON.stringify(results));
  expect(results[0]!.totalTax).toBe(0);
  expect(results[1]!.totalTax).toBeGreaterThan(0);
  expect(results[2]!.totalTax).toBeGreaterThan(results[1]!.totalTax);
  for (const row of results.slice(1)) {
    expect(row.delta).toBeLessThan(results[0]!.delta);
    expect(row.years[2]!.scores.filter(x=>x===100)).toHaveLength(0);
  }
});

it('completes a full Standard grassroots year, rolls into 2027 solvent and pays no luxury tax', {timeout:60000}, () => {
  const config={region:'CN',name:'晨光青苗',shortName:'DAWN',primaryColor:'#194073',secondaryColor:'#E4A54D'} as const;
  expect(get().startGrassrootsCareer(config).ok).toBe(true);
  const initial=get(), id=initial.userTeamId!, opening=initial.clubFinance.balance;
  expect(vctPayroll(initial,id)).toBeUndefined();
  for(let i=0;i<24&&get().challengers!.regions.CN.phase!=='complete';i++){
    const progress=get().advanceChallengersRound('CN');
    expect(progress.ok,progress.message).toBe(true);
    expect(get().clubFinance.balance).toBeGreaterThan(0);
    expect(vctPayroll(get(),id)).toBeUndefined();
  }
  expect(get().challengers!.regions.CN.phase).toBe('complete');
  expect(get().advanceGrassrootsSeason().ok).toBe(true);
  const end=get(), fixtures=initial.challengers!.regions.CN.fixtures.length;
  expect(end.seasonYear).toBe(2027);
  expect(taxPaid()).toBe(0);
  expect(end.clubFinance.balance).toBeGreaterThan(0);
  expect(end.clubFinance.balance).toBe(end.clubFinance.ledger.reduce((n,r)=>n+r.amount,0));
  console.log('V430_GRASSROOTS',JSON.stringify({opening,closing:end.clubFinance.balance,phase:end.phase,tax:taxPaid(),initialFixtures:fixtures}));
});
