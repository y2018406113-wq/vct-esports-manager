import { LineupCohesion } from './LineupCohesion';
import { sameClub } from '../../store/chronicleFacts';
import type { ReviewScrim } from '../reports/MatchReportDialog';
import { useEffect, useRef, useState } from 'react';
import { AGENTS, AGENTS_BY_ID } from '../../data/agents';
import { MAPS_BY_ID } from '../../data/maps';
import { draftMapLineup } from '../../engine/BPEngine';
import { getScrimPlan, useCareerStore } from '../../store/useCareerStore';
import type { ScrimPlan } from '../../store/scrims';
import { LAB_CALLS, labPartners, labRoster, planLab, type LabArm, type LabCall, type LabReport, type LabRequest } from '../../store/scrimLab';
import { runScrimLab } from '../../store/runScrimLab';
import type { MapId } from '../../types';
import './scrim-lab.css';

const agentName=(a:string)=>AGENTS_BY_ID[a]?.nameZh??a;
const label=(map:MapId)=>MAPS_BY_ID[map]?.nameZh??map;
const pct=(n:number,d:number)=>d?Math.round(n/d*100)+'%':'—';

function Result({r}:{r:LabReport}){
 return <article className="scrim-lab-result" data-testid="scrim-lab-result">
   <h3>对照复盘 · {label(r.map)} · 对阵 {r.foeName}</h3>
   <p className="scrim-lab-note">{r.arms.length===2?'同图、同对手、同初始随机种子；每套只打 1 张图，不是长期胜率。':'正式比赛积分、资金、战绩与首发未改动。'}</p>
   <div className="scrim-lab-grid">{r.results.map((s,i)=><section key={i} aria-label={'方案 '+(i===0?'A':'B')}>
      <header><strong>方案 {i===0?'A':'B'}</strong> <b>{s.score[0]} : {s.score[1]}</b> <span>{LAB_CALLS[r.arms[i]!.call]}</span></header>
      <p className="scrim-lab-note">进攻 {pct(...s.attack)} · 首杀 {s.openings[0]}/{s.openings[1]} · ECO {s.eco[0]}/{s.eco[1]}</p>
      <div className="scrim-lab-table"><table><thead><tr><th scope="col">试阵选手／特工</th><th scope="col">ADR</th><th scope="col">首杀</th><th scope="col">K/D</th></tr></thead>
        <tbody>{s.players.map(([id,h,a,adr,fk,k,d])=><tr key={id}><th scope="row">{h} <small>· {agentName(a)}</small></th><td>{adr.toFixed(1)}</td><td>{fk}</td><td>{k}/{d}</td></tr>)}</tbody>
      </table></div>
      <p className="scrim-lab-note">对手实测：{s.enemy.map(agentName).join(' / ')}。{s.plants.length?'攻方落包点（由多到少）：'+s.plants.join(' / ')+'。':'本图未观察到对手落包。'}</p>
   </section>)}</div>
   {r.results.length===2&&<p className="scrim-lab-note">
     净胜回合差（B−A）：{(r.results[1]!.score[0]-r.results[1]!.score[1])-(r.results[0]!.score[0]-r.results[0]!.score[1])}。
     看首杀及个人 ADR 再定阵，别只看一局比分。
   </p>}
   <p className="scrim-lab-note">若陪练就是本场正式赛对手，且该图已入选，可在赛前 BP 一键采纳；仅同赛段、两周内、同版本且对手阵容未变有效。青训试训不等于已注册。</p>
 </article>;
}
function Planner({plan,reviewScrim}:{plan:ScrimPlan;reviewScrim?:ReviewScrim}){
  const state=useCareerStore();
  const mapList=plan.maps.filter(m=>MAPS_BY_ID[m]&&!MAPS_BY_ID[m].scoreOnly);
  const prior=reviewScrim&&plan.partners.find(t=>sameClub(t.id,reviewScrim.opponentId));
  const usableMap=reviewScrim&&mapList.includes(reviewScrim.map);
  const [map,setMap]=useState(usableMap?reviewScrim?.map:mapList[0]);
  const [partner,setPartner]=useState(prior?.id??plan.opponent?.id??plan.partners[0]?.id??'');
  const [start,setStart]=useState<LabRequest['start']>('attack');
  const [ab,setAb]=useState(state.scrimQuota.remainingThisWeek>=2);
  const starters=plan.team.roster;
  const youth=state.youthAcademy.players.filter(p=>p.teamId===plan.team.id);
  const subs=[...(plan.team.reserves??[]),...youth];
  const [trial,setTrial]=useState(''), [out,setOut]=useState(starters[0]?.id??'');
  const [calls,setCalls]=useState<LabCall[]>(['DEFAULT','AGGRO_INFO']);
  const [agentOverrides,setAgents]=useState<Array<Record<string,string>>>([{},{}]);
  const [busy,setBusy]=useState<number|null>(null),[message,setMessage]=useState('');
  const ticket=useRef(0);
  useEffect(()=>()=>{ticket.current++;},[]);
  if(!map)return <p>本期没有可用的实况地图。</p>;
  const isTrial=(i:number)=>!!trial&&(ab?i===1:i===0);
  const choices=(i:number)=>starters.map(p=>p.id===out&&isTrial(i)?trial:p.id);
  const edits=(i:number)=>labRoster(plan.team,youth,choices(i))??plan.team;
  const arm=(i:number):LabArm=>{
    const t=edits(i),base=draftMapLineup(t,map);
    const agents=Object.fromEntries(t.roster.map(p=>[p.id,agentOverrides[i]?.[p.id]??base[p.id]!]));
    return {ids:t.roster.map(p=>p.id),agents,call:calls[i]??'DEFAULT'};
  };
  const request:LabRequest={token:plan.token,map,partnerId:partner,start,arms:(ab?[0,1]:[0]).map(arm)};
  const valid=planLab(state,plan,request);
  async function run(){
    if(!valid||busy!==null)return;
    const id=++ticket.current;
    setMessage('');setBusy(0);
    try{
      const report=await runScrimLab(valid,request,()=>id!==ticket.current,setBusy);
      if(id!==ticket.current)return;
      setMessage(report&&useCareerStore.getState().commitScrimLab(request,report)?'实验完成。':'条件已变化或未能完整跑完，没有扣训练点。');
    }catch{if(id===ticket.current)setMessage('实验未完成，没有扣训练点。');}
    finally{if(id===ticket.current)setBusy(null);}
  }
  function chooseAgent(i:number,id:string,a:string){
    const before=arm(i).agents, holder=Object.keys(before).find(k=>k!==id&&before[k]===a);
    setAgents(prev=>prev.map((p,j)=>j!==i?p:{...before,[id]:a,...(holder?{[holder]:before[id]!}:{})}));
  }
  return <div className="scrim-lab-plan">
    {reviewScrim&&<p role="status">{prior&&usableMap?'已预填：'+prior.shortName+' · '+label(reviewScrim.map)+'。确认后再开打。':
      '原对手或地图当前不可用；可核对已选方案，再手动改选。'}</p>}
    <p className="scrim-lab-note">实验用独立随机流推进实况引擎。单场 1 点，A/B 对照 2 点；只扣训练点，不加熟练度、不改正式赛结果。</p>
    <fieldset disabled={busy!==null}>
      <div className="scrim-lab-controls">
      <label>指定地图<select aria-label="实验地图" value={map} onChange={e=>{setMap(e.target.value as MapId);setAgents([{},{}]);setCalls(['DEFAULT','AGGRO_INFO']);}}>
        {mapList.map(m=><option key={m} value={m}>{label(m)}</option>)}</select></label>
      <label>约战队伍<select aria-label="约战队伍" value={partner} onChange={e=>setPartner(e.target.value)}>
        {labPartners(state,plan).sort((a,b)=>Number(b.id===plan.opponent?.id)-Number(a.id===plan.opponent?.id)||b.roster.reduce((s,p)=>s+p.rating,0)-a.roster.reduce((s,p)=>s+p.rating,0)).map(t=>
          <option key={t.id} value={t.id}>{t.shortName} · {t.region}{t.id===plan.opponent?.id?' · 下场对手':''}</option>)}</select></label>
      <label>起始半场<select value={start} onChange={e=>{setStart(e.target.value as LabRequest['start']);setCalls(['DEFAULT','AGGRO_INFO']);}}><option value="attack">我方先攻</option><option value="defense">我方先守</option></select></label>
      <label>实验模式<select aria-label="实验模式" value={ab?'ab':'single'} onChange={e=>{setAb(e.target.value==='ab');setAgents([{},{}]);}}><option value="single">单场试训</option>
        <option value="ab" disabled={state.scrimQuota.remainingThisWeek<2}>A/B 对照</option></select></label>
      <label>试训新人<select aria-label="试训新人" value={trial} onChange={e=>{setTrial(e.target.value);setAgents([{},{}]);}}><option value="">不换人</option>
        {subs.map(p=><option key={p.id} value={p.id}>{p.handle} · {youth.some(y=>y.id===p.id)?'青训':'替补'}</option>)}</select></label>
      {trial&&<label>暂替席位<select value={out} onChange={e=>{setOut(e.target.value);setAgents([{},{}]);}}>
        {starters.map(p=><option key={p.id} value={p.id}>{p.handle}</option>)}</select></label>}
      </div>
      <div className="scrim-lab-grid">{request.arms.map((a,i)=><section key={i} aria-label={'编辑方案 '+(i===0?'A':'B')}>
        <h3>方案 {i===0?'A':'B'}{isTrial(i)?' · 新人试训':''}</h3>
        <label>开局打法<select value={a.call} onChange={e=>setCalls(prev=>prev.map((v,j)=>j===i?e.target.value as LabCall:v))}>
          {Object.entries(LAB_CALLS).filter(([k])=>(k!=='EXECUTE_C'||MAPS_BY_ID[map].sites.includes('C'))&&
            (start==='attack'||k==='DEFAULT'||k==='AGGRO_INFO')).map(([k,n])=><option key={k} value={k}>{n}</option>)}</select></label>
        <div className="scrim-lab-agent-list">{edits(i).roster.map(p=><label key={p.id}>{p.handle}<select value={a.agents[p.id]} onChange={e=>chooseAgent(i,p.id,e.target.value)}>
          {AGENTS.map(x=><option key={x.id} value={x.id}>{x.nameZh}{p.agentPool.includes(x.id)?' · 熟练':''}</option>)}</select></label>)}</div>
      </section>)}</div>
    </fieldset>
    {busy===null?<button className="circuit-cta min-h-11" type="button" disabled={!valid} onClick={()=>void run()}>{ab?'开跑 A/B 对照':'开打一张试训图'} · {ab?2:1} 点</button>:
      <button className="circuit-link" type="button" onClick={()=>{ticket.current++;setBusy(null);setMessage('已取消，没有扣训练点。');}}>取消实验</button>}
    {busy!==null&&<p role="status">正在模拟方案 {busy===0?'A':'B'}，可随时取消。</p>}
    {message&&<p role="status">{message}</p>}
  </div>;
}

export function ScrimLab({reviewScrim}:{reviewScrim?:ReviewScrim}={}){
  const state=useCareerStore();
  const prepared=getScrimPlan(state);
  const list=state.scrimQuota.lab??[];
  const [active,setActive]=useState('');
  const target=useRef<HTMLElement>(null);
  useEffect(()=>{
    if(!reviewScrim)return;
    const frame=requestAnimationFrame(()=>target.current?.scrollIntoView({block:'center'}));
    return ()=>cancelAnimationFrame(frame);
  },[reviewScrim]);
  const result=list.find(r=>r.key===active)??list[list.length-1];
  return <section ref={target} className="scrim-lab circuit-panel" aria-label="训练赛与战术实验中心" data-testid="scrim-lab">
    <header className="scrim-lab-header"><div><small>俱乐部赛训 · SCRIM LAB</small><h2>职业训练赛与战术实验中心</h2></div>
      <strong>剩余 {state.scrimQuota.remainingThisWeek} 点</strong></header>
    {state.userTeamId && state.teams[state.userTeamId] && <LineupCohesion team={state.teams[state.userTeamId]!} />}
    <p className="scrim-lab-note">实验与试训不计入首发磨合。请在赛间训练赛确认约练。</p>
    {result&&<><label>实验记录<select aria-label="实验记录" value={result.key} onChange={e=>setActive(e.target.value)}>
      {list.slice().reverse().map(r=><option value={r.key} key={r.key}>{r.year} · {label(r.map)} · {r.foeName}</option>)}</select></label>
      <Result r={result}/></>}
    {'reason' in prepared?<p>{prepared.reason}</p>:state.scrimQuota.remainingThisWeek<1?<p>本期训练点已用完，仍可查看实验复盘。</p>:<Planner key={prepared.token} plan={prepared} reviewScrim={reviewScrim}/>}
  </section>;
}
