import {
  ArrowLeftRight, ArrowUpRight, ChevronLeft, ChevronRight, MessageCircle, Newspaper, Radio, Trophy, X,
} from 'lucide-react';
import { useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { useCareerStore } from '../../store';
import { clubKey } from '../../store/dynasty';
import { LEAGUE_NEWS_META, type LeagueNewsItem } from '../../store/leagueNews';
import { computeStageFate, prioritizeHeadlines } from '../../store/stageFate';
import type { CareerPhase, Team } from '../../types';
import { ClubMark } from './ClubMark';
import { useCoachDialog } from './useCoachDialog';
import './career-news.css';

const TABS = [['all', '全部'], ['transfer', '转会'], ['results', '赛果'], ['mine', '本队']] as const;
type Tab = typeof TABS[number][0];
const EMPTY: LeagueNewsItem[] = [];
const PAGE_SIZE = 12;
const PHASES: Partial<Record<CareerPhase,string>> = {
  KICKOFF:'启点赛', MASTERS_SANTIAGO:'首站大师赛', STAGE_1_REGULAR:'第一赛段', STAGE_1_PLAYOFFS:'第一赛段季后赛',
  MASTERS_LONDON:'第二站大师赛', STAGE_2_REGULAR:'第二赛段', STAGE_2_PLAYOFFS:'第二赛段季后赛',
  CHAMPIONS_SHANGHAI:'全球冠军赛', COMPLETED:'年度结算', OFFSEASON:'休赛期',
};
const SECTOR = {
  transfer: { title: '转会动态', wordmark: 'TRANSFER WIRE', icon: ArrowLeftRight },
  results: { title: '赛事观察', wordmark: 'MATCH DESK', icon: Radio },
  club: { title: '俱乐部观察', wordmark: 'CLUB DESK', icon: Trophy },
};

function when(item: LeagueNewsItem) {
  const phase = item.source.phase && PHASES[item.source.phase];
  return [item.seasonYear+' 赛季', phase, item.source.week && '第 '+item.source.week+' 周'].filter(Boolean).join(' · ');
}

function filterNews(entries: readonly LeagueNewsItem[], tab: Tab, teamId: string | null) {
  if (tab === 'all') return entries;
  if (tab === 'mine') {
    if (!teamId) return [];
    const team = clubKey(teamId);
    return entries.filter(event => event.teamIds.some(id => clubKey(id) === team));
  }
  return entries.filter(event => event.category === tab);
}

function CoverArt({item, teams}: {item: LeagueNewsItem; teams: Record<string, Team>}) {
  const badges = [...new Set(item.teamIds)].slice(0,2).map(id => teams[id]).filter(team => !!team);
  const sector = SECTOR[item.category];
  const Icon = sector.icon;
  return <figure className="news-art" aria-hidden="true">
    <span>{sector.wordmark}</span>
    <div className="news-art-marks">
      {badges.length ? badges.map(team => <ClubMark key={team.id} team={team}/>) : <Icon size={32} strokeWidth={1.5}/>}
    </div>
    <span>{item.seasonYear} <i/> {sector.title}</span>
  </figure>;
}

function Story({item, teams, highlight}: {
  item: LeagueNewsItem; teams: Record<string, Team>; highlight: boolean;
}) {
  const label = LEAGUE_NEWS_META[item.kind].label;
  return <article className="news-story" data-category={item.category} data-kind={item.kind} data-highlight={highlight}>
    <CoverArt item={item} teams={teams}/>
    <div className="news-story-copy">
      <header><span className="news-tag">{label}</span><span>{when(item)}</span></header>
      <h3>{item.title}</h3>
      <p>{item.body}</p>
      {item.community && <blockquote className="news-community">
        <div><MessageCircle size={13} aria-hidden="true"/><strong>虚构社区热评</strong></div>
        <p>{item.community.text}</p>
      </blockquote>}
    </div>
  </article>;
}

function NewsCenter({entries, teamId, selected, close}: {
  entries: readonly LeagueNewsItem[]; teamId: string | null; selected: string | null; close: () => void;
}) {
  const dialog = useCoachDialog();
  const scroll = useRef<HTMLDivElement>(null);
  const uid = useId();
  const [tab, setTab] = useState<Tab>('all');
  const [limit, setLimit] = useState(() => Math.max(PAGE_SIZE, entries.findIndex(item=>item.id===selected)+1));
  const teams = useCareerStore(s => s.teams);
  const visible = useMemo(() => filterNews(entries,tab,teamId),[entries,tab,teamId]);
  const active = TABS.findIndex(([id]) => id === tab);

  useLayoutEffect(() => {
    const panel = scroll.current;
    if (!panel) return;
    panel.scrollTop = tab === 'all' && selected
      ? panel.querySelector<HTMLElement>('[data-highlight=true]')?.offsetTop ?? 0 : 0;
  },[tab,selected]);

  function changeTab(next: Tab) {
    setTab(next);
    setLimit(PAGE_SIZE);
  }

  function moveTab(e: KeyboardEvent<HTMLButtonElement>) {
    let index: number;
    switch (e.key) {
      case 'ArrowRight': index = (active+1) % TABS.length; break;
      case 'ArrowLeft': index = (active+TABS.length-1) % TABS.length; break;
      case 'Home': index = 0; break;
      case 'End': index = TABS.length-1; break;
      default: return;
    }
    e.preventDefault();
    const next = TABS[index]![0];
    changeTab(next);
    document.getElementById(uid+'-'+next)?.focus();
  }

  return <dialog ref={dialog} className="news-center" aria-labelledby={uid+'-title'} aria-describedby={uid+'-disclaimer'}
    onCancel={e => { e.preventDefault(); close(); }}>
    <header className="news-center-head">
      <div>
        <p className="circuit-eyebrow"><Newspaper size={16} aria-hidden="true"/> 生涯新闻台 / LEAGUE WIRE</p>
        <h2 id={uid+'-title'}>VCT 新闻中心</h2>
        <p id={uid+'-disclaimer'}>内容由本存档赛事和经营记录生成。社区热评为虚构，不是现实新闻或真实玩家发言。</p>
      </div>
      <button type="button" className="circuit-link" onClick={close} data-dialog-start aria-label="关闭新闻中心">
        <X size={19} aria-hidden="true"/>
      </button>
    </header>
    <div className="news-center-tools">
      <div role="tablist" aria-label="筛选联盟新闻">
        {TABS.map(([id,label]) => <button type="button" role="tab" key={id} id={uid+'-'+id}
          aria-controls={uid+'-feed'} aria-selected={tab===id} tabIndex={tab===id?0:-1}
          onClick={() => changeTab(id)} onKeyDown={moveTab}>{label}</button>)}
      </div>
      <p aria-live="polite">{visible.length} 条 · 最新在前</p>
    </div>
    <div ref={scroll} className="news-center-feed" role="tabpanel" id={uid+'-feed'} aria-labelledby={uid+'-'+tab} tabIndex={0}>
      {visible.length === 0 ? <div className="news-empty">
        <Newspaper size={21} aria-hidden="true"/>
        <p>{tab === 'all' ? '暂无新闻。打完比赛、完成转会或签赞助后，头条会更新。' :
          tab === 'mine' ? '暂未出现本队新闻。可切换「全部」查看联盟动态。' : '这类新闻暂未出现。'}</p>
      </div> : <>
        <ol className="news-stories">
          {visible.slice(0,limit).map(item => <li key={item.id}>
            <Story item={item} teams={teams} highlight={item.id===selected}/>
          </li>)}
        </ol>
        {limit < visible.length && <button className="circuit-link news-more" type="button" onClick={() => setLimit(limit+PAGE_SIZE)}>
          查看更早新闻 · 还有 {visible.length-limit} 条
        </button>}
      </>}
    </div>
  </dialog>;
}

export function CareerNews() {
  const state = useCareerStore();
  const entries = state.leagueNews ?? EMPTY;
  const teamId = state.userTeamId;
  const reel = useRef<HTMLOListElement>(null);
  const [open,setOpen] = useState<{ selected: string | null } | null>(null);
  const [position,setPosition] = useState({before:false,after:false});
  const phase=state.phase;
  const career=state.careerId;
  const key='vct:read-news:'+career;
  const [seen,mark]=useState<string[]>(()=>{
    try {const list=JSON.parse(localStorage.getItem(key)??'[]'); return Array.isArray(list)?list:[];} catch{return [];}
  });
  const fate=useMemo(()=>computeStageFate(state),[state]);
  const mine=entries.filter(x=>teamId&&x.teamIds.some(id=>clubKey(id)===clubKey(teamId)));
  const result=mine.find(x=>x.kind==='result');
  const milestone=mine.find(x=>!seen.includes(x.id)&&(
    x.kind==='chronicle'||x.kind==='honor'||x.kind==='hall-of-fame'||x.kind==='rivalry'||
    (x.kind==='result'&&x.source.phase&&x.source.phase!==phase)));
  const latest=useMemo(()=>prioritizeHeadlines(entries,teamId,seen,5),[entries,teamId,seen]);
  function read(item:LeagueNewsItem){
    setOpen({selected:item.id});
    const list=[item.id,...seen.filter(id=>id!==item.id)].slice(0,80);
    mark(list);
    try {localStorage.setItem(key,JSON.stringify(list));} catch { /* Session only. */ }
  }

  useLayoutEffect(() => {
    const node = reel.current;
    if (!node) return;
    const update = () => {
      const before = node.scrollLeft > 1;
      const after = node.scrollLeft+node.clientWidth < node.scrollWidth-1;
      setPosition(old => old.before === before && old.after === after ? old : {before,after});
    };
    node.scrollLeft = 0;
    update();
    const resize = new ResizeObserver(update);
    resize.observe(node);
    node.addEventListener('scroll',update,{passive:true});
    return () => {resize.disconnect();node.removeEventListener('scroll',update);};
  },[entries]);

  function scrollHeadlines(direction: number) {
    const node = reel.current;
    if (node) node.scrollBy({
      left: direction*node.clientWidth*.8,
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    });
  }

  return <section className="career-news" aria-label="联盟头条">
    <header>
      <h2><span aria-hidden="true"/><Newspaper size={15} aria-hidden="true"/> 联盟头条</h2>
      <button type="button" className="circuit-link news-open" aria-haspopup="dialog" onClick={() => setOpen({ selected:null })}>
        新闻中心 <ArrowUpRight size={14} aria-hidden="true"/>
      </button>
    </header>
    {fate ? (
      <p className="stage-outcome px-3 py-2 text-sm text-good" data-testid="stage-fate-banner" data-fate={fate.kind}>
        <strong>[{fate.badge}]</strong> {fate.headline} · {fate.nextGoal}
      </p>
    ) : result && result.source.phase && result.source.phase!==phase && <p className="stage-outcome px-3 py-2 text-sm text-good">
      {PHASES[result.source.phase]} · {result.title}　{phase==='COMPLETED'?'下一步 · 回顾年度成绩，准备续约':'下一目标 · 核对'+(PHASES[phase]??'新阶段')+'资格与赛程'}
    </p>}
    {latest.length ? <div className="news-reel">
      <ol ref={reel} aria-label="最新联盟新闻">
        {latest.map(item => <li key={item.id} data-category={item.category}>
          <button type="button" className="news-scan" aria-haspopup="dialog" title={item.title}
            onClick={() => read(item)}>
            <span className="news-tag">{item===milestone?'我队 · 未读 ':''}{LEAGUE_NEWS_META[item.kind].label}</span>
            <strong>{item.title}</strong>
          </button>
        </li>)}
      </ol>
      <div className="news-arrows" role="group" aria-label="滚动联盟头条">
        <button type="button" aria-label="上一条头条" disabled={!position.before} onClick={() => scrollHeadlines(-1)}><ChevronLeft size={17}/></button>
        <button type="button" aria-label="下一条头条" disabled={!position.after} onClick={() => scrollHeadlines(1)}><ChevronRight size={17}/></button>
      </div>
    </div> : <p className="news-placeholder">比赛、转会与俱乐部大事会出现在这里。</p>}
    {open && createPortal(<NewsCenter entries={entries} teamId={teamId} selected={open.selected} close={() => setOpen(null)}/>,document.body)}
  </section>;
}
