import { describe, expect, it } from 'vitest';
import { useCareerStore } from './useCareerStore';

const get = useCareerStore.getState;

describe('continuous era career', () => {
  it('plays through 2024, keeps the slot and honors, trades in 2025, then uses the new roster in the match engine and carries it to 2026', async () => {
    get().startNewCareer('hist-2024:edg','hist-2024:edg:career:dynasty-unit-test');
    const slot = get().activeSlotId!;
    expect(get().openDynastyOffseason()).toBe(false);
    const original = get().teams[get().userTeamId!]!.roster.map(p=>p.handle);
    expect(original).toEqual(expect.arrayContaining(['ZmjjKK','CHICHOO','nobody','Smoggy','S1Mon']));
    for (let part=0; part<12 && get().phase !== 'COMPLETED';part++) get().simulateCurrentStage();
    expect(get().phase).toBe('COMPLETED');
    const honors = [...get().championshipHistory];
    expect(honors).toHaveLength(1);
    const balance = get().clubFinance.balance;
    expect(get().openDynastyOffseason()).toBe(true);
    expect(get().activeSlotId).toBe(slot);
    expect(get().seasonYear).toBe(2025);
    expect(get().championshipHistory).toEqual(honors);
    expect(get().teams[get().userTeamId!]!.roster.map(p=>p.handle)).toEqual(original);
    expect(get().clubFinance.balance).toBe(balance);
    expect(get().simulateMatch(get().stage1Regular[0]!.id)).toBeNull();
    const user = get().teams[get().userTeamId!]!;
    const partner = Object.values(get().teams).find(t=>t.id!==user.id && t.region===user.region)!;
    const outgoing = user.roster[0]!, incoming = partner.roster[0]!;
    expect(get().tradeDynastyStarter(outgoing.id,partner.id,'glitch')).toBe(false);
    expect(get().tradeDynastyStarter(outgoing.id,partner.id,incoming.id)).toBe(true);
    expect(get().clubFinance.balance).toBeLessThan(balance);
    expect(get().teams[partner.id]!.roster).toHaveLength(5);
    expect(get().teams[partner.id]!.roster.some(p=>p.handle===outgoing.handle)).toBe(true);
    expect(get().teams[user.id]!.roster.some(p=>p.handle===incoming.handle)).toBe(true);
    const globalKeys = Object.values(get().teams).flatMap(t=>t.roster.map(p=>p.id.split(':p:').at(-1)));
    expect(new Set(globalKeys).size).toBe(globalKeys.length);
    await get().saveCurrentCareer();
    get().returnToLobby();
    expect(await get().loadCareerFromSlot(slot)).toBe(true);
    expect(get().historical?.dynasty?.offseason).toBe(true);
    expect(get().teams[user.id]!.roster.some(p=>p.handle===incoming.handle)).toBe(true);
    expect(get().championshipHistory).toEqual(honors);
    expect(get().completeDynastyOffseason()).toBe(true);
    expect(get().tradeDynastyStarter(outgoing.id,partner.id,incoming.id)).toBe(false);
    expect(get().getNextUserMatch()?.id).toMatch(/^hist-2025:/);
    expect(get().simulateNextUserMatch()?.status).toBe('COMPLETED');
    get().simulateCurrentStage();
    expect(get().phase).toBe('STAGE_1_PLAYOFFS');
    expect(get().proceedHistoricalStage2()).toBe(false);
    get().simulateCurrentStage();
    expect(get().proceedHistoricalStage2()).toBe(true);
    get().simulateCurrentStage();
    expect(get().phase).toBe('STAGE_2_PLAYOFFS');
    expect(get().openDynastyOffseason()).toBe(false);
    get().simulateCurrentStage();
    expect(get().historical?.playoffHonors?.filter(h => h.year === 2025)).toHaveLength(8);
    expect(get().openDynastyOffseason()).toBe(true);
    expect(get().seasonYear).toBe(2026);
    expect(get().activeSlotId).toBe(slot);
    expect(get().teams[get().userTeamId!]!.roster.some(p=>p.handle===incoming.handle)).toBe(true);
    expect(get().championshipHistory).toEqual(honors);
    expect(get().historical?.playoffHonors?.filter(h => h.year === 2025)).toHaveLength(8);
    await get().saveCurrentCareer();
    get().returnToLobby();
    expect(await get().loadCareerFromSlot(slot)).toBe(true);
    expect(get().historical?.dynasty).toEqual({openingYear:2024,offseason:true});
  });

  it('hands a departed club over to a chosen next-year club instead of dead-ending the save', async () => {
    // BLEED exists in the 2024 dataset but left the league for 2025.
    get().startNewCareer('hist-2024:bleed','hist-2024:bleed:career:takeover-unit-test');
    const slot = get().activeSlotId!;
    for (let part=0; part<12 && get().phase !== 'COMPLETED';part++) get().simulateCurrentStage();
    expect(get().phase).toBe('COMPLETED');
    const balance = get().clubFinance.balance;
    // No pick, a same-club pick and a wrong-year pick all refuse without touching the save.
    expect(get().openDynastyOffseason()).toBe(false);
    expect(get().openDynastyOffseason('hist-2025:bleed')).toBe(false);
    expect(get().openDynastyOffseason('hist-2024:edg')).toBe(false);
    expect(get().seasonYear).toBe(2024);
    expect(get().userTeamId).toBe('hist-2024:bleed');
    // A valid takeover enters the 2025 offseason in charge of the new club.
    expect(get().openDynastyOffseason('hist-2025:edg')).toBe(true);
    expect(get().seasonYear).toBe(2025);
    expect(get().userTeamId).toBe('hist-2025:edg');
    expect(get().historical?.dynasty?.offseason).toBe(true);
    expect(get().historical?.region).toBe('CN');
    expect(get().clubFinance.balance).toBe(balance);
    expect(Object.values(get().teams).every(t=>t.roster.length===5)).toBe(true);
    expect(get().teams['hist-2025:edg']!.roster).toHaveLength(5);
    await get().saveCurrentCareer();
    get().returnToLobby();
    expect(await get().loadCareerFromSlot(slot)).toBe(true);
    expect(get().userTeamId).toBe('hist-2025:edg');
    expect(get().historical?.dynasty?.offseason).toBe(true);
    expect(get().completeDynastyOffseason()).toBe(true);
    expect(get().getNextUserMatch()?.id).toMatch(/^hist-2025:/);
    expect(get().simulateNextUserMatch()?.status).toBe('COMPLETED');
  });
});
