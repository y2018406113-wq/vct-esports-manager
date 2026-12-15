import { afterEach, describe, expect, it } from 'vitest';
import { TEAMS_BY_ID, computeLegacyPlayerRating } from '../data';
import { aimOnSide, projectCustomRating, sideSkillScore } from '../data/playerSideSkills';
import { computeShotModifiers } from '../engine/CombatResolver';
import { MatchSimulator } from '../engine/SimulationLoop';
import type { LivePlayerState, Player, TeamSide } from '../types';
import { customDraftOf, templates, type CustomDraft } from './customPlayer';
import { reportKey } from './matchReports';
import { liveMatchScope, useCareerStore } from './useCareerStore';

const get = useCareerStore.getState;
const home = () => get().teams.xlg!;
const draft: CustomDraft = {
  ...templates.rookie, handle:'SideTuned', nationality:'中国', originRegion:'CN', role:'Duelist',
  age:19, agentPool:['jett'], traits:['entry_aggro'],
};
function register() {
  const result = get().registerCustomPlayer({ draft }, { kind:'starter', outgoingId:home().roster[0]!.id });
  if (!result.ok) throw Error(result.reason);
  return result.player;
}

afterEach(() => get().resetStore());

describe('custom attack and defense tuning', () => {
  it('exposes an exact neutral fallback and modifies only the matching side for real shot math', () => {
    const original = TEAMS_BY_ID.xlg!.roster[0]!;
    const neutral = { ...original, customProfile:{birthYear:2007} };
    const attack = { ...neutral, customProfile:{birthYear:2007,attackSkill:99} };
    const defense = { ...neutral, customProfile:{birthYear:2007,defenseSkill:50} };
    const bothNeutral = { ...neutral, customProfile:{birthYear:2007,attackSkill:80,defenseSkill:80} };
    const actor = (side: TeamSide): LivePlayerState => ({
      playerId: side, handle: side, agentId:'jett', teamSide:side, position:{x:0,y:0}, weaponId:'vandal',
      hp:100,armor:50,credits:0,alive:true,hasSpike:false,kills:0,deaths:0,assists:0,ultPoints:0,maxUltPoints:8,
      facingRad:0,microCommand:'AUTO', utilityCharges:{},
    });
    const mod = (shooterProfile: Player, shooterIsDefender?: boolean) => computeShotModifiers({
      shooterProfile, shooterIsDefender, shooter:actor('A'), target:actor('B'),
      distanceUnits:150, los:'clear', shooterMoving:false, targetMoving:false,
      isRefragOpportunity:false, isClutchPlayer:false,
    });
    expect(mod(neutral,false)).toEqual(mod(original,false));
    expect(mod(bothNeutral,true)).toEqual(mod(original,true));
    expect(mod(attack,true)).toEqual(mod(neutral,true));
    expect(mod(defense,false)).toEqual(mod(neutral,false));
    expect(mod(attack)).toEqual(mod(neutral));
    expect(mod(attack,false).hitChance).toBeGreaterThan(mod(neutral,false).hitChance);
    expect(mod(defense,true).hitChance).toBeLessThan(mod(neutral,true).hitChance);
    expect(aimOnSide(78.7, attack, false)).toBeCloseTo(85.35);
    expect(aimOnSide(78.7, defense, true)).toBeCloseTo(68.2);
    expect(aimOnSide(78.7, original, true)).toBe(78.7);
    expect(sideSkillScore(Infinity)).toBe(80);
    expect(sideSkillScore('99')).toBe(80);
    expect(projectCustomRating(draft)).toBe(computeLegacyPlayerRating(draft));
    expect(projectCustomRating({ ...draft, attackSkill:99, defenseSkill:99 })).toBeGreaterThan(projectCustomRating(draft));
  });

  it('rejects invalid values, keeps career OVR on name-only edits and clears side overrides independently', async () => {
    get().startNewCareer('xlg','sides-edit');
    const p = register(), team = home(), defaults = [team.attackRating, team.defenseRating];
    expect(p.customProfile?.attackSkill).toBeUndefined();
    for (const attackSkill of [49, 100, 82.1, NaN]) {
      expect((await get().editCustomPlayer(p.id, { ...draft, attackSkill })).ok).toBe(false);
    }
    expect(home().roster[0]).toEqual(p);
    const tuned = { ...draft, attackSkill:99, defenseSkill:75, aim:87 };
    expect((await get().editCustomPlayer(p.id, tuned)).ok).toBe(true);
    expect(home().roster[0]!.rating).toBe(projectCustomRating(tuned));
    const old = home().roster[0]!;
    useCareerStore.setState({teams: { ...get().teams, xlg:{...home(),roster:[{ ...old, rating:old.rating+2 }, ...home().roster.slice(1)]}}});
    expect((await get().editCustomPlayer(p.id, {...draft, aim:87, handle:'NewSide'})).ok).toBe(true);
    expect(home().roster[0]).toMatchObject({rating:old.rating+2, customProfile:{attackSkill:99, defenseSkill:75}});
    expect((await get().editCustomPlayer(p.id, {...tuned, handle:'NewSide', attackSkill:80})).ok).toBe(true);
    get().returnToLobby();
    expect(await get().loadCareerFromSlot('sides-edit')).toBe(true);
    const updated = home().roster[0]!;
    expect(updated.id).toBe(p.id);
    expect(updated.customProfile!.attackSkill).toBeUndefined();
    expect(updated.customProfile!.defenseSkill).toBe(75);
    expect([home().attackRating,home().defenseRating]).toEqual(defaults);
  });

  it('preserves the finished report and live snapshot, then uses the saved side skills in a real seeded match', {timeout:40_000}, async () => {
    get().startNewCareer('xlg','sides-live');
    const p = register();
    get().simulateCurrentRound();
    const state = get();
    const locked = state.registerCustomPlayer({ draft:{ ...draft, handle:'AfterLineupLock' } },
      { kind:'starter', outgoingId:p.id });
    expect(locked).toMatchObject({ ok:false, reason:expect.stringContaining('名单锁定') });
    expect(home().roster.find(row=>row.id===p.id)).toEqual(p);
    const next = state.getNextUserMatch()!;
    const opts = {
      matchId:next.id, teamA:state.teams[next.teamAId!]!, teamB:state.teams[next.teamBId!]!,
      bestOf:next.bestOf, seed:'side-skills-020', buyPhaseDurationSec:0, roundEndDurationSec:.1,
    };
    const make = (changes: typeof opts.teamA = home()) => new MatchSimulator({
      ...opts,
      teamA: opts.teamA.id===changes.id ? changes : opts.teamA,
      teamB: opts.teamB.id===changes.id ? changes : opts.teamB,
    });
    const sim = make();
    sim.fastForwardRound();
    const scope = liveMatchScope(state);
    get().saveActiveLiveMatch(sim.exportResumeState(true)!, scope);
    const frozen = get().activeLiveMatch;
    expect(frozen).not.toBeNull();
    expect((await get().editCustomPlayer(p.id, {...customDraftOf(p,state.seasonYear),attackSkill:99,defenseSkill:99})).ok)
      .toBe(true);
    expect(get().activeLiveMatch).toEqual(frozen);
    sim.fastForwardMatch();
    const end = sim.exportSessionState(true)!;
    get().saveActiveLiveMatch(end, scope);
    expect(get().recordManualMatchResult(next.id, end.mapScoreRecords)?.status).toBe('COMPLETED');
    const key = reportKey(state.seasonYear,next.id);
    const report = JSON.stringify(get().matchReports[key]);
    await get().saveCurrentCareer();
    get().returnToLobby();
    expect(await get().loadCareerFromSlot('sides-live')).toBe(true);
    const revised = home().roster.find(row=>row.id===p.id)!;
    expect(revised.customProfile).toMatchObject({attackSkill:99,defenseSkill:99});
    expect(JSON.stringify(get().matchReports[key])).toBe(report);
    const withProfile = (customProfile: Player['customProfile']) => ({...home(),roster: home().roster.map(row =>
      row.id === p.id ? {...row,rating:p.rating,customProfile} : row)});
    const control = make(withProfile(p.customProfile));
    const neutral = make(withProfile({...p.customProfile!, attackSkill:80, defenseSkill:80}));
    control.fastForwardMatch();
    neutral.fastForwardMatch();
    const baseline = control.getSnapshot();
    expect(neutral.getSnapshot().seriesTotals).toEqual(baseline.seriesTotals);
    expect(neutral.getSnapshot().heatmapPoints).toEqual(baseline.heatmapPoints);
    const tuned = make();
    const start = tuned.exportResumeState(true)!;
    const own = [start.teamA,start.teamB].find(team=>team.id===home().id)!;
    expect(own.roster.find(row=>row.id===p.id)).toEqual(revised);
    tuned.fastForwardMatch();
    const now = tuned.getSnapshot();
    expect(now.heatmapPoints).not.toEqual(baseline.heatmapPoints);
    const acs = (s: typeof now) => s.seriesTotals.find(r=>r.playerId === p.id)?.acsPoints ?? 0;
    expect(acs(now)).not.toBe(acs(baseline));
    expect(JSON.stringify(get().matchReports[key])).toBe(report);
  });
});
