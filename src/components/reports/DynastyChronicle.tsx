import { useMemo,useState } from 'react';
import { MAPS_BY_ID } from '../../data';
import { liveMatchScope, useCareerStore } from '../../store';
import { chronicleClub,chronicleHonoree,sameClub,significantAlumni } from '../../store/chronicleFacts';
import { dynastyDigest } from '../../store/dynastyChronicle';
import { rivalries,rivalryScript,storyMatchLabel,type Rival,type StoryMatch } from '../../store/rivalryIndex';
import { honorScore } from '../../store/playerHonors';
import type { HeadCoach } from '../../engine/HeadCoach';
import type { Team } from '../../types';
import { useCoachDialog } from '../lobby/useCoachDialog';
import { useOpenReport } from './MatchReportDialog';
import './chronicle.css';

type Page='years'|'rivals'|'legends';
function MatchLine({m}:{m:StoryMatch}){
  const state=useCareerStore(),open=useOpenReport();
  const lower=m.report.story?.event==='CHALLENGERS'&&state.grassroots?Object.values(state.challengers?.regions[state.grassroots.region]?.reports??{}).find(r=>r.id===m.report.id&&r.year===m.report.year):undefined;
  const pinned=state.chronicleMarks?.highlights.some(x=>x[0]===chronicleClub(state.userTeamId??'')&&x[1]===m.key);
  const [message,setMessage]=useState('');
  return <li className="chronicle-match">
    <p><b>{m.won?'胜':'负'} {m.score.join(':')} · {m.foeName}</b><small>{storyMatchLabel(m)}</small></p>
    <div className="chronicle-buttons">{open&&<button type="button" className="circuit-link" onClick={()=>open(lower||m.report,true)}>查看战报</button>}
      <button type="button" className="circuit-link" aria-pressed={!!pinned} onClick={()=>setMessage(state.markChronicle({kind:'highlight',key:m.key}).message)}>{pinned?'取消收藏':'收藏高光'}</button></div>
    {message&&<small role="status">{message}</small>}
  </li>;
}
function RivalCard({row,expanded=false}:{row:Rival;expanded?:boolean}){
  const [show,setShow]=useState(expanded);
  const notes=row.moments.length?row.moments:row.recent;
  return <article className="chronicle-rival">
    <header><div><small>{row.title} · 交锋热度 {row.heat}/100</small><h4>{row.name}</h4></div><strong>{row.wins} 胜 {row.losses} 负</strong></header>
    <meter min="0" max="100" value={row.heat} aria-label={row.name+' 宿敌热度'}/>
    <p className="chronicle-muted">跨度 {row.years} 个有据赛季 · 国际决赛 {row.internationalFinals} 次 · 决赛/淘汰战 {row.eliminations} 场</p>
    <button type="button" className="circuit-link" aria-expanded={show} onClick={()=>setShow(!show)}>{show?'收起交锋节点':'查看关键交锋'}</button>
    {show&&<ul>{notes.map(m=><MatchLine key={m.key} m={m}/>)}</ul>}
  </article>;
}
export function RivalryBrief({home,foe,compact}:{home:Team;foe:Team;compact?:boolean}){
  const state=useCareerStore();
  const [prepNote,setPrepNote]=useState('');
  const script=useMemo(()=>rivalryScript(state,home.id,foe.id),[home.id,foe.id,state.matchReports,state.playerHonors,state.seasonYear]);
  const reunion=significantAlumni(foe.roster,home.id,state.seasonYear,state.playerHonors);
  if(compact&&!script&&!reunion.length)return null;
  const applyPrep=()=>{
    if(!script)return;
    const scope=liveMatchScope(state);
    try {
      if(script.prepKind==='review_loss_map' && script.lossMapId){
        localStorage.setItem('scrim-focus:'+scope,script.lossMapId);
        setPrepNote(`已将失利图「${MAPS_BY_ID[script.lossMapId].nameZh}」设为约练重点`);
      } else {
        localStorage.setItem('bp-rivalry-tilt:'+scope,foe.id);
        setPrepNote('已标记新战术路线倾向：进入 BP 时重点比对路线 B 主动换图');
      }
    } catch {
      setPrepNote('当前环境无法写入本机偏好，仍可手动切换训练或 BP 路线');
    }
  };
  return <div className="chronicle-brief" data-testid="rivalry-detail">
      {script ? <>
        <section className="mb-2 rounded-control border border-amber-400/35 bg-raised p-2.5 text-xs" data-testid="rivalry-script-card">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <strong className="text-ink">{script.headline}</strong>
            <span className="rounded bg-amber-400/20 px-1.5 py-0.5 font-bold text-amber-200">{script.badge}</span>
          </div>
          <p className="mt-1 text-copy">{script.evidence}</p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <button type="button" data-testid="rivalry-prep-btn" className="circuit-link min-h-11 px-3 text-xs" onClick={applyPrep}>
              {script.lossMapId ? `复盘失利图 · ${MAPS_BY_ID[script.lossMapId].nameZh}` : script.prepLabel}
            </button>
            <span className="text-muted">{script.prepHint}</span>
          </div>
          {prepNote && <p role="status" className="mt-1 text-good">{prepNote}</p>}
        </section>
        <RivalCard row={script.rival}/>
      </> : <p className="chronicle-muted">当前存档没有双方的完整比分记录，不编造宿敌恩怨。</p>}
      {!!reunion.length&&<p>旧将重逢：{reunion.join('、')}曾在 {home.shortName} 获得重要荣誉，现列在对方首发。</p>}
  </div>;
}

export function DynastyChronicle({close,legends=false}:{close:()=>void;legends?:boolean}){
  const s=useCareerStore(),team=s.userTeamId?s.teams[s.userTeamId]:undefined;
  const dialog=useCoachDialog();
  const [page,setPage]=useState<Page>(legends?'legends':'years'),[picked,setPicked]=useState<number>();
  const [rival,setRival]=useState(''),[person,setPerson]=useState(''),[shirt,setShirt]=useState('07');
  const [feedback,setFeedback]=useState('');
  const id=team?.id??'',club=chronicleClub(id);
  const d=useMemo(()=>team?dynastyDigest(s,team):undefined,[team,s.matchReports,s.playerHonors,s.championshipHistory,s.seasonYear]);
  const rivalList=useMemo(()=>team?rivalries(s,team.id):[],[team,s.matchReports,s.playerHonors,s.seasonYear]);
  const retired=useMemo(()=>Object.values(s.playerHonors?.players??{}).filter(p=>chronicleHonoree(p,club))
    .sort((a,b)=>honorScore(b,club)-honorScore(a,club)||b.retirement!.year-a.retirement!.year||a.handle.localeCompare(b.handle)),[s.playerHonors,club]);
  const year=d?.eras.find(y=>y.year===picked)??d?.eras[0], selectedRival=rivalList.find(x=>x.id===rival)??rivalList[0];
  const chosen=retired.find(p=>p.id===person)??retired[0];
  const tributes=s.chronicleMarks?.tributes.filter(x=>x[0]===club)??[];
  const pinned=new Set(s.chronicleMarks?.highlights.filter(x=>x[0]===club).map(x=>x[1])??[]);
  const goldenRoster=d?.golden?Object.values(s.playerHonors?.players??{}).flatMap(p=>{
    const a=p.awards.find(a=>a.year===d.golden?.year&&sameClub(a.club.id,club)&&['champions','masters','regional','fmvp'].includes(a.kind));
    return a?[a.handle]:[];
  }).slice(0,12):[];
  const activeCoach=team?.headCoach;
  const archiveCoaches=[...new Set(d?.cups.flatMap(c=>{
    const coach=c.match?.report.story?.coach;return coach?[c.year+' '+coach[1]]:[];
  })??[])].reverse();
  const coachIds=new Set<string>([...(s.coachOffice?.retired??[]).map(c=>(c as HeadCoach).id),...(activeCoach?[activeCoach.id]:[])]);
  const fmt=(n:number)=>n.toLocaleString('zh-CN');
  const trophyNames={global:'全球冠军',masters:'大师赛冠军',regional:'赛区冠军'};
  return <dialog ref={dialog} className="chronicle-dialog" aria-label="王朝编年史" onCancel={e=>{e.preventDefault();close();}}>
    <header className="chronicle-hero">
      <div><p>家族档案 / DYNASTY CHRONICLE</p><h2>王朝编年史</h2>
        <span>{team?.shortName??'俱乐部'} · {d?.eras.length?`${d.eras[d.eras.length-1]!.year}—${s.seasonYear}`:'尚无完赛记录'}</span></div>
      <button className="circuit-link" type="button" aria-label="关闭王朝编年史" data-dialog-start onClick={close}>关闭</button>
    </header>
    <div className="chronicle-content">
    <nav className="chronicle-buttons" aria-label="编年史栏目">
      {([['years','王朝纪事'],['rivals','动态宿敌'],['legends','传奇致敬']] as const).map(([tab,n])=>
        <button key={tab} type="button" className="circuit-link" aria-pressed={page===tab} onClick={()=>setPage(tab)}>{n}</button>)}
    </nav>
    {!d?<p>开始一份生涯后即可读取编年史。</p>:page==='years'?<>
      <div className="chronicle-stats">
        <div><small>已核实的系列赛</small><b>{fmt(d.rows.length)}</b><span>{d.eras.length} 个有据赛季</span></div>
        <div><small>队史最长连胜</small><b>{d.best.length} 场</b><span>{d.best.length?`结束于 ${d.best[d.best.length-1]!.report.year}`:'未记录'}</span></div>
        <div><small>首座国际奖杯</small><b>{d.firstInternational?.year??'—'}</b><span>{d.firstInternational?.event??'未找到夺冠证据'}</span></div>
      </div>
      <div className="chronicle-year">
        <label>回看赛季<select aria-label="回看赛季" value={year?.year??''} onChange={e=>setPicked(Number(e.target.value))}>
          {d.eras.map(y=><option key={y.year} value={y.year}>{y.year} 赛季</option>)}
        </select></label>
        {year?<><h3>{year.year} 年 · {year.wins} 胜 {year.matches-year.wins} 负</h3>
          {year.cups.length?<ul>{year.cups.map(c=><li key={c.event}>{trophyNames[c.level]} · {c.event}</li>)}</ul>:<p className="chronicle-muted">本季未找到可核实的夺冠记录。</p>}
          {!!year.loss&&<><h4>本季关键失利</h4><ul><MatchLine m={year.loss}/></ul></>}
          <p className="chronicle-muted">跨年后仍按队史身份连接旧队名 ID；所有数字只统计存档可核实的战绩。</p>
        </>:<p>完成第一场正式赛后，这里会出现赛季纪事。</p>}
      </div>
      <div className="chronicle-grid">
        <section className="chronicle-block"><h3>黄金一代与队史核心</h3>
          {d.golden?<p>{d.golden.year} 年留下 {d.golden.cups.length} 座有据奖杯。{goldenRoster.length?'冠军与 FMVP 荣誉中的阵容：'+[...new Set(goldenRoster)].join('、')+'。':''}</p>
            :<p className="chronicle-muted">未找到可确定黄金一代的冠军资料。</p>}
          {d.core.length>0&&<p>队史获奖核心：{d.core.map(p=>p.handle).join('、')}。</p>}
          <h4>功勋名帅</h4>
          {archiveCoaches.length?<p>{archiveCoaches.slice(0,6).join(' · ')}</p>:<p className="chronicle-muted">旧比赛未保留主教练快照，不推测历史名帅。</p>}
          {activeCoach&&<p className="chronicle-muted">现任主教练：{activeCoach.name}</p>}
        </section>
        <section className="chronicle-block"><h3>青训到世界冠军</h3>
          {d.youth.length?<ul>{d.youth.map(x=><li key={x.match.key+':'+x.handle}>{x.year} · {x.handle} · 有据参加夺冠决赛</li>)}</ul>
            :<p className="chronicle-muted">暂未找到同队青训与全球冠军决赛出场都可核实的记录。</p>}
          {d.pain&&<><h4>队史关键失利</h4><ul><MatchLine m={d.pain}/></ul></>}
        </section>
      </div>
    </>:page==='rivals'?<>
      <header className="chronicle-section-title"><h3>动态宿敌</h3><p>热度看交锋密度、近年恩怨、决赛和淘汰轮次；不改变比赛胜率。</p></header>
      {selectedRival?<><label>对手档案<select aria-label="对手档案" value={selectedRival.id} onChange={e=>setRival(e.target.value)}>
        {rivalList.map(r=><option key={r.id} value={r.id}>{r.name} · {r.title} · {r.heat}/100</option>)}</select></label>
        <RivalCard key={selectedRival.id} row={selectedRival} expanded/></>:<p>暂无可核实的对手交锋。</p>}
    </>:<>
      <header className="chronicle-section-title"><h3>传奇致敬</h3><p>纪念球衣和选手 ID，不占现役名单，也不影响赛果。</p></header>
      {chosen?<div className="chronicle-tribute-form">
        <label>退役选手<select aria-label="退役选手" value={chosen.id} onChange={e=>{setPerson(e.target.value);setFeedback('');}}>
          {retired.map(p=><option value={p.id} key={p.id}>{p.handle} · {p.retirement?.year} 退役</option>)}
        </select></label>
        <label>纪念号码<input aria-label="纪念号码" inputMode="numeric" value={shirt}
          onChange={e=>setShirt(e.target.value.replace(/[^0-9]/g,'').slice(0,2))}/></label>
        <button className="circuit-cta" type="button" disabled={!shirt}
          onClick={()=>setFeedback(s.markChronicle({kind:'honor',person:chosen.id,shirt:Number(shirt)}).message)}>点亮传奇致敬</button>
      </div>:<p>还没有带本队履历的退役选手。</p>}
      {feedback&&<p role="status">{feedback}</p>}
      {tributes.length>0&&<div className="chronicle-grid">
        {tributes.map(([,key,num,at])=>{
          const p=s.playerHonors?.players[key];if(!p)return null;
          return <section className="chronicle-jersey" key={key}><span>{String(num).padStart(2,'0')}</span>
            <div><h4>{p.handle}</h4><small>{at} 年点亮 · ID 纪念 {key}</small>
            {coachIds.has('coach-retired:'+key)&&<p>传奇已进入退役教练名册</p>}
            <button className="circuit-link" type="button"
              onClick={()=>setFeedback(s.markChronicle({kind:'honor',person:key,shirt:null}).message)}>取消致敬</button></div>
          </section>;
        })}
      </div>}
      <section className="chronicle-block"><h3>代表战高光</h3>
        {pinned.size?<ul>{d.rows.filter(r=>pinned.has(r.key)).reverse().map(m=><MatchLine key={m.key} m={m}/>)}</ul>
          :<p className="chronicle-muted">在王朝纪事或宿敌档案内收藏真实战报后，会显示在这里。</p>}
      </section>
    </>}
    </div>
  </dialog>;
}
