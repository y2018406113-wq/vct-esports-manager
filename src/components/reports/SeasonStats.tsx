import { useEffect, useMemo, useState, useRef } from 'react';
import { BarChart3, ChevronDown, CircleDot, FileText, ListFilter, Search, Trophy } from 'lucide-react';
import { REGION_IDS } from '../../data/regions';
import { seasonMatchArchive } from "../../store/seasonPlayerStats";
import { useCareerStore } from '../../store';
import { newestReport, rankPlayers, reportCompetition, reportKey, reportSources, sameTeamInReport,
  seasonLeaderboard, seasonTeamLeaderboard, type LeaderStat, type RankedStats } from '../../store/matchReports';
import { REPORT_COMPETITIONS, type RegionId, type ReportCompetition } from '../../types';
import { fixed, reportDate, sourceLabel, useOpenReport } from './MatchReportDialog';
import { LeagueHonors } from './PlayerHonors';

const COLUMNS = [['winRate', '胜率'], ['acs', 'ACS'], ['kd', 'K/D'], ['adr', 'ADR'],
  ['fk', 'FK'], ['clutch', '残局'], ['mvp', 'MVP']] as const;
const COMPETITION_LABEL = {
  league: '常规赛 / 联赛', playoffs: '赛区季后赛', masters: '大师赛', champions: '全球冠军赛',
} satisfies Record<ReportCompetition, string>;
type CompetitionSelection = 'all' | ReportCompetition[];
const PAGE_SIZE = 15;

function statCell(row: RankedStats, field: LeaderStat, team: boolean) {
  const value = row[field];
  if (field === 'winRate') return <span title={row.wins + '/' + row.matches + ' 场胜利'}>{fixed(value, 1)}%</span>;
  const rounds = field === 'acs' ? row.acsRounds : field === 'adr' ? row.adrRounds
    : field === 'kd' ? row.kdRounds : field === 'fk' ? row.fkRounds : row.clutchRounds;
  const coverage = field === 'mvp' ? '可评 MVP：' + row.mvpEligible + '/' + row.matches + ' 场'
    : rounds + '/' + row.rounds + (team ? ' 选手回合有数据' : ' 回合有数据');
  const partial = field === 'mvp' ? row.mvpEligible < row.matches : rounds !== row.rounds;
  if (field === 'kd' && row.kdRounds > 0 && row.d === 0) {
    return <span title={coverage + ' · ' + row.k + ' 杀 / 0 死'}>{row.k > 0 ? '∞' : '—'} <small>0 死</small>
      {row.k > 0 && partial && <small> *</small>}</span>;
  }
  return <span title={coverage}>{fixed(value, field === 'kd' ? 2 : field === 'adr' || field === 'acs' ? 1 : 0)}
    {value !== undefined && partial && <small> *</small>}
  </span>;
}

export type StatsFilters={scope:string;year:number;region:RegionId|'ALL';query:string;sort:LeaderStat;
  page:number;onlyMine:boolean;moreReports:number;competitions:CompetitionSelection;byTeam:boolean};
export type SeasonStatsProps = {
  awardYear?:number;onReturn?:()=>void;filters?:{current?:StatsFilters};scope?:string
};
export function SeasonStats({awardYear,onReturn,filters,scope=''}:SeasonStatsProps={}) {
  const previous=awardYear===undefined && filters?.current?.scope===scope ? filters.current : undefined;
  const honors=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    if(awardYear!==undefined)honors.current?.scrollIntoView({block:'start'});
  },[awardYear]);
  const state = useCareerStore();
  const open = useOpenReport();
  const archive = useMemo(() => seasonMatchArchive(state), [
    state.matchReports, state.challengers, state.seasonYear, state.teams, state.userTeamId, state.phase,
    state.kickoffBrackets, state.stage1Regular, state.stage1Playoffs, state.stage2Regular, state.stage2Playoffs,
    state.mastersLondon, state.mastersSantiago, state.championsShanghai, state.regularSchedule, state.playoffsBracket,
  ]);
  const [year, setYear] = useState(awardYear ?? previous?.year ?? state.seasonYear);
  const [region, setRegion] = useState<RegionId | 'ALL'>(previous?.region ?? 'ALL');
  const [query, setQuery] = useState(previous?.query ?? '');
  const [sort, setSort] = useState<LeaderStat>(previous?.sort ?? 'acs');
  const [page, setPage] = useState(previous?.page ?? 0);
  const [onlyMine, setOnlyMine] = useState(previous?.onlyMine ?? false);
  const [moreReports, setMoreReports] = useState(previous?.moreReports ?? 8);
  const [competitions, setCompetitions] = useState<CompetitionSelection>(previous?.competitions ?? 'all');
  const [byTeam, setByTeam] = useState(previous?.byTeam ?? false);
  const [wide,setWide]=useState(false);
  const [second,setSecond]=useState<LeaderStat>('kd');
  const extra=second===sort?(sort==='acs'?'kd':'acs'):second;
  useEffect(()=>{
    if(filters&&awardYear===undefined)filters.current={scope,year,region,query,sort,page,onlyMine,moreReports,competitions,byTeam};
  },[filters,awardYear,scope,year,region,query,sort,page,onlyMine,moreReports,competitions,byTeam]);
  const choose = (scope: CompetitionSelection) => { setCompetitions(scope); setPage(0); setMoreReports(8); };
  const isInternational = competitions !== 'all' && competitions.length === 2 &&
    competitions.includes('masters') && competitions.includes('champions');
  const seasons = [...new Set([state.seasonYear,year,...(state.playerHonors?.closedYears??[]), ...archive.map(r => r.year)])].sort((a, b) => b - a);
  const fullSeason = useMemo(() => archive.filter(r => r.year === year).sort(newestReport), [archive, year]);
  const season = useMemo(() => competitions === 'all' ? fullSeason
    : fullSeason.filter(r => competitions.includes(reportCompetition(r))), [fullSeason, competitions]);
  const players = useMemo(() => seasonLeaderboard(season, year, year === state.seasonYear ? state.teams : undefined),
    [season, year, state.teams, state.seasonYear]);
  const teams = useMemo(() => byTeam ? seasonTeamLeaderboard(season, year) : [], [byTeam, season, year]);
  const table = byTeam ? teams : players;
  const ownTeamId = year === state.seasonYear ? state.userTeamId : fullSeason.find(r => r.userTeamId)?.userTeamId;
  const q = query.trim().toLowerCase();
  const visible = rankPlayers([...table], sort).map((row, index) => ({ row, index })).filter(({ row }) =>
    (region === 'ALL' || row.team.region === region) && (!q ||
      ['handle' in row ? row.handle : '', row.team.name, row.team.shortName].some(x => x.toLowerCase().includes(q))));
  const pages = Math.max(1, Math.ceil(visible.length / PAGE_SIZE)), currentPage = Math.min(page, pages - 1);
  const games = season.filter(r => !onlyMine || sameTeamInReport(r, ownTeamId));
  const withData = season.filter(r => r.players.length > 0).length;

  return <main className="season-data mx-auto max-w-7xl px-gutter py-5" aria-label="赛季数据">
    <header className="stats-hero circuit-panel">
      <div>
        <p className="report-label"><BarChart3 size={16} aria-hidden="true" />全联盟 · 数据中心</p>
        <h1 className="vct-display">{byTeam ? '赛季战队排行榜' : '赛季选手排行榜'}</h1>
        <p>每场结算后更新。选择赛事范围，重算选手与战队数据。</p>
      </div>
      <label>查看赛季
        <select value={year} onChange={e => { setYear(Number(e.target.value)); setPage(0); setMoreReports(8); }}>
          {seasons.map(y => <option key={y} value={y}>{y} 赛季</option>)}
        </select>
      </label>
    </header>
    <section className="circuit-panel stats-competition" aria-labelledby="stats-competition-title">
      <h2 id="stats-competition-title"><ListFilter size={16} aria-hidden="true" />筛选赛事 <small>可多选</small></h2>
      <div className="stats-regions" role="group" aria-label="赛事范围">
        <button type="button" aria-pressed={competitions === 'all'} onClick={() => choose('all')}>全部赛事</button>
        <button type="button" aria-pressed={isInternational} onClick={() => choose(['masters', 'champions'])}>仅国际赛</button>
      </div>
      <div className="stats-regions" role="group" aria-label="赛事阶段">
        {REPORT_COMPETITIONS.map(key => <button key={key} type="button"
          aria-pressed={competitions !== 'all' && competitions.includes(key)}
          onClick={() => choose(competitions === 'all' ? [key] : competitions.includes(key)
            ? competitions.filter(stage => stage !== key) : [...competitions, key])}>
          {COMPETITION_LABEL[key]}
        </button>)}
      </div>
      <p>联赛含启点赛；无阶段记录的旧战报归入常规赛。国际赛含大师赛和全球冠军赛。</p>
    </section>
    <div className="stats-summary" aria-label="覆盖概况" aria-live="polite">
      <div><span>已完赛</span><strong data-testid="season-stats-games">{season.length}</strong></div>
      <div><span>有选手统计</span><strong>{withData}<small> / {season.length} 场</small></strong></div>
      <div><span>榜上选手</span><strong>{players.length}</strong></div>
      <div><span>2D 实况战报</span><strong>{season.filter(r => reportSources(r).has('live')).length}</strong></div>
    </div>
    <div ref={honors} className="scroll-mt-16">
      {awardYear!==undefined&&<div className="flex flex-wrap items-center justify-between px-3">
        <strong>{year} 赛季 · {season.length} 场 · {players.length} 人上榜</strong>
        <button className="circuit-link" onClick={onReturn}>返回生涯</button>
      </div>}
      <LeagueHonors seasonYear={year} onYear={v=>{setYear(v);setPage(0);setMoreReports(8);}}/>
    </div>
    <div className="stats-layout">
      <section className="circuit-panel stats-main" aria-labelledby="season-ranking-heading">
        <div className="stats-head">
          <h2 id="season-ranking-heading"><Trophy size={16} aria-hidden="true" />联盟排名</h2>
          <label className="stats-search"><Search size={15} aria-hidden="true" />
            <input type="search" aria-label={byTeam ? '搜索战队' : '搜索选手或战队'} placeholder={byTeam ? '搜索战队' : '搜索选手或战队'} value={query}
              onChange={e => { setQuery(e.target.value); setPage(0); }} />
          </label>
        </div>
        <div className="stats-regions stats-views" role="group" aria-label="数据分类">
          <button type="button" aria-pressed={!byTeam} onClick={() => { setByTeam(false); setPage(0); setQuery(''); }}>选手数据</button>
          <button type="button" aria-pressed={byTeam} onClick={() => { setByTeam(true); setPage(0); setQuery(''); }}>战队数据</button>
        </div>
        <div className="stats-regions" role="group" aria-label="排行榜赛区">
          {(['ALL', ...REGION_IDS] as const).map(r => <button type="button" key={r} aria-pressed={region === r}
            onClick={() => { setRegion(r); setPage(0); }}>{r === 'ALL' ? '全部赛区' : r}</button>)}
        </div>
        {!table.length ? <p className="report-empty" role="status">
          {competitions !== 'all' && !competitions.length ? '请选择至少一种赛事。'
            : season.length ? '已完赛场次均只有比分，可以切换到战队数据查看胜负。'
            : '该范围暂无已完赛的比赛。'}
        </p> : !visible.length ? <p className="report-empty" role="status">没有匹配的{byTeam ? '战队' : '选手'}，试试其他赛区或关键词。</p> :
          <>
          <div className="mobile-stats">
            <div className="mobile-stat-tools">
              <button type="button" onClick={()=>setWide(!wide)}>{wide?'紧凑榜单':'完整宽表'}</button>
              {!wide&&<>
                <label>排序<select value={sort} onChange={e=>{setSort(e.target.value as LeaderStat);setPage(0)}}>
                  {COLUMNS.map(([k,n])=><option key={k} value={k}>{n}</option>)}</select></label>
                <label>对比<select value={extra} onChange={e=>setSecond(e.target.value as LeaderStat)}>
                  {COLUMNS.filter(([k])=>k!==sort).map(([k,n])=><option key={k} value={k}>{n}</option>)}</select></label>
              </>}
            </div>
            {!wide&&visible.slice(currentPage*PAGE_SIZE,(currentPage+1)*PAGE_SIZE).map(({row,index})=>
              <details key={row.id}>
                <summary><strong>{index+1}　{'handle' in row ? row.handle : row.team.shortName}</strong>
                  <b>{statCell(row,sort,byTeam)}</b><span>{statCell(row,extra,byTeam)}</span></summary>
                <div>{row.team.name} · {row.team.region} · {row.matches} 场 · {sourceLabel(row.sources)}
                  <div className="grid grid-cols-3 gap-1 py-2">{COLUMNS.map(([k,n])=><span key={k}>{n} {statCell(row,k,byTeam)}</span>)}</div>
                </div>
              </details>)}
          </div>
          <div className={'report-scroll'+(wide?'':' desktop-board')} tabIndex={0} role="region" aria-label={byTeam ? '战队数据表' : '选手数据表'}>
            <table className="report-table stats-table">
              <thead><tr>
                <th scope="col">排名</th><th scope="col">{byTeam ? '战队' : '选手 / 战队'}</th><th scope="col">赛区</th>
                <th scope="col" title={byTeam ? '战队已完赛场次 / 回合' : '有选手数据的场次 / 回合'}>场 / 回合</th>
                {COLUMNS.map(([field, label]) => <th scope="col" key={field} aria-sort={sort === field ? 'descending' : 'none'}>
                  <button type="button" onClick={() => { setSort(field); setPage(0); }} aria-label={'按 ' + label + ' 排序'}>
                    {label}{sort === field && <ChevronDown size={12} aria-hidden="true" />}
                  </button>
                </th>)}
                <th scope="col">来源</th>
              </tr></thead>
              <tbody>{visible.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE).map(({ row, index }) =>
                <tr key={row.id} data-home={row.team.id === ownTeamId || undefined}>
                  <td className="stats-rank">{String(index + 1).padStart(2, '0')}</td>
                  <th scope="row" className="stats-person"><strong>{'handle' in row ? row.handle : row.team.shortName}</strong>
                    <span>{'handle' in row ? row.team.shortName : row.team.name}{row.team.id === ownTeamId && <b>我队</b>}</span>
                  </th>
                  <td>{row.team.region ?? '—'}</td><td>{row.matches} / {'mapRounds' in row ? row.mapRounds : row.rounds}</td>
                  {COLUMNS.map(([field]) => <td key={field} data-sorted={field === sort || undefined}>{statCell(row, field, byTeam)}</td>)}
                  <td><span className="report-chip" data-live={row.sources.has('live')}>{sourceLabel(row.sources)}</span></td>
                </tr>)}</tbody>
            </table>
          </div></>}
        <div className="stats-foot">
          <p>{byTeam ? '场次与胜率含仅比分的比赛；ACS 按有记录的选手回合加权。'
            : '出场成绩随选手。显示当前队伍；过往赛季显示选定范围内最后一次出场的队伍。'}
            {' '}每场只计胜方一位 MVP，败方 SVP 不计入。FK＝首杀；残局只计实况记录；—＝无数据，*＝仅部分记录，∞＝有击杀且零死亡。</p>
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
            <span><CircleDot size={12} aria-hidden="true" />{reportDate(r.at)} <em>{COMPETITION_LABEL[reportCompetition(r)]} · {sourceLabel(reportSources(r))}</em></span>
            <strong>{r.teamA.shortName}<b>{r.score[0]} : {r.score[1]}</b>{r.teamB.shortName}</strong>
          </button>
        </li>)}</ol> : <p className="report-empty">暂无战报。</p>}
        {games.length > moreReports && <button type="button" className="circuit-link min-h-11 stats-more"
          onClick={() => setMoreReports(moreReports + 15)}>更多战报 · {moreReports}/{games.length}</button>}
      </section>
    </div>
  </main>;
}
