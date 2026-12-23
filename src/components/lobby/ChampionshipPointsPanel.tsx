import { useMemo, useState } from 'react';
import { Award, CheckCircle2, Sparkles } from 'lucide-react';
import { REGIONS, REGIONS_BY_ID } from '../../data';
import { historicalChampionsRule } from '../../data/eras/historicalTournamentRules';
import { internationalVenue } from '../../data/eras/internationalVenues';
import { useCareerStore } from '../../store';
import type { ChampionshipPointsRow, ChampionshipRecord, RegionId, Team } from '../../types';
import { allMatchReports } from '../../store/matchReports';
import { seasonRecords } from './seasonRecord';
import { TeamBadge } from './TeamBadge';

interface ChampionshipPointsPanelProps {
  onInspectTeam: (team: Team) => void;
  archivedSeason?: ChampionshipRecord;
}

function QualificationPill({ row }: { row: ChampionshipPointsRow }) {
  switch (row.qualificationStatus) {
    case 'STAGE_2_DIRECT':
      return (
        <span className="inline-flex items-center gap-1 rounded bg-emerald-500/20 px-2 py-0.5 text-[11px] font-black text-good ring-1 ring-emerald-400/40">
          <CheckCircle2 className="h-3 w-3" />
          <span>Stage 2 直通</span>
        </span>
      );
    case 'POINTS_QUALIFIED':
      return (
        <span className="inline-flex items-center gap-1 rounded bg-good/20 px-2 py-0.5 text-[11px] font-black text-good ring-1 ring-good/40">
          <Sparkles className="h-3 w-3" />
          <span>积分晋级</span>
        </span>
      );
    case 'ELIMINATED':
      return (
        <span className="rounded bg-raised px-2 py-0.5 text-[11px] font-semibold text-muted">
          无缘冠军赛
        </span>
      );
    default:
      return (
        <span className="rounded bg-warn/15 px-2 py-0.5 text-[11px] font-bold text-warn">
          积分竞争中
        </span>
      );
  }
}

export function ChampionshipPointsPanel({
  onInspectTeam,
  archivedSeason,
}: ChampionshipPointsPanelProps) {
  const state = useCareerStore();
  const { historical, teams, userTeamId: currentUserTeam, getChampionshipPointsBoard, championsShanghai: champions } = state;
  const seasonYear = archivedSeason?.seasonYear ?? state.seasonYear;
  const records = useMemo(() => seasonRecords(Object.values(allMatchReports(state)), seasonYear), [state, seasonYear]);
  const historicalYear = archivedSeason?.seasonYear ?? historical?.year;
  const cups2027=archivedSeason?!!archivedSeason.format2027:historical?.format==='cups-2027';
  const rule = historicalChampionsRule(historicalYear);
  const city = internationalVenue(seasonYear,'CHAMPIONS_SHANGHAI',cups2027).city;
  const firstMasters = internationalVenue(seasonYear,'MASTERS_SANTIAGO',cups2027).city;
  const secondMasters = internationalVenue(seasonYear,'MASTERS_LONDON',cups2027).city;
  const invitationReplay = historicalYear === 2024 && (archivedSeason ? archivedSeason.invitationReplay : champions && !champions.circuit2024);
  const userTeamId = archivedSeason?.userTeamId ?? currentUserTeam;
  const userRegion = archivedSeason?.finalPoints?.find((row) => row.teamId === userTeamId)?.region || (userTeamId && teams[userTeamId]?.region) || 'CN';
  const [selectedRegion, setSelectedRegion] = useState<RegionId>(userRegion);

  const rows = archivedSeason ? (archivedSeason.finalPoints ?? []).filter((row) => row.region === selectedRegion) : getChampionshipPointsBoard(selectedRegion);
  // Pre-report archives may have only a frozen points table. Never replace real wins with missing data.
  const incomplete = new Set(rows.filter(row => {
    const record = records.get(row.teamId);
    return (record?.seriesWins ?? 0) < row.seriesWins || (record?.seriesLosses ?? 0) < row.seriesLosses;
  }).map(row => row.teamId));
  const archivedNames = new Map(archivedSeason?.finalPoints?.map((row) => [row.teamId, row]));
  const stage2DirectCount = rows.filter(
    (r) => r.qualificationStatus === 'STAGE_2_DIRECT',
  ).length;
  const legacyTwo = stage2DirectCount === 2 && rows.some(r => r.qualificationStatus === 'POINTS_QUALIFIED');

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-board border border-line bg-panel p-4">
        <div>
          <div className="flex items-center gap-2">
            <Award className="h-4 w-4 text-warn" />
            <h3 className="text-sm font-black text-ink">
              VCT {seasonYear} {archivedSeason ? '冠军赛积分终榜' : '全年冠军赛积分'} (Championship Points)
            </h3>
          </div>
          <p className="mt-1 text-xs text-muted">
            {invitationReplay ? '积分与排名按本档赛果计算，首尔席位采用实录名单。' :
              `每赛区四席，${cups2027?'Cup 2':'Stage 2 季后赛'}前 ${legacyTwo || cups2027 ? 2 : 3} 名直通${city}，剩余席位按积分顺延。`}
            {cups2027?'积分数值沿用游戏内赛段模型；待 2027 正式积分细则后可校准。':!rule&&'同分按积分期内大场净胜、净胜图和净胜回合依次比较。'}
          </p>
          <p data-testid="season-record-scope" className="mt-1 text-xs leading-5 text-copy">
            胜负、图差和小分差统计全赛季已完赛大场（含全球冠军赛，不含轮空和训练赛），与赛季战报按场次去重。积分和晋级资格只算到第二赛段季后赛。
            {incomplete.size > 0 && ' 标 * 的队伍缺少完整赛程，保留原积分期战绩。'}
          </p>
          {rule && <p className="mt-1 text-xs text-muted">
            {historicalYear === 2024 ? '同分比较交手及常规赛表现。' : selectedRegion === 'Americas' && historicalYear === 2025
              ? '同分先比较交手及常规赛排名，最终同分用俱乐部编号确定顺序。'
              : '同分依次比较各站名次、常规赛胜场和净胜、两队交手。各站同轮出局并列，最终同分用俱乐部编号确定顺序。'}
            {' '}<a href={rule.pointsSource} target="_blank" rel="noreferrer" className="underline">积分规则</a>
          </p>}
        </div>

        <div className="flex flex-wrap gap-2">
          {REGIONS.map((region) => {
            const active = selectedRegion === region.id;
            const isUserReg = region.id === userRegion;
            return (
              <button
                key={region.id}
                type="button"
                aria-pressed={active}
                onClick={() => setSelectedRegion(region.id)}
                className={`flex items-center gap-1.5 rounded-board border px-3 py-1.5 text-xs font-bold transition ${
                  active
                    ? 'bg-hover text-ink'
                    : 'border-line bg-void text-muted hover:text-ink'
                }`}
                style={active ? { borderColor: region.themeColor } : undefined}
              >
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: region.themeColor }}
                />
                <span>{region.shortName}</span>
                {isUserReg && (
                  <span className="rounded bg-key px-1 py-0.2 text-[11px] text-void">
                    我队
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      <div className="rounded-board border border-line bg-panel">
        <table className="data-board points-board w-full text-left text-xs">
          <thead>
            <tr className="border-b border-line bg-raised font-mono text-[11px] tracking-wider text-muted uppercase">
              <th className="px-3 py-3">#</th>
              <th className="px-3 py-3">战队</th>
              <th className="px-2 py-3 text-center">启点赛</th>
              <th className="px-2 py-3 text-center">{firstMasters}</th>
              <th className="px-2 py-3 text-center">S1常规</th>
              <th className="px-2 py-3 text-center">S1季后</th>
              <th className="px-2 py-3 text-center">{secondMasters}</th>
              <th className="px-2 py-3 text-center">S2常规</th>
              <th className="px-2 py-3 text-center">S2季后</th>
              <th className="px-3 py-3 text-center text-warn">总积分</th>
              <th className="px-2 py-3 text-center">胜负</th>
              <th className="px-2 py-3 text-center">图差/小分差</th>
              <th className="px-3 py-3 text-right">{city}冠军赛资格</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((row, idx) => {
              const team = teams[row.teamId];
              const record = incomplete.has(row.teamId) ? row : records.get(row.teamId) ?? row;
              const title = archivedNames.get(row.teamId) ?? team;
              if (!title) return null;
              const isUser = row.teamId === userTeamId;
              const isQualified = !invitationReplay && (
                row.qualificationStatus === 'STAGE_2_DIRECT' ||
                row.qualificationStatus === 'POINTS_QUALIFIED'
              );
              const showTicketLine = !invitationReplay && stage2DirectCount === 0 && idx === 3;

              return (
                <tr
                  key={row.teamId}
                  onClick={team ? () => onInspectTeam(team) : undefined}
                  className={`${team ? 'cursor-pointer transition hover:bg-hover' : ''} ${
                    isUser
                      ? 'bg-key/8'
                      : isQualified
                        ? 'bg-good/5'
                        : ''
                  } ${showTicketLine ? 'border-b-2 border-good/60' : ''}`}
                >
                  <td data-label="名次" className="px-3 py-2.5">
                    <span
                      className={`inline-flex h-6 w-6 items-center justify-center rounded font-mono text-xs font-black ${
                        !invitationReplay && row.rank <= 4
                          ? 'bg-good/20 text-good'
                          : 'bg-raised text-muted'
                      }`}
                    >
                      {row.rank}
                    </span>
                  </td>
                  <td data-label="战队" className="px-3 py-2.5">
                    <div className="flex items-center gap-2">
                      {team && <TeamBadge team={team} size="sm" />}
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5 font-black text-ink">
                          {team ? <button type="button" className="standings-team" aria-label={`查看 ${title.shortName} 阵容`}
                            onClick={e => { e.stopPropagation(); onInspectTeam(team); }}>{title.shortName}</button> : <span>{title.shortName}</span>}
                          {isUser && (
                            <span className="rounded bg-key px-1 py-0.2 text-[11px] text-void">
                              我队
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-muted">{'teamName' in title ? title.teamName : title.name}</div>
                      </div>
                    </div>
                  </td>
                  <td data-label="启点赛" className="px-2 py-2.5 text-center font-mono text-copy tabular-nums">
                    {row.kickoff || '-'}
                  </td>
                  <td data-label={firstMasters} className="px-2 py-2.5 text-center font-mono text-copy tabular-nums">
                    {row.mastersSantiago || '-'}
                  </td>
                  <td data-label="S1常规" className="px-2 py-2.5 text-center font-mono text-copy tabular-nums">
                    {row.stage1Regular || '-'}
                  </td>
                  <td data-label="S1季后" className="px-2 py-2.5 text-center font-mono text-copy tabular-nums">
                    {row.stage1Playoffs || '-'}
                  </td>
                  <td data-label={secondMasters} className="px-2 py-2.5 text-center font-mono text-copy tabular-nums">
                    {row.mastersLondon || '-'}
                  </td>
                  <td data-label="S2常规" className="px-2 py-2.5 text-center font-mono text-copy tabular-nums">
                    {row.stage2Regular || '-'}
                  </td>
                  <td data-label="S2季后" className="px-2 py-2.5 text-center font-mono text-copy tabular-nums">
                    {row.stage2Playoffs || '-'}
                  </td>
                  <td data-label="总积分" className="px-3 py-2.5 text-center font-mono text-base font-black text-warn tabular-nums">
                    {row.totalPoints}
                  </td>
                  <td data-label="胜负" data-team-id={row.teamId} className="px-2 py-2.5 text-center font-mono text-copy tabular-nums">
                    {record.seriesWins}W-{record.seriesLosses}L{incomplete.has(row.teamId) && '*'}
                  </td>
                  <td data-label="图差 / 小分差" className="px-2 py-2.5 text-center font-mono text-muted tabular-nums">
                    {record.mapDiff >= 0 ? `+${record.mapDiff}` : record.mapDiff} /{' '}
                    {record.roundDiff >= 0 ? `+${record.roundDiff}` : record.roundDiff}
                  </td>
                  <td data-label="资格" className="px-3 py-2.5 text-right">
                    {invitationReplay ? <span className="text-muted">实录席位另列</span> : <QualificationPill row={row} />}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-board border border-line bg-void px-4 py-2 text-[11px] text-muted">
        <span>
          当前显示：<strong className="text-ink">{REGIONS_BY_ID[selectedRegion].nameZh}</strong>
          {!invitationReplay && ' · 青色分割线以上为实时积分前四，并非晋级线'}
        </span>
        <span className="font-mono">
          {rule?.points ?? `启点(4/3/2/1) · ${firstMasters}(6/4/3/2/1) · S1(胜场+1, 季后6/4/3/2) · ${secondMasters}(8/6/5/4/3) · S2(胜场+1, 季后8/6/5/4)`}
        </span>
      </div>
    </div>
  );
}
