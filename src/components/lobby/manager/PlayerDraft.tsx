import { Download } from 'lucide-react';
import { useState, type ComponentType } from 'react';
import { computeLegacyPlayerRating, REGION_IDS, TRAIT_DEFINITIONS, TRAIT_IDS } from '../../../data';
import { AGENT_CATALOG } from '../../../data/agentCatalog';
import type { PlayerRole, PlayerTraitId, RegionId } from '../../../types';
import { playerRoleLabel } from '../TransferMarket';
import { attributes } from './market';

const axes = [...attributes, ['leadership','指挥']] as const;
const rookie = {aim:78,gameSense:78,clutch:76,utility:79,composure:77,leadership:76};
const star = {aim:95,gameSense:90,clutch:91,utility:86,composure:92,leadership:87};
type Draft = typeof rookie & {
  handle:string; originRegion:RegionId; nationality:string; age:number; role:PlayerRole;
  agentPool:string[]; traits:PlayerTraitId[];
};
const initial: Draft = { ...rookie, handle:'', originRegion:'CN', nationality:'CN', age:18, role:'Duelist',
  agentPool:['jett','raze','neon'], traits:['entry_aggro'] };

function point(i:number, r:number) {
  const angle = (i / 3 - .5) * Math.PI;
  return [160 + r * Math.cos(angle), 138 + r * Math.sin(angle)];
}

function RatingChart({ draft }: {draft:Draft}) {
  const points = axes.map(([k],i) => point(i,draft[k]));
  return <svg viewBox="0 0 320 276" role="img" aria-label="选手六维能力雷达图" className="mx-chart">
    {[20,40,60,80,100].map(r => <polygon key={r} points={axes.map((_,i) => point(i,r)).join(' ')}
      fill="#72e5c504" stroke="#34485e"/>)}
    {axes.map(([k,label],i) => {
      const [x,y] = point(i,100), [tx,ty] = point(i,124);
      return <g key={k}><line x1="160" y1="138" x2={x} y2={y} stroke="#40566a"/>
        <text x={tx} y={ty} fill="#e5edf6" fontSize="13" fontWeight="650" dominantBaseline="middle" textAnchor="middle">
          {label} {draft[k]}</text></g>;
    })}
    <polygon points={points.join(' ')} fill="#70e4bd3b" stroke="var(--color-good)" strokeWidth="2.5"/>
    {points.map(([x,y],i) => <circle key={i} cx={x} cy={y} r="3.5" fill="white"/>)}
  </svg>;
}

function toggle<T>(list:T[], item:T) {
  return list.includes(item) ? list.filter(val => val !== item) : [...list,item];
}

// Standalone controls can export a local draft, never silently append an
// ineligible player to an old career or save a draft as a completed signing.
export function PlayerDraft({ Creator }: {Creator?: ComponentType<{ initialDraft?: Draft }>}) {
  const [draft, edit] = useState(initial);
  const [preset, choose] = useState('均衡新秀');
  const set = (fields:Partial<Draft>) => edit({...draft,...fields});
  const valid = /^[\p{L}\p{N}_.-]{1,16}$/u.test(draft.handle) && draft.nationality.trim()
    && Number.isInteger(draft.age) && draft.age >= 16 && draft.age <= 45;
  return <div className="mx-grid mx-create">
    <section className="mx-panel mx-form">
      <div className="mx-top">
        <h2>自创选手</h2>
        <div className="mx-pills" role="group" aria-label="属性模板">
          {['均衡新秀','明星即战力','自定义自由捏人'].map((item,i) => <button key={item} aria-pressed={preset===item}
            onClick={() => {choose(item); if (i !== 2) set(i ? star : rookie);}}>{item}</button>)}
        </div>
      </div>
      <div className="mx-fields mx-bio">
        <label>选手 ID<input autoComplete="off" value={draft.handle} maxLength={16} placeholder="1–16 位" onChange={e => set({handle:e.target.value})}/></label>
        <label>所属赛区<select value={draft.originRegion} onChange={e => set({originRegion:e.target.value as RegionId})}>
          {REGION_IDS.map(r => <option key={r}>{r}</option>)}</select></label>
        <label>国籍<input value={draft.nationality} maxLength={24} onChange={e => set({nationality:e.target.value})}/></label>
        <label>年龄<input type="number" min={16} max={45} value={draft.age || ''} onChange={e => set({age:Number(e.target.value)})}/></label>
        <label>定位<select value={draft.role} onChange={e => set({role:e.target.value as PlayerRole})}>
          {Object.entries(playerRoleLabel).map(([k,n]) => <option key={k} value={k}>{n}</option>)}</select></label>
      </div>
      <h3>六维属性 <small>指挥影响临场决策，不计入 OVR</small></h3>
      <div className="mx-six">{axes.map(([k,name]) => <label key={k}>{name}
        <input type="range" min={50} max={99} aria-label={name} value={draft[k]}
          onChange={e => { choose('自定义自由捏人'); set({[k]:Number(e.target.value)}); }}/>
        <b>{draft[k]}</b></label>)}</div>
      <h3>英雄池 <small>首位为招牌，可多选</small></h3>
      <div className="mx-choices">
        {AGENT_CATALOG.map(a => <button key={a.id} aria-pressed={draft.agentPool.includes(a.id)}
          disabled={draft.agentPool.length === 1 && a.id === draft.agentPool[0]}
          onClick={() => set({agentPool:toggle(draft.agentPool,a.id)})}>
          <img alt="" width="18" height="18" src={a.iconPath}/>{a.nameZh}</button>)}
      </div>
      <h3>特质 <small>选择 1–2 个</small></h3>
      <div className="mx-choices">
        {TRAIT_IDS.map(t => <button key={t} title={TRAIT_DEFINITIONS[t].description}
          disabled={draft.traits.includes(t) ? draft.traits.length===1 : draft.traits.length===2}
          aria-pressed={draft.traits.includes(t)} onClick={() => set({traits:toggle(draft.traits,t)})}>{TRAIT_DEFINITIONS[t].name}</button>)}
      </div>
    </section>
    <aside className="mx-panel mx-draft">
      <div className="mx-top">
        <div><p className="mx-eyebrow">{draft.originRegion} / {playerRoleLabel[draft.role]} · {draft.age || '?'} 岁</p>
          <h2>{draft.handle || '待命名'}</h2></div>
        <div className="mx-ovr"><strong>{computeLegacyPlayerRating(draft)}</strong> OVR</div>
      </div>
      <RatingChart draft={draft}/>
      <p>招牌特工 · {AGENT_CATALOG.find(a => a.id === draft.agentPool[0])?.nameZh}</p>
      <p>{draft.traits.map(t => TRAIT_DEFINITIONS[t].name).join(' / ')}</p>
      <div className="mx-export">
        <p>{Creator ? '核对后可创建选手并选择去向。' : '草案预览，不写入阵容或存档。离开前请下载保留。'}</p>
        {!valid && <p role="status">请填写有效的选手 ID、国籍及 16–45 岁年龄。</p>}
        {Creator && valid && <Creator initialDraft={draft}/>}
        <a className="mx-primary" aria-disabled={!valid} download="player-draft.json"
          href={valid ? 'data:application/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(draft,null,2)) : undefined}>
          <Download size={17}/> 下载选手草案</a>
      </div>
    </aside>
  </div>;
}
