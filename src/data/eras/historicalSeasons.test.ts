import { beforeEach, describe, it, expect } from 'vitest';
import { historicalEdition, historicalStartData, inspectHistoricalEdition, type HistoricalSeasonData } from './historicalSeasons';
import { loadCareerSnapshot, listCareerSaveSlots, saveCareerSnapshot } from '../../store/storage';
import { useCareerStore } from '../../store/useCareerStore';
import source2024 from './season-2024.json';
import source2025 from './season-2025.json';
import { PLAYERS_2026 } from '../teams2026';
import { starterRatingV23 } from '../playerRatingsV23';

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
      expect(s.phase).toBe('KICKOFF');
      expect(s.stage1Regular.find(m=>m.originalFixture?.sourceId===source)).toMatchObject({teamAId:sideA,teamBId:sideB,originalFixture:{sourceId:source}});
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
    expect([2024,2025,2026].map((year)=>club(year as 2024|2025|2026).roster.reduce((n,p)=>n+p.rating,0)/5)).toEqual([87,86.4,84.2]);
  });

  it('rates every historical player on the V2.3 72-96 pyramid with aligned 2026 values', () => {
    const bands = (players: Array<{rating:number}>) => [93,88,81,72].map((lo,i,all) =>
      players.filter(p=>p.rating>=lo && p.rating<(all[i-1]??97)).length);
    // Preserve the frozen pyramid, and separately verify its reviewed game projection.
    const archived = (data: unknown) => (data as HistoricalSeasonData).regions.flatMap(r => r.teams.flatMap(t => t.roster));
    expect(bands(archived(source2024))).toEqual([9,39,104,68]);
    expect(bands(archived(source2025))).toEqual([10,42,114,74]);
    const expectedBands = {2024:[8,39,105,68],2025:[8,43,115,74]} as const;
    for(const year of [2024,2025,2026] as const){
      const players = historicalEdition(year).playableTeams.flatMap(t=>t.roster);
      expect(players.every(p=>Number.isInteger(p.rating) && p.rating>=72 && p.rating<=96)).toBe(true);
      expect(players.every(p=>p.marketValue===p.rating*1800)).toBe(true);
      if(year!==2026) expect(bands(players)).toEqual(expectedBands[year]);
    }
    // 2026 historical players who are classic V2.3 starters carry the frozen
    // snapshot dims and overall verbatim (matched by unique handle).
    const classicByHandle = new Map(PLAYERS_2026.map(p=>[p.handle.toLowerCase(),p]));
    let aligned = 0;
    for(const team of historicalEdition(2026).playableTeams) for(const p of team.roster){
      const classic = classicByHandle.get(p.handle.toLowerCase());
      const source = classic && starterRatingV23(classic.id);
      if(!source) continue;
      aligned++;
      expect([p.aim,p.gameSense,p.clutch,p.utility,p.composure,p.rating])
        .toEqual([source.stats.aim,source.stats.gameSense,source.stats.clutch,source.stats.utility,source.stats.composure,source.overall]);
    }
    expect(aligned).toBe(152);
  });

  it('reviews annual outliers by identity and year, not by spelling, club, or rating alone', () => {
    const players = (year: 2024 | 2025) => historicalEdition(year).playableTeams.flatMap(t => t.roster);
    for (const [year, club, handle, rating] of [
      [2024,'nrg','s0m',87], [2024,'edg','ZmjjKK',94], [2024,'blg','Flex1n',85],
      [2025,'drg','Flex1n',87], [2025,'prx','f0rsakeN',94], [2025,'blg','nephh',88], [2025,'nrg','s0m',93],
    ] as const) {
      const player = players(year).find(p => p.handle === handle);
      expect(player).toMatchObject({teamId:`hist-${year}:${club}`, rating, marketValue:rating * 1800});
    }
  });

  it('starts DRG with the reviewed Flex1n but never resets saved growth to that opening value', async () => {
    const teamId = 'hist-2025:drg', slot = 'hist-2025:reviewed-drg';
    const state = useCareerStore.getState;
    state().startNewCareer(teamId,slot);
    // Flush the queued opening autosave before storing progressed roster data.
    await state().saveCurrentCareer();
    const snapshot = (await loadCareerSnapshot(slot))!;
    const player = snapshot.teams[teamId]!.roster.find(p => p.id === teamId + ':p:vlr-4705')!;
    expect(player).toMatchObject({handle:'Flex1n',rating:87,role:'Controller',aim:84,utility:92});
    const roster = snapshot.teams[teamId]!.roster.map(p => p.id === player.id ? {...p,rating:90,aim:88} : p);
    await saveCareerSnapshot({...snapshot,teams:{...snapshot.teams,[teamId]:{...snapshot.teams[teamId]!,roster}}});
    await expect(state().loadCareerFromSlot(slot)).resolves.toBe(true);
    expect(state().teams[teamId]!.roster.find(p=>p.id===player.id)).toMatchObject({rating:90,aim:88});
    expect(historicalStartData(teamId)!.teams.find(t=>t.id===teamId)!.roster.find(p=>p.id===player.id)?.rating).toBe(87);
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
    expect(store()).toMatchObject({phase:'KICKOFF',seasonYear:2024,userTeamId:'hist-2024:edg'});
    await expect(store().loadCareerFromSlot('hist-2025:year-proof')).resolves.toBe(true);
    expect(store()).toMatchObject({phase:'KICKOFF',seasonYear:2025,userTeamId:'hist-2025:wolves'});
    await expect(store().loadCareerFromSlot('year-proof-legacy')).resolves.toBe(true);
    expect(store()).toMatchObject({phase:'KICKOFF',seasonYear:2026,userTeamId:'edg',historical:null});
    expect(await loadCareerSnapshot('year-proof-legacy')).toEqual(legacy);
  });

});
