import { canSignSponsor } from '../../store/seasonSponsor';
import { useState } from 'react';
import { Eye, FastForward, Play, Radio, SkipForward, Target, Trophy, Zap } from 'lucide-react';
import { getTeamAverageRating, REGIONS, REGION_IDS, REGIONS_BY_ID } from '../../data';
import { extractBracketTopPlacements, useCareerStore } from '../../store';
import type { RegionId, ScheduleMatch, Team } from '../../types';
import { BracketMatchCard } from './BracketMatchCard';
import { TeamBadge } from './TeamBadge';
import { ClubMark } from './ClubMark';
import {
  CompletedStage,
  getKickoffRoundSections,
  getTeamStageRecord,
  isWaitingForKickoffByeOpponent,
  useScrollToTopOnStageChange,
} from './TournamentStagePresentation';

import { internationalVenue } from '../../data/eras/internationalVenues';

interface KickoffBracketPanelProps {
  onOpenClub?: () => void;
  onInspectTeam: (team: Team) => void;
  onWatchMatch?: (match: ScheduleMatch) => void;
  activeMatchId?: string | null;
  readOnly?: boolean;
}

export function KickoffBracketPanel({
  onOpenClub,
  onInspectTeam,
  onWatchMatch,
  activeMatchId,
  readOnly = false,
}: KickoffBracketPanelProps) {
  const seasonYear = useCareerStore((s) => s.seasonYear);
  const historical = useCareerStore((s) => s.historical);
  const mastersCity = internationalVenue(seasonYear,'MASTERS_SANTIAGO',historical?.format==='cups-2027').city;
  const teams = useCareerStore((s) => s.teams);
  const userTeamId = useCareerStore((s) => s.userTeamId);
  const kickoffBrackets = useCareerStore((s) => s.kickoffBrackets);
  const simulateMatch = useCareerStore((s) => s.simulateMatch);
  const getNextUserMatch = useCareerStore((s) => s.getNextUserMatch);
  const simulateNextUserMatch = useCareerStore((s) => s.simulateNextUserMatch);
  const simulateCurrentRound = useCareerStore((s) => s.simulateCurrentRound);
  const skipNonUserRegionMatches = useCareerStore((s) => s.skipNonUserRegionMatches);
  const simulateCurrentStage = useCareerStore((s) => s.simulateCurrentStage);

  const userRegion: RegionId =
    (userTeamId && teams[userTeamId]?.region) || 'CN';
  const eligible=useCareerStore(canSignSponsor);
  const slot = useCareerStore(s=>s.activeSlotId);
  const reminderKey = 'vct:sponsor-hint:'+slot+':'+seasonYear+':'+userTeamId;
  const [skipSponsor,setSkipSponsor]=useState(()=>{
    try { return sessionStorage.getItem(reminderKey)==='1'; } catch { return false; }
  });
  function dismissSponsor() {
    setSkipSponsor(true);
    try { sessionStorage.setItem(reminderKey,'1'); } catch { /* Keep the local dismissal. */ }
  }
  const [selectedRegion, setSelectedRegion] = useState<RegionId>(userRegion);

  const regionMatches = kickoffBrackets?.[selectedRegion] ?? [];
  const { active, upcoming, history } = getKickoffRoundSections(regionMatches);
  useScrollToTopOnStageChange(
    selectedRegion,
    readOnly || !kickoffBrackets ? null : active ? String(active.round) : upcoming.length === 0 ? 'completed' : 'waiting',
  );

  if (!kickoffBrackets) return null;
  const newFormat=historical?.format==='cups-2027';
  const triple = historical?.year === 2026 || newFormat;
  const bangkok = historical?.year === 2025;
  const placements = extractBracketTopPlacements(regionMatches);
  const totalCompleted = REGION_IDS.reduce(
    (sum, r) => sum + kickoffBrackets[r].filter((m) => m.status === 'COMPLETED').length,
    0,
  );
  const totalMatches = REGION_IDS.reduce(
    (sum, r) => sum + kickoffBrackets[r].length,
    0,
  );
  const nextUserMatch = !readOnly ? getNextUserMatch() : null;
  const userTeam = userTeamId ? teams[userTeamId] : undefined;
  const waitingForByeOpponent = !readOnly && !nextUserMatch &&
    isWaitingForKickoffByeOpponent(kickoffBrackets[userRegion], userTeamId);
  const opponentId = nextUserMatch && (nextUserMatch.teamAId === userTeamId ? nextUserMatch.teamBId : nextUserMatch.teamAId);
  const opponent = opponentId ? teams[opponentId] : undefined;
  const hasOtherRegionsPending = REGION_IDS.some(
    (r) =>
      r !== userRegion &&
      kickoffBrackets[r].some((m) => m.status === 'PENDING'),
  );

  const canWatch = Boolean(nextUserMatch && onWatchMatch);
  const advance = (
    <button type="button" onClick={() => simulateCurrentRound()}
      className={canWatch ? 'circuit-link' : 'circuit-cta kickoff-primary'}>
      <SkipForward size={16} aria-hidden="true"/>推进当前轮次
    </button>
  );

  const renderMatches = (matches: ScheduleMatch[]) => (
    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
      {matches.map((match) => (
        <BracketMatchCard
          key={match.id}
          match={match}
          teams={teams}
          userTeamId={userTeamId}
          activeMatchId={activeMatchId}
          onSimulate={(id) => !readOnly && simulateMatch(id)}
          onInspectTeam={onInspectTeam}
          onWatchMatch={readOnly ? undefined : onWatchMatch}
          locked={readOnly}
          labelOverride={triple ? `${match.bracketSide === 'UPPER' ? '胜者组' : match.bracketSide === 'MIDDLE' ? (newFormat?'突围组':'中组') : match.bracketSide==='FINAL'?'种子总决赛':'败者组'} · M${match.id.split('-m').at(-1)}${match.bestOf === 5 ? ' 决赛' : ''}` : undefined}
          championLabel={`${REGIONS_BY_ID[selectedRegion].shortName} 启点赛冠军`}
        />
      ))}
    </div>
  );

  return (
    <div className="space-y-3">
      <section className="kickoff-desk" aria-label="启点赛进度">
        {eligible&&!readOnly&&!skipSponsor&&<div className="sponsor-hint">首场前可签赞助，获得签约金。
          <button type="button" onClick={()=>document.querySelector<HTMLElement>('.sponsor-bar button')?.click()}>去签约</button>
          <button type="button" onClick={dismissSponsor}>跳过</button>
        </div>}
        <div className="kickoff-main">
          <div className="kickoff-state">
            <div className="kickoff-title">
              <Trophy size={16} className="text-key" aria-hidden="true"/>
              <h3>VCT {seasonYear} 赛区启点赛 · {triple ? '三败' : '双败'}</h3>
              <span>{totalCompleted} / {totalMatches} 场已完成</span>
            </div>
            {!readOnly && <div aria-live="polite" aria-atomic="true">
              {nextUserMatch && opponent && userTeam ? (
                <div className="kickoff-duel">
                  <span className="kickoff-side"><ClubMark team={userTeam}/>{userTeam.shortName}</span>
                  <span className="kickoff-vs">VS</span>
                  <span className="kickoff-side"><ClubMark team={opponent}/>{opponent.shortName}</span>
                  <span className="kickoff-series">
                    <span className="sr-only">我队下一场对阵 {opponent.shortName} · </span>BO{nextUserMatch.bestOf}
                  </span>
                </div>
              ) : <p className="kickoff-awaiting">
                {waitingForByeOpponent ? '我队首轮轮空，对手待定。' :
                  totalCompleted === totalMatches ? '本阶段比赛已结束' : '我队本轮暂无已确定的对局'}
              </p>}
            </div>}
            {waitingForByeOpponent && <p className="kickoff-hint">推进 1 轮会结算首轮对阵并锁定跨队转会，我队轮空不计胜负，随后可查看对手。</p>}
            {nextUserMatch && opponent && userTeam && <p className="kickoff-hint">
              首发均分 · 我队 {getTeamAverageRating(userTeam)}　{opponent.shortName} {getTeamAverageRating(opponent)}
            </p>}
          </div>
          {!readOnly && <div className="kickoff-decisions">
            {opponent ? <button type="button" className="circuit-link" onClick={() => onInspectTeam(opponent)}>
              <Eye size={16} aria-hidden="true"/>对手阵容
            </button> : onOpenClub && waitingForByeOpponent && <button type="button" className="circuit-link" onClick={onOpenClub}>
              <Target size={16} aria-hidden="true"/>赛前训练
            </button>}
            {nextUserMatch && onWatchMatch ? (
            <button type="button" onClick={() => onWatchMatch(nextUserMatch)}
              data-testid={activeMatchId === nextUserMatch.id ? `resume-match-btn-${nextUserMatch.id}` : `watch-match-btn-${nextUserMatch.id}`}
              className="circuit-cta kickoff-primary">
              <Radio size={17} aria-hidden="true"/>
              {activeMatchId === nextUserMatch.id ? '返回观赛' : '进入我队下场直播'}
            </button>
            ) : advance}
          </div>}
        </div>
        <div className="kickoff-control">
          <div className="kickoff-rules">
          <p className="text-xs leading-5 text-muted">
            {newFormat ? `12 队三败淘汰。胜者组、突围组与败者组决赛胜者晋级${mastersCity}；胜者组与突围组冠军加赛争夺 1/2 号种子，冠军直通淘汰赛。` : triple
              ? `前三号种子由胜者组、中组、败者组的 BO5 决赛胜者依次取得，直通${mastersCity}大师赛。`
              : bangkok
                ? `各赛区 12 队双败，败者组决赛和总决赛为 BO5，冠亚军晋级${mastersCity}大师赛。`
                : `各赛区前 4 种子首轮轮空，12 队双败角逐前 3 名直通${mastersCity}大师赛，启点赛积分 +4 / +3 / +2 / +1。`}
          </p>
          {historical && <p className="text-xs leading-5 text-muted">
            {newFormat&&seasonYear===2027&&selectedRegion==='CN'?'采用 12 月 22 日真实抽签：杭州 1/14–1/31。': '本档生成签表及赛果。首轮轮空按上季冠军赛席位安排，签位顺序简化。'}
            {triple && !newFormat && selectedRegion === 'EMEA' ? 'ULF 缺可用阵容，按 11 队实装。Eternal Fire 自常规赛起参加。' : ''}
          </p>}
          </div>
          {!readOnly && <div className="kickoff-actions">
            {nextUserMatch && <button type="button" onClick={() => simulateNextUserMatch()} className="circuit-link">
              <Play size={14} aria-hidden="true"/>模拟我队下场
            </button>}
            {canWatch && advance}
            {hasOtherRegionsPending && <button type="button" onClick={() => skipNonUserRegionMatches()} className="circuit-link">
              <Zap size={15} aria-hidden="true"/>跳过非己方赛区
            </button>}
            <button type="button" onClick={() => simulateCurrentStage()} className="circuit-link">
              <FastForward size={16} aria-hidden="true"/>一键完成启点赛
            </button>
          </div>}
        </div>
      </section>

      {/* Region Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="grid w-full grid-cols-2 gap-2 md:flex md:w-auto md:flex-wrap">
          {REGIONS.map((region) => {
            const active = selectedRegion === region.id;
            const regMatches = kickoffBrackets[region.id];
            const done = regMatches.filter((m) => m.status === 'COMPLETED').length;
            return (
              <button
                key={region.id}
                type="button"
                aria-pressed={active}
                onClick={() => setSelectedRegion(region.id)}
                className={`flex min-h-11 flex-wrap items-center justify-center gap-x-1.5 gap-y-0.5 rounded-control border px-1.5 py-1.5 text-xs font-bold transition md:px-3 ${
                  active
                    ? 'bg-hover text-ink'
                    : 'border-line bg-panel text-muted hover:text-ink'
                }`}
                style={active ? { borderColor: region.themeColor } : undefined}
              >
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: region.themeColor }}
                />
                <span>{region.nameZh}</span>
                <span className="font-mono text-[11px] text-muted">
                  ({done}/{regMatches.length})
                </span>
                {region.id === userRegion && (
                  <span className="rounded bg-key px-1.5 py-0.2 text-[11px] text-void">
                    我队赛区
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Selected Region Masters Santiago Top 3 Slots */}
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              { label: bangkok ? '#1 曼谷' : '#1 (+4分)', teamId: placements.first },
              { label: bangkok ? '#2 曼谷' : '#2 (+3分)', teamId: placements.second },
              { label: '#3 (+2分)', teamId: placements.third },
            ] as const
          ).slice(0, bangkok ? 2 : 3).map((slot, idx) => {
            const team = slot.teamId ? teams[slot.teamId] : undefined;
            return (
              <div
                key={`ko-qual-${idx}`}
                className="flex items-center gap-1.5 rounded-board border border-line bg-black/35 px-2.5 py-1 text-[11px]"
              >
                <span className="font-mono font-bold text-warn">{slot.label}</span>
                {team ? (
                  <button
                    type="button"
                    onClick={() => onInspectTeam(team)}
                    className="flex items-center gap-1 font-black text-ink hover:underline"
                  >
                    <TeamBadge team={team} size="sm" />
                    <span>{team.shortName}</span>
                  </button>
                ) : (
                  <span className="text-muted">待定</span>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {newFormat && <section className="min-w-0 max-w-full rounded-board border border-line bg-panel p-3" aria-label="三败淘汰完整对阵图">
        <h4 className="mb-2 text-xs font-black text-copy">完整签表 · 横向滑动查看各轮</h4>
        <div className="max-w-full overflow-x-auto" data-testid="kickoff-2027-bracket" tabIndex={0}>
          <div className="flex w-max gap-3">
            {[...new Set(regionMatches.map(m=>m.round))].sort((a,b)=>a-b).map(round=><div key={round} className="w-64 shrink-0 space-y-2">
              <h5 className="text-xs font-bold text-muted">第 {round} 轮</h5>
              {regionMatches.filter(m=>m.round===round).map(m=><BracketMatchCard key={m.id} match={m} teams={teams} userTeamId={userTeamId}
                activeMatchId={activeMatchId} onSimulate={id=>!readOnly&&simulateMatch(id)} onInspectTeam={onInspectTeam}
                onWatchMatch={readOnly?undefined:onWatchMatch} locked={readOnly}
                labelOverride={(m.bracketSide==='UPPER'?'胜者组':m.bracketSide==='MIDDLE'?'突围组':m.bracketSide==='FINAL'?'种子总决赛':'败者组')+' · M'+m.id.split('-m').at(-1)} />)}
            </div>)}
          </div>
        </div>
      </section>}
      {active && (
        <section className="space-y-3 border-t border-line pt-3">
          <h4 className="text-xs font-black text-good">
            正在进行 · 第 {active.round} 轮（{active.completed}/{active.matches.length} 场）
          </h4>
          {renderMatches(active.matches)}
        </section>
      )}
      {upcoming.length > 0 && (
        <section className="space-y-4 rounded-board border border-line bg-panel p-4 sm:p-5">
          <h4 className="text-xs font-black text-copy">后续轮次</h4>
          {upcoming.map(({ round, matches }) => (
            <div key={round} className="space-y-2">
              <h5 className="text-xs font-bold text-muted">第 {round} 轮</h5>
              {renderMatches(matches)}
            </div>
          ))}
        </section>
      )}
      {history.map(({ round, matches, completed }) => {
        const roundRecord = [`${completed}/${matches.length} 场`, getTeamStageRecord(matches, userTeamId)]
          .filter(Boolean).join(' · ');
        return (
          <CompletedStage key={`${selectedRegion}:${round}`} title={`第 ${round} 轮 · 已结束`} record={roundRecord}>
            {renderMatches(matches)}
          </CompletedStage>
        );
      })}
    </div>
  );
}
