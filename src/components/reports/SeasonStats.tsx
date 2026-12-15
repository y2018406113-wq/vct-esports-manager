import { useMemo, useState } from 'react';
import { BarChart3, ChevronDown, CircleDot, FileText, Search, Trophy } from 'lucide-react';
import { REGION_IDS } from '../../data/regions';
import { useCareerStore } from '../../store';
import { allMatchReports, newestReport, rankPlayers, reportKey, reportSources, sameTeamInReport, seasonLeaderboard, type LeaderStat, type RankedPlayer } from '../../store/matchReports';
import type { RegionId } from '../../types';
import { fixed, reportDate, sourceLabel, useOpenReport } from './MatchReportDialog';
import { LeagueHonors } from './PlayerHonors';

const COLUMNS = [['acs', 'ACS'], ['kd', 'K/D'], ['adr', 'ADR'], ['fk', 'FK'], ['mvp', 'MVP']] as const;
const PAGE_SIZE = 15;

function statCell(player: RankedPlayer, field: LeaderStat) {
  const value = player[field];
  const rounds = field === 'acs' ? player.acsRounds : field === 'adr' ? player.adrRounds
    : field === 'kd' ? player.kdRounds : field === 'fk' ? player.fkRounds : undefined;
  const coverage = field === 'mvp' ? '可判 MVP：' + player.mvpEligible + '/' + player.matches + ' 场'
    : rounds + '/' + player.rounds + ' 回合有数据';
  if (field === 'kd' && player.kdRounds > 0 && player.d === 0) {
    return <span title={coverage + ' · ' + player.k + ' 杀 / 0 死'}>{player.k > 0 ? '∞' : '—'} <small>0 死</small></span>;
  }
  return <span title={coverage}>{fixed(value, field === 'kd' ? 2 : field === 'adr' ? 1 : 0)}
    {value !== undefined && (field === 'mvp' ? player.mvpEligible < player.matches : rounds !== player.rounds) && <small> *</small>}
  </span>;
}

export function SeasonStats() {
  const state = useCareerStore();
  const open = useOpenReport();
  const archive = useMemo(() => Object.values(allMatchReports(state)), [
    state.matchReports, state.seasonYear, state.teams, state.userTeamId, state.phase,
    state.kickoffBrackets, state.stage1Regular, state.stage1Playoffs, state.stage2Regular, state.stage2Playoffs,
    state.mastersLondon, state.mastersSantiago, state.championsShanghai, state.regularSchedule, state.playoffsBracket,
  ]);
  const [year, setYear] = useState(state.seasonYear);
  const [region, setRegion] = useState<RegionId | 'ALL'>('ALL');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<LeaderStat>('acs');
  const [page, setPage] = useState(0);
  const [onlyMine, setOnlyMine] = useState(false);
  const [moreReports, setMoreReports] = useState(8);
  const seasons = [...new Set([state.seasonYear, ...archive.map(r => r.year)])].sort((a, b) => b - a);
  const season = useMemo(() => archive.filter(r => r.year === year).sort(newestReport), [archive, year]);
  const table = useMemo(() => seasonLeaderboard(season, year, year === state.seasonYear ? state.teams : undefined),
    [season, year, state.teams, state.seasonYear]);
  const ownTeamId = year === state.seasonYear ? state.userTeamId : season.find(r => r.userTeamId)?.userTeamId;
  const q = query.trim().toLowerCase();
  const visible = rankPlayers(table, sort).map((player, index) => ({ player, index })).filter(({ player }) =>
    (region === 'ALL' || player.team.region === region) &&
    (!q || [player.handle, player.team.name, player.team.shortName].some(x => x.toLowerCase().includes(q))));
  const pages = Math.max(1, Math.ceil(visible.length / PAGE_SIZE)), currentPage = Math.min(page, pages - 1);
  const games = season.filter(r => !onlyMine || sameTeamInReport(r, ownTeamId));
  const withData = season.filter(r => r.players.length > 0).length;

  return <main className="season-data mx-auto max-w-7xl px-gutter py-5" aria-label="赛季数据">
    <header className="stats-hero circuit-panel">
      <div>
        <p className="report-label"><BarChart3 size={16} aria-hidden="true" />全联盟 · 数据中心</p>
        <h1 className="vct-display">赛季选手排行榜</h1>
        <p>每场结算后更新。仅汇总有记录的选手回合，不把缺失统计当作 0。</p>
      </div>
      <label>查看赛季
        <select value={year} onChange={e => { setYear(Number(e.target.value)); setPage(0); setMoreReports(8); }}>
          {seasons.map(y => <option key={y} value={y}>{y} 赛季</option>)}
        </select>
      </label>
    </header>
    <div className="stats-summary" aria-label="覆盖概况">
      <div><span>已完赛</span><strong>{season.length}</strong></div>
      <div><span>有选手统计</span><strong>{withData}<small> / {season.length} 场</small></strong></div>
      <div><span>榜上选手</span><strong>{table.length}</strong></div>
      <div><span>2D 实况战报</span><strong>{season.filter(r => reportSources(r).has('live')).length}</strong></div>
    </div>
    <LeagueHonors/>
    <div className="stats-layout">
      <section className="circuit-panel stats-main" aria-labelledby="season-ranking-heading">
        <div className="stats-head">
          <h2 id="season-ranking-heading"><Trophy size={16} aria-hidden="true" />联盟排名</h2>
          <label className="stats-search"><Search size={15} aria-hidden="true" />
            <input type="search" aria-label="搜索选手或战队" placeholder="搜索选手或战队" value={query}
              onChange={e => { setQuery(e.target.value); setPage(0); }} />
          </label>
        </div>
        <div className="stats-regions" role="group" aria-label="排行榜赛区">
          {(['ALL', ...REGION_IDS] as const).map(r => <button type="button" key={r} aria-pressed={region === r}
            onClick={() => { setRegion(r); setPage(0); }}>{r === 'ALL' ? '全部赛区' : r}</button>)}
        </div>
        {!table.length ? <p className="report-empty" role="status">
          {season.length ? '已完赛场次均只有比分，当前没有可计算的选手排名。' : '还没有已完赛的比赛。结算一场后，这里会出现数据。'}
        </p> : !visible.length ? <p className="report-empty" role="status">没有匹配的选手，试试其他赛区或关键词。</p> :
          <div className="report-scroll">
            <table className="report-table stats-table">
              <thead><tr>
                <th scope="col">排名</th><th scope="col">选手 / 战队</th><th scope="col">赛区</th>
                <th scope="col" title="有选手数据的场次 / 回合">场 / 回合</th>
                {COLUMNS.map(([field, label]) => <th scope="col" key={field} aria-sort={sort === field ? 'descending' : 'none'}>
                  <button type="button" onClick={() => { setSort(field); setPage(0); }} aria-label={'按 ' + label + ' 排序'}>
                    {label}{sort === field && <ChevronDown size={12} aria-hidden="true" />}
                  </button>
                </th>)}
                <th scope="col">来源</th>
              </tr></thead>
              <tbody>{visible.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE).map(({ player, index }) =>
                <tr key={player.id} data-home={player.team.id === ownTeamId || undefined}>
                  <td className="stats-rank">{String(index + 1).padStart(2, '0')}</td>
                  <th scope="row" className="stats-person"><strong>{player.handle}</strong>
                    <span>{player.team.shortName}{player.team.id === ownTeamId && <b>我队</b>}</span>
                  </th>
                  <td>{player.team.region ?? '—'}</td><td>{player.matches} / {player.rounds}</td>
                  {COLUMNS.map(([field]) => <td key={field} data-sorted={field === sort || undefined}>{statCell(player, field)}</td>)}
                  <td><span className="report-chip" data-live={player.sources.has('live')}>{sourceLabel(player.sources)}</span></td>
                </tr>)}</tbody>
            </table>
          </div>}
        <div className="stats-foot">
          <p>按全联盟名次筛选。转会后累计成绩随选手，显示当前队伍；过往赛季显示最后一次出场的队伍。
            {' '}每场只记一位 MVP：先比 ACS，同分依次看 K−D、ADR、首杀。* 表示仅部分记录；∞＝有击杀且零死亡。</p>
          {pages > 1 && <nav aria-label="排行榜分页">
            <button type="button" className="circuit-link min-h-11" disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>上一页</button>
            <span>{currentPage + 1} / {pages}</span>
            <button type="button" className="circuit-link min-h-11" disabled={currentPage + 1 === pages} onClick={() => setPage(currentPage + 1)}>下一页</button>
          </nav>}
        </div>
      </section>
      <section className="circuit-panel stats-archive" aria-label="战报档案">
        <div className="stats-head">
          <h2><FileText size={16} aria-hidden="true" />战报档案</h2>
          <button type="button" className="circuit-link min-h-11" aria-pressed={onlyMine}
            onClick={() => { setOnlyMine(!onlyMine); setMoreReports(8); }}>{onlyMine ? '仅我队' : '全部'}</button>
        </div>
        {games.length ? <ol>{games.slice(0, moreReports).map(r => <li key={reportKey(r.year, r.id)}>
          <button type="button" className="stats-archive-link" onClick={() => open?.(r)}>
            <span><CircleDot size={12} aria-hidden="true" />{reportDate(r.at)} <em>{sourceLabel(reportSources(r))}</em></span>
            <strong>{r.teamA.shortName}<b>{r.score[0]} : {r.score[1]}</b>{r.teamB.shortName}</strong>
          </button>
        </li>)}</ol> : <p className="report-empty">暂无战报。</p>}
        {games.length > moreReports && <button type="button" className="circuit-link min-h-11 stats-more"
          onClick={() => setMoreReports(moreReports + 15)}>更多战报 · {moreReports}/{games.length}</button>}
      </section>
    </div>
  </main>;
}
