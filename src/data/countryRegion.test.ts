import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { basename, join } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { COACH_MARKET, normalizeHeadCoach, retiredCoach } from '../engine/HeadCoach';
import { createChallengers } from '../store/challengers';
import { loadCareerSnapshot, saveCareerSnapshot } from '../store/storage';
import { useCareerStore } from '../store/useCareerStore';
import { FREE_AGENTS_2026, TEAMS_2026 } from './index';
import coaches from './vct-head-coaches.json';
import { COUNTRY_REGION_LABEL, countryRegionLabel, nationalityResidency } from './residency';

const src=fileURLToPath(new URL('../',import.meta.url));
const values=(dir:string):string[]=>readdirSync(dir,{withFileTypes:true}).flatMap(e=>{
 const path=join(dir,e.name);
 return e.isDirectory()?values(path):[path];
});
const territory=[
 ['中国台湾','TW','TWN','台湾','台灣','臺灣','Taiwan','Taiwan, Province of China','China (Taiwan)','Chinese Taipei'],
 ['中国香港','HK','HKG','香港','香港特别行政区','Hong Kong','Hong Kong SAR China','Hong Kong SAR, China','China (Hong Kong)'],
 ['中国澳门','MO','MAC','澳门','澳門','Macau','Macao','Macao SAR China','China (Macau)'],
];
const scope=values(join(src,'components')).filter(p=>p.endsWith('.tsx')&&!p.endsWith('.test.tsx'));
const get=useCareerStore.getState;
afterEach(()=>get().resetStore());

it('gates all player and coach country/region paths, including the real legacy loader',async()=>{
 expect(COUNTRY_REGION_LABEL).toBe('国家/地区');
 for(const [canonical,...inputs] of territory)for(const input of [canonical!,...inputs]){
  expect(countryRegionLabel(input)).toBe(canonical);
  expect(nationalityResidency(input)).toBe('CN');
 }
 expect(countryRegionLabel('日本 / Macau, China')).toBe('日本 / 中国澳门');
 expect(nationalityResidency('日本 / Macau, China')).toBeNull();
 expect(nationalityResidency('Hong Kong SAR, China / TW')).toBe('CN');

 const all=[...TEAMS_2026.flatMap(t=>[...t.roster,...t.reserves??[]]),...FREE_AGENTS_2026];
 const historical=values(join(src,'data','eras')).filter(p=>/^season-20\d\d\.json$/.test(basename(p)));
 const mapped:string[]=[];
 const scan=(row:unknown)=>{
   if(!row||typeof row!=='object')return;
   if('nationality' in row&&typeof row.nationality==='string')mapped.push(countryRegionLabel(row.nationality));
   if('country' in row&&typeof row.country==='string')mapped.push(countryRegionLabel(row.country));
   for(const child of Object.values(row))scan(child);
 };
 historical.forEach(path=>scan(JSON.parse(readFileSync(path,'utf8'))));
 scan(all);
 scan(Object.values(createChallengers(2026).regions).flatMap(league=>Object.values(league.entries).map(e=>e.team)));
 scan(COACH_MARKET);
 scan(coaches.profiles);
 expect(Object.values(coaches.profiles).some(p=>p.country==='中国台湾')).toBe(true);
 expect(mapped.length).toBeGreaterThan(900);
 for(const value of mapped)expect(value).not.toMatch(/(?:^|\s\/\s)(?:台湾|台灣|臺灣|香港|澳门|澳門|Taiwan|Macao|Macau|Hong Kong|TW|HK|MO)(?:$|\s\/\s)/i);
 for(const file of scope){
   const lines=readFileSync(file,'utf8').split(/\r?\n/);
   expect(lines.filter(line=>/国籍|>\s*(台湾|香港|澳门|Taiwan|Hong Kong|Macau)\s*</iu.test(line)),file).toEqual([]);
   expect(lines.filter(line=>/\{\s*(player|p|coach|candidate)\.(nationality|country)\s*\}/.test(line)),file).toEqual([]);
 }

 const slot='hist-2024:country-region-proof';
 get().startNewCareer('hist-2024:edg',slot);
 await get().saveCurrentCareer();
 const snapshot=structuredClone((await loadCareerSnapshot(slot))!);
 const own=snapshot.teams[snapshot.userTeamId!]!;
 own.roster[0]!.nationality='Taiwan';
 own.roster[1]!.nationality='香港特别行政区';
 own.headCoach={...COACH_MARKET[0]!,nationality:'澳門'};
 const tiers=Object.values(snapshot.challengers!.regions.CN.entries);
 const youth=tiers.find(e=>e.kind==='independent')!.team.roster[0]!;
 youth.nationality='Macau SAR China';
 const id=youth.id;
 const before=own.roster[0]!;
 await saveCareerSnapshot(snapshot);
 get().returnToLobby();
 expect(await get().loadCareerFromSlot(slot)).toBe(true);
 const fresh=get().teams[own.id]!;
 expect(fresh.roster[0]).toMatchObject({id:before.id,nationality:'中国台湾',rating:before.rating,residencyRegion:'CN'});
 expect(fresh.roster[1]).toMatchObject({nationality:'中国香港',residencyRegion:'CN'});
 expect(fresh.headCoach?.nationality).toBe('中国澳门');
 expect(normalizeHeadCoach({...COACH_MARKET[0]!,nationality:'Hong Kong'})?.nationality).toBe('中国香港');
 expect(retiredCoach({...before,nationality:'HKG'}).nationality).toBe('中国香港');
 expect(Object.values(get().challengers!.regions.CN.entries).flatMap(e=>e.team.roster).find(p=>p.id===id)?.nationality).toBe('中国澳门');
});
