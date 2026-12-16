import { afterEach, describe, expect, it } from 'vitest';
import { createSnapshotFromState, useCareerStore } from './useCareerStore';
import { runLeagueWindow } from './leagueTransfers';
import { missingRoleCount } from './rosterRoleBalance';
import { importCount, playerKey } from './playerRegions';
import { parseSaveTransfer } from './saveTransfer';
import { saveCareerSnapshot } from './storage';
import type { AiTransferActivity } from '../types/transfer';

const get = useCareerStore.getState;
afterEach(() => get().resetStore());

describe('career-owned AI transfer activity', () => {
  it('applies at opening, survives portable JSON, old saves default safely, and season rollover retains it', async () => {
    get().setAiTransferActivity('active');
    get().startNewCareer('hist-2024:edg');
    expect(get().transferMarket.aiActivity).toBe('active');
    const slot = get().activeSlotId!;
    get().setAiTransferActivity('conservative');
    const copied = await parseSaveTransfer(JSON.stringify(createSnapshotFromState(get())));
    expect(copied.transferMarket!.aiActivity).toBe('conservative');
    await get().saveCurrentCareer();
    get().returnToLobby();
    expect(await get().loadCareerFromSlot(slot)).toBe(true);
    expect(get().transferMarket.aiActivity).toBe('conservative');

    const legacy = {...copied,slotId:'hist-2024:edg:v320-legacy',transferMarket:{...copied.transferMarket!}};
    delete legacy.transferMarket.aiActivity;
    await saveCareerSnapshot(legacy);
    expect(await get().loadCareerFromSlot(legacy.slotId)).toBe(true);
    expect(get().transferMarket.aiActivity ?? 'standard').toBe('standard');
    expect(get().teams[get().userTeamId!]?.roster.find(p=>p.handle==='ZmjjKK')?.rating).toBe(94);

    get().returnToLobby();
    get().setAiTransferActivity('active');
    get().startNewCareer('edg','v320-new');
    get().startNextSeason();
    expect(get().seasonYear).toBe(2027);
    expect(get().transferMarket.aiActivity).toBe('active');
  });

  it('deterministic active windows move more than the default without added imports, role gaps or player loss', () => {
    get().startNewCareer('edg','v320-window');
    const state = get();
    const closedPhase = {...state,phase:'STAGE_1_REGULAR' as const,transferMarket:{...state.transferMarket,aiActivity:'active' as const}};
    const at = (aiActivity:AiTransferActivity, window=0) => runLeagueWindow({...state,transferMarket:{...state.transferMarket,aiActivity,window}},'market-proof');
    const active = at('active');
    const standard = at('standard');
    expect(runLeagueWindow(closedPhase,'market-proof')).toEqual({});
    expect(active).toEqual(at('active'));
    expect(at('conservative').transferMarket!.news).toHaveLength(0);
    expect(at('conservative',2).transferMarket!.news!.length).toBeLessThanOrEqual(1);
    expect(active.transferMarket!.news!.length).toBeGreaterThan(standard.transferMarket!.news!.length);
    expect(active.transferMarket!.window).toBe(1);
    const teams = active.teams!;
    const before = [...Object.values(state.teams).flatMap(t=>[...t.roster,...(t.reserves??[])]),...state.freeAgents].map(playerKey).sort();
    const after = [...Object.values(teams).flatMap(t=>[...t.roster,...(t.reserves??[])]),...active.freeAgents!].map(playerKey).sort();
    expect(after).toEqual(before);
    expect(teams.edg).toEqual(state.teams.edg);
    for(const [id,club] of Object.entries(teams)) {
      expect(club.roster).toHaveLength(5);
      expect(club.budget).toBeGreaterThanOrEqual(0);
      expect(importCount(club)).toBeLessThanOrEqual(Math.max(2,importCount(state.teams[id]!)));
      expect(missingRoleCount(club.roster)).toBeLessThanOrEqual(missingRoleCount(state.teams[id]!.roster));
    }
  });
});
