import { Play, Radio, ShieldCheck } from 'lucide-react';
import { MAPS_BY_ID, REGIONS_BY_ID } from '../../data';
import { useCareerStore } from '../../store';
import { internationalVenue } from '../../data/eras/internationalVenues';
import type { BracketSlotId, ScheduleMatch, Team } from '../../types';
import { ClubMark } from './ClubMark';
import { SavedCoachReview } from '../coach/CoachReview';
import { RivalryEntry } from '../reports/ChronicleEntry';
import { MatchReportButton } from '../reports/MatchReportDialog';

export const SLOT_LABELS: Record<
  BracketSlotId,
  { title: string; winHint: string; loseHint: string }
> = {
  UB_R1_1: { title: 'UB R1-1', winHint: '胜者 → UB QF1', loseHint: '败者 → LB R1-3' },
  UB_R1_2: { title: 'UB R1-2', winHint: '胜者 → UB QF2', loseHint: '败者 → LB R1-4' },
  UB_R1_3: { title: 'UB R1-3', winHint: '胜者 → UB QF3', loseHint: '败者 → LB R1-1' },
  UB_R1_4: { title: 'UB R1-4', winHint: '胜者 → UB QF4', loseHint: '败者 → LB R1-2' },
  UB_QF1: { title: 'UB QF1', winHint: '胜者 → UB SF1', loseHint: '败者 → LB R1' },
  UB_QF2: { title: 'UB QF2', winHint: '胜者 → UB SF1', loseHint: '败者 → LB R1' },
  UB_QF3: { title: 'UB QF3', winHint: '胜者 → UB SF2', loseHint: '败者 → LB R1' },
  UB_QF4: { title: 'UB QF4', winHint: '胜者 → UB SF2', loseHint: '败者 → LB R1' },
  UB_SF1: { title: 'UB SF1', winHint: '胜者 → UB Final', loseHint: '败者交叉 → LB QF2' },
  UB_SF2: { title: 'UB SF2', winHint: '胜者 → UB Final', loseHint: '败者交叉 → LB QF1' },
  UB_F: { title: 'UB Final', winHint: '直通总决赛（2 Ban）', loseHint: '败者 → LB Final' },
  MB_F: { title: '中组决赛', winHint: '取得二号种子', loseHint: '败者 → 败者组决赛' },
  LB_R1_1: { title: 'LB R1-1', winHint: '胜者 → LB R2/QF', loseHint: '淘汰出局' },
  LB_R1_2: { title: 'LB R1-2', winHint: '胜者 → LB R2/QF', loseHint: '淘汰出局' },
  LB_R1_3: { title: 'LB R1-3', winHint: '胜者 → LB R2-2', loseHint: '淘汰 (9–12名)' },
  LB_R1_4: { title: 'LB R1-4', winHint: '胜者 → LB R2-2', loseHint: '淘汰 (9–12名)' },
  LB_R2_1: { title: 'LB R2-1', winHint: '胜者 → LB QF1', loseHint: '淘汰 (7–8名)' },
  LB_R2_2: { title: 'LB R2-2', winHint: '胜者 → LB QF2', loseHint: '淘汰 (7–8名)' },
  LB_QF1: { title: 'LB QF1', winHint: '胜者 → LB SF', loseHint: '淘汰 (5–6名)' },
  LB_QF2: { title: 'LB QF2', winHint: '胜者 → LB SF', loseHint: '淘汰 (5–6名)' },
  LB_SF: { title: 'LB SF', winHint: '胜者 → LB Final', loseHint: '淘汰 (第4名)' },
  LB_F: { title: 'LB Final', winHint: '胜者 → Grand Final', loseHint: '季军 (第3名)' },
  GF: { title: 'Grand Final', winHint: '总冠军 (1st)', loseHint: '亚军 (2nd)' },
  GSL_OP1: { title: '首战 OP1', winHint: '胜者 → 胜者组', loseHint: '败者 → 败者组' },
  GSL_OP2: { title: '首战 OP2', winHint: '胜者 → 胜者组', loseHint: '败者 → 败者组' },
  GSL_WIN: { title: '胜者组决赛', winHint: '小组 #1 晋级八强', loseHint: '落入生死战 DEC' },
  GSL_ELIM: { title: '败者组淘汰战', winHint: '晋级生死战 DEC', loseHint: '小组第4淘汰' },
  GSL_DEC: { title: '生死决胜战', winHint: '小组 #2 晋级八强', loseHint: '小组第3淘汰' },
};

export interface BracketMatchCardProps {
  match: ScheduleMatch;
  teams: Record<string, Team>;
  userTeamId: string | null;
  activeMatchId?: string | null;
  onSimulate: (matchId: string) => void;
  onInspectTeam: (team: Team) => void;
  onWatchMatch?: (match: ScheduleMatch) => void;
  labelOverride?: string;
  watchLabel?: string;
  locked?: boolean;
  championLabel?: string;
}

export function BracketMatchCard({
  match,
  teams,
  userTeamId,
  activeMatchId,
  onSimulate,
  onInspectTeam,
  onWatchMatch,
  championLabel, labelOverride, watchLabel, locked = false,
}: BracketMatchCardProps) {
  const teamA = match.teamAId ? teams[match.teamAId] : undefined;
  const teamB = match.teamBId ? teams[match.teamBId] : undefined;
  const canSimulate =
    !locked && !activeMatchId && match.status === 'PENDING' && teamA !== undefined && teamB !== undefined;
  const isActiveLive = activeMatchId === match.id;
  const meta = match.bracketSlot && !labelOverride ? SLOT_LABELS[match.bracketSlot] : undefined;
  const isLowerElimination = match.bracketSide === 'LOWER';
  const isGrandFinal = match.bracketSlot === 'GF';

  const renderSlot = (
    team: Team | undefined,
    mapsWon: number,
    seedLabel: string | undefined,
    isUpperAdvantageSlot: boolean,
  ) => {
    const isWinner = team !== undefined && match.winnerId === team.id;
    const isLoser =
      team !== undefined && match.status === 'COMPLETED' && match.winnerId !== team.id;
    const isUser = team !== undefined && team.id === userTeamId;

    return (
      <div
        role={team ? 'button' : undefined}
        tabIndex={team ? 0 : undefined}
        onKeyDown={e => {
          if (team && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            onInspectTeam(team);
          }
        }}
        onClick={() => team && onInspectTeam(team)}
        className={`fixture-team flex items-center justify-between gap-2 rounded px-2.5 py-2 transition ${
          team ? 'cursor-pointer hover:bg-hover' : ''
        } ${isWinner ? 'bg-good/12' : ''} ${
          isLoser && isLowerElimination ? 'opacity-60' : ''
        } ${isUser ? 'ring-1 ring-key/70' : ''}`}
      >
        <div className="flex min-w-0 items-center gap-2">
          {team ? (
            <ClubMark team={team}/>
          ) : (
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded border border-dashed border-rule bg-black/25 text-[11px] text-muted">
              TBD
            </div>
          )}
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1">
              <span
                className={`wrap-anywhere text-xs font-black ${
                  isLoser ? 'text-muted line-through decoration-slate-600' : 'text-ink'
                }`}
              >
                {team ? team.shortName : '待定'}
              </span>
              {team && (
                <span
                  className="rounded px-1 py-0.5 text-[11px] font-bold"
                  style={{
                    backgroundColor: `${REGIONS_BY_ID[team.region].themeColor}22`,
                    color: REGIONS_BY_ID[team.region].themeColor,
                  }}
                >
                  {REGIONS_BY_ID[team.region].shortName}
                </span>
              )}
              {isUpperAdvantageSlot && (
                <span className="inline-flex items-center gap-0.5 rounded bg-warn/20 px-1 py-0.5 text-[11px] font-bold text-warn">
                  <ShieldCheck className="h-2.5 w-2.5" />
                  <span>2 Ban 优势</span>
                </span>
              )}
            </div>
            {seedLabel && (
              <div className="wrap-anywhere text-[11px] text-muted">{seedLabel}</div>
            )}
          </div>
        </div>

        <span
          className={`font-mono text-sm font-black tabular-nums ${
            isWinner ? 'text-good' : 'text-muted'
          }`}
        >
          {match.status === 'COMPLETED' ? mapsWon : '-'}
        </span>
      </div>
    );
  };

  return (
    <div
      className={`rounded-board border p-3 shadow-lg transition ${
        isActiveLive
          ? 'border-good bg-raised ring-1 ring-good/50'
          : isGrandFinal
            ? 'border-warn/45 bg-gradient-to-b from-panel to-panel'
            : match.bracketSide === 'LOWER'
              ? 'border-rose-500/20 bg-panel'
              : 'border-line bg-panel'
      }`}
    >
      <div className="mb-2 flex flex-wrap items-center justify-between gap-1.5 text-[11px] font-bold tracking-wider uppercase">
        <div className="flex items-center gap-1.5">
          <span
            className={
              isGrandFinal
                ? 'text-warn'
                : match.bracketSide === 'LOWER'
                  ? 'text-attack'
                  : 'text-good'
            }
          >
            {labelOverride ?? meta?.title ?? match.bracketSlot ?? `R${match.round}`}
          </span>
          <span
            className={`rounded px-1 py-0.5 text-[11px] ${
              match.bestOf === 5
                ? 'bg-warn/20 text-warn'
                : 'bg-hover text-copy'
            }`}
          >
            BO{match.bestOf}
          </span>
          {isActiveLive && (
            <span className="rounded bg-good px-1 py-0.5 text-[11px] text-void">
              本场
            </span>
          )}
        </div>

        {teamA&&teamB&&(teamA.id===userTeamId||teamB.id===userTeamId)&&
          <RivalryEntry home={teamA.id===userTeamId?teamA:teamB} foe={teamA.id===userTeamId?teamB:teamA} compact/>}
        {canSimulate ? (
          <div className="flex items-center gap-1">
            {onWatchMatch && (
              <button
                type="button"
                onClick={() => onWatchMatch(match)}
                data-testid={`watch-match-btn-${match.id}`}
                className="inline-flex items-center gap-1 rounded min-h-11 bg-good/10 px-2 text-caption font-bold text-good hover:bg-good/20"
              >
                <Radio className="h-2.5 w-2.5" />
                <span>{watchLabel ?? '观赛'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => onSimulate(match.id)}
              className="inline-flex items-center gap-1 rounded min-h-11 bg-hover px-2 text-caption font-bold text-ink hover:bg-rule"
            >
              <Play className="h-2.5 w-2.5 fill-current" />
              <span>模拟</span>
            </button>
          </div>
        ) : match.status === 'COMPLETED' ? (
          <MatchReportButton match={match} />
        ) : (
          <span className="text-muted">{isActiveLive ? '未结算' : teamA && teamB ? '待赛' : '待晋级'}</span>
        )}
      </div>

      <div className="space-y-1">
        {renderSlot(
          teamA,
          match.teamAMapsWon,
          match.teamASeedLabel,
          Boolean(match.upperBracketAdvantage),
        )}
        <div className="border-t border-white/5" />
        {renderSlot(teamB, match.teamBMapsWon, match.teamBSeedLabel, false)}
      </div>

      {meta && (
        <div className="mt-2 flex items-center justify-between border-t border-white/5 pt-1.5 text-[11px] text-muted">
          <span className="text-good/90">
            {isGrandFinal && championLabel ? championLabel : meta.winHint}
          </span>
          <span className={isLowerElimination ? 'text-attack/80' : 'text-warn/80'}>
            {meta.loseHint}
          </span>
        </div>
      )}

      {match.mapResults.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1 border-t border-white/5 pt-2">
          {match.historicalMapPoolId === null && <span className="text-[11px] text-warn">图池待核 · 比分</span>}
          {match.historicalMapPoolId === undefined && match.id.startsWith('hist-') &&
            <span className="text-[11px] text-warn">旧档赛果 · 图池版本未记录</span>}
          {match.mapResults.map((mr, i) => (
            <span
              key={`${match.id}-pm-${i}`}
              className="rounded bg-black/35 px-1.5 py-0.5 font-mono text-[11px] text-copy tabular-nums"
              title={
                mr.half1Score && mr.half2Score
                  ? `半场 ${mr.half1Score.teamA}-${mr.half1Score.teamB} / ${mr.half2Score.teamA}-${mr.half2Score.teamB}`
                  : undefined
              }
            >
              {match.historicalMapPoolId === null ? `图 ${i + 1}` : MAPS_BY_ID[mr.mapId].nameZh} {mr.teamAScore}-{mr.teamBScore}
            </span>
          ))}
          <SavedCoachReview match={match} teamA={teamA} teamB={teamB} />
        </div>
      )}
    </div>
  );
}

export function DoubleElim8View({
  matches,
  teams,
  userTeamId,
  activeMatchId,
  onSimulate,
  onInspectTeam,
  onWatchMatch,
  championLabel,
}: {
  matches: ScheduleMatch[];
  teams: Record<string, Team>;
  userTeamId: string | null;
  activeMatchId?: string | null;
  onSimulate: (matchId: string) => void;
  onInspectTeam: (team: Team) => void;
  onWatchMatch?: (match: ScheduleMatch) => void;
  championLabel?: string;
}) {
  const slotMap = new Map<BracketSlotId, ScheduleMatch>();
  for (const m of matches) {
    if (m.bracketSlot) slotMap.set(m.bracketSlot, m);
  }

  const ubQfMatches = (['UB_QF1', 'UB_QF2', 'UB_QF3', 'UB_QF4'] as const)
    .map((s) => slotMap.get(s))
    .filter((m): m is ScheduleMatch => Boolean(m));
  const ubSfMatches = (['UB_SF1', 'UB_SF2'] as const)
    .map((s) => slotMap.get(s))
    .filter((m): m is ScheduleMatch => Boolean(m));
  const ubFinal = slotMap.get('UB_F');
  const lbR1Matches = (['LB_R1_1', 'LB_R1_2'] as const)
    .map((s) => slotMap.get(s))
    .filter((m): m is ScheduleMatch => Boolean(m));
  const lbQfMatches = (['LB_QF1', 'LB_QF2'] as const)
    .map((s) => slotMap.get(s))
    .filter((m): m is ScheduleMatch => Boolean(m));
  const lbSf = slotMap.get('LB_SF');
  const lbFinal = slotMap.get('LB_F');
  const grandFinal = slotMap.get('GF');

  return (
    <div className="space-y-5">
      {/* Upper Bracket + Grand Final */}
      <section className="space-y-3 rounded-board border border-good/20 bg-panel p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2.5">
          <div className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-sm bg-good" />
            <h4 className="text-xs font-black tracking-widest text-good uppercase">
              Upper Bracket 胜者组 & Grand Final 总决赛
            </h4>
          </div>
          <span className="text-[11px] text-muted">
            胜者组跌落拥有复活机会 · 胜者组冠军享总决赛 2 Ban 优势
          </span>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
          <div className="space-y-3">
            <div className="text-[11px] font-black tracking-widest text-muted uppercase">
              胜者组 1/4 决赛 UB QF (BO3)
            </div>
            <div className="space-y-3">
              {ubQfMatches.map((match) => (
                <BracketMatchCard
                  key={match.id}
                  match={match}
                  teams={teams}
                  userTeamId={userTeamId}
                  activeMatchId={activeMatchId}
                  onSimulate={onSimulate}
                  onInspectTeam={onInspectTeam}
                  onWatchMatch={onWatchMatch}
                  championLabel={championLabel}
                />
              ))}
            </div>
          </div>

          <div className="space-y-3">
            <div className="text-[11px] font-black tracking-widest text-muted uppercase">
              胜者组半决赛 UB SF (BO3)
            </div>
            <div className="flex flex-col justify-around gap-6 lg:h-[calc(100%-1.75rem)]">
              {ubSfMatches.map((match) => (
                <BracketMatchCard
                  key={match.id}
                  match={match}
                  teams={teams}
                  userTeamId={userTeamId}
                  activeMatchId={activeMatchId}
                  onSimulate={onSimulate}
                  onInspectTeam={onInspectTeam}
                  onWatchMatch={onWatchMatch}
                  championLabel={championLabel}
                />
              ))}
            </div>
          </div>

          <div className="space-y-3">
            <div className="text-[11px] font-black tracking-widest text-muted uppercase">
              胜者组决赛 UB Final (BO3)
            </div>
            <div className="flex flex-col justify-center lg:h-[calc(100%-1.75rem)]">
              {ubFinal && (
                <BracketMatchCard
                  match={ubFinal}
                  teams={teams}
                  userTeamId={userTeamId}
                  activeMatchId={activeMatchId}
                  onSimulate={onSimulate}
                  onInspectTeam={onInspectTeam}
                  onWatchMatch={onWatchMatch}
                  championLabel={championLabel}
                />
              )}
            </div>
          </div>

          <div className="space-y-3">
            <div className="text-[11px] font-black tracking-widest text-warn uppercase">
              总决赛 Grand Final (BO5)
            </div>
            <div className="flex flex-col justify-center lg:h-[calc(100%-1.75rem)]">
              {grandFinal && (
                <BracketMatchCard
                  match={grandFinal}
                  teams={teams}
                  userTeamId={userTeamId}
                  activeMatchId={activeMatchId}
                  onSimulate={onSimulate}
                  onInspectTeam={onInspectTeam}
                  onWatchMatch={onWatchMatch}
                  championLabel={championLabel}
                />
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Lower Bracket */}
      <section className="space-y-3 rounded-board border border-rose-500/20 bg-panel p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2.5">
          <div className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-sm bg-key" />
            <h4 className="text-xs font-black tracking-widest text-attack uppercase">
              Lower Bracket 败者组生死战
            </h4>
          </div>
          <span className="text-[11px] text-muted">
            单败淘汰制 · UB SF 败者交叉落入 LB QF 避免首轮重逢 · LB Final 为 BO5
          </span>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
          <div className="space-y-3">
            <div className="text-[11px] font-black tracking-widest text-muted uppercase">
              败者组第 1 轮 LB R1 (BO3)
            </div>
            <div className="space-y-3">
              {lbR1Matches.map((match) => (
                <BracketMatchCard
                  key={match.id}
                  match={match}
                  teams={teams}
                  userTeamId={userTeamId}
                  activeMatchId={activeMatchId}
                  onSimulate={onSimulate}
                  onInspectTeam={onInspectTeam}
                  onWatchMatch={onWatchMatch}
                />
              ))}
            </div>
          </div>

          <div className="space-y-3">
            <div className="text-[11px] font-black tracking-widest text-muted uppercase">
              败者组 1/4 决赛 LB QF (BO3)
            </div>
            <div className="space-y-3">
              {lbQfMatches.map((match) => (
                <BracketMatchCard
                  key={match.id}
                  match={match}
                  teams={teams}
                  userTeamId={userTeamId}
                  activeMatchId={activeMatchId}
                  onSimulate={onSimulate}
                  onInspectTeam={onInspectTeam}
                  onWatchMatch={onWatchMatch}
                />
              ))}
            </div>
          </div>

          <div className="space-y-3">
            <div className="text-[11px] font-black tracking-widest text-muted uppercase">
              败者组半决赛 LB SF (BO3)
            </div>
            <div className="flex flex-col justify-center lg:h-[calc(100%-1.75rem)]">
              {lbSf && (
                <BracketMatchCard
                  match={lbSf}
                  teams={teams}
                  userTeamId={userTeamId}
                  activeMatchId={activeMatchId}
                  onSimulate={onSimulate}
                  onInspectTeam={onInspectTeam}
                  onWatchMatch={onWatchMatch}
                />
              )}
            </div>
          </div>

          <div className="space-y-3">
            <div className="text-[11px] font-black tracking-widest text-warn uppercase">
              败者组决赛 LB Final (BO5)
            </div>
            <div className="flex flex-col justify-center lg:h-[calc(100%-1.75rem)]">
              {lbFinal && (
                <BracketMatchCard
                  match={lbFinal}
                  teams={teams}
                  userTeamId={userTeamId}
                  activeMatchId={activeMatchId}
                  onSimulate={onSimulate}
                  onInspectTeam={onInspectTeam}
                  onWatchMatch={onWatchMatch}
                />
              )}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

export function DoubleElim12View({
  matches,
  teams,
  userTeamId,
  activeMatchId,
  onSimulate,
  onInspectTeam,
  onWatchMatch,
  championLabel,
}: {
  matches: ScheduleMatch[];
  teams: Record<string, Team>;
  userTeamId: string | null;
  activeMatchId?: string | null;
  onSimulate: (matchId: string) => void;
  onInspectTeam: (team: Team) => void;
  onWatchMatch?: (match: ScheduleMatch) => void;
  championLabel?: string;
}) {
  const seasonYear = useCareerStore(s => s.seasonYear);
  const slotMap = new Map<BracketSlotId, ScheduleMatch>();
  for (const m of matches) {
    if (m.bracketSlot) slotMap.set(m.bracketSlot, m);
  }

  const getList = (slots: readonly BracketSlotId[]) =>
    slots.map((s) => slotMap.get(s)).filter((m): m is ScheduleMatch => Boolean(m));

  const ubR1 = getList(['UB_R1_1', 'UB_R1_2', 'UB_R1_3', 'UB_R1_4']);
  const ubQf = getList(['UB_QF1', 'UB_QF2', 'UB_QF3', 'UB_QF4']);
  const ubSf = getList(['UB_SF1', 'UB_SF2']);
  const ubF = slotMap.get('UB_F');
  const gf = slotMap.get('GF');

  const lbR1 = getList(['LB_R1_1', 'LB_R1_2', 'LB_R1_3', 'LB_R1_4']);
  const lbR2 = getList(['LB_R2_1', 'LB_R2_2']);
  const lbQf = getList(['LB_QF1', 'LB_QF2']);
  const lbSf = slotMap.get('LB_SF');
  const lbF = slotMap.get('LB_F');

  return (
    <div className="space-y-5">
      {/* Upper Bracket + Grand Final */}
      <section className="space-y-3 rounded-board border border-good/20 bg-panel p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2.5">
          <div className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-sm bg-good" />
            <h4 className="text-xs font-black tracking-widest text-good uppercase">
              Upper Bracket 胜者组 (前 4 种子首轮轮空) & Grand Final
            </h4>
          </div>
          <span className="text-[11px] text-muted">
            12 队双败淘汰 · 第 1–3 名晋级{internationalVenue(seasonYear,'MASTERS_SANTIAGO').city}大师赛
          </span>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-5">
          <div className="space-y-2.5">
            <div className="text-[11px] font-black tracking-wider text-muted uppercase">
              胜者组 R1 (#5-#12)
            </div>
            {ubR1.map((match) => (
              <BracketMatchCard
                key={match.id}
                match={match}
                teams={teams}
                userTeamId={userTeamId}
                activeMatchId={activeMatchId}
                onSimulate={onSimulate}
                onInspectTeam={onInspectTeam}
                onWatchMatch={onWatchMatch}
              />
            ))}
          </div>

          <div className="space-y-2.5">
            <div className="text-[11px] font-black tracking-wider text-muted uppercase">
              胜者组 QF (#1-#4 加入)
            </div>
            {ubQf.map((match) => (
              <BracketMatchCard
                key={match.id}
                match={match}
                teams={teams}
                userTeamId={userTeamId}
                activeMatchId={activeMatchId}
                onSimulate={onSimulate}
                onInspectTeam={onInspectTeam}
                onWatchMatch={onWatchMatch}
              />
            ))}
          </div>

          <div className="space-y-2.5">
            <div className="text-[11px] font-black tracking-wider text-muted uppercase">
              胜者组半决赛 UB SF
            </div>
            <div className="flex flex-col justify-around gap-4 lg:h-[calc(100%-1.5rem)]">
              {ubSf.map((match) => (
                <BracketMatchCard
                  key={match.id}
                  match={match}
                  teams={teams}
                  userTeamId={userTeamId}
                  activeMatchId={activeMatchId}
                  onSimulate={onSimulate}
                  onInspectTeam={onInspectTeam}
                  onWatchMatch={onWatchMatch}
                />
              ))}
            </div>
          </div>

          <div className="space-y-2.5">
            <div className="text-[11px] font-black tracking-wider text-muted uppercase">
              胜者组决赛 UB Final
            </div>
            <div className="flex flex-col justify-center lg:h-[calc(100%-1.5rem)]">
              {ubF && (
                <BracketMatchCard
                  match={ubF}
                  teams={teams}
                  userTeamId={userTeamId}
                  activeMatchId={activeMatchId}
                  onSimulate={onSimulate}
                  onInspectTeam={onInspectTeam}
                  onWatchMatch={onWatchMatch}
                />
              )}
            </div>
          </div>

          <div className="space-y-2.5">
            <div className="text-[11px] font-black tracking-wider text-warn uppercase">
              赛区总决赛 GF (BO5)
            </div>
            <div className="flex flex-col justify-center lg:h-[calc(100%-1.5rem)]">
              {gf && (
                <BracketMatchCard
                  match={gf}
                  teams={teams}
                  userTeamId={userTeamId}
                  activeMatchId={activeMatchId}
                  onSimulate={onSimulate}
                  onInspectTeam={onInspectTeam}
                  onWatchMatch={onWatchMatch}
                  championLabel={championLabel}
                />
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Lower Bracket */}
      <section className="space-y-3 rounded-board border border-rose-500/20 bg-panel p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2.5">
          <div className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-sm bg-key" />
            <h4 className="text-xs font-black tracking-widest text-attack uppercase">
              Lower Bracket 败者组 (LB Final 决定第 3 张大师赛门票)
            </h4>
          </div>
          <span className="text-[11px] text-muted">
            第 1 名 +4 分 · 第 2 名 +3 分 · 第 3 名 +2 分 · 第 4 名 +1 分
          </span>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-5">
          <div className="space-y-2.5">
            <div className="text-[11px] font-black tracking-wider text-muted uppercase">
              败者组 R1
            </div>
            {lbR1.map((match) => (
              <BracketMatchCard
                key={match.id}
                match={match}
                teams={teams}
                userTeamId={userTeamId}
                activeMatchId={activeMatchId}
                onSimulate={onSimulate}
                onInspectTeam={onInspectTeam}
                onWatchMatch={onWatchMatch}
              />
            ))}
          </div>

          <div className="space-y-2.5">
            <div className="text-[11px] font-black tracking-wider text-muted uppercase">
              败者组 R2
            </div>
            <div className="flex flex-col justify-around gap-4 lg:h-[calc(100%-1.5rem)]">
              {lbR2.map((match) => (
                <BracketMatchCard
                  key={match.id}
                  match={match}
                  teams={teams}
                  userTeamId={userTeamId}
                  activeMatchId={activeMatchId}
                  onSimulate={onSimulate}
                  onInspectTeam={onInspectTeam}
                  onWatchMatch={onWatchMatch}
                />
              ))}
            </div>
          </div>

          <div className="space-y-2.5">
            <div className="text-[11px] font-black tracking-wider text-muted uppercase">
              败者组 QF
            </div>
            <div className="flex flex-col justify-around gap-4 lg:h-[calc(100%-1.5rem)]">
              {lbQf.map((match) => (
                <BracketMatchCard
                  key={match.id}
                  match={match}
                  teams={teams}
                  userTeamId={userTeamId}
                  activeMatchId={activeMatchId}
                  onSimulate={onSimulate}
                  onInspectTeam={onInspectTeam}
                  onWatchMatch={onWatchMatch}
                />
              ))}
            </div>
          </div>

          <div className="space-y-2.5">
            <div className="text-[11px] font-black tracking-wider text-muted uppercase">
              败者组半决赛 LB SF (第4名)
            </div>
            <div className="flex flex-col justify-center lg:h-[calc(100%-1.5rem)]">
              {lbSf && (
                <BracketMatchCard
                  match={lbSf}
                  teams={teams}
                  userTeamId={userTeamId}
                  activeMatchId={activeMatchId}
                  onSimulate={onSimulate}
                  onInspectTeam={onInspectTeam}
                  onWatchMatch={onWatchMatch}
                />
              )}
            </div>
          </div>

          <div className="space-y-2.5">
            <div className="text-[11px] font-black tracking-wider text-warn uppercase">
              败者组决赛 LB Final (BO5 · 季军晋级)
            </div>
            <div className="flex flex-col justify-center lg:h-[calc(100%-1.5rem)]">
              {lbF && (
                <BracketMatchCard
                  match={lbF}
                  teams={teams}
                  userTeamId={userTeamId}
                  activeMatchId={activeMatchId}
                  onSimulate={onSimulate}
                  onInspectTeam={onInspectTeam}
                  onWatchMatch={onWatchMatch}
                />
              )}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
