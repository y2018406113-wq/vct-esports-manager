import { beforeEach, describe, it, expect } from 'vitest';
import { historicalEdition, historicalStartData, inspectHistoricalEdition, type HistoricalSeasonData } from './historicalSeasons';
import { loadCareerSnapshot, listCareerSaveSlots } from '../../store/storage';
import { useCareerStore } from '../../store/useCareerStore';
import source2024 from './season-2024.json';

describe('real historical edition access from the same normal game', () => {
  beforeEach(() => useCareerStore.getState().resetStore());

  it.each([
    [2024,11,30,25],
    [2025,12,30,30],
    [2026,12,30,30],
  ] as const)('%i has full four-region club access and proper season schedules', (year,n,s1,s2) => {
    const era=historicalEdition(year);
    expect(era.regions.map(r=>[r.region,r.reason]).filter(([,reason])=>reason)).toEqual([]);
    expect(era.playableTeams).toHaveLength(n*4);
    for(const r of era.regions){
      expect(r.teams).toHaveLength(n);
      expect(r.stage1?.fixtures).toHaveLength(s1);
      expect(r.stage2?.fixtures).toHaveLength(s2);
      const raw=era.playableTeams.filter(t=>t.region===r.region);
      expect(raw).toHaveLength(n);
      for(const club of raw){
        const result=historicalStartData(club.id);
        expect(result?.meta.year).toBe(year);
        expect(result?.meta.region).toBe(r.region);
        expect(result?.stage1.find(match=>match.teamAId===club.id||match.teamBId===club.id)?.originalFixture?.sourceUrl).toMatch(/^https:\/\/www\.vlr\.gg\//);
        expect(result?.stage2.some(match=>match.teamAId===club.id||match.teamBId===club.id)).toBe(true);
        expect(club.roster).toHaveLength(5);
        expect(club.roster.every(p=>p.id.startsWith(club.id+':p:') && p.teamId===club.id)).toBe(true);
      }
    }
  });

  it('plays authentic first fixtures regardless of year, identity and region', () => {
    for(const [team,source,sideA,sideB] of [
      ['hist-2024:edg','319768','hist-2024:edg','hist-2024:jdg'],
      ['hist-2025:wolves','450051','hist-2025:jdg','hist-2025:wolves'],
      ['hist-2024:prx','314304','hist-2024:t1','hist-2024:prx'],
      ['hist-2026:edg','642915','hist-2026:nova','hist-2026:edg'],
    ]) {
      useCareerStore.getState().startNewCareer(team!);
      const s=useCareerStore.getState();
      expect(s.phase).toBe('STAGE_1_REGULAR');
      expect(s.getNextUserMatch()).toMatchObject({teamAId:sideA,teamBId:sideB,originalFixture:{sourceId:source}});
      expect(Object.keys(s.teams).every(t=>t.startsWith(`hist-${s.seasonYear}:`))).toBe(true);
    }
    const club=(year:2024|2025|2026)=>historicalEdition(year).playableTeams.find(t=>t.id===`hist-${year}:edg`)!;
    expect(club(2024).roster.map(p=>p.handle)).toContain('S1Mon');
    expect(club(2024).roster.map(p=>p.handle)).not.toEqual(club(2025).roster.map(p=>p.handle));
    const a=club(2024).roster.find(p=>p.handle.toLowerCase()==='zmjjkk');
    const b=club(2025).roster.find(p=>p.handle.toLowerCase()==='zmjjkk');
    expect(a?.rating).toBeDefined();
    expect(b?.rating).toBeDefined();
    expect(a?.utility).not.toBe(b?.utility);
    expect([2024,2025,2026].map((year)=>club(year as 2024|2025|2026).roster.reduce((n,p)=>n+p.rating,0)/5)).toEqual([77.8,77.4,76.4]);
  });

  it('ignores incomplete/ambiguous rosters and never adds a 2024 twelfth club', () => {
    const bad=structuredClone(source2024) as unknown as HistoricalSeasonData;
    bad.regions[0]!.teams.push(bad.regions[0]!.teams[0]!);
    expect(inspectHistoricalEdition(2024,bad).regions[0]?.stage1).toBeUndefined();
    const short=structuredClone(source2024) as unknown as HistoricalSeasonData;
    short.regions[0]!.stages[0]!.fixtures.pop();
    expect(inspectHistoricalEdition(2024,short).regions[0]?.stage1).toBeUndefined();
    expect(historicalEdition(2027).playableTeams).toHaveLength(0);
    expect(() => useCareerStore.getState().startNewCareer('hist-2027:edg')).toThrow(/不能开档/);
  });

  it('retains an old exact slot and separately restores two historical years with no merging', async () => {
    const store=()=>useCareerStore.getState();
    store().startNewCareer('edg','year-proof-legacy');
    await store().saveCurrentCareer();
    const legacy=structuredClone(await loadCareerSnapshot('year-proof-legacy'));
    expect(legacy?.version).toBe(3);
    expect(legacy).not.toHaveProperty('historical');
    for(const [team,slot] of [['hist-2024:edg','hist-2024:year-proof'],['hist-2025:wolves','hist-2025:year-proof']] as const){
      store().startNewCareer(team,slot);
      await store().saveCurrentCareer();
      const snap=await loadCareerSnapshot(slot);
      expect(snap?.version).toBe(4);
      expect(snap?.userTeamId).toBe(team);
      expect(snap?.historical?.year).toBe(snap?.seasonYear);
      expect(snap?.stage1Regular?.[0]?.originalFixture?.sourceUrl).toBeDefined();
    }
    const ids=(await listCareerSaveSlots()).map(x=>x.slotId);
    expect(ids).toEqual(expect.arrayContaining(['year-proof-legacy','hist-2024:year-proof','hist-2025:year-proof']));
    await expect(store().loadCareerFromSlot('hist-2024:year-proof')).resolves.toBe(true);
    expect(store()).toMatchObject({phase:'STAGE_1_REGULAR',seasonYear:2024,userTeamId:'hist-2024:edg'});
    await expect(store().loadCareerFromSlot('hist-2025:year-proof')).resolves.toBe(true);
    expect(store()).toMatchObject({phase:'STAGE_1_REGULAR',seasonYear:2025,userTeamId:'hist-2025:wolves'});
    await expect(store().loadCareerFromSlot('year-proof-legacy')).resolves.toBe(true);
    expect(store()).toMatchObject({phase:'KICKOFF',seasonYear:2026,userTeamId:'edg',historical:null});
    expect(await loadCareerSnapshot('year-proof-legacy')).toEqual(legacy);
  });

  it('completes 2024 Stage 1 but does not fabricate playoffs; then starts verified Stage 2', async () => {
    const store=()=>useCareerStore.getState();
    store().startNewCareer('hist-2024:edg');
    expect(store().proceedHistoricalStage2()).toBe(false);
    let i=0;
    const random=()=> { i=(Math.imul(i,1664525)+1013904223)>>>0;return i/2**32; };
    store().simulateAllRegularSeason(random);
    expect(store().stage1Regular).toHaveLength(120);
    expect(store().stage1Regular.every((m)=>m.status==='COMPLETED')).toBe(true);
    expect(store().stage1Playoffs).toBeNull();
    expect(store().championsShanghai).toBeNull();
    expect(store().proceedHistoricalStage2()).toBe(true);
    expect(store()).toMatchObject({phase:'STAGE_2_REGULAR',seasonYear:2024});
    expect(store().regularSchedule).toHaveLength(100);
    expect(store().regularSchedule.every((m)=>m.status==='PENDING')).toBe(true);
  });
});
