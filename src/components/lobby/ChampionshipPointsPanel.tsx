import { isCircuit2024 } from '../../store/format2024';
import { useState } from 'react';
import { Award, CheckCircle2, Sparkles } from 'lucide-react';
import { REGIONS, REGIONS_BY_ID } from '../../data';
import { useCareerStore } from '../../store';
import type { ChampionshipPointsRow, RegionId, Team } from '../../types';
import { TeamBadge } from './TeamBadge';

interface ChampionshipPointsPanelProps {
  onInspectTeam: (team: Team) => void;
}

function QualificationPill({ row }: { row: ChampionshipPointsRow }) {
  switch (row.qualificationStatus) {
    case 'STAGE_2_DIRECT':
      return (
        <span className="inline-flex items-center gap-1 rounded bg-emerald-500/20 px-2 py-0.5 text-[10px] font-black text-emerald-300 ring-1 ring-emerald-400/40">
          <CheckCircle2 className="h-3 w-3" />
          <span>Stage 2 直通</span>
        </span>
      );
    case 'POINTS_QUALIFIED':
      return (
        <span className="inline-flex items-center gap-1 rounded bg-[#00E5CC]/20 px-2 py-0.5 text-[10px] font-black text-[#00E5CC] ring-1 ring-[#00E5CC]/40">
          <Sparkles className="h-3 w-3" />
          <span>积分晋级</span>
        </span>
      );
    case 'ELIMINATED':
      return (
        <span className="rounded bg-white/5 px-2 py-0.5 text-[10px] font-semibold text-slate-500">
          无缘冠军赛
        </span>
      );
    default:
      return (
        <span className="rounded bg-amber-400/15 px-2 py-0.5 text-[10px] font-bold text-amber-300">
          积分竞争中
        </span>
      );
  }
}

export function ChampionshipPointsPanel({
  onInspectTeam,
}: ChampionshipPointsPanelProps) {
  const circuit2024=useCareerStore(s=>isCircuit2024(s.historical));
  const seasonYear = useCareerStore((s) => s.seasonYear);
  const teams = useCareerStore((s) => s.teams);
  const userTeamId = useCareerStore((s) => s.userTeamId);
  const getChampionshipPointsBoard = useCareerStore((s) => s.getChampionshipPointsBoard);

  const userRegion = (userTeamId && teams[userTeamId]?.region) || 'CN';
  const [selectedRegion, setSelectedRegion] = useState<RegionId>(userRegion);

  const rows = getChampionshipPointsBoard(selectedRegion);
  const stage2DirectCount = rows.filter(
    (r) => r.qualificationStatus === 'STAGE_2_DIRECT',
  ).length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-white/10 bg-[#10161F] p-4">
        <div>
          <div className="flex items-center gap-2">
            <Award className="h-4 w-4 text-amber-400" />
            <h3 className="text-sm font-black text-white">
              VCT {seasonYear} 全年冠军赛积分总榜 (Championship Points)
            </h3>
          </div>
          <p className="mt-1 text-xs text-slate-400">
            {circuit2024?'每赛区四席：Stage 2 季后赛前三直通首尔；第四席给未直通队伍中积分第一。':'各赛区 4 张上海全球冠军赛门票 = Stage 2 季后赛冠亚军直通 (2 席) + 其余战队总积分前 2 名 (2 席)；同分依序比较大场净胜/净胜图/净胜小分'}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {REGIONS.map((region) => {
            const active = selectedRegion === region.id;
            const isUserReg = region.id === userRegion;
            return (
              <button
                key={region.id}
                type="button"
                onClick={() => setSelectedRegion(region.id)}
                className={`flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-bold transition ${
                  active
                    ? 'bg-white/10 text-white'
                    : 'border-white/10 bg-black/30 text-slate-400 hover:text-white'
                }`}
                style={active ? { borderColor: region.themeColor } : undefined}
              >
                <span
                  className="h-2 w-2 rounded-full"
                  style={{ backgroundColor: region.themeColor }}
                />
                <span>{region.shortName}</span>
                {isUserReg && (
                  <span className="rounded bg-[#FF4655] px-1 py-0.2 text-[9px] text-white">
                    我队
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      <div className="overflow-x-auto rounded-xl border border-white/10 bg-[#10161F]">
        <table className="w-full min-w-[820px] text-left text-xs">
          <thead>
            <tr className="border-b border-white/10 bg-black/30 font-mono text-[10px] tracking-wider text-slate-400 uppercase">
              <th className="px-3 py-3">#</th>
              <th className="px-3 py-3">战队</th>
              <th className="px-2 py-3 text-center">启点赛</th>
              <th className="px-2 py-3 text-center">{circuit2024?'马德里':'圣地亚哥'}</th>
              <th className="px-2 py-3 text-center">S1常规</th>
              <th className="px-2 py-3 text-center">S1季后</th>
              <th className="px-2 py-3 text-center">{circuit2024?'上海大师赛':'伦敦'}</th>
              <th className="px-2 py-3 text-center">S2常规</th>
              <th className="px-2 py-3 text-center">S2季后</th>
              <th className="px-3 py-3 text-center text-amber-300">总积分</th>
              <th className="px-2 py-3 text-center">胜负</th>
              <th className="px-2 py-3 text-center">图差/小分差</th>
              <th className="px-3 py-3 text-right">{circuit2024?'首尔':'上海'}冠军赛资格</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {rows.map((row, idx) => {
              const team = teams[row.teamId];
              if (!team) return null;
              const isUser = team.id === userTeamId;
              const isQualified =
                row.qualificationStatus === 'STAGE_2_DIRECT' ||
                row.qualificationStatus === 'POINTS_QUALIFIED';
              const showTicketLine =
                stage2DirectCount === 0 && idx === 3;

              return (
                <tr
                  key={row.teamId}
                  onClick={() => onInspectTeam(team)}
                  className={`cursor-pointer transition hover:bg-white/5 ${
                    isUser
                      ? 'bg-[#FF4655]/12'
                      : isQualified
                        ? 'bg-emerald-500/5'
                        : ''
                  } ${showTicketLine ? 'border-b-2 border-[#00E5CC]/60' : ''}`}
                >
                  <td className="px-3 py-2.5">
                    <span
                      className={`inline-flex h-6 w-6 items-center justify-center rounded font-mono text-xs font-black ${
                        row.rank <= 4
                          ? 'bg-[#00E5CC]/20 text-[#00E5CC]'
                          : 'bg-white/5 text-slate-400'
                      }`}
                    >
                      {row.rank}
                    </span>
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="flex items-center gap-2">
                      <TeamBadge team={team} size="sm" />
                      <div>
                        <div className="flex items-center gap-1.5 font-black text-white">
                          <span>{team.shortName}</span>
                          {isUser && (
                            <span className="rounded bg-[#FF4655] px-1 py-0.2 text-[9px] text-white">
                              YOU
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] text-slate-500">{team.name}</div>
                      </div>
                    </div>
                  </td>
                  <td className="px-2 py-2.5 text-center font-mono text-slate-300 tabular-nums">
                    {row.kickoff || '-'}
                  </td>
                  <td className="px-2 py-2.5 text-center font-mono text-slate-300 tabular-nums">
                    {row.mastersSantiago || '-'}
                  </td>
                  <td className="px-2 py-2.5 text-center font-mono text-slate-300 tabular-nums">
                    {row.stage1Regular || '-'}
                  </td>
                  <td className="px-2 py-2.5 text-center font-mono text-slate-300 tabular-nums">
                    {row.stage1Playoffs || '-'}
                  </td>
                  <td className="px-2 py-2.5 text-center font-mono text-slate-300 tabular-nums">
                    {row.mastersLondon || '-'}
                  </td>
                  <td className="px-2 py-2.5 text-center font-mono text-slate-300 tabular-nums">
                    {row.stage2Regular || '-'}
                  </td>
                  <td className="px-2 py-2.5 text-center font-mono text-slate-300 tabular-nums">
                    {row.stage2Playoffs || '-'}
                  </td>
                  <td className="px-3 py-2.5 text-center font-mono text-base font-black text-amber-300 tabular-nums">
                    {row.totalPoints}
                  </td>
                  <td className="px-2 py-2.5 text-center font-mono text-slate-200 tabular-nums">
                    {row.seriesWins}W-{row.seriesLosses}L
                  </td>
                  <td className="px-2 py-2.5 text-center font-mono text-slate-400 tabular-nums">
                    {row.mapDiff >= 0 ? `+${row.mapDiff}` : row.mapDiff} /{' '}
                    {row.roundDiff >= 0 ? `+${row.roundDiff}` : row.roundDiff}
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    <QualificationPill row={row} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/10 bg-black/30 px-4 py-2 text-[11px] text-slate-400">
        <span>
          当前显示：<strong className="text-white">{REGIONS_BY_ID[selectedRegion].nameZh}</strong> · 青色分割线以上为实时 Top 4 门票线参考区
        </span>
        <span className="font-mono">
          {circuit2024?'启点赛、两届大师赛和 S1 季后冠军各 +3；两段联赛胜场 +1；季后赛胜场或轮空 +1。':'启点(4/3/2/1) · 圣地亚哥(6/4/3/2/1) · S1(胜场+1, 季后6/4/3/2) · 伦敦(8/6/5/4/3) · S2(胜场+1, 季后8/6/5/4)'}
        </span>
      </div>
    </div>
  );
}
