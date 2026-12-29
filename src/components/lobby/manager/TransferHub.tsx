import { expiringPlayers } from '../../../store/contractRenewal';
import { ContractDesk } from '../ContractDesk';
import { ArrowLeft, ArrowRight, ArrowRightLeft, ChevronLeft, ChevronRight, Eye, Inbox, Search, Sprout, UserPlus } from 'lucide-react';
import type { AdvisorTopic, Signing } from '../../../store/smartAdvisor';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { REGION_IDS } from '../../../data';
import { useCareerStore } from '../../../store';
import { contractYearsLeft } from '../../../store/contractRenewal';
import { departureReasons, requestFor } from '../../../store/departureRequests';
import { goalLabels } from '../../../store/aiClubFinance';
import { clubKey } from '../../../store/dynasty';
import { currentPlayerSeasonStats } from '../../../store/seasonPlayerStats';
import { PlayerSeasonAcs } from '../../clubhouse/PlayerSeasonAcs';
import { isImport, MAX_IMPORTS, playerKey } from '../../../store/playerRegions';
import { playerResidency } from '../../../data/residency';
import type { PlayerRole, Team } from '../../../types';
import { ClubMark } from '../ClubMark';
import { ClubFinanceButton } from '../ClubFinance';
import { AiTransferActivity } from '../AiTransferActivity';
import { playerRoleLabel } from '../TransferMarket';
import type { MarketRegion } from '../transferPreview';
import { marketHelpers, engineFor, listPlayers, marketLock, money, pendingListing, pendingOffers, type DepartureFilter, type Listing } from './market';
import { Dossier } from './Dossier';
import { MarketAgeBadge } from './MarketAgeBadge';
import { filterMarketAge, type AgeBand } from './marketAge';
import { OfferCount } from './MarketEntry';
import { NegotiationRoom, type NegotiationDraft } from './NegotiationRoom';
import { IncomingOffers } from './IncomingOffers';
import { PlayerDraft } from './PlayerDraft';
import { BenchRotation } from '../BenchRotation';
import { YouthAcademy } from '../YouthAcademy';
import { NewsFeed, Sales } from './LeagueMarket';
import { crossTeamLock, lineupNotice, transferWindow } from '../../../store/transferWindow';
import { crisisContractNotice, registrationSummary, teamSales, transferCrisisError } from '../../../store/transferEngine';
import { isFinanceCrisis } from '../../../store/financeCrisis';
import './manager.css';
import './departures.css';

const tabs = [
  ['market','转会市场',ArrowRightLeft], ['offers','收到报价',Inbox],
  ['youth','青训营',Sprout], ['custom','自创选手',UserPlus],
] as const;
type Tab = typeof tabs[number][0];

export default function TransferHub({ onRoster, onExit, initialCustomId, focus, onOpenChallengers, onAdvisorContext, advisorSigning }: {
  onAdvisorContext?: (topic:AdvisorTopic)=>void; advisorSigning?:Signing;
  onRoster?:(team:import('../../../types').Team)=>void;
  onExit: () => void; initialCustomId?: string; focus?:'free'|'youth'|'sell'; onOpenChallengers?: () => void;
}) {
  const state = useCareerStore();
  const home = state.activeSlotId && state.userTeamId ? state.teams[state.userTeamId] : undefined;
  const [contracts,showContracts]=useState(false);
  const count = pendingOffers(state).length;
  const [tab, setTab] = useState<Tab>(initialCustomId ? 'custom' : focus==='youth'?'youth':'market');
  useEffect(()=>onAdvisorContext?.(tab==='youth'?'academy':'market'),[tab,onAdvisorContext]);
  const [customId, setCustomId] = useState(initialCustomId);
  const [mode, setMode] = useState<'buy'|'sell'|'wire'>(focus==='sell'?'sell':'buy');
  const lock = marketLock(state);
  const available = !!home && !lock;
  const window = transferWindow(state), missing=lineupNotice(state);
  const [windowNotice,setNotice]=useState('');
  const ids = useRef<(HTMLButtonElement|null)[]>([]);
  const [deal, setDeal] = useState<Listing>();
  const [draft, setDraft] = useState<NegotiationDraft>();
  const resume = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    // On phones the profile can be a full screen below the tabs and notice.
    if (!draft || !resume.current || resume.current.disabled) return;
    resume.current.focus({preventScroll:true});
    resume.current.scrollIntoView({block:'center'});
  }, [draft]);
  function choose(index:number) {
    const next = (index + tabs.length) % tabs.length;
    setTab(tabs[next]![0]); ids.current[next]?.focus();
  }
  return <main className="mx-shell">
    <div className="mx-hub">
      <header className="mx-banner">
        <div className="mx-line">
          {home && <ClubMark team={home}/>}
          <div><p className="mx-eyebrow">{home ? state.seasonYear + ' · ' + home.shortName + ' / ' + home.region : '经典赛季 · 公开名册'}</p>
            <h1>管理中心</h1></div>
        </div>
        {home ? <div className="mx-balance">
          <div><ClubFinanceButton/></div>
          <div><span>外援名额</span><strong>{registrationSummary(state,home).imports} <small>/ {MAX_IMPORTS}</small></strong></div>
        </div> : <button className="mx-primary" onClick={onExit}>选队开档 <ArrowRight size={17}/></button>}
      </header>

      {home&&<section className="mx-panel squad-status" aria-label="本队状态">
        <strong>首发缺口 {Math.max(0,5-home.roster.length)} · 预算 ${state.clubFinance.balance.toLocaleString('en-US')}</strong>
        <span>下次开窗 · {window.next}</span>
        <button className="mx-secondary" onClick={()=>onRoster?.(home)}>查看阵容</button>
        <button className="mx-secondary" aria-expanded={contracts} onClick={()=>showContracts(v=>!v)}>
          {contracts?'返回市场':'续约 · 本季到期 '+expiringPlayers(state,home).length+' 人'}</button>
        {contracts&&<ContractDesk team={home} review/>}
      </section>}
      {home&&<section className="mx-window mx-panel" aria-label="转会窗状态" data-state={window.open?'open':'locked'}>
        <div><strong>{window.open?'转会窗口开放':'名单锁定期'}</strong><p>{window.open?window.label+' · 开赛前可调整阵容':crossTeamLock(state)}</p>
          <p className="mx-tip">首发 {home.roster.length}/5 · {window.open?'卖人只收转会费，不自动补签':'仍可签自由人或提拔青训'}</p></div>
        {window.open&&!window.offseason&&<button className="mx-secondary" disabled={!available} onClick={()=>{
          setNotice(state.closeTransferWindow().message);
        }}>结束转会窗</button>}
        {missing&&<div className="mx-window-help"><p>{missing}</p>
          <button className="mx-secondary" onClick={()=>setTab('youth')}>去青训营补位</button></div>}
        {windowNotice&&<p role="status">{windowNotice}</p>}
      </section>}
      {home && tab==='market' && <><AiTransferActivity/><BenchRotation team={home}/></>}
      <div className="mx-tabs" role="tablist" aria-label="管理中心分区">
        {tabs.map(([id,label,Icon],i) => <button type="button" role="tab" id={'mgr-' + id} key={id}
          ref={el => {ids.current[i] = el;}} aria-selected={tab === id} aria-controls="mgr-pane"
          tabIndex={tab === id ? 0 : -1} onClick={() => setTab(id)}
          onKeyDown={e => {
            const next = ({ArrowLeft:i-1, ArrowRight:i+1, Home:0, End:tabs.length-1} as Record<string,number>)[e.key];
            if (next !== undefined) { e.preventDefault(); choose(next); }
          }}>
          <Icon size={18} aria-hidden="true"/>{label}
          {id === 'offers' && <><small>AI 挖角</small><OfferCount count={count}/></>}
        </button>)}
      </div>
      {lock && <p role="status" className="mx-notice"><Eye size={16}/> {lock}
        <button onClick={onExit}><ArrowLeft size={14}/> 返回生涯大厅</button></p>}
      <section id="mgr-pane" role="tabpanel" aria-labelledby={'mgr-' + tab}>
        {tab === 'market' && <>
          {home && <OurRequests home={home} disabled={!available}/>}
          {home && <div className="mx-league">
            <div className="mx-pills" role="group" aria-label="交易方式">
              <button aria-pressed={mode==='buy'} onClick={() => setMode('buy')}>全联盟名单</button>
              <button aria-pressed={mode==='sell'} onClick={() => setMode('sell')}>推销我队选手</button>
              <button aria-pressed={mode==='wire'} onClick={() => setMode('wire')}>转会动态</button>
            </div>
            {mode !== 'wire' && state.transferMarket.news?.[0] && <button className="mx-latest" onClick={() => setMode('wire')}>
              <strong>最新</strong> {state.transferMarket.news[0].headline}</button>}
          </div>}
          {mode === 'sell' && home ? <Sales home={home} disabled={!available||!window.open}/>
            : mode === 'wire' && home ? <NewsFeed/>
            : <Directory home={home} disabled={!available} onTalk={setDeal} resume={resume} advisorSigning={advisorSigning} initialClub={focus==='free'?'FREE':undefined}/>}
        </>}
        {tab === 'offers' && <IncomingOffers home={home} disabled={!available||!window.open}/>}
        {tab === 'youth' && (available ? <YouthAcademy onOpenChallengers={onOpenChallengers} /> :
          <div className="mx-empty"><Sprout size={38}/><h2>青训营</h2><p>{lock}</p></div>)}
        {tab === 'custom' && <PlayerDraft disabled={!available} customId={customId} onSelect={setCustomId}/> }
      </section>
      {deal && home && <NegotiationRoom listing={deal} home={home} draft={draft} recommendation={advisorSigning?.player.id===deal.player.id?advisorSigning:undefined}
        onClose={next => { setDraft(next); setDeal(undefined); }}/>}
    </div>
  </main>;
}

const pageSize = 7;
function ClubBoard({club,offseason}:{club:Team;offseason:boolean}) {
  const a = club.aiClub;
  if (!a) return null;
  const r = a.recap;
  const plan = r ? {challenge:'补强冲冠',rebuild:'精简重建',hold:'稳定阵容'}[r.plan] : '赛季目标';
  const listed = offseason && club.roster.find(p=>playerKey(p)===r?.listed);
  return <section className="mx-ai-board" data-testid="ai-club-board" aria-label="俱乐部经营">
    <header><strong>{club.shortName} · {plan}</strong><b>声望 {a.reputation}</b></header>
    <div>目标 · {goalLabels[a.goal]}　{a.wins} 胜 {a.played-a.wins} 负</div>
    <dl><div><dt>可用资金</dt><dd>{money(club.budget)}</dd></div>
      <div><dt>赛事奖金</dt><dd>{money(a.prize)}</dd></div>
      <div><dt>分成与赞助</dt><dd>{money(a.sponsor)}</dd></div></dl>
    {listed && <strong>挂牌 · {listed.handle}，免核心溢价</strong>}
    {r?.move && <div>{r.move}</div>}
    {r?.renewed && <div>核心续约 · {r.renewed}</div>}
  </section>;
}

function OurRequests({home, disabled}: {home:Team; disabled:boolean}) {
  const state = useCareerStore();
  const [notice,setNotice] = useState('');
  const applicants = teamSales(state,home).filter(p=>requestFor(state.transferMarket,p));
  if (!applicants.length) return null;
  return <section className="mx-applicants mx-panel" aria-label="我队转会申请">
    <strong>我队转会申请 · {applicants.length}</strong>
    <p>未挂牌期间，球员每场正式系列赛后额外损失 5 点士气；因替补申请离队的球员，本场上场可免这次扣减。挂牌只开放报价，不会自动卖人。</p>
    {applicants.map(p=>{
      const request = requestFor(state.transferMarket,p)!;
      return <div key={p.id}>
        <span><b>{p.handle}</b> <MarketAgeBadge player={p} year={state.seasonYear}/> <em data-listed={request.listed}>{request.listed?'已挂牌':'想离队'}</em>
          <small>{departureReasons[request.reason]}</small></span>
        <button className="mx-secondary" disabled={disabled}
          onClick={()=>setNotice(state.negotiateTransfer({type:'list',playerId:p.id,listed:!request.listed}).message)}>
          {request.listed?'撤下挂牌':'挂牌出售'}</button>
      </div>;
    })}
    {notice && <p role="status">{notice}</p>}
  </section>;
}

function Directory({ home, disabled, onTalk, resume, initialClub, advisorSigning }: {
  home?:Team; disabled:boolean; onTalk:(listing:Listing)=>void; resume:RefObject<HTMLButtonElement|null>; initialClub?:string; advisorSigning?:Signing;
}) {
  const state = useCareerStore();
  const [filter, setFilter] = useState<DepartureFilter>('all');
  const [query, setQuery] = useState(advisorSigning?.player.handle??'');
  const [role, setRole] = useState<PlayerRole|'ALL'>('ALL');
  const [region, setRegion] = useState<MarketRegion>('ALL');
  const crisis = !!home&&isFinanceCrisis(state.clubFinance.balance);
  const [clubChoice, setClub] = useState(crisis?'CRISIS_FREE':advisorSigning?(advisorSigning.sellerId??'FREE'):initialClub??'ALL');
  const club = !crisis&&clubChoice==='CRISIS_FREE' ? 'FREE' : clubChoice;
  const clubs = Object.values(state.teams).filter(t => t.id !== home?.id && (region === 'ALL' || t.region === region))
    .sort((a,b)=>a.shortName.localeCompare(b.shortName));
  const [selected, select] = useState(advisorSigning?.player.id??'');
  const [page, go] = useState(0);
  const [order, sort] = useState('OVR');
  const [ageBand, setAgeBand] = useState<AgeBand>('all');
  const [limit, setLimit] = useState({potential:0, acs:0, years:0, residency:''});
  const [shortOnly, setShortOnly] = useState(false);
  const shortKey = state.activeSlotId ? 'vct-shortlist:'+state.activeSlotId : '';
  const [shortlist, setShortlist] = useState<string[]>([]);
  useEffect(()=>{
    try {
      const saved: unknown = shortKey ? JSON.parse(localStorage.getItem(shortKey)??'[]') : [];
      setShortlist(Array.isArray(saved) ? saved.filter((v):v is string=>typeof v==='string').slice(0,60) : []);
    } catch { setShortlist([]); }
  },[shortKey]);
  function mark(id:string) {
    const next=shortlist.includes(id)?shortlist.filter(x=>x!==id):[id,...shortlist].slice(0,60);
    try {if(shortKey)localStorage.setItem(shortKey,JSON.stringify(next));} catch { /* Storage can be disabled. */ }
    setShortlist(next);
    if(shortOnly)reset();
  }
  const results = useMemo(() => {
    const visible=listPlayers(state,region,role,query,club==='CRISIS_FREE'?'FREE':club,filter,shortOnly);
    const stats=(order==='acs'||limit.acs)?currentPlayerSeasonStats(state):undefined;
    const years=(row:Listing)=>row.seller?contractYearsLeft(marketHelpers.contractOf(state.transferMarket,row.player),state.seasonYear):0;
    const acs=(p:Listing['player'])=>stats?.get(playerKey(p))?.acs;
    const list=visible.filter(row=>{
      const p=row.player, imported=home&&isImport(p,home);
      return (!shortOnly||shortlist.includes(playerKey(p))) &&
        (!limit.potential||(p.development?.potential??0)>=limit.potential) &&
        (!limit.acs||(acs(p)??-1)>=limit.acs) &&
        (!limit.years||years(row)<=limit.years) &&
        (!limit.residency||!home||Boolean(imported)===(limit.residency==='import')) &&
        (club!=='CRISIS_FREE'||!transferCrisisError(state,'free',p));
    });
    if (order === 'price') list.sort((a,b)=>a.value-b.value);
    if (order === 'local' && home) list.sort((a,b)=>Number(isImport(a.player,home))-Number(isImport(b.player,home)));
    if (order === 'role') list.sort((a,b)=>a.player.role.localeCompare(b.player.role));
    if (order === 'potential') list.sort((a,b)=>(b.player.development?.potential??0)-(a.player.development?.potential??0));
    if (order === 'years') list.sort((a,b)=>years(a)-years(b));
    if (order === 'acs') list.sort((a,b)=>(acs(b.player)??-1)-(acs(a.player)??-1));
    return filterMarketAge(list,state.seasonYear,ageBand,order);
  }, [state, region, role, query, order, home, club, filter, limit, ageBand, shortOnly, shortlist]);
  const total = Math.ceil(results.length / pageSize);
  const index = Math.min(page, Math.max(0, total - 1));
  const rows = results.slice(index * pageSize, (index + 1) * pageSize);
  const focus = rows.find(x => x.player.id === selected) ?? rows[0];
  const auctions = state.transferMarket.freeAuctions ?? [];
  const bidding = focus && auctions.find(a=>a.playerKey===playerKey(focus.player));
  const clubName = (id:string) => Object.values(state.teams).find(t=>clubKey(t.id)===id)?.shortName ?? id;
  const details = useRef<HTMLElement>(null);
  useEffect(()=>{
    if(advisorSigning)requestAnimationFrame(()=>details.current?.scrollIntoView({block:'nearest'}));
  },[advisorSigning]);
  function inspect(id:string) {
    select(id);
    if (window.matchMedia('(max-width: 54rem)').matches) {
      requestAnimationFrame(() => {
        details.current?.focus({ preventScroll:true });
        details.current?.scrollIntoView({block:'start'});
      });
    }
  }

  const talk = engineFor(state)?.transferMarket.talk;
  const pending = pendingListing(state);
  const crisisBlock = focus&&crisis&&transferCrisisError(state,focus.seller?'cash':'free',focus.player);
  const notice = useRef<HTMLDivElement>(null);
  function reset(p=0) { go(p); select(''); }
  function enter(listing:Listing) {
    if (!talk) return onTalk(listing);
    if (pending?.player.id === listing.player.id) return onTalk(pending);
    // The engine only accepts one live negotiation. Never silently discard
    // an earlier contract, or strand the user on a disabled entry button.
    notice.current?.focus({preventScroll:true});
    notice.current?.scrollIntoView({block:'center'});
  }
  return <>
    {talk && <div className="mx-notice mx-pending" ref={notice} tabIndex={-1}>
      <div>{pending ? <>
        <strong>已暂存 · {pending.player.handle} · {talk.stage === 'personal' ? '02 选手合同' : '01 俱乐部谈判'}</strong>
        <p>可随时继续谈判。要发起另一笔，请先完成或放弃这笔谈判。</p>
      </> : <strong role="alert">阵容已变，原谈判已失效。请放弃谈判后重新选择选手。</strong>}</div>
      {pending && <button ref={resume} type="button" disabled={disabled} onClick={() => onTalk(pending)}>
        继续谈判 <ArrowRight size={16}/></button>}
      <button type="button" className="mx-abandon" disabled={disabled}
        onClick={() => state.negotiateTransfer({type:'cancel',id:talk.id})}>
        放弃谈判{talk.patience < 3 && '（冷却 2 场）'}
      </button>
    </div>}
    <div className="mx-grid">
      <div className="mx-panel">
        <div className="mx-top">
          <h2>球探名单 <small>{club === 'ALL' && clubs.length + ' 队 · '}{results.length} 人</small></h2>
          <label className="mx-search"><Search size={16} aria-hidden="true"/>
            <input type="search" aria-label="搜索选手或俱乐部" placeholder="搜索选手或俱乐部" value={query}
              onChange={e => { setQuery(e.target.value); reset(); }}/></label>
        </div>
        <div className="mx-filter">
          {home && <div className="mx-pills mx-intent" role="group" aria-label="转会意向">
            {([['all','不限意向'],['listed','已挂牌'],['wants','想离队']] as const).map(([id,label]) =>
              <button key={id} aria-pressed={filter===id} onClick={()=>{
                if (id!=='all' && (club==='FREE' || club==='CRISIS_FREE')) setClub('ALL');
                setFilter(id); reset();
              }}>{label}</button>)}
          </div>}
          <div className="mx-pills" role="group" aria-label="俱乐部赛区">
            {(['ALL', ...REGION_IDS] as const).map(id => <button key={id} aria-pressed={region === id}
              onClick={() => { setRegion(id); setClub('ALL'); reset(); }}>{id === 'ALL' ? '全部' : id}</button>)}
          </div>
          <select aria-label="选择战队" value={club} onChange={e => {setClub(e.target.value); if (['FREE','CRISIS_FREE'].includes(e.target.value)) setFilter('all'); reset();}}>
            <option value="ALL">全部战队</option>
            {crisis && <option value="CRISIS_FREE">可免签应急</option>}
            {home && <option value="FREE">自由身</option>}
            {clubs.map(t => <option key={t.id} value={t.id}>{t.shortName} · {t.name}</option>)}
          </select>
          <select aria-label="位置" value={role} onChange={e => {setRole(e.target.value as PlayerRole|'ALL'); reset();}}>
            <option value="ALL">全部位置</option>
            {Object.entries(playerRoleLabel).map(([key,name]) => <option key={key} value={key}>{name}</option>)}
          </select>
          <select aria-label="年龄段" value={ageBand} onChange={e=>{setAgeBand(e.target.value as AgeBand);reset();}}>
            <option value="all">全部年龄</option><option value="u20">≤20岁</option>
            <option value="21-24">21–24岁</option><option value="25+">25岁+</option>
          </select>
          <select aria-label="排序" value={order} onChange={e => {sort(e.target.value); reset();}}>
            <option value="OVR">评分优先</option><option value="price">低价优先</option>
            {home && <option value="local">本土优先</option>}
            <option value="role">位置</option><option value="age">年龄升序</option><option value="age-desc">年龄降序</option>
            <option value="potential">潜力优先</option><option value="acs">本季 ACS 优先</option>
            <option value="years">到期优先</option>
          </select>
          <details className="min-w-0">
            <summary>高级筛选</summary>
            <div className="mx-filter">
              {([
                ['potential','最低潜力',[80,85,90,95]],
                ['acs','最低本季 ACS',[180,200,225,250]],
                ['years','合同最多剩余年数',[1,2,3]],
              ] as const).map(([key,label,options])=><label key={key} className="min-w-0">{label}
                <select value={limit[key]} onChange={e=>{setLimit({...limit,[key]:Number(e.target.value)});reset();}}>
                  <option value={0}>不限</option>{options.map(n=><option key={n} value={n}>{n}</option>)}
                </select></label>)}
              {home&&<label>外援状态<select value={limit.residency} onChange={e=>{setLimit({...limit,residency:e.target.value});reset();}}>
                <option value="">不限</option><option value="local">本土</option><option value="import">外援</option>
              </select></label>}
            </div>
          </details>
          {shortKey&&<button type="button" className="mx-secondary" aria-pressed={shortOnly}
            onClick={()=>{setShortOnly(!shortOnly);if(!shortOnly){setClub('ALL');setRegion('ALL');setFilter('all');setRole('ALL');setQuery('');setAgeBand('all');setLimit({potential:0,acs:0,years:0,residency:''});}reset();}}>关注清单 · {shortlist.length}</button>}
        </div>
        {focus ? <>
          <div className="mx-row mx-row-title" aria-hidden="true">
            <span>OVR</span><span>选手</span><span>俱乐部</span><span>位置</span><span>参考身价</span>
          </div>
          {rows.map(row => {
            const {player,seller,value} = row;
            return <button key={player.id} type="button" className="mx-row" aria-pressed={player.id === focus.player.id}
              onClick={() => inspect(player.id)}>
              <b>{player.rating}</b>
              <span className="mx-name"><span className="mx-handle">{player.handle}</span>
                <span className="mx-name-labels">
                  <MarketAgeBadge player={player} year={state.seasonYear}/>
                  <span className="mx-mobile-role">{playerRoleLabel[player.role]}</span>
                  {auctions.some(a=>a.playerKey===playerKey(player)) && <small>到期</small>} {row.bench && <small>替补</small>} {player.isIgl && <small>IGL</small>}
                </span>
                {(row.listed || row.wants) && <span className="mx-intent-badges">
                  {row.listed && <small data-listed="true">已挂牌</small>}
                  {row.wants && <small data-listed="false">想离队</small>}
                </span>}
                <PlayerSeasonAcs player={player}/>
              </span>
              <span className="mx-club">{seller && <ClubMark team={seller} size="sm"/>}{seller?.shortName ?? '自由身'}
                <small>{seller?.region ?? playerResidency(player) ?? '待核实'}</small></span>
              <span>{playerRoleLabel[player.role]}</span>
              <strong>{money(value)}</strong><ChevronRight size={16} aria-hidden="true"/>
            </button>;
          })}
          <div className="mx-pages">
            <span>第 {index + 1} / {total} 页</span>
            <button className="mx-secondary" disabled={index === 0} aria-label="上一页" onClick={() => reset(index-1)}><ChevronLeft size={17}/></button>
            <button className="mx-secondary" disabled={index+1 >= total} aria-label="下一页" onClick={() => reset(index+1)}><ChevronRight size={17}/></button>
          </div>
        </> : <div className="mx-empty"><p>没有符合条件的选手。</p><button className="mx-secondary" onClick={() => {
          setRegion('ALL'); setClub('ALL'); setRole('ALL'); setQuery(''); setFilter('all'); setAgeBand('all'); setLimit({potential:0,acs:0,years:0,residency:''}); setShortOnly(false); reset();
        }}>重置筛选</button></div>}
      </div>
      {focus && <aside className="mx-panel" ref={details} tabIndex={-1} aria-label="球探报告">
        <Dossier listing={focus} home={home}/>
        {shortKey&&<button type="button" className="mx-secondary" aria-pressed={shortlist.includes(playerKey(focus.player))}
          onClick={()=>mark(playerKey(focus.player))}>{shortlist.includes(playerKey(focus.player))?'取消关注':'加入关注清单'}</button>}
        {(focus.wants || focus.listed) && <div className="mx-ai-board" aria-label="球员转会意向">
          {focus.wants && <div>想离队 · {departureReasons[requestFor(state.transferMarket,focus.player)!.reason]}</div>}
          {focus.listed && <strong>已挂牌 · 免非卖品溢价，仍须谈妥个人合同</strong>}
        </div>}
        {focus.seller && <ClubBoard club={focus.seller} offseason={transferWindow(state).offseason}/>}
        {bidding && <section className="mx-ai-board" data-testid="free-auction" aria-label="到期自由人竞价">
          <header><strong>合同到期 · {clubName(bidding.origin)}</strong><b>{bidding.bids.length} 份报价</b></header>
          {bidding.bids.map(b=><div key={b.club}>{clubName(b.club)}　年薪 {money(b.salary)}</div>)}
          <div>{bidding.bids.length ? '年薪至少匹配最高报价，仍须球员同意。' : '暂未收到其他俱乐部报价。'}收窗前可免签。</div>
        </section>}
        <div className="mx-trade">
          <div><span>参考身价</span><strong>{money(focus.value)}</strong></div>
          <button className="mx-primary" disabled={disabled||!!(focus.seller&&crossTeamLock(state))||(!talk&&!!crisisBlock)}
            aria-describedby={crisis?'mx-crisis-eligibility':undefined} onClick={() => enter(focus)}>
            {!talk ? '进入谈判室' : pending?.player.id === focus.player.id ? '返回谈判室' : '处理暂存谈判'}
            <ArrowRight size={17}/>
          </button>
        </div>
        {crisis&&<p className="mx-tip" id="mx-crisis-eligibility">{crisisBlock||crisisContractNotice}</p>}
      </aside>}
    </div>
  </>;
}
