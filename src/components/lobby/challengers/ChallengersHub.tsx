import { useMemo, useState, type ReactNode } from 'react';
import { Activity, CalendarDays, ChevronRight, Flag, Play, Radio, Shield, Trophy, Users } from 'lucide-react';
import { REGION_IDS, REGIONS_BY_ID } from '../../../data/regions';
import { useCareerStore } from '../../../store';
import { CHALLENGERS_RULES, challengersPlayerStats, challengersStandings, nextChallengersFixture } from '../../../store/challengers';
import { clubKey } from '../../../store/dynasty';
import { reportSources, sameTeamInReport } from '../../../store/matchReports';
import { playerKey } from '../../../store/playerRegions';
import { isYouth } from '../../../store/youthAcademy';
import type { RegionId, MatchReport, Team } from '../../../types';
import type { ChallengersFixture, ChallengersLeague } from '../../../types/challengers';
import type { TransferResult } from '../../../types/transfer';
import { fixed, sourceLabel, useOpenReport } from '../../reports/MatchReportDialog';
import { ClubMark } from '../ClubMark';
import { ChallengersRules, STARTUP_RULES, TIER2_ROLES } from './GrassrootsEntry';
import './challengers.css';

type Stage = ChallengersFixture['tierStage'];
const STAGE_LABELS = { regular:'常规赛', playoffs:'季后赛', ascension:'晋升赛' } satisfies Record<Stage, string>;
const STAGES = ['regular','playoffs','ascension'] as const;
type View = 'academy'|'grassroots'|'league';
type Operation = () => TransferResult | Promise<TransferResult>;
const signed = (n: number) => Number.isFinite(n) ? (n > 0 ? '+' : '') + n : '—';
const clubName = (league: ChallengersLeague, id?: string | null) => id ? league.entries[id]?.team.shortName ?? '未登记' : '待定';

function TierTwoAction({ run, action, children, disabled = false, primary = false }: {
  run: (op: Operation) => void; action: Operation; children: ReactNode; disabled?: boolean; primary?: boolean;
}) {
  return <button type="button" className={primary ? 'circuit-cta' : 'circuit-link'} disabled={disabled}
    onClick={() => run(action)}>{children}</button>;
}

export function GrassrootsSeatPanel() {
  const grassroots = useCareerStore(s => s.grassroots);
  const club = useCareerStore(s => s.grassroots ? s.teams[s.grassroots.teamId] : undefined);
  const phase = useCareerStore(s => s.phase);
  const year = useCareerStore(s => s.seasonYear);
  const nextSeason = useCareerStore(s => s.advanceGrassrootsSeason);
  const simulateRetention = useCareerStore(s => s.simulateGrassrootsRetention);
  const live = useCareerStore(s => !!s.activeLiveMatch?.isCareerMatch || !!s.activeChallengersMatch);
  const [notice, setNotice] = useState<{ok:boolean;message:string}>();
  const [busy, setBusy] = useState(false);
  if (!grassroots || grassroots.tier !== 'vct' || !grassroots.seat) return null;
  const { enteredYear, expiresAfter } = grassroots.seat;
  const retention = grassroots.retention;
  const playedRetention = retention?.fixture.status === 'COMPLETED';
  const retentionWon = playedRetention && retention.fixture.winnerId === grassroots.teamId;
  const run = async (op: Operation) => {
    if (busy) return;
    setBusy(true);
    try { setNotice(await op()); }
    catch { setNotice({ok:false,message:'未能结算席位，请重试。'}); }
    finally { setBusy(false); }
  };
  return <aside className="tier2-seat circuit-panel" aria-label="VCT 临时席位">
    <Shield size={20} aria-hidden="true" />
    <div className="min-w-0">
      <h2>{club?.shortName ?? '我队'} · VCT 临时席位</h2>
      <p>{enteredYear} 年进入 VCT · {expiresAfter} 赛季末考核 · {year} 赛季</p>
      {!retention && grassroots.history.at(-1)?.detail && <p>上次结算 · {grassroots.history.at(-1)?.detail}</p>}
      <p className="tier2-help">达国际赛资格可续期，前六可守住席位；赛区末名打 BO3 保级赛。到期未达到守席要求则降回次级。游戏规则，不是现行官方赛程。</p>
      {retention && <p role="status">保级对阵 · {retention.rival.shortName} · {playedRetention
        ? (retentionWon ? '保级成功' : '保级失利') + ' · ' + retention.fixture.teamAMapsWon + ' : ' + retention.fixture.teamBMapsWon
        : 'BO3 待开赛'}</p>}
      {notice && <p className="tier2-feedback" role="status" data-ok={notice.ok}>{notice.message}</p>}
    </div>
    {phase === 'COMPLETED' && <div className="tier2-actions">
      {retention?.fixture.status === 'PENDING'
        ? <TierTwoAction run={run} action={simulateRetention} disabled={busy || live} primary>快算保级赛</TierTwoAction>
        : <TierTwoAction run={run} action={nextSeason} disabled={busy || live} primary>结算席位并跨年</TierTwoAction>}
    </div>}
  </aside>;
}

function Standings({ league, controlledId, selectedId, onSelect }: {
  league: ChallengersLeague; controlledId?: string; selectedId?: string; onSelect: (id: string) => void;
}) {
  const rows = useMemo(() => challengersStandings(league), [league]);
  return <section className="circuit-panel tier2-panel" aria-labelledby="tier2-standings-heading">
    <header className="tier2-panel-head"><h2 id="tier2-standings-heading"><Trophy size={16} aria-hidden="true" />常规赛积分榜</h2>
      <span>{rows.length} 队</span></header>
    <div tabIndex={0} role="region" aria-label="次级联赛积分榜" className="tier2-scroll">
      <table className="tier2-table">
        <thead><tr><th scope="col">排名</th><th scope="col">战队</th><th scope="col">场</th>
          <th scope="col">胜 / 负</th><th scope="col">净图</th><th scope="col">净回合</th></tr></thead>
        <tbody>{rows.map(row => {
          const entry = league.entries[row.teamId];
          if (!entry) return null;
          return <tr key={row.teamId} data-own={row.teamId===controlledId} data-selected={row.teamId===selectedId}>
            <td>{String(row.rank).padStart(2,'0')}</td>
            <th scope="row"><button type="button" className="tier2-club-btn" onClick={() => onSelect(row.teamId)}
              aria-pressed={row.teamId===selectedId} aria-label={`查看 ${entry.team.shortName} 阵容和数据`}>
              <strong>{entry.team.shortName}</strong>
              <small>{entry.kind==='academy' ? '二队 · 不参与晋升' : row.teamId===controlledId ? '我队 · 可晋升' : '独立俱乐部'}</small>
            </button></th>
            <td>{row.played}</td><td>{row.wins} / {row.losses}</td><td>{signed(row.mapDiff)}</td><td>{signed(row.roundDiff)}</td>
          </tr>;
        })}</tbody>
      </table>
    </div>
    <p className="tier2-footnote">{CHALLENGERS_RULES} 点击队名查看首发和数据。</p>
  </section>;
}

function LineupStats({ team, league }: { team: Team; league: ChallengersLeague }) {
  const open = useOpenReport();
  const [mode, setMode] = useState<'all'|'live'|'quick'>('all');
  const { data, latest } = useMemo(() => {
    const onlyThisTeam = Object.values(league.reports).filter(r => sameTeamInReport(r, team.id));
    const matches = mode === 'all' ? onlyThisTeam : onlyThisTeam.filter(r => {
      const sources = reportSources(r);
      return sources.size === 1 && sources.has(mode);
    });
    const selectedReports = Object.fromEntries(matches.map((r: MatchReport) => [r.id, {
      ...r, players: r.players.filter(p => p[2] === (r.teamA.id === team.id ? 'A' : 'B')),
    }]));
    const rows = challengersPlayerStats({ ...league, reports:selectedReports });
    return { data: new Map(rows.map(p => [p.id,p])), latest: onlyThisTeam.at(-1) };
  }, [league, team.id, mode]);
  return <section className="circuit-panel tier2-panel" aria-label="当前首发与战绩">
    <header className="tier2-panel-head tier2-roster-head">
      <ClubMark team={team} size="sm" />
      <div><h2>{team.shortName} · 首发阵容</h2><span>{team.name}</span></div>
      {latest && open && <button type="button" className="circuit-link" onClick={() => open(latest)}>最近战报</button>}
    </header>
    <div className="tier2-chips" role="group" aria-label="首发统计来源">
      {([['all','全部来源'],['live','只看实况'],['quick','只看快算']] as const).map(([kind,label]) =>
        <button key={kind} type="button" className="circuit-link" aria-pressed={kind===mode} onClick={() => setMode(kind)}>{label}</button>)}
    </div>
    <div tabIndex={0} role="region" aria-label={team.shortName + ' 选手数据'} className="tier2-scroll">
      <table className="tier2-table">
        <thead><tr><th scope="col">选手</th><th scope="col">总评</th><th scope="col">场</th><th scope="col">ACS</th><th scope="col">K/D</th><th scope="col" title="由 ACS 与每回合击杀、死亡算出的游戏表现指数，不是官方评分">表现分</th><th scope="col">残局</th></tr></thead>
        <tbody>{team.roster.map(p => {
          const stats = data.get(playerKey(p));
          return <tr key={p.id}>
            <th scope="row"><strong>{p.handle}</strong><small>{TIER2_ROLES[p.role]}{isYouth(p) && ' · 青训'}</small></th>
            <td>{p.rating}</td><td>{stats?.matches ?? 0}</td>
            <td title={stats ? sourceLabel(stats.sources) : undefined}>{fixed(stats?.acs,0)}</td>
            <td>{stats?.kd===Infinity ? '∞' : fixed(stats?.kd,2)}</td>
            <td>{fixed(stats?.performance,2)}</td>
            <td title={stats?.clutchRounds ? `${stats.clutchRounds}/${stats.rounds} 回合有记录` : undefined}>
              {fixed(stats?.clutch,0)}{stats?.clutch !== undefined && stats.clutchRounds !== stats.rounds && ' *'}
            </td>
          </tr>;
        })}</tbody>
      </table>
    </div>
    <p className="tier2-footnote">总评是阵容 OVR，表现分是游戏指数。快算数据为估算；实况按已记录回合计算。
      单看实况／快算只计同一来源的战报。残局 —＝未记录，*＝部分回合有记录。</p>
  </section>;
}

function FixtureCard({ fixture, league, managedId }: {
  fixture: ChallengersFixture; league: ChallengersLeague; managedId?: string;
}) {
  const open = useOpenReport();
  const finished = fixture.status === 'COMPLETED';
  const report = league.reports[fixture.id];
  const own = managedId && (fixture.teamAId===managedId || fixture.teamBId===managedId);
  return <li className="tier2-fixture" data-own={!!own}>
    <div className="tier2-fixture-meta">
      <small>{fixture.tierSlot==='GF' ? '总决赛' : `第 ${fixture.round} 轮`} · BO{fixture.bestOf}</small>
      <span>{report ? sourceLabel(reportSources(report)) : finished ? '已完赛' : fixture.teamAId && fixture.teamBId ? '待开赛' : '等待出线'}</span>
    </div>
    <div className="tier2-result">
      <strong data-win={finished && fixture.winnerId===fixture.teamAId}>{fixture.teamAId
        ? clubName(league,fixture.teamAId) : fixture.teamASeedLabel ?? '待定'}</strong>
      <b>{finished ? `${fixture.teamAMapsWon} : ${fixture.teamBMapsWon}` : 'VS'}</b>
      <strong data-win={finished && fixture.winnerId===fixture.teamBId}>{fixture.teamBId
        ? clubName(league,fixture.teamBId) : fixture.teamBSeedLabel ?? '待定'}</strong>
    </div>
    {finished && open && report && <button type="button" className="circuit-link" onClick={() => open(report)}
      aria-label={`查看 ${clubName(league,fixture.teamAId)} 对 ${clubName(league,fixture.teamBId)} 战报`}>查看战报 <ChevronRight size={15} aria-hidden="true" /></button>}
  </li>;
}

function Fixtures({ league, managedId, selectedId }: {
  league: ChallengersLeague; managedId?: string; selectedId?: string;
}) {
  const [picked, pick] = useState<Stage>();
  const stage = picked ?? (league.phase === 'complete' ? 'ascension' : league.phase);
  const [onlyTeam, setOnlyTeam] = useState(false);
  const [page, setPage] = useState<number>();
  const fixtures = league.fixtures.filter(f => f.tierStage===stage &&
    (!onlyTeam || stage!=='regular' || f.teamAId===selectedId || f.teamBId===selectedId));
  const starts = stage==='regular' ? Math.max(0, fixtures.findIndex(f=>f.status==='PENDING')) : 0;
  const pageCount = Math.max(1, Math.ceil(fixtures.length / 9));
  const current = Math.min(page ?? Math.floor(starts/9), pageCount-1);
  const rounds = stage==='regular' ? [fixtures.slice(current*9,(current+1)*9)] :
    [...new Set(fixtures.map(f => f.round))].sort((a,b)=>a-b).map(round=>fixtures.filter(f=>f.round===round));
  return <section className="circuit-panel tier2-panel" aria-labelledby="tier2-fixtures-heading">
    <header className="tier2-panel-head"><h2 id="tier2-fixtures-heading"><CalendarDays size={17} aria-hidden="true" />赛程与签表</h2>
      <span>{fixtures.length} 场</span></header>
    <div role="group" aria-label="查看次级赛程阶段" className="tier2-chips">
      {STAGES.map(phase => <button key={phase} type="button" className="circuit-link" aria-pressed={stage===phase}
        onClick={() => {pick(phase);setPage(0);}}>{STAGE_LABELS[phase]}</button>)}
      {stage==='regular' && selectedId && <button type="button" className="circuit-link" aria-pressed={onlyTeam}
        onClick={() => {setOnlyTeam(v=>!v);setPage(0);}}>仅 {clubName(league,selectedId)}</button>}
    </div>
    {!fixtures.length ? <p className="tier2-footnote">{stage==='regular' ? '暂无赛程记录。'
      : '赛程尚未排定，完成前一阶段后查看。'}</p>
      : <div className={stage==='regular' ? 'tier2-fixture-rounds' : 'tier2-fixture-rounds tier2-bracket'}>
        {rounds.map((round,i) => <div key={round[0]?.id ?? i}>
          {stage!=='regular' && <h3>{round.some(f=>f.tierSlot==='GF') ? '总决赛' : '半决赛'}</h3>}
          <ol className="tier2-fixtures">{round.map(fixture => <FixtureCard key={fixture.id} fixture={fixture} league={league} managedId={managedId} />)}</ol>
        </div>)}
      </div>}
    {stage==='regular' && pageCount>1 && <nav className="tier2-pages" aria-label="次级赛程分页">
      <button type="button" className="circuit-link" disabled={current===0} onClick={() => setPage(current-1)}>上一页</button>
      <span>{current+1} / {pageCount}</span>
      <button type="button" className="circuit-link" disabled={current+1===pageCount} onClick={() => setPage(current+1)}>下一页</button>
    </nav>}
  </section>;
}

export function ChallengersHub({ onWatchMatch, initialView }: {
  onWatchMatch?: (fixtureId: string) => void;
  initialView?: View;
}) {
  const challengers = useCareerStore(s => s.challengers);
  const playerClub = useCareerStore(s => s.userTeamId ? s.teams[s.userTeamId] : undefined);
  const grassroots = useCareerStore(s => s.grassroots);
  const budget = useCareerStore(s => s.clubFinance.balance);
  const primaryLive = useCareerStore(s => !!s.activeLiveMatch?.isCareerMatch);
  const onDeck = useCareerStore(s => s.activeChallengersMatch);
  const simulateFixture = useCareerStore(s => s.simulateChallengersFixture);
  const advanceRound = useCareerStore(s => s.advanceChallengersRound);
  const nextSeason = useCareerStore(s => s.advanceGrassrootsSeason);
  const homeRegion = playerClub?.region ?? grassroots?.region ?? 'CN';
  const [region, setRegion] = useState<RegionId>(homeRegion);
  const initial = initialView === 'grassroots' && grassroots?.tier !== 'challengers' ? 'league' : initialView;
  const [view, setView] = useState<View>(initial ?? (grassroots?.tier==='challengers' ? 'grassroots' : grassroots ? 'league' : 'academy'));
  const [selected, select] = useState<string>();
  const [notice, setNotice] = useState<{ok:boolean;message:string}>();
  const [busy, setBusy] = useState(false);
  const league = challengers?.regions[region];
  const home = challengers?.regions[homeRegion];
  const academy = playerClub && home && Object.values(home.entries).find(entry =>
    entry.kind === 'academy' && entry.parentClubId && clubKey(entry.parentClubId) === clubKey(playerClub.id));
  const managedId = view === 'grassroots' && grassroots?.tier === 'challengers' ? grassroots.teamId
    : view==='academy' ? academy?.team.id : undefined;
  const inHome = region === homeRegion && !!managedId;
  const focused = league?.entries[selected ?? '']?.team ?? (inHome ? league?.entries[managedId ?? '']?.team : undefined)
    ?? (league ? Object.values(league.entries)[0]?.team : undefined);
  const next = challengers && inHome && managedId ? nextChallengersFixture(challengers, managedId) : undefined;
  const activeId = inHome ? onDeck?.fixture.id : undefined;
  const matchId = activeId ?? next?.id;
  const canAdvance = !!league && league.phase !== 'complete' && onDeck?.fixture.region !== region && !busy;
  const homeId = region===homeRegion ? grassroots?.tier==='challengers' ? grassroots.teamId : academy?.team.id : undefined;
  const nextRound = league?.fixtures.find(f => f.status==='PENDING')?.round;
  const roundIncludesUs = homeId && league?.fixtures.some(f => f.status==='PENDING' && f.round===nextRound &&
    (f.teamAId===homeId || f.teamBId===homeId));
  const canEndLower = grassroots?.tier==='challengers' && inHome && league?.phase === 'complete' && !primaryLive && !onDeck;
  const rank = inHome && league ? challengersStandings(league).find(row=>row.teamId===managedId)?.rank ?? 0 : 0;
  const lastMovement = grassroots?.history.at(-1);
  async function run(operation: Operation) {
    if (busy) return;
    setBusy(true);
    try { setNotice(await operation()); }
    catch { setNotice({ ok:false,message:'未能推进次级赛程，请稍后再试。' }); }
    finally { setBusy(false); }
  }

  return <main className="mx-auto max-w-7xl px-gutter py-5 tier2-hub" aria-labelledby="challengers-title">
    <section className="circuit-panel tier2-hero">
      <div><p className="tier2-kicker"><Flag size={16} aria-hidden="true" /> {challengers?.year} · CHALLENGERS</p>
        <h1 className="vct-display" id="challengers-title">次级联赛</h1>
        <p>四大赛区的赛程、签表与战报。草根争席位，二队争冠军。</p>
      </div>
      <div className="tier2-chips" role="group" aria-label="次级联赛视角">
        <button type="button" className="circuit-link" aria-pressed={view==='league'} onClick={() => {setView('league');select(undefined);}}>赛区概览</button>
        {grassroots?.tier==='challengers'
          ? <button type="button" className="circuit-link" aria-pressed={view==='grassroots'} onClick={() => {setView('grassroots');setRegion(homeRegion);select(undefined);}}>草根执教</button>
          : !grassroots && <button type="button" className="circuit-link" aria-pressed={view==='academy'} onClick={() => {setView('academy');setRegion(homeRegion);select(undefined);}}>二队执教</button>}
      </div>
    </section>
    <GrassrootsSeatPanel />
    <div className="circuit-panel tier2-chips" role="group" aria-label="次级赛区">
      {REGION_IDS.map(id => <button key={id} type="button" className="circuit-link" aria-pressed={region===id}
        onClick={() => {setRegion(id);select(undefined);setNotice(undefined);}}>{REGIONS_BY_ID[id].shortName}</button>)}
    </div>
    {league ? <>
      <section className="tier2-clubhouse circuit-panel" aria-label="次级联赛备战">
        <div className="min-w-0">
          <p className="tier2-kicker"><Activity size={15} aria-hidden="true" />{REGIONS_BY_ID[region].nameZh} · {league.phase==='complete' ? '赛季已结束' : STAGE_LABELS[league.phase]}</p>
          <h2>{inHome && managedId ? clubName(league,managedId) + (view==='academy' ? ' · 二队教练席' : ' · 我的俱乐部') : '次级联赛比赛日'}</h2>
          {inHome && view==='grassroots' && <p>俱乐部可用资金 {budget.toLocaleString('zh-CN')} {rank>0 && ' · 联赛第 ' + rank + ' 名'}</p>}
          {inHome && lastMovement?.kind==='relegated' && <p>已回到次级 · {lastMovement.detail}</p>}
          {inHome && view==='academy' && <p>{rank>0 && '联赛第 ' + rank + ' 名 · '}二队可争次级冠军，不占 VCT 晋升席位。</p>}
          {next && <p>下一场 · {STAGE_LABELS[next.tierStage]} · {clubName(league,next.teamAId)} vs {clubName(league,next.teamBId)}</p>}
          {!academy && view==='academy' && !grassroots && homeRegion===region && <p className="tier2-help">当前还没有可执教的二队名单。前往青训营配置队员后回来。</p>}
          {league.championId && <p>次级冠军 · {clubName(league,league.championId)}</p>}
          {league.ascensionWinnerId && <p>晋升赛冠军 · {clubName(league,league.ascensionWinnerId)}</p>}
          {primaryLive && <p className="tier2-help">一队比赛已保留断点，次级执教使用独立进度。</p>}
          {onDeck && !activeId && <p className="tier2-help">有一场次级比赛待继续，返回我队执教视角查看。</p>}
          {notice && <p className="tier2-feedback" data-ok={notice.ok} role="status">{notice.message}</p>}
        </div>
        <div className="tier2-actions">
          {matchId && onWatchMatch && <button type="button" className="circuit-cta" disabled={busy}
            data-testid="tier2-watch-match" onClick={() => onWatchMatch(matchId)}><Radio size={16} aria-hidden="true" />
            {onDeck?.checkpoint?.awaitingConfirmation ? '确认次级战报' : onDeck?.checkpoint ? '继续指挥'
              : onDeck ? '继续备战' : view==='academy' ? '执教二队下一场' : '执教草根下一场'}</button>}
          {next && !onDeck && <TierTwoAction run={run} action={() => simulateFixture(next.id)} disabled={busy}>
            <Play size={16} aria-hidden="true" /> 快算我队下一场</TierTwoAction>}
          {league.phase!=='complete' && <TierTwoAction run={run} action={() => advanceRound(region)} disabled={!canAdvance}>
            快算赛区本轮{roundIncludesUs && ' · 含我队'}</TierTwoAction>}
          {canEndLower && <TierTwoAction run={run} action={nextSeason} disabled={busy} primary>
            {league.ascensionWinnerId===grassroots.teamId ? '领取临时席位并进入 VCT' : '结算并开启次级新赛季'}</TierTwoAction>}
        </div>
      </section>
      <div className="tier2-tables">
        <Standings league={league} controlledId={inHome ? managedId : undefined} selectedId={focused?.id} onSelect={select} />
        {focused && <LineupStats key={focused.id} team={focused} league={league} />}
      </div>
      <Fixtures key={region} league={league} managedId={inHome ? managedId : undefined} selectedId={focused?.id} />
    </> : <p className="circuit-panel tier2-feedback" role="status">当前存档尚无次级联赛赛程。</p>}
    <footer className="circuit-panel tier2-rules-wrap">
      <span className="tier2-kicker"><Users size={15} aria-hidden="true" /> {STARTUP_RULES}</span>
      <ChallengersRules />
    </footer>
  </main>;
}
