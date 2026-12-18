import { useState } from 'react';
import { AGENT_CATALOG, AGENT_META_BY_ID } from '../../data/agentCatalog';
import { agentStudyRoster, agentStudyValue, AGENT_POOL_CAP } from '../../store/agentStudy';
import { useCareerStore } from '../../store';

export function AgentTraining(){
  const s=useCareerStore(),players=agentStudyRoster(s);
  const [pid,selectPlayer]=useState(''),[aid,selectAgent]=useState(''),[replace,setReplace]=useState('');
  const [notice,say]=useState('');
  const p=players.find(row=>row.id===pid)??players[0];
  if(!p)return null;
  const options=AGENT_CATALOG.filter(a=>!p.agentPool.includes(a.id));
  const agent=options.find(a=>a.id===aid)??options[0];
  const points=agent?agentStudyValue(p,agent.id):0;
  const full=p.agentPool.length>=AGENT_POOL_CAP;
  const locked=s.phase==='COMPLETED'||!!(s.preparation||s.activeLiveMatch||s.activeChallengersMatch);
  const after=points>=66;
  return <details className="circuit-panel my-3 min-w-0 p-3 text-copy">
    <summary className="cursor-pointer font-bold text-ink">特工特训</summary>
    <div className="space-y-2 pt-3">
      <p className="text-caption">1 点训练点 = 34% 熟练度，正式比赛每打完一张图 +20%。熟练度满 100% 后学会，最多 6 个绝活。</p>
      <p className="text-caption">本轮训练点：{s.scrimQuota.remainingThisWeek} / {s.scrimQuota.maxPerWeek}</p>
      <div className="grid min-w-0 gap-2 sm:grid-cols-2">
        <label className="grid min-w-0 gap-1">特训选手
          <select className="min-h-11 min-w-0 rounded-control border border-rule bg-panel px-2" value={p.id}
            onChange={e=>{selectPlayer(e.target.value);selectAgent('');setReplace('');say('');}}>
            {players.map(row=><option key={row.id} value={row.id}>{row.handle}{s.youthAcademy.players.some(p=>p.id===row.id)?' · 青训':''}</option>)}
          </select>
        </label>
        <label className="grid min-w-0 gap-1">尚未掌握的特工
          <select className="min-h-11 min-w-0 rounded-control border border-rule bg-panel px-2" value={agent?.id??''}
            onChange={e=>{selectAgent(e.target.value);setReplace('');say('');}}>
            {options.map(a=><option value={a.id} key={a.id}>{a.nameZh} · {agentStudyValue(p,a.id)}%</option>)}
          </select>
        </label>
      </div>
      <p className="text-caption">绝活 {p.agentPool.length}/{AGENT_POOL_CAP}：{p.agentPool.map(id=>AGENT_META_BY_ID[id]?.nameZh??id).join('、')}</p>
      {agent&&<p data-testid="agent-study-progress">{agent.nameZh}熟练度：{points}%</p>}
      {full&&<p className="text-caption text-warn">绝活位已满；进度可保留在 100%，不替换就不会移除旧绝活。</p>}
      {p.agentPool.length===AGENT_POOL_CAP && after && <label className="grid max-w-sm gap-1">替换旧绝活（可选）
        <select className="min-h-11 min-w-0 rounded-control border border-rule bg-panel px-2" value={replace}
          onChange={e=>setReplace(e.target.value)}>
          <option value="">先不替换</option>
          {p.agentPool.map(id=><option value={id} key={id}>{AGENT_META_BY_ID[id]?.nameZh??id}</option>)}
        </select>
      </label>}
      <button type="button" className="circuit-cta min-h-11 px-3 disabled:opacity-50" disabled={!agent||locked||
        (points===100 ? full&&!replace : s.scrimQuota.remainingThisWeek<1)} onClick={()=>{
          if(!agent)return;
          const result=s.trainAgent(p.id,agent.id,replace||undefined);say(result.message);
          if(result.ok)setReplace('');
        }}>{points===100?'确认掌握 · 不额外扣点':'开始特训 · 消耗 1 点'}</button>
      {locked&&<p className="text-caption text-warn">备战、实况或赛季结束后暂不能特训。</p>}
      <p role="status" className="text-caption">{notice}</p>
    </div>
  </details>;
}

export function GenerationalBadge({player}:{player:{generationalProdigy?:true}}){
  return player.generationalProdigy===true?<span className="inline-block rounded-control border border-warn px-2 py-0.5 text-caption font-bold text-warn">世代天才</span>:null;
}
