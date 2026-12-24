import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { FileText, X } from 'lucide-react';
import { MAPS_BY_ID } from '../../data/maps';
import { createMatchReport, metric, newestReport, reportCombatAwards, reportKey, reportSources, sameTeamInReport } from '../../store/matchReports';
import { useCareerStore } from '../../store';
import type { MapId, MatchReport, ReportSource, ScheduleMatch } from '../../types';
import { useCoachDialog } from '../lobby/useCoachDialog';
import { MatchFinanceCredits, SettlementDetails } from '../lobby/ClubFinance';
import { loadPanel, ViewBoundary } from '../loadPanel';
import './reports.css';

const DeepMatchReview = loadPanel(() => import('./DeepMatchReview').then(m=>m.DeepMatchReview));
export type ReviewDestination = 'tactics' | 'training' | 'scrim';
export type ReviewScrim = { opponentId:string; map:MapId };

const ReportOpener = createContext<((report: MatchReport, deep?:boolean) => void) | undefined>(undefined);
export const useOpenReport = () => useContext(ReportOpener);
const minute = new Intl.DateTimeFormat('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
export const fixed = (n: number | undefined, digits = 1) => n === undefined ? '—' : n.toFixed(digits);

export function reportDate(at?: string) {
  return at && Number.isFinite(Date.parse(at)) ? minute.format(new Date(at)) : '时间未记录';
}

export function sourceLabel(sources: Set<ReportSource>) {
  return sources.size > 1 ? '实况 + 快算估算' : sources.has('live') ? '2D 实况' : sources.has('quick') ? '快算估算' : '仅比分';
}

export function MatchReportProvider({ children, scope, onReviewGo }: { children: ReactNode; scope: string; onReviewGo: (to:ReviewDestination, seed?:ReviewScrim)=>boolean }) {
  const [active, set] = useState<{ scope: string; report: MatchReport; deep?:boolean }>();
  const open = useCallback((report: MatchReport, deep?:boolean) => set({ scope, report, deep }), [scope]);
  return <ReportOpener.Provider value={open}>
    {children}
    {active?.scope === scope && <ReportDialog key={active.report.year+':'+active.report.id} report={active.report} startDeep={active.deep} close={() => set(undefined)} onGo={(to,seed)=>{if(onReviewGo(to,seed))set(undefined);}} />}
  </ReportOpener.Provider>;
}

export function MatchReportButton({ match }: { match: ScheduleMatch }) {
  const open = useOpenReport();
  if (!open || match.status !== 'COMPLETED' || !match.teamAId || !match.teamBId) return <span className="text-good">已完赛</span>;
  return <button type="button" className="circuit-link report-link" data-testid={'open-match-report-' + match.id}
    onClick={() => {
      const state = useCareerStore.getState();
      const report = state.matchReports[reportKey(state.seasonYear, match.id)] ?? createMatchReport(state, match);
      if (report) open(report);
    }}><FileText size={13} aria-hidden="true" />战报</button>;
}

export function LatestMatchReportButton({ teamId }: { teamId: string }) {
  const open = useOpenReport();
  const archive = useCareerStore(s => s.matchReports);
  const year = useCareerStore(s => s.seasonYear);
  const latest = useMemo(() => Object.values(archive)
    .filter(r => r.year === year && sameTeamInReport(r, teamId)).sort(newestReport)[0], [archive, teamId, year]);
  if (!open || !latest) return null;
  return <button type="button" className="circuit-link" onClick={() => open(latest)}>
    <FileText size={16} aria-hidden="true" />最近战报
  </button>;
}

function ReportDialog({ report, close, onGo, startDeep }: { report: MatchReport; close: () => void; onGo:(to:ReviewDestination,seed?:ReviewScrim)=>void;startDeep?:boolean }) {
  const [deep,setDeep]=useState(!!startDeep);
  const dialog = useCoachDialog();
  const sources = reportSources(report);
  const awards = reportCombatAwards(report);
  const observed = report.maps.filter(m => m[3]).length;
  const totalRounds = report.maps.reduce((n, m) => n + m[1] + m[2], 0);
  const partial = !report.recoveredLive && (observed < report.maps.length || report.players.some(p => p[3] < totalRounds));
  return <dialog ref={dialog} className="report-dialog" aria-label="完赛战报" onCancel={close}
    onClick={e => { if (e.target === e.currentTarget) close(); }}>
    <article className="report-sheet">
      <header className="report-hero">
        <div className="report-label"><FileText size={15} aria-hidden="true" />完赛战报 <span className="report-chip">{sourceLabel(sources)}</span></div>
        <time className="text-caption text-muted">{report.year} 赛季 · {reportDate(report.at)}</time>
        <button type="button" title="关闭战报" aria-label="关闭战报" data-dialog-start className="report-close" onClick={close}>
          <X size={20} />
        </button>
        {report.skirmish&&<p className="text-center text-xs text-copy">Skirmish 1v1 · {report.skirmish.a[1]} {report.skirmish.score[0]}:{report.skirmish.score[1]} {report.skirmish.b[1]} · {report.skirmish.winner==='A'?report.teamA.shortName:report.teamB.shortName} 获 BP 先手</p>}
        <h2 className="report-score" aria-label={report.teamA.shortName + ' 对 ' + report.teamB.shortName}>
          <span data-win={report.score[0] > report.score[1]}>{report.teamA.shortName}</span>
          <strong>{report.score[0]} <b>:</b> {report.score[1]}</strong>
          <span data-win={report.score[1] > report.score[0]}>{report.teamB.shortName}</span>
        </h2>
        {report.maps.length > 0 ? <ul className="report-maps" aria-label="分图比分">{report.maps.map(([map, a, b, source], i) =>
          <li key={i}><small>图 {i + 1} · {source === 'live' ? '实况' : source === 'quick' ? '估算' : '比分'}</small>
            <span>{map ? MAPS_BY_ID[map]?.nameZh ?? map : '地图未记载'}</span><strong>{a} : {b}</strong>
          </li>)}</ul> : <p className="text-muted text-caption">此场未保留分图比分。</p>}
      </header>
      <div className="report-content">
        <nav className="report-review-tabs" aria-label="战报视图">
          <button type="button" className="circuit-link" aria-pressed={!deep} onClick={()=>setDeep(false)}>战报总览</button>
          <button type="button" className="circuit-link" aria-pressed={deep} onClick={()=>setDeep(true)}>深度复盘</button>
        </nav>
        {deep ? <ViewBoundary exit={()=>setDeep(false)}><DeepMatchReview report={report} onGo={onGo}/></ViewBoundary> : <>
        {sameTeamInReport(report,report.userTeamId)&&<SettlementDetails report={report}/>}
        <MatchFinanceCredits season={report.year} matchId={report.id}/>
        {!report.players.length ? <p role="status" className="report-empty">
          {report.scoreOnly === 'legacy' ? '旧存档未保留选手统计。' : report.scoreOnly === 'manual' ? '这场只录入了比分，没有选手统计。' : '这场仅模拟比分，没有选手统计。'}
          {' '}不会从比分或当前阵容补造数据。
        </p> : <>
          <p className="report-note">
            {report.recoveredLive ? '旧实况断点仅保留系列赛汇总，没有逐图选手统计。' : sources.has('quick') ? '快算估算根据游戏运行时生成的回合统计，不是官方实赛数据。' : '统计来自本档 2D 对局事件，不是官方实赛数据。'}
            {partial && ' 部分回合没有选手数据，仅展示有记录的回合。'}
            {' '}— 表示未记录或没有可用分母。
          </p>
          <div className="report-two">
            {(['A', 'B'] as const).map(side => {
              const team = side === 'A' ? report.teamA : report.teamB;
              const players = report.players.filter(p => p[2] === side).sort((a, b) =>
                (metric(b, 'acsPoints') ?? -1) / b[3] - (metric(a, 'acsPoints') ?? -1) / a[3]);
              return <section key={side} className="report-team" aria-label={team.shortName + ' 选手统计'}>
                <div className="report-team-head"><h3>{team.shortName}</h3><span>{team.region ?? '赛区未记载'} · {team.name}</span></div>
                {players.length ? <div className="report-scroll"><table className="report-table">
                  <thead><tr>{['选手', 'K / D / A', 'ACS', 'ADR', 'HS%', 'FK / FD'].map(t => <th key={t} scope="col">{t}</th>)}</tr></thead>
                  <tbody>{players.map(p => {
                    const hits = metric(p, 'shotHits'), heads = metric(p, 'headshotHits');
                    const damage = metric(p, 'damageDealt'), acs = metric(p, 'acsPoints');
                    const best = p[0] === awards?.mvpPlayerId, svp = p[0] === awards?.svpPlayerId;
                    return <tr data-top={best || undefined} key={p[0]} title={'统计回合：' + p[3]}>
                      <th scope="row"><strong>{p[1]}</strong>{best
                        ? <span className="report-mvp" title="胜方最佳选手" data-testid="report-match-mvp">MVP</span>
                        : svp && <span className="report-chip" title="败方最佳选手" data-testid="report-match-svp">SVP</span>}</th>
                      <td>{(['kills', 'deaths', 'assists'] as const).map(k => metric(p, k) ?? '—').join(' / ')}</td>
                      <td>{fixed(acs === undefined ? undefined : acs / p[3], 0)}</td>
                      <td>{fixed(damage === undefined ? undefined : damage / p[3])}</td>
                      <td title={hits === 0 ? '没有记录到有效枪击命中' : undefined}>{heads !== undefined && hits && heads <= hits ? fixed(heads * 100 / hits) + '%' : '—'}</td>
                      <td>{metric(p, 'firstKills') ?? '—'} / {metric(p, 'firstDeaths') ?? '—'}</td>
                    </tr>;
                  })}</tbody>
                </table></div> : <p className="report-note">这支队伍未保留选手统计。</p>}
              </section>;
            })}
          </div>
          <p className="report-note">胜方最佳获 MVP，败方最佳获 SVP。先比较 ACS，并列再比 K−D、ADR 和首杀。数据不完整时不评选。
            {' '}ACS：每回合战斗分；ADR：每回合伤害；HS%：有效枪击爆头比例；FK/FD：首杀/首死。</p>
        </>}
        </>}
      </div>
    </article>
  </dialog>;
}
