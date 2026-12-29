import { useMemo, useState } from 'react';
import { MAPS_BY_ID } from '../../data/maps';
import { decodeReview, REVIEW_TIERS, type ReviewRound } from '../../engine/MatchReviewTelemetry';
import { metric } from '../../store/matchReports';
import { useCareerStore } from '../../store';
import type { MatchReport, ReportPlayer, TeamSide } from '../../types';
import { sameClub } from '../../store/chronicleFacts';
import type { ReviewScrim, ReviewDestination } from './MatchReportDialog';
import './deep-review.css';

const color={A:'#58ded3',B:'#ff947c'};
type Mode='kill'|'first'|'death';
type Side=TeamSide|'all';
type Phase='all'|'atk'|'def';
type ReviewedMap={rows:ReviewRound[];ids:Set<string>};
const seq=['A','B'] as const;

export function timeoutReviews(rows:ReviewRound[]){
  const names={FAKE_WEAK:'假打转弱侧',ANTI_ECO_PROTOCOL:'热点重防',CLUTCH_COMPOSURE:'稳住队内心态',UTILITY_SYNC:'慢控双路夹击',PISTOL_EXECUTE_BOOST:'铁血回防纪律'};
  return rows.flatMap(r=>(r.orders??[]).map(o=>{
    const rate=(from:number)=>{
      const sample=rows.filter(q=>q.n>=from&&q.n<from+3);
      const wins=sample.filter(q=>q.winner===o.side).length;
      return sample.length?Math.round(100*wins/sample.length)+'%（'+wins+'/'+sample.length+'）':'无样本';
    };
    return {n:r.n,during:o.duringRound,side:o.side,label:(o.delegated?'主教练':'手动')+' · '+names[o.buff],before:rate(r.n-3),after:rate(r.n+Number(!!o.duringRound))};
  }));
}

export function moments(rows:ReviewRound[], team:(s:TeamSide)=>string){
  const out:Array<[number,string]>=[], keys=new Set<string>();
  const add=(n:number,t:string,k:string)=>{if(!keys.has(k)){keys.add(k);out.push([n,t]);}};
  let streak=0, last:ReviewRound|undefined, lead=0, max=0,min=0;
  for(const r of rows){
    streak=last?.winner===r.winner&&last.n+1===r.n?streak+1:1;
    if(streak===3)add(r.n,team(r.winner)+' 连赢三回合','streak'+r.n);
    const win=Number(r.winner==='B');
    if(r.tiers[win]===2&&r.tiers[1-win]===5)add(r.n,team(r.winner)+' ECO 掀翻长枪局','eco'+win);
    for(const [i,t] of seq.entries()){
      const old=last?.equipment[i],cur=r.equipment[i];
      if(r.n!==13&&last?.n===r.n-1&&old!=null&&cur!=null&&old>=14000&&cur<old*.55&&r.tiers[i]===2)
        add(r.n,team(t)+' 装备价值由 '+old+' 降至 '+cur,'econ'+t);
    }
    lead+=r.winner==='A'?1:-1;
    if(rows[0]?.n===1&&r.n===rows.length&&r===rows[rows.length-1]&&((lead>0&&min<=-4)||(lead<0&&max>=4)))
      add(r.n,team(lead>0?'A':'B')+' 曾落后至少四分，最终逆转','comeback');
    min=Math.min(min,lead);max=Math.max(max,lead);last=r;
  }
  return out.slice(0,8);
}

export function binsFor(rows:ReviewRound[],mode:Mode,side:Side,phase:Phase,id:string){
  const bins=new Map<string,{x:number;y:number;n:number;side:TeamSide}>();
  for(const r of rows)for(const k of r.kills){
    if(mode!=='kill'&&!k.first)continue;
    const [actor,t]=mode==='death'?k.victim:k.killer, p=mode==='death'?k.dead:k.shot;
    if(!p||(side!=='all'&&t!==side)||(id&&actor!==id)||(phase!=='all'&&(t===r.attack)!==(phase==='atk')))continue;
    const key=[t,Math.floor(p.x/40),Math.floor(p.y/40)].join(':');
    const b=bins.get(key);
    if(!b)bins.set(key,{...p,n:1,side:t});
    else{b.x=(b.x*b.n+p.x)/(b.n+1);b.y=(b.y*b.n+p.y)/(b.n+1);b.n++;}
  }
  return [...bins.values()].sort((a,b)=>b.n-a.n);
}

export function axes(p:ReportPlayer,maps:ReviewedMap[]){
  const read=(k:Parameters<typeof metric>[1],scale=1)=>{const v=metric(p,k);return v===undefined?null:v*scale;};
  const n=p[3], d=read('deaths');
  const eco=maps.filter(m=>m.ids.has(p[0])).flatMap(m=>m.rows.filter(r=>r.tiers[Number(p[2]==='B')]===2));
  return [
    ['火力输出',read('damageDealt',1/n),220,' ADR'],
    ['首杀突破',read('firstKills',100/n),30,'% 回合首杀'],
    ['残局贡献',read('clutchesWon'),5,' 次残局取胜'],
    ['协同助攻',read('assists',100/n),60,' / 百回合'],
    ['经济局效率',eco.length?eco.reduce((sum,r)=>sum+r.kills.filter(k=>k.killer[0]===p[0]).length,0)/eco.length:null,1.25,' 击杀 / ECO 回合'],
    ['存活稳定度',d===null?null:100*Math.max(0,1-d/n),100,'% 存活率'],
  ] as const;
}

const radial=(i:number,f=1)=>{const a=i*Math.PI/3-Math.PI/2;return [100+74*f*Math.cos(a),100+74*f*Math.sin(a)] as const;};
const poly=(fs:number[])=>fs.map((f,i)=>radial(i,f).join(',')).join(' ');
// Compare actual map score margins from the managed team's perspective.
export function reviewScrimTarget(report:MatchReport,own:'A'|'B'|null):ReviewScrim|undefined {
  if(!own)return;
  const worst=report.maps.reduce<{map:ReviewScrim['map'];gap:number}|undefined>((best,[key,a,b])=>{
    const gap=own==='A'?b-a:a-b;
    return key&&MAPS_BY_ID[key]&&(!best||gap>best.gap)?{map:key,gap}:best;
  },undefined);
  if(worst)return {opponentId:(own==='A'?report.teamB:report.teamA).id,map:worst.map};
}

export function DeepMatchReview({report,onGo}:{report:MatchReport;onGo:(to:ReviewDestination,seed?:ReviewScrim)=>void}){
  const current=useCareerStore(s=>s.userTeamId), ownId=report.userTeamId??current;
  const own=ownId&&sameClub(ownId,report.teamA.id)?'A':ownId&&sameClub(ownId,report.teamB.id)?'B':null;
  const focus=reviewScrimTarget(report,own);
  const [i,setI]=useState(0),[mode,setMode]=useState<Mode>('kill'),[side,setSide]=useState<Side>('all');
  const [phase,setPhase]=useState<Phase>('all'),[id,setId]=useState(''),[radar,setRadar]=useState(report.players[0]?.[0]??'');
  const player=report.players.find(p=>p[0]===radar);
  const team=(s:TeamSide)=>s==='A'?report.teamA.shortName:report.teamB.shortName;
  const maps=useMemo<ReviewedMap[]>(()=>report.maps.map((_,i)=>{
    const t=report.review?.[i],rows=decodeReview(t);
    return {rows,ids:new Set(rows.length?t?.[0].map(x=>x[0]):[])};
  }),[report]);
  const rows=maps[i]?.rows??[], mid=report.maps[i]?.[0], map=mid?MAPS_BY_ID[mid]:undefined;
  const ev=moments(rows,team), bins=binsFor(rows,mode,side,phase,id);
  const hasPoints=rows.some(r=>r.kills.some(k=>k.shot||k.dead));
  const hasEcon=rows.some(r=>r.equipment.some(e=>e!==null));
  const max=Math.max(20000,...rows.flatMap(r=>r.equipment.map(e=>e??0)));
  const first=rows[0]?.n??1,last=rows[rows.length-1]?.n??1;
  const x=(n:number)=>38+520*(n-first)/Math.max(1,last-first),y=(v:number)=>142-115*v/max;
  const eco=own?rows.filter(r=>r.tiers[Number(own==='B')]===2):[];
  const fd=own?binsFor(rows,'death',own,'all','')[0]:undefined;
  const zone=fd&&map?map.calloutLabels?.slice().sort((a,b)=>Math.hypot(a.position.x-fd.x,a.position.y-fd.y)-Math.hypot(b.position.x-fd.x,b.position.y-fd.y))[0]:undefined;
  const diagnosis=fd&&fd.n>=2&&zone?`本图 ${fd.n} 次首死集中在「${zone.textZh??zone.text}」附近；下次先用信息技能排点，再安排双人补枪。`
    :eco.length?`本图 ECO 输了 ${eco.filter(r=>r.winner!==own).length}/${eco.length} 回合；优先练抱团和交道具，别分散逐个接战。`
    :ev.length?`重点复盘 R${ev[0]![0]}：${ev[0]![1]}。`:'本图回合证据不足，不能判断输赢原因。可用已记录的个人表现辅助复盘。';
  const stats=player?axes(player,maps):[];
  return <div className="deep-review" data-testid="deep-match-review">
    <header className="deep-intro"><div><small>赛后分析 · MATCH REVIEW</small><h3>深度复盘</h3></div>
      {report.maps.length>0&&<label>地图<select aria-label="复盘地图" value={i} onChange={e=>{setI(Number(e.target.value));setId('');}}>
        {report.maps.map(([m,a,b],j)=><option key={j} value={j}>G{j+1} · {m?MAPS_BY_ID[m]?.nameZh??m:'未记录'} · {a}:{b}</option>)}
      </select></label>}
    </header>
    <section className="deep-card" aria-label="战术暂停复盘"><h4>战术暂停 · 本图</h4>
      {rows.some(r=>r.orders?.length)?timeoutReviews(rows).map(t=><p key={t.n+t.side}>
        <b>R{t.n}{t.during?' 局中暂停，下回合起':' 起'} · {team(t.side)} · {t.label}</b>　执行前 {t.before} → 执行后 {t.after}
      </p>):<p className="deep-muted">没有可核实的暂停记录。</p>}
      <small>暂停前后各取最多 3 个完整回合，局中暂停排除当局。仅列实测胜率，样本不跨图。</small>
    </section>
    <div className="deep-grid">
      <section className="deep-card" aria-label="回合经济走势"><h4>回合经济与转折</h4>
        {hasEcon?<><p className="deep-muted">纵轴：购枪后全队装备价值。圆点可悬停，手机可展开逐回合明细。</p>
          <div className="deep-controls">{seq.map(t=><span style={{color:color[t]}} key={t}>● {team(t)}</span>)}</div>
          <svg className="deep-chart" role="img" aria-label="双方每回合装备价值折线图" viewBox="0 0 580 171">
            {[0,.5,1].map(f=><g key={f}><line x1="38" x2="558" y1={y(max*f)} y2={y(max*f)}/><text x="2" y={y(max*f)+4}>{Math.round(max*f/1000)}k</text></g>)}
            {ev.map(([n,t],j)=><line key={j} className="deep-turn" x1={x(n)} x2={x(n)} y1="26" y2="142"><title>{t}</title></line>)}
            {seq.map((t,k)=><g key={t} fill={color[t]}>{rows.map((r,j)=>{
              const v=r.equipment[k], prior=rows[j-1], pv=prior?.equipment[k];
              return v==null?null:<g key={r.n}>{prior?.n===r.n-1&&pv!=null&&<line style={{stroke:color[t]}} strokeWidth="3" x1={x(prior.n)} x2={x(r.n)} y1={y(pv)} y2={y(v)}/>}<circle cx={x(r.n)} cy={y(v)} r="4"><title>{team(t)} R{r.n} · {REVIEW_TIERS[r.tiers[k]??0]} · {v}</title></circle></g>;
            })}</g>)}
            <text x="38" y="161">R{first}</text><text x="558" y="161" textAnchor="end">R{last}</text>
          </svg>
        </>:<p className="deep-muted">历史/快算无回合经济记录，不绘制估算曲线。</p>}
        {rows.length>0&&<details><summary>逐回合明细（{rows.length} 回合）</summary><div className="deep-round">{rows.map(r=><div key={r.n}><b>R{r.n}</b>
          {seq.map((t,j)=><span key={t}>{team(t)} {REVIEW_TIERS[r.tiers[j]??0]}{r.equipment[j]===null?'':' · '+r.equipment[j]}</span>)}<strong>{team(r.winner)} 胜</strong>
        </div>)}</div></details>}
        {ev.length?<ul>{ev.map(([n,t],j)=><li key={j}><b>R{n}</b> {t}</li>)}</ul>:<p className="deep-muted">未记录到符合阈值的关键转折。</p>}
      </section>
      <section className="deep-card" aria-label="击杀点位与热力图"><h4>击杀热力与开局首死</h4>
        {map&&hasPoints?<><div className="deep-controls deep-filters">
          <label>事件<select value={mode} onChange={e=>setMode(e.target.value as Mode)}><option value="kill">全部击杀</option><option value="first">首杀</option><option value="death">首死</option></select></label>
          <label>队伍<select value={side} onChange={e=>{setSide(e.target.value as Side);setId('');}}><option value="all">全部</option>{seq.map(t=><option value={t} key={t}>{own?(own===t?'我队 · ':'对手 · '):''}{team(t)}</option>)}</select></label>
          <label>攻防<select value={phase} onChange={e=>setPhase(e.target.value as Phase)}><option value="all">攻防全部</option><option value="atk">进攻方</option><option value="def">防守方</option></select></label>
          <label>选手<select value={id} onChange={e=>setId(e.target.value)}><option value="">全部选手</option>{report.players.filter(p=>maps[i]?.ids.has(p[0])&&(side==='all'||side===p[2])).map(p=><option key={p[0]} value={p[0]}>{p[1]}</option>)}</select></label>
        </div>
          <svg className="deep-map" viewBox="0 0 1000 1000" aria-label={map.nameZh+'真实击杀点位'} role="img">
            <rect width="1000" height="1000" fill="#172131"/>
            <image href={import.meta.env.BASE_URL+map.assetPath.replace(/^\//,'')} width="1000" height="1000" opacity=".72"/>
            {bins.map((b,j)=><g key={j} fill={color[b.side]}><circle cx={b.x} cy={b.y} r={Math.min(50,21+5*b.n)} opacity=".23"/><circle cx={b.x} cy={b.y} r={Math.min(25,8+b.n*3)} opacity=".86"><title>{team(b.side)}：{b.n} 次</title></circle></g>)}
          </svg>
          <p className="deep-muted">{bins.reduce((n,b)=>n+b.n,0)} 条匹配点位 · {mode==='death'?'阵亡位置':'击杀者位置'} · 大圆表示同区域次数较多。</p>
        </>:<p className="deep-muted">历史/快算无点位记录，不补造坐标。已有统计仍可在战报总览和下方查看。</p>}
      </section>
    </div>
    <section className="deep-card" aria-label="选手六维表现"><h4>本场六维实战</h4>
      {player?<><label>选手<select aria-label="雷达图选手" value={radar} onChange={e=>setRadar(e.target.value)}>{report.players.map(p=><option value={p[0]} key={p[0]}>{team(p[2])} · {p[1]}</option>)}</select></label>
        <div className="deep-player">
          <svg className="deep-radar" viewBox="0 0 200 200" role="img" aria-label={player[1]+'六维雷达图'}>
            {[.25,.5,.75,1].map(f=><polygon key={f} points={poly(Array(6).fill(f))}/>)}
            {stats.map(([name,v,cap],j)=>{const [a,b]=radial(j),[cx,cy]=radial(j,v===null?0:Math.min(1,v/cap));return <g key={name}><line x1="100" y1="100" x2={a} y2={b}/><text x={a} y={b+4} textAnchor="middle">{j+1}</text>{v!==null&&<circle cx={cx} cy={cy} r="4"/>}</g>;})}
            {stats.every(a=>a[1]!==null)&&<polygon className="deep-player-fill" points={poly(stats.map(([,v,m])=>Math.min(1,v!/m)))}/>}
          </svg>
          <ol>{stats.map(([name,v,,u])=><li key={name}><span>{name}</span> <b>{v===null?'—':v.toFixed(1)+u}</b></li>)}</ol>
        </div><p className="deep-muted">各轴按自己的量尺展示，不是选手总评；未记录项显示「—」，不填假值。</p>
      </>:<p className="deep-muted">本场仅记录比分，无选手实战指标。</p>}
    </section>
    <footer className="deep-card"><h4>教练复盘诊断</h4><p>{diagnosis}</p><div className="deep-controls">
      <button type="button" className="circuit-link" onClick={()=>onGo('tactics')}>去战术／图池</button>
      <button type="button" className="circuit-link" onClick={()=>onGo('training')}>去安排训练</button>
      {focus&&<button type="button" className="circuit-link" onClick={()=>onGo('scrim',focus)}>
        约原对手 · {MAPS_BY_ID[focus.map].nameZh}
      </button>}</div>
    </footer>
  </div>;
}
