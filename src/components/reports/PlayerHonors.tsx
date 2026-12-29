import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Award, Crown, Landmark, Medal, Trophy, X } from 'lucide-react';
import { REGION_IDS } from '../../data/regions';
import { internationalAwardLabel } from '../../data/eras/internationalVenues';
import { clubKey } from '../../store/dynasty';
import { playerKey } from '../../store/playerRegions';
import { ANNUAL_KINDS, CLUB_HALL_MIN, HALL_MIN, HONOR_NAMES, POSITION_NAMES, honorScore,
  isHallMember } from '../../store/playerHonors';
import { useCareerStore } from '../../store';
import type { HonorPerson, Player, PlayerHonor, RegionId } from '../../types';
import { PlayerSeasonAcs } from '../clubhouse/PlayerSeasonAcs';
import { PlayerMoraleBadge } from '../clubhouse/MoraleBadges';
import { useCoachDialog } from '../lobby/useCoachDialog';
import { loadPanel, ViewBoundary } from '../loadPanel';
import './honors.css';
import { ChronicleEntry } from './ChronicleEntry';

const HonorNightModal = loadPanel<{ year: number; onClose: () => void; onOpenAwards: (year: number) => void }>(
  () => import('./HonorNightModal').then((m) => m.HonorNightModal),
);

const titleKinds = new Set(['champions','masters','regional']);
const byLatest = (a:PlayerHonor,b:PlayerHonor) => b.year-a.year || b.id.localeCompare(a.id);
const number = (n:number) => n.toLocaleString('zh-CN');
const title = (a:PlayerHonor) => HONOR_NAMES[a.kind]+(a.position?' · '+POSITION_NAMES[a.position]:'');

function HonorTile({award}: {award:PlayerHonor}) {
  const trophy=titleKinds.has(award.kind);
  return <li className="honor-tile" data-honor-kind={award.kind}>
    <span className={trophy?'honor-icon honor-gold':'honor-icon'} aria-hidden="true">
      {trophy?<Trophy size={16}/>:<Medal size={16}/>}
    </span>
    <div><strong>{title(award)}</strong><p>{award.year} · {internationalAwardLabel(award.year,award.event)} · {award.club.shortName}</p></div>
    {award.acs!==undefined?<b>{award.acs.toFixed(1)} <small>ACS</small></b>
      :award.kind==='map30'?<b>{number(award.value??30)} <small>击杀</small></b>:null}
  </li>;
}

function HonorDialog({handle,person,player,onClose}:{handle:string;person?:HonorPerson;player?:Player;onClose:()=>void}) {
  const ref=useCoachDialog();
  const awards=[...(person?.awards??[])].sort(byLatest);
  return <dialog ref={ref} className="honor-dialog" aria-labelledby="honor-cabinet-title" onCancel={e=>{e.preventDefault();onClose();}}>
    <header>
      <div><span><Trophy size={15} aria-hidden="true"/> 生涯履历 · 个人荣誉柜</span><h2 id="honor-cabinet-title">{handle} · 个人荣誉柜</h2>
        {person && <p>{person.retirement ? person.retirement.year+' 退役 · '+person.retirement.club.shortName
          : '最后出场 · '+person.lastClub.shortName}{isHallMember(person) && ' · 联盟名人堂'}</p>}
      </div>
      <button type="button" className="circuit-link honor-close" data-dialog-start
        aria-label="关闭个人荣誉柜" onClick={onClose}><X size={21}/></button>
    </header>
    <div className="honor-body">
      {player&&<div><PlayerSeasonAcs player={player}/><PlayerMoraleBadge playerId={player.id}/></div>}
      <dl className="honor-counts">
        <div><dt>总荣誉</dt><dd>{awards.length}</dd></div>
        <div><dt>冠军</dt><dd>{awards.filter(a=>titleKinds.has(a.kind)).length}</dd></div>
        <div><dt>有据出场</dt><dd>{number(person?.matches??0)}</dd></div>
        <div><dt>记录击杀</dt><dd>{number(person?.kills??0)}</dd></div>
      </dl>
      {awards.length?<ol className="honor-cards">{awards.map(a=><HonorTile key={a.id} award={a}/>)}</ol>
        :<p className="honor-empty">暂无可核实的个人奖项。旧档只有比分或冠军履历时，不会补造个人数据。</p>}
      <p className="honor-footnote">奖项保留获奖时的年份、赛事与战队。快算 ACS 为估算，缺数据不当作 0。</p>
    </div>
  </dialog>;
}

export function PlayerHonorsButton({player}: {player:Player}) {
  const enabled=useCareerStore(s=>!!s.activeSlotId);
  const person=useCareerStore(s=>s.playerHonors?.players[playerKey(player)]);
  const [open,setOpen]=useState(false);
  if (!enabled) return null;
  return <>
    <button type="button" className="circuit-link honor-player-button" aria-label={'查看 '+player.handle+' 的个人荣誉柜'}
      onClick={()=>setOpen(true)}><Medal size={15} aria-hidden="true"/>个人荣誉柜 {person?.awards.length
        ? <b>{person.awards.length}</b>:null}</button>
    {open && <HonorDialog handle={player.handle} person={person} player={player} onClose={()=>setOpen(false)}/>}
  </>;
}

export function CareerAwardsNotice({onOpen}: {onOpen:(year:number)=>void}) {
  const closedYear=useCareerStore(s=>{
    const list=s.playerHonors?.closedYears;
    return list&&list.length?list[list.length-1]:undefined;
  });
  const historyYear=useCareerStore(s=>{
    const h=s.championshipHistory;
    return h.length?h[h.length-1]!.seasonYear:undefined;
  });
  const phase=useCareerStore(s=>s.phase);
  const offseason=useCareerStore(s=>Boolean(s.historical?.dynasty?.offseason));
  const careerId=useCareerStore(s=>s.careerId??s.activeSlotId??'');
  const year=closedYear??(phase==='COMPLETED'||offseason?historyYear:undefined);
  const [nightOpen,setNightOpen]=useState(false);

  // Auto-present Honor Night once upon season completion (always skippable, never mutates career state)
  useEffect(()=>{
    if(year===undefined || (phase!=='COMPLETED' && !offseason)) return;
    const seenKey=`vct:honor-night:${careerId}:${year}`;
    try {
      if(!localStorage.getItem(seenKey)){
        localStorage.setItem(seenKey,'1');
        setNightOpen(true);
      }
    } catch { /* ignore storage unavailable */ }
  },[year,phase,offseason,careerId]);

  if (year===undefined) return null;
  return <section className="mx-auto mt-3 max-w-7xl px-3 md:px-6" aria-label="年度颁奖摘要">
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" className="honor-notice flex-1" onClick={()=>onOpen(year)}>
        <Crown size={18} aria-hidden="true"/><span><strong>{year} 赛季年度颁奖</strong><small>查看赛区 MVP、一阵与最佳新秀</small></span>
        <b>查看颁奖与名人堂</b>
      </button>
      <button type="button" data-testid="open-honor-night"
        className="circuit-cta min-h-11 shrink-0 px-4 text-xs font-black"
        onClick={()=>setNightOpen(true)}>
        进入 {year} 荣誉夜
      </button>
    </div>
    {nightOpen && createPortal(
      <ViewBoundary exit={()=>setNightOpen(false)}>
        <HonorNightModal year={year} onClose={()=>setNightOpen(false)} onOpenAwards={onOpen}/>
      </ViewBoundary>,
      document.body,
    )}
  </section>;
}

export function LeagueHonors({seasonYear,onYear}:{seasonYear?:number;onYear?:(year:number)=>void}={}) {
  const book=useCareerStore(s=>s.playerHonors);
  const managed=useCareerStore(s=>s.userTeamId);
  const managedTeam=useCareerStore(s=>s.userTeamId?s.teams[s.userTeamId]:undefined);
  const people=useMemo(()=>Object.values(book?.players??{}),[book]);
  const years=[...(book?.closedYears??[])].sort((a,b)=>b-a);
  const [picked,setPicked]=useState<number|undefined>();
  const year=seasonYear??picked??years[0];
  const [region,setRegion]=useState<RegionId>(managedTeam?.region??'CN');
  const [hallClub,setHallClub]=useState('');
  const [query,setQuery]=useState('');
  const [showHall,setShowHall]=useState(false);
  const [selection,select]=useState<HonorPerson>();
  const [offset,setOffset]=useState(0);
  const season=people.flatMap(p=>p.awards.filter(a=>a.year===year && a.region===region && ANNUAL_KINDS.has(a.kind))
    .map(a=>({p,a})));
  const kindRank=['regionMvp','firstTeam','rookie'];
  season.sort((a,b)=>kindRank.indexOf(a.a.kind)-kindRank.indexOf(b.a.kind)
    || Object.keys(POSITION_NAMES).indexOf(a.a.position??'')-Object.keys(POSITION_NAMES).indexOf(b.a.position??''));
  const clubs=new Map<string,string>();
  for(const p of people) if (p.retirement) for(const a of p.awards) {
    const id=clubKey(a.club.id);
    if (isHallMember(p,id)) clubs.set(id,a.club.shortName);
  }
  if (managedTeam && managed) clubs.set(clubKey(managed),managedTeam.shortName);
  const needle=query.trim().toLowerCase();
  const hall=people.filter(p=>isHallMember(p,hallClub||undefined) &&
    (!needle || p.handle.toLowerCase().includes(needle)))
    .sort((a,b)=>honorScore(b,hallClub||undefined)-honorScore(a,hallClub||undefined) ||
      b.retirement!.year-a.retirement!.year || a.handle.localeCompare(b.handle));
  const start=Math.min(offset,Math.max(0,Math.floor((hall.length-1)/12)*12));
  return <section className="honor-league circuit-panel" aria-labelledby="honor-league-title">
    <div className="honor-league-head">
      <div><p className="circuit-eyebrow"><Award size={15} aria-hidden="true"/>职业荣誉</p><h2 id="honor-league-title">年度颁奖与名人堂</h2></div>
      <div className="honor-tabs" role="group" aria-label="荣誉栏目">
        <button type="button" aria-pressed={!showHall} className="circuit-link" onClick={()=>setShowHall(false)}>年度颁奖</button>
        <button type="button" aria-pressed={showHall} className="circuit-link" onClick={()=>setShowHall(true)}>名人堂</button>
      </div>
    </div>
    {showHall ? <div className="honor-league-content" role="region" aria-label="联盟与俱乐部名人堂">
      {managed&&<ChronicleEntry legends/>}
      <div className="honor-filters">
        <label>名人堂范围<select value={hallClub} onChange={e=>{setHallClub(e.target.value);setOffset(0);}}>
          <option value="">联盟名人堂</option>
          {[...clubs].sort((a,b)=>a[1].localeCompare(b[1])).map(([id,n])=><option value={id} key={id}>{n} 俱乐部名人堂</option>)}
        </select></label>
        <label>查找退役选手<input type="search" placeholder="输入选手 ID" value={query}
          onChange={e=>{setQuery(e.target.value);setOffset(0);}}/></label>
      </div>
      {hall.length?<ul className="honor-person-grid">{hall.slice(start,start+12).map(p=><li key={p.id}>
        <button type="button" className="honor-person" onClick={()=>select(p)} aria-label={'查看 '+p.handle+' 的退役荣誉柜'}>
          <Landmark size={19} aria-hidden="true"/><span><b>{p.handle}</b><small>{p.retirement!.year} 退役 · {p.retirement!.club.shortName}</small></span>
          <strong>{honorScore(p,hallClub||undefined)} <small>分</small></strong>
        </button>
      </li>)}</ul>:<p className="honor-empty">暂无符合条件的退役选手。</p>}
      {hall.length>12 && <div className="honor-pages">
        <button type="button" className="circuit-link" disabled={!start} onClick={()=>setOffset(start-12)}>上一页</button>
        <span>{start+1}–{Math.min(start+12,hall.length)} / {hall.length}</span>
        <button type="button" className="circuit-link" disabled={start+12>=hall.length} onClick={()=>setOffset(start+12)}>下一页</button>
      </div>}
      <p className="honor-footnote">选手退役后入选。联盟门槛 {HALL_MIN} 分；俱乐部只计在该队获得的 {CLUB_HALL_MIN} 分。
        {' '}全球冠军 8、大师赛 5、赛区冠军或 FMVP 3 分；其余个人奖按奖项计 1–3 分，重复徽章不叠分。</p>
    </div> : <div className="honor-league-content" role="region" aria-label="赛区年度颁奖摘要">
      {year!==undefined && <div className="honor-filters">
        <label>颁奖赛季<select value={year} onChange={e=>(onYear??setPicked)(Number(e.target.value))}>
          {!years.includes(year)&&<option value={year}>{year} · 暂无颁奖</option>}
          {years.map(y=><option key={y}>{y}</option>)}
        </select></label>
        <label>颁奖赛区<select value={region} onChange={e=>setRegion(e.target.value as RegionId)}>
          {REGION_IDS.map(r=><option key={r}>{r}</option>)}
        </select></label>
      </div>}
      {season.length?<ol className="honor-person-grid">{season.map(({p,a})=><li key={p.id+':'+a.id}>
        <button type="button" className="honor-person" onClick={()=>select(p)}
          aria-label={'查看 '+a.handle+' · '+title(a)+' 荣誉'}>
          <Award size={19} aria-hidden="true"/><span><b>{a.handle}</b><small>{title(a)} · {a.club.shortName}</small></span>
          <strong>{a.acs?.toFixed(1)} <small>ACS</small></strong>
        </button>
      </li>)}</ol>:<p className="honor-empty">{years.length?'该赛区没有足够的完整战报，不补发奖项。':'赛季结束后自动颁发赛区 MVP、四位置一阵与最佳新秀。'}</p>}
      <p className="honor-footnote">至少 3 场、60 回合有效数据，手打与快算均计入。年度 MVP 与一阵综合每回合 ACS、胜率、赛区冠军、大师赛、全球冠军及 FMVP；一阵按最常出场位置评选。新秀须档内首次登场且不超过 21 岁。</p>
    </div>}
    {selection && <HonorDialog handle={selection.handle} person={selection} onClose={()=>select(undefined)}/>}
  </section>;
}
