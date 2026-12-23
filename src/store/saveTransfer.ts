import { deflateSync } from 'fflate';
import { validChronicleStory } from './chronicleFacts';
import { inflateBounded, joinSave, type StoredSave, type ReportBlock } from './reportArchive';
import { roundsByParticipant, validCheckpointRotations } from '../engine/MapLineups';
import { validScript } from '../data/tacticScripts';
import type { CareerSaveSnapshot, MapParticipants, SerializedLiveMatchState, Team } from '../types';
import { validStoredCohesion } from './lineupCohesion';
import { validContractRenewal } from './contractRenewal';
import { validChallengersState } from './challengers';
import { validLeagueNews } from './leagueNews';
import { validInternationalExperience } from '../engine/InternationalPressure';
import { REPORT_COMPETITIONS } from '../types/report';
import { isCareerDifficulty } from '../data/careerDifficulty';
import { isAiTransferActivity } from '../types/transfer';
import { load2027Edition, parseHistoricalYear, SIMULATED_DYNASTY } from '../data/eras/historicalSeasons';
import { TRAIT_IDS } from '../data/traits';
import { REGION_IDS } from '../data/regions';
import { isPlayableMapId } from '../data/maps/seriesPool';
import { validAwardRoles, validPlayerHonors } from './playerHonors';
import { readLibrary } from './playerEditor';
import { validSecondTeam, type SecondTeamAssignment } from './secondTeam';
import { isKickoff12Bracket } from './tournamentEngine';
import { checkpointFitsMatch, createInitialState, liveMatchScope, migrateLoadedSnapshot, restoreHistorical } from './useCareerStore';
import { challengersLiveScope, restoreChallengersLive } from './challengersLive';
import { commitCareerRestore, readRestoreTarget, type RestoreTarget } from './storage';

const FORMAT = 'esc-manager-career';
const PREFIX = 'VCT-SAVE1.';
export const MAX_TRANSFER_BYTES = 20 * 1024 * 1024;
export const MAX_LOGICAL_BYTES=128*1024*1024;
const ENCODED_LIMIT = Math.ceil(MAX_TRANSFER_BYTES / 3) * 4 + PREFIX.length;
const encoder = new TextEncoder();
const bannedKeys = new Set([...Object.getOwnPropertyNames(Object.prototype), 'prototype']);
const regions = REGION_IDS;
const phases = ['CHALLENGERS','KICKOFF','MASTERS_SANTIAGO','STAGE_1_REGULAR','STAGE_1_PLAYOFFS','MASTERS_LONDON',
  'STAGE_2_REGULAR','STAGE_2_PLAYOFFS','CHAMPIONS_SHANGHAI','COMPLETED','OFFSEASON','REGULAR_SEASON','INTERNATIONAL_PLAYOFFS'];

type Row = Record<string, unknown>;
export class SaveTransferError extends Error {}
const fail = (message: string): never => { throw new SaveTransferError(message); };
const obj = (v: unknown): v is Row => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = (v: unknown, max = 240): v is string => typeof v === 'string' && v.trim().length > 0 && v.length <= max;
const num = (v: unknown, min = 0, max = 1_000_000_000): v is number =>
  typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
const int = (v: unknown, min = 0, max = 1_000_000_000): v is number => num(v,min,max) && Number.isInteger(v);
const optional = (v: unknown, test: (v: unknown) => boolean) => v === undefined || test(v);
const nullable = (v: unknown, test: (v: unknown) => boolean) => v === null || test(v);
const array = (v: unknown, test: (v: unknown) => boolean) => Array.isArray(v) && v.every(item=>test(item));
const dict = (v: unknown, test: (v: unknown) => boolean) => obj(v) && Object.values(v).every(item=>test(item));
const hasText = (v: unknown): v is string => str(v);
const color = (v:unknown) => typeof v === 'string' && /^#[a-f0-9]{3,8}$/i.test(v);
const timestamp = (v: unknown) => str(v,48) && Number.isFinite(Date.parse(v));
const identifier = (v: unknown): v is string => str(v) && /^[\w.:-]+$/.test(v) && !bannedKeys.has(v);
const year = (v: unknown): v is number => int(v,2024,9999);
const side = (v: unknown) => v === 'A' || v === 'B';
const bool = (v: unknown) => typeof v === 'boolean';
const enumOf = (v: unknown, values: readonly string[]) => typeof v === 'string' && values.includes(v);

// Bound depth and amplification before validators or recursive snapshot migrations run.
// No object with property names that could later become unsafe dictionary entries enters storage.
function auditTree(root: unknown, envelope=false) {
  // The fixture table is separately bounded. Keep the original budget for
  // everything else, including arbitrary unknown extension fields.
  const snapshot=envelope&&obj(root)?root.snapshot:root;
  const reports=obj(snapshot)&&obj(snapshot.matchReports)?snapshot.matchReports:undefined;
  if(reports&&Object.keys(reports).length>100_000)fail('历史战报数量过多。');
  let nodes = 0, reportNodes=0, inReports=false;
  function visit(v: unknown, depth: number): void {
    if ((inReports ? ++reportNodes>24_000_000 : ++nodes > 3_000_000) || depth > 48) fail('存档结构过大或嵌套太深。');
    if (v === null || typeof v === 'boolean' || typeof v === 'string') return;
    if (typeof v === 'number') {
      if (!Number.isFinite(v)) fail('存档包含无效数值。');
      return;
    }
    if (Array.isArray(v)) { for (const row of v) visit(row,depth + 1); return; }
    if (!obj(v)) return fail('不是有效的存档数据。');
    for (const [key, value] of Object.entries(v)) {
      if (bannedKeys.has(key)) return fail('存档包含不允许的字段。');
      const previous=inReports;
      if(reports&&value===reports)inReports=true;
      visit(value, depth + 1);
      inReports=previous;
    }
  }
  visit(root,0);
}

const ratingKeys = ['aim','gameSense','clutch','utility','composure','rating'];
const ratings = (v: Row) => ratingKeys.every(k => num(v[k],0,100));
function validPlayer(v: unknown) {
  return obj(v) && identifier(v.id) && identifier(v.teamId) && str(v.handle) && str(v.name) &&
    str(v.nationality) && enumOf(v.role,['Duelist','Initiator','Controller','Sentinel','Flex']) && ratings(v) &&
    array(v.agentPool, hasText) && optional(v.traits, t => array(t,id=>enumOf(id,TRAIT_IDS))) &&
    optional(v.iglReading,n => num(n,0,100)) && optional(v.iglCalling,n => num(n,0,100)) &&
    optional(v.residencyRegion, r=>nullable(r,n=>enumOf(n,regions))) &&
    optional(v.customProfile, c => obj(c) && int(c.birthYear,1900,9999) &&
      optional(c.attackSkill,n=>int(n,50,99)) && optional(c.defenseSkill,n=>int(n,50,99)) &&
      optional(c.microStyle,m=>obj(m) && ['aggression','lurk','clutchIQ','discipline'].every(key=>int(m[key],0,100))) &&
      optional(c.academy,a=>obj(a) && year(a.year) && num(a.points) &&
        ['potential','initialRating','startRating'].every(key=>num(a[key],0,100)))) &&
    optional(v.youth,y=>obj(y) && enumOf(y.birthplace,regions) && int(y.birthYear,1900,9999) &&
      num(y.potential,0,100) && num(y.initialRating,0,100) && num(y.salary) && num(y.xp)) &&
    optional(v.development, d => obj(d) && int(d.birthYear,1900,9999) &&
      num(d.potential,0,100) && bool(d.simulatedAge) &&
      optional(d.editorGrowth,g=>obj(g) && str(g.draft,1000) &&
        ratingKeys.every(k=>int(g[k],1,99)) && int(g.rating,1,Number(d.potential)) &&
        array(g.locks,k=>enumOf(k,ratingKeys.slice(0,-1)))));
}
function validAiClub(v:unknown) {
  return obj(v) && year(v.year) && int(v.reputation,0,100) && enumOf(v.goal,['title','international','playoffs','develop']) &&
    num(v.openingBudget) && ['played','wins','internationalWins','prize','sponsor','expenses'].every(k=>int(v[k])) &&
    Array.isArray(v.settled) && v.settled.length<=4 && v.settled.every(hasText) &&
    optional(v.recap,r=>obj(r) && year(r.year) && enumOf(r.plan,['challenge','rebuild','hold']) && bool(r.met) &&
      optional(r.listed,hasText) && optional(r.move,hasText) && optional(r.renewed,hasText));
}
function validTeam(v: unknown): v is Row {
  return obj(v) && identifier(v.id) && str(v.name) && str(v.shortName) && enumOf(v.region,regions) &&
    enumOf(v.group,['Alpha','Omega']) && color(v.primaryColor) && color(v.secondaryColor) &&
    num(v.budget) && num(v.attackRating,0,100) && num(v.defenseRating,0,100) &&
    dict(v.mapMastery,n=>num(n,0,100)) && array(v.roster,validPlayer) &&
    Array.isArray(v.roster) && v.roster.length <= 5 &&
    optional(v.reserves,n=>Array.isArray(n) && n.length<=2 && n.every(validPlayer)) &&
    validStoredCohesion(v as unknown as Team) && optional(v.aiClub,validAiClub) &&
    optional(v.mapAgentPresets,n=>dict(n,p=>dict(p,hasText))) &&
    optional(v.tacticScripts, maps => dict(maps, sides => obj(sides) && Object.entries(sides).every(
      ([side, script]) => (side === 'attack' || side === 'defense') && validScript(script)))) &&
    optional(v.designatedIglId,identifier);
}
const validFiveIds = (v:unknown) => Array.isArray(v) && v.length===5 && new Set(v).size===5 && v.every(identifier);
const validParticipants = (v:unknown):v is MapParticipants => obj(v) && validFiveIds(v.A) && validFiveIds(v.B)
  && new Set([...(v.A as string[]),...(v.B as string[])]).size===10;
const validDraftLineups = (row:unknown) => obj(row) &&
  optional(row.teamALineup,validFiveIds) && optional(row.teamBLineup,validFiveIds);

function validScore(v: unknown) {
  return obj(v) && hasText(v.mapId) && int(v.teamAScore,0,500) && int(v.teamBScore,0,500) &&
    nullable(v.winnerId,identifier) && optional(v.playerTotals,rows=>array(rows,obj)) &&
    optional(v.participants,validParticipants);
}
function validFixture(v: unknown) {
  return obj(v) && identifier(v.id) && int(v.round,0,500) && (v.bestOf === 3 || v.bestOf === 5) &&
    enumOf(v.status,['PENDING','COMPLETED']) && nullable(v.teamAId,identifier) && nullable(v.teamBId,identifier) &&
    nullable(v.winnerId,identifier) && int(v.teamAMapsWon,0,5) && int(v.teamBMapsWon,0,5) && array(v.mapResults,validScore) &&
    optional(v.originalFixture,f=>obj(f) && str(f.sourceId) && str(f.sourceUrl,2000) && f.sourceUrl.startsWith('https://'));
}
function validGrassroots(v:unknown,s:Row) {
  if (!obj(v)||s.version!==3||!identifier(v.teamId)||!v.teamId.startsWith('grassroots-')||
      v.teamId!==s.userTeamId||!enumOf(v.region,regions)||!year(v.foundedYear)||!year(s.seasonYear)||v.foundedYear>s.seasonYear||
      !Array.isArray(v.history)||v.history.length>24||!v.history.every(h=>obj(h)&&year(h.year)&&h.year<=Number(s.seasonYear)&&
        enumOf(h.kind,['ascended','extended','retained','relegated'])&&str(h.detail,360))||!obj(s.teams)) return false;
  const home=s.teams[v.teamId];
  if (!validTeam(home)||home.region!==v.region) return false;
  const fieldCount=Object.values(s.teams).filter(t=>obj(t)&&t.region===v.region).length;
  if (v.tier==='challengers') return s.phase==='CHALLENGERS'&&fieldCount===13&&v.seat===undefined&&v.retention===undefined;
  const seat=v.seat;
  if (v.tier!=='vct'||s.phase==='CHALLENGERS'||fieldCount!==12||!obj(seat)||!year(seat.enteredYear)||!year(seat.expiresAfter)||
      seat.enteredYear>s.seasonYear||seat.enteredYear<=v.foundedYear||seat.expiresAfter<seat.enteredYear+1||
      !validTeam(seat.displacedTeam)||seat.displacedTeam.region!==v.region||seat.displacedTeam.isPartner===true||
      typeof seat.displacedTeam.id!=='string'||Object.prototype.hasOwnProperty.call(s.teams,seat.displacedTeam.id)) return false;
  if (v.retention===undefined) return true;
  const r=v.retention;
  if (s.phase!=='COMPLETED'||!obj(r)||!validTeam(r.rival)||r.rival.region!==v.region||r.rival.id===v.teamId||
      !obj(r.fixture)||!validFixture(r.fixture)||r.fixture.bestOf!==3||
      r.fixture.teamAId!==v.teamId||r.fixture.teamBId!==r.rival.id) return false;
  const fixture=r.fixture;
  return fixture.status==='PENDING' ? fixture.winnerId===null && fixture.teamAMapsWon===0&&fixture.teamBMapsWon===0 :
    fixture.winnerId===v.teamId && fixture.teamAMapsWon===2 && Number(fixture.teamBMapsWon)<2 ||
    fixture.winnerId===r.rival.id && fixture.teamBMapsWon===2 && Number(fixture.teamAMapsWon)<2;
}
const fixtures = (v: unknown) => array(v,validFixture);
const point = (v: unknown) => obj(v) && num(v.x,-100_000,100_000) && num(v.y,-100_000,100_000);
const matchTeams = (v: Row) => validTeam(v.teamA) && v.teamA.id === v.teamAId &&
  validTeam(v.teamB) && v.teamB.id === v.teamBId;
function validWeaponRecovery(v: unknown, round: unknown) {
  return obj(v) && num(v.remainingSec, 0, 5) && num(v.roundSec, 0, 200) && optional(v.unsafeSpike, point) &&
    Array.isArray(v.orders) && v.orders.length > 0 && v.orders.length <= 10 &&
    v.orders.every(o => obj(o) && identifier(o.playerId) && identifier(o.dropId)) &&
    new Set(v.orders.map(o => o.playerId)).size === v.orders.length &&
    new Set(v.orders.map(o => o.dropId)).size === v.orders.length &&
    Array.isArray(v.drops) && v.drops.length <= 30 &&
    v.drops.every(d => obj(d) && identifier(d.id) && identifier(d.weaponId) && point(d.position) &&
      d.droppedAtRound === round && optional(d.ownerSide, side)) &&
    new Set(v.drops.map(d => d.id)).size === v.drops.length;
}
function validLiveRotations(v: Row) {
  const drafts=v.mapDrafts;
  if (!Array.isArray(drafts) || !drafts.some(d=>obj(d) &&
      (d.teamALineup!==undefined || d.teamBLineup!==undefined))) {
    // Do not tighten the legacy agent-only format; the fixture check still
    // validates its map order. New participation evidence requires a plan.
    return (v.mapScoreRecords as Row[]).every(m=>m.participants===undefined);
  }
  return drafts.length===v.bestOf && drafts.every(validDraftLineups) &&
    validCheckpointRotations(v as unknown as SerializedLiveMatchState);
}
function validLive(v: unknown) {
  return obj(v) && v.version === 1 && v.isCareerMatch === true && identifier(v.matchId) && matchTeams(v) &&
    optional(v.internationalExperience,validInternationalExperience) &&
    side(v.controlledSide) && side(v.attackingSide) && side(v.initialAttackingSide) &&
    timestamp(v.updatedAt) && int(v.roundNumber,1,500) && int(v.teamARounds,0,500) && int(v.teamBRounds,0,500) &&
    int(v.uidCounter) && num(v.totalClockSec) && num(v.buyPhaseDurationSec,0,1000) &&
    num(v.roundEndDurationSec,0,1000) && optional(v.prngState, n=>int(n,0,0xffffffff)) && obj(v.bo3) &&
    v.bo3.seriesId === v.matchId && (v.bestOf === 3 || v.bestOf === 5) && v.bo3.bestOf === v.bestOf &&
    Array.isArray(v.bo3.mapOrder) && v.bo3.mapOrder.length===v.bestOf && v.bo3.mapOrder.every(isPlayableMapId) &&
    new Set(v.bo3.mapOrder).size===v.bestOf && array(v.bo3.mapScores,m=>obj(m) &&
      str(m.mapId) && int(m.teamARounds,0,500) && int(m.teamBRounds,0,500) && nullable(m.winnerSide,side)) &&
    int(v.bo3.currentMapIndex,0,v.bestOf-1) && array(v.mapScoreRecords,validScore) &&
    optional(v.awaitingConfirmation,bool) && Array.isArray(v.players) &&
    // A completed score-only last map has no combatants. The checkpoint's
    // fixture and final map scores are independently checked before saving.
    (v.players.length === 10 || (v.awaitingConfirmation === true && v.players.length === 0)) &&
    v.players.every(p=>obj(p) && identifier(p.playerId) &&
      side(p.teamSide) && point(p.position) && str(p.agentId) && str(p.weaponId) &&
      bool(p.alive) && num(p.hp,-1000,1000) && num(p.armor,0,1000) && num(p.facingRad,-10_000,10_000)) &&
    ['preBuyBaselineA','preBuyBaselineB','roundHistory','killFeed','commentaryFeed','heatmapPoints','priorMapsTotals',
      'tacticalMarkers'].every(k=>array(v[k],obj)) &&
    obj(v.teamAEconomy) && obj(v.teamBEconomy) &&
    ['coachBuyOrderA','coachBuyOrderB','nextRoundBuyOrderA','nextRoundBuyOrderB']
      .every(k=>enumOf(v[k],['AUTO','FULL_BUY','FORCE_BUY','HALF_BUY','ECO'])) && dict(v.playerAgentFitBonus,n=>num(n,-100,100)) && dict(v.streakyStates,hasText) &&
    optional(v.autoCoachTimeout,bool) && optional(v.pendingOrderRound,n=>side(v.pendingTimeoutTeam)&&
      (n===v.roundNumber||n===Number(v.roundNumber)+1)) &&
    optional(v.timeoutPreviewWasPaused,paused=>bool(paused) && side(v.pendingTimeoutTeam) &&
      int(v.pendingTimeoutTeam === 'A' ? v.timeoutsLeftA : v.timeoutsLeftB,1,500)) &&
    optional(v.weaponRecovery, r => v.pendingAdvanceAfterRoundEnd === true && validWeaponRecovery(r, v.roundNumber)) &&
    optional(v.scope, s=>str(s,2000)) && validLiveRotations(v);
}

function validFinance(v: unknown) {
  return obj(v) && num(v.balance,-1_000_000_000) && num(v.prizeMoneyEarned) && num(v.weeklyUpkeep) &&
    array(v.ledger,r=>obj(r) && str(r.id,1000) && str(r.date) && str(r.category) && num(r.amount,-1_000_000_000) &&
      typeof r.note === 'string' && optional(r.kind,hasText) && optional(r.seasonYear,year) &&
      optional(r.parts,lines=>array(lines,p=>obj(p) && str(p.kind) && num(p.amount,-1_000_000_000) && typeof p.note==='string')));
}
function validScrims(v: unknown) {
  return obj(v) && int(v.remainingThisWeek) && int(v.maxPerWeek) &&
    array(v.history,r=>obj(r) && str(r.id,1000) && int(r.week) && identifier(r.opponentTeamId) &&
      hasText(r.mapId) && num(r.masteryGain,0,100) && optional(r.report,x=>obj(x) &&
        identifier(x.teamId) && year(x.seasonYear) && identifier(x.fixtureId) &&
        array(x.lineup,identifier) && validScore(x.score)));
}
function validReview(v:unknown, maps:number) {
  return Array.isArray(v)&&v.length===maps&&v.every(t=>t===null||
    (Array.isArray(t)&&t.length===2&&Array.isArray(t[0])&&t[0].length<=10&&
      t[0].every(a=>Array.isArray(a)&&a.length===2&&identifier(a[0])&&side(a[1]))&&
      Array.isArray(t[1])&&t[1].length<=64&&
      t[1].every(row=>typeof row==='string'&&row.length>=8&&row.length<=104&&/^[A-Za-z0-9+/]+={0,2}$/.test(row))));
}
function validReports(v: unknown) {
  const team = (t: unknown) => obj(t) && identifier(t.id) && str(t.name) && str(t.shortName);
  return dict(v,r=>obj(r) && identifier(r.id) && year(r.year) && Array.isArray(r.score) &&
    r.score.length === 2 && r.score.every(n=>int(n,0,5)) && team(r.teamA) && team(r.teamB) &&
    array(r.maps,m=>Array.isArray(m) && m.length >= 3 && nullable(m[0],hasText) && int(m[1],0,500) && int(m[2],0,500)) &&
    optional(r.story,validChronicleStory) &&
    optional(r.review,trace=>validReview(trace,(r.maps as unknown[]).length)) &&
    optional(r.mapParticipants,rows=>Array.isArray(rows) && rows.every(validParticipants) &&
      !!roundsByParticipant(rows,(r.maps as Array<[unknown,number,number]>).map(m=>m[1]+m[2]))) &&
    optional(r.competition,n=>enumOf(n,REPORT_COMPETITIONS)) && optional(r.awardRoles,validAwardRoles) && array(r.players,p=>Array.isArray(p) && p.length >= 4 && identifier(p[0]) && str(p[1]) && side(p[2]) &&
      int(p[3],0,2500) && p.slice(4).every(n=>nullable(n,num))));
}

function checkedSnapshot(value: unknown): CareerSaveSnapshot {
  if (!obj(value) || 'reportBlocks' in value || 'reportData' in value || ![1,2,3,4].includes(value.version as number) ||
      (value.rosterVersion !== undefined && value.rosterVersion !== 'v2.7') ||
      (value.classicRatingsVersion !== undefined && value.classicRatingsVersion !== 'v2.3'))
    return fail('不支持此存档版本。请使用兼容版本重新导出。');
  const s = value;
  if (!identifier(s.slotId) || s.slotId==='meta_index' || !year(s.seasonYear) || !enumOf(s.phase,phases) || !timestamp(s.updatedAt) ||
      !int(s.currentWeek,0,10000) || !identifier(s.userTeamId) || !nullable(s.championTeamId,identifier) ||
      !optional(s.careerId,c=>str(c,1000)) || !obj(s.teams) || !Object.prototype.hasOwnProperty.call(s.teams,s.userTeamId) ||
      !Object.entries(s.teams).every(([id,t])=>validTeam(t) && t.id === id) ||
      !fixtures(s.regularSchedule) || !fixtures(s.playoffsBracket))
    return fail('存档的赛季、队伍或赛程结构不正确。');
  const checked = s as unknown as CareerSaveSnapshot;
  if (!optional(s.grassroots,v=>validGrassroots(v,s)) || !optional(s.challengers,c=>validChallengersState(c,validTeam) && c.year===s.seasonYear) ||
      (s.phase==='CHALLENGERS' && (!checked.grassroots||!checked.challengers?.regions[checked.grassroots.region].entries[checked.grassroots.teamId])))
    return fail('次级联赛或模拟席位存档结构不正确。');
  const flexible = obj(s.transferMarket) && s.transferMarket.rosterFormat==='flexible-v1';
  for (const t of Object.values(checked.teams)) {
    const players = [...t.roster, ...(t.reserves ?? [])];
    if ((!flexible && t.roster.length !== 5) || new Set(players.map(p=>p.id)).size !== players.length)
      return fail('存档名单缺少选手或有重复选手。');
  }
  if (s.version === 4) {
    const h = s.historical;
    if (!obj(h) || s.seasonYear !== h.year || !enumOf(h.region,regions) ||
        !str(h.editionVersion) || (s.seasonYear > 2027 && h.editionVersion !== SIMULATED_DYNASTY) ||
        (h.editionVersion === SIMULATED_DYNASTY && (s.seasonYear < 2027 || !obj(h.dynasty))) ||
        (h.dynasty !== undefined && (!obj(h.dynasty) || !bool(h.dynasty.offseason))) ||
        !optional(h.playoffHonors, rows=>array(rows,r=>obj(r) && year(r.year) &&
          (r.stage===1 || r.stage===2) && enumOf(r.region,regions) && identifier(r.teamId) && str(r.teamShortName))) ||
        parseHistoricalYear(s.slotId) !== (obj(h.dynasty) ? h.dynasty.openingYear : h.year))
      return fail('历史赛季与存档版本不匹配。');
  } else if (s.historical !== undefined || parseHistoricalYear(s.slotId) !== null || s.phase === 'OFFSEASON') {
    return fail('经典赛季与历史赛季的存档类型不匹配。');
  }
  if (!optional(s.activeLiveMatch,v=>nullable(v,validLive)))
    return fail('存档中的实况断点结构不正确。');
  if (!optional(s.activeChallengersMatch,v=>obj(v) && str(v.scope,2000) &&
      validFixture(v.fixture) && validTeam(v.teamA) && validTeam(v.teamB) && side(v.controlledSide) &&
      Array.isArray(v.mapPool) && v.mapPool.length === 7 && v.mapPool.every(isPlayableMapId) &&
      optional(v.checkpoint,validLive) && optional(v.preparation,p=>obj(p) &&
        str(p.scope,2000) && identifier(p.matchId) && str(p.signature,4000) && array(p.actions,obj) &&
        array(p.undoSteps,int) && int(p.activeMap,0,4) && dict(p.drafts,obj) && obj(p.openings))))
    return fail('存档中的次级联赛断点结构不正确。');
  const finance = optional(s.clubFinance,validFinance);
  if (!optional(s.scrimQuota,validScrims)) return fail('存档中的训练数据结构不正确。');
  if (!finance || !['stage1Regular','stage2Regular'].every(k=>optional(s[k],fixtures)) ||
      !['kickoffBrackets','stage1Playoffs','stage2Playoffs'].every(k=>optional(s[k],v=>nullable(v,b=>dict(b,fixtures)))) ||
      !['mastersSantiago','mastersLondon'].every(k=>optional(s[k],v=>nullable(v,m=>obj(m) &&
        fixtures(m.swissMatches) && fixtures(m.playoffMatches) && dict(m.swissRecords,obj) && array(m.topSeeds,obj)))) ||
      !optional(s.championsShanghai,v=>nullable(v,c=>obj(c) && fixtures(c.gslMatches) &&
        fixtures(c.playoffMatches) && array(c.qualifiers,obj) && dict(c.gslGroups,g=>array(g,identifier)))) ||
      !optional(s.stage2TeamsGroupOverrides,v=>dict(v,group=>enumOf(group,['Alpha','Omega']))) ||
      !optional(s.freeAgents,v=>array(v,validPlayer)) || !optional(s.customPlaybooks,v=>array(v,p=>obj(p) &&
        identifier(p.id) && str(p.name) && hasText(p.mapId) && array(p.waypoints,point) && array(p.preferredAgents,hasText))) ||
      !optional(s.matchReports,validReports) || !optional(s.playerHonors,validPlayerHonors) ||
      !optional(s.leagueNews,validLeagueNews) ||
      !optional(s.youthAcademy,v=>obj(v) && int(v.serial) && bool(v.scouted) &&
        optional(v.secondTeam,t=>dict(t,o=>obj(o) && !!validSecondTeam(o as unknown as SecondTeamAssignment))) && array(v.players,validPlayer) && array(v.listed,identifier) && array(v.reserves,r=>obj(r) && validPlayer(r.player))) ||
      !optional(s.championshipHistory,v=>array(v,r=>obj(r) && year(r.seasonYear) && identifier(r.championTeamId) &&
        optional(r.userSeasonTrophies,v=>array(v,hasText)) && optional(r.finalPoints,v=>array(v,obj)) &&
        ['kickoffChampions','stage1Champions','stage2Champions'].every(k=>optional(r[k],v=>dict(v,id=>nullable(id,identifier)))))) ||
      !optional(s.seasonReview,v=>obj(v) && year(v.year) && str(v.team) && int(v.retirements) &&
        array(v.retiredKeys,identifier) && array(v.players,p=>obj(p) && identifier(p.id) && str(p.handle) &&
          num(p.age,0,200) && num(p.potential,0,100) && obj(p.before) && ratings(p.before) &&
          obj(p.after) && ratings(p.after))) ||
      !optional(s.careerDifficulty,isCareerDifficulty) ||
      !optional(s.transferMarket,v=>obj(v) && int(v.round) && int(v.serial) && optional(v.aiActivity,isAiTransferActivity) &&
        optional(v.freeAuctions,rows=>Array.isArray(rows) && rows.length<=350 && rows.every(a=>obj(a) &&
          hasText(a.playerKey) && hasText(a.origin) && Array.isArray(a.bids) && a.bids.length<=4 &&
          a.bids.every(b=>obj(b) && hasText(b.club) && int(b.salary,1,10000000)))) &&
        dict(v.contracts,c=>obj(c) &&
        num(c.value) && num(c.salary) && optional(c.expiresAfter,year) && optional(c.renewal,r=>validContractRenewal(r,c.expiresAfter as number|undefined)) &&
        optional(c.prepaidThrough,n=>int(n,0,9999)) && int(c.years,0,3) && num(c.clause) &&
        enumOf(c.promise,['core','starter','rotation'])) &&
        array(v.inbox,b=>obj(b) && str(b.id,2000) && identifier(b.buyerId) && identifier(b.playerId) && int(b.expires) && num(b.cash)) &&
        nullable(v.talk,t=>obj(t) && str(t.id,2000) && identifier(t.targetId) && enumOf(t.stage,['club','personal']) &&
          optional(t.targetIds,ids=>array(ids,identifier)) && optional(t.outgoingIds,ids=>array(ids,identifier)) &&
          int(t.patience,1,3) && num(t.asking,-10_000_000) && num(t.cash,-10_000_000)) &&
        nullable(v.loan,l=>obj(l) && identifier(l.partnerId) && identifier(l.targetId) && identifier(l.outgoingId) && int(l.due)) &&
        optional(v.news,items=>array(items,n=>obj(n) && year(n.year) && str(n.headline) &&
          array(n.clubs,hasText) && array(n.players,hasText))) && dict(v.cooldowns,int) && dict(v.declinedBuyers,int) && dict(v.bonusClaims,num)) ||
      !optional(s.preparation,v=>obj(v) && str(v.scope,2000) && identifier(v.matchId) && str(v.signature,4000) &&
        array(v.actions,obj) && array(v.undoSteps,int) && int(v.activeMap,0,4) && dict(v.drafts,validDraftLineups) && obj(v.openings)) ||
      !optional(s.matchHeatmaps,v=>dict(v,h=>obj(h) && identifier(h.matchId) && array(h.points,obj))) ||
      !optional(s.historicalMapPools,v=>dict(v,p=>obj(p) && p.schema===1 && identifier(p.fixtureId) &&
        nullable(p.scope,obj) && nullable(p.official,entry=>obj(entry) && str(entry.id) && array(entry.maps,hasText)))) ||
      !optional(s.clubhouse,c=>obj(c) && c.version===1 && dict(c.players,obj) && dict(c.teams,obj) &&
        nullable(c.lastReport,r=>obj(r) && array(r.changes,obj))) || !optional(s.playerPatches,obj))
    return fail('存档内容或扩展字段不完整，未导入任何数据。');
  if (checked.version === 3 && checked.phase==='CHALLENGERS' && (Object.keys(checked.teams).length!==49 ||
      !!checked.kickoffBrackets || checked.regularSchedule.length>0 || checked.playoffsBracket.length>0))
    return fail('草根次级存档不能混用 VCT 赛程。');
  if (checked.version === 3 && checked.phase!=='CHALLENGERS' && (Object.keys(checked.teams).length !== 48 ||
      !regions.every(r=>isKickoff12Bracket(checked.kickoffBrackets?.[r] ?? []))))
    return fail('经典赛季缺少球队或完整启点赛赛程。');
  const restored = checked.version === 4
    ? restoreHistorical(checked)
    : {...createInitialState(),...migrateLoadedSnapshot(checked)};
  if (!restored) return fail('赛程不能恢复，请核对赛季和比赛。');
  if (checked.activeChallengersMatch && !restoreChallengersLive({
    ...restored, careerId: checked.careerId ?? null, grassroots: checked.grassroots, challengers: checked.challengers,
  },checked.activeChallengersMatch)) return fail('次级联赛断点不属于此存档或当前赛季。');
  const live = checked.activeLiveMatch;
  if (live && ((live.scope !== undefined && live.scope !== scopeOf(checked)) ||
      !checkpointFitsMatch({...restored,activeLiveMatch:live},live))) {
    return fail('实况断点不属于此赛季或本场对局。');
  }
  if (checked.playerPatches) {
    try { readLibrary(checked.playerPatches, checked); }
    catch { return fail('存档中的选手编辑记录无效。'); }
  }
  return checked;
}

function validate(snapshot:unknown, inspectTree = true) {
  if (inspectTree) auditTree(snapshot);
  try { return checkedSnapshot(snapshot); }
  catch (error) {
    if (error instanceof SaveTransferError) throw error;
    return fail('存档状态无法恢复，请重新导出。');
  }
}

async function loadEditCatalogue(snapshot:unknown) {
  if(obj(snapshot) && obj(snapshot.playerPatches) && Array.isArray(snapshot.playerPatches.players) &&
      (typeof snapshot.slotId==='string'&&parseHistoricalYear(snapshot.slotId)===2027 ||
       snapshot.playerPatches.players.some(p=>obj(p)&&typeof p.id==='string'&&p.id.startsWith('hist-2027:')))) await load2027Edition();
}

async function digest(text: string) {
  if (!globalThis.crypto?.subtle) return fail('此页面未启用安全连接，无法验证存档码。请使用 HTTPS 打开游戏。');
  const bytes = await crypto.subtle.digest('SHA-256', encoder.encode(text));
  return [...new Uint8Array(bytes)].map(b=>b.toString(16).padStart(2,'0')).join('');
}

export async function exportSaveJson(snapshot: CareerSaveSnapshot): Promise<string> {
  const payload = JSON.stringify(snapshot);
  const bytes=encoder.encode(payload);
  if(bytes.length>MAX_LOGICAL_BYTES)return fail('存档解压后超过 128 MiB。');
  await loadEditCatalogue(snapshot);
  validate(JSON.parse(payload));
  if(bytes.length>8*1024*1024){
    const compressed=deflateSync(bytes,{level:6});
    const data=base64(compressed);
    const sha256=await digest(payload);
    const json=JSON.stringify({format:FORMAT,version:2,sha256,size:bytes.length,data});
    if(json.length>MAX_LOGICAL_BYTES)return fail('压缩备份超过 128 MiB。');
    return json;
  }
  const sha256 = await digest(payload);
  return JSON.stringify({ format:FORMAT, version:1, sha256, snapshot });
}

export function saveJsonToCode(json: string): string {
  const bytes = encoder.encode(json);
  if (bytes.length > MAX_TRANSFER_BYTES) return fail('该存档超过 20 MB，暂时无法复制存档码。');
  return PREFIX + base64(bytes).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
}

function base64(bytes:Uint8Array){
  const parts: string[] = [];
  for (let i=0; i<bytes.length; i+=0x6000) parts.push(btoa(String.fromCharCode(...bytes.subarray(i,i+0x6000))));
  return parts.join('');
}

export async function parseSaveTransfer(raw: string): Promise<CareerSaveSnapshot> {
  if (raw.length > MAX_LOGICAL_BYTES || (raw.length > ENCODED_LIMIT && !raw.trimStart().startsWith('{'))) return fail('存档数据超过 20 MB 限制。');
  let json = raw.trim();
  if (!json) return fail('请上传 .json 文件或粘贴存档码。');
  if (json.startsWith(PREFIX)) {
    const encoded = json.slice(PREFIX.length).replace(/\s/g,'');
    if (!encoded.length || encoded.length % 4 === 1 || !/^[a-z0-9_\-]+$/i.test(encoded))
      return fail('存档码不完整或有错误，请重新复制。');
    if (encoded.length > Math.ceil(MAX_TRANSFER_BYTES / 3) * 4) return fail('存档数据超过 20 MB 限制。');
    try {
      const unpacked = atob(encoded.replace(/-/g,'+').replace(/_/g,'/'));
      if (unpacked.length > MAX_TRANSFER_BYTES) return fail('存档数据超过 20 MB 限制。');
      const bytes = new Uint8Array(unpacked.length);
      for(let i=0; i<unpacked.length; i++) bytes[i]=unpacked.charCodeAt(i);
      json = new TextDecoder('utf-8',{fatal:true}).decode(bytes);
    } catch (error) {
      if (error instanceof SaveTransferError) throw error;
      return fail('存档码无法解码，请重新复制。');
    }
  } else if (json.startsWith('VCT-SAVE') ) return fail('不支持此存档码版本。请使用兼容版本重新导出。');
  const length=encoder.encode(json).length;
  if(length>MAX_LOGICAL_BYTES||length>MAX_TRANSFER_BYTES&&!json.startsWith('{'))return fail('存档码超过 20 MB 或原始存档超过 128 MiB。');
  let parsed: unknown;
  try { parsed = JSON.parse(json); }
  catch { return fail('不是可读取的 JSON 存档。请检查文件或存档码。'); }
  if (obj(parsed) && Object.prototype.hasOwnProperty.call(parsed,'format')) {
    if(parsed.format===FORMAT&&parsed.version===2){
      if(Object.keys(parsed).length!==5||typeof parsed.data!=='string'||!int(parsed.size,1,MAX_LOGICAL_BYTES)
        ||typeof parsed.sha256!=='string'||!/^[a-f0-9]{64}$/.test(parsed.sha256))return fail('压缩备份封装不正确。');
      try{
        const raw=atob(parsed.data);
        const bytes=new Uint8Array(raw.length);
        for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);
        const snapshot:unknown=inflateBounded(bytes,parsed.size,MAX_LOGICAL_BYTES);
        auditTree(snapshot);
        if(await digest(JSON.stringify(snapshot))!==parsed.sha256)return fail('压缩备份校验失败。');
        await loadEditCatalogue(snapshot);
        return validate(snapshot,false);
      }catch(error){
        if(error instanceof SaveTransferError)throw error;
        return fail('压缩备份损坏或长度不符。');
      }
    }
    if (parsed.format !== FORMAT || parsed.version !== 1) return fail('不支持此备份格式或版本。');
    if (Object.keys(parsed).length !== 4) return fail('备份封装字段不正确。');
    if(!obj(parsed.snapshot))return fail('存档校验失败。');
    auditTree(parsed,true);
    if (typeof parsed.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(parsed.sha256) ||
        await digest(JSON.stringify(parsed.snapshot)) !== parsed.sha256)
      return fail('存档校验失败：文件不完整或内容已被修改。');
    await loadEditCatalogue(parsed.snapshot);
    return validate(parsed.snapshot,false);
  }
  if(obj(parsed)&&'reportBlocks' in parsed){
    // Emergency download from compat-bootstrap, without a running game bundle.
    auditTree(parsed);
    const {reportData,...stored}=parsed;
    if(!Array.isArray(reportData)||!Array.isArray(stored.reportBlocks)||reportData.length>196)
      return fail('恢复备份缺少完整战报。');
    try{
      let total=length;
      const blocks=reportData.map(block=>{
        if(!obj(block)||typeof block.details!=='string'||!int(block.size,1,32*1024*1024)
          ||(total+=block.size)>MAX_LOGICAL_BYTES)throw Error();
        const decoded=atob(block.details),details=new Uint8Array(decoded.length);
        for(let i=0;i<decoded.length;i++)details[i]=decoded.charCodeAt(i);
        return {...block,details} as ReportBlock;
      });
      const joined=joinSave(stored as unknown as StoredSave,blocks);
      auditTree(joined);
      // Do not trust a downloaded local index, even after verifying its checksum.
      await loadEditCatalogue(joined);
      return validate(JSON.parse(JSON.stringify(joined)));
    }catch{return fail('恢复备份损坏或分块超限。');}
  }
  await loadEditCatalogue(parsed);
  return validate(parsed); // Existing raw v1–v4 exports still go through the same structural checks.
}

function scopeOf(s:CareerSaveSnapshot) {
  return liveMatchScope({activeSlotId:s.slotId, careerId:s.careerId??null, seasonYear:s.seasonYear});
}

/** The last write on a closing tab may only exist as a matching local sidecar.
 * Never import unrelated device state or a checkpoint for another career. */
export function withCheckpoint(target:RestoreTarget): CareerSaveSnapshot | null {
  const s = target.previous;
  if (!s || !target.checkpoint) return s;
  try {
    const pending = JSON.parse(target.checkpoint);
    if (pending?.scope === scopeOf(s) && validLive(pending) &&
        Date.parse(pending.updatedAt) > Date.parse(s.activeLiveMatch?.updatedAt ?? s.updatedAt)) {
      // IndexedDB can retain undefined optionals that valid JSON omits.
      // Validate exactly the wire shape without changing the backup's data.
      const recovered = {...s,activeLiveMatch:pending};
      validate(JSON.parse(JSON.stringify(recovered)));
      return recovered;
    }
  } catch { /* same recovery policy as the game: ignore unrelated or invalid sidecars */ }
  return s;
}

export async function previewCareerImport(raw: string) {
  const snapshot = await parseSaveTransfer(raw);
  const target = await readRestoreTarget(snapshot.slotId);
  return {snapshot,target};
}

function asRecoveryCopy(s:CareerSaveSnapshot): CareerSaveSnapshot {
  const year = parseHistoricalYear(s.slotId);
  const slotId = (year ? 'hist-'+year+':' : '') + 'before-import:' + crypto.randomUUID();
  // Keep careerId (academy RNG, pending offers); only the backup's scope changes.
  const copy = {...s,slotId,careerId:s.careerId ?? JSON.stringify(['legacy',s.slotId,s.userTeamId,s.seasonYear,s.updatedAt])};
  const scope = scopeOf(copy);
  if (copy.activeLiveMatch && (!copy.activeLiveMatch.scope || copy.activeLiveMatch.scope === scopeOf(s)))
    copy.activeLiveMatch = {...copy.activeLiveMatch,scope};
  if (copy.preparation?.scope === scopeOf(s)) copy.preparation = {...copy.preparation,scope};
  const tier2 = copy.activeChallengersMatch;
  if (tier2) {
    const lowerScope = challengersLiveScope({ activeSlotId: copy.slotId, careerId: copy.careerId ?? null,
      seasonYear: copy.seasonYear }, tier2.fixture.id);
    copy.activeChallengersMatch = { ...tier2, scope: lowerScope,
      ...(tier2.checkpoint ? { checkpoint: { ...tier2.checkpoint, scope: lowerScope } } : {}),
      ...(tier2.preparation ? { preparation: { ...tier2.preparation, scope: lowerScope } } : {}),
    };
  }
  return copy;
}

export async function applyCareerImport(preview:Awaited<ReturnType<typeof previewCareerImport>>, consent = false) {
  const {snapshot, target} = preview;
  const old = withCheckpoint(target);
  if (old && !consent) return fail('确认备份并覆盖同一存档后才能继续。');
  const backup = old ? asRecoveryCopy(old) : undefined;
  await commitCareerRestore(snapshot,target,backup);
  return backup?.slotId;
}
