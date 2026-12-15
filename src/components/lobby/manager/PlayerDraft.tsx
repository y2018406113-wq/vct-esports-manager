import { useState } from 'react';
import { computeLegacyPlayerRating, REGION_IDS, TRAIT_DEFINITIONS, TRAIT_IDS } from '../../../data';
import { AGENT_CATALOG } from '../../../data/agentCatalog';
import type { PlayerRole, RegionId } from '../../../types';
import { useCareerStore } from '../../../store';
import { getTeamIgl } from '../../../engine/IglModifiers';
import { draftIssues, eligibility, templates, type CustomDraft, type CustomRegistration, type Destination } from '../../../store/customPlayer';
import { clubKey } from '../../../store/dynasty';
import { playerRoleLabel } from '../TransferMarket';
import { attributes } from './market';

const axes = [...attributes, ['leadership','指挥']] as const;
const { rookie, star } = templates;
type Draft = CustomDraft;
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

export function PlayerDraft({ disabled }: { disabled: boolean }) {
  const team = useCareerStore(s => s.userTeamId ? s.teams[s.userTeamId] : undefined);
  const teams = useCareerStore(s => s.teams);
  const freeAgents = useCareerStore(s => s.freeAgents);
  const loanLocked = useCareerStore(s => !!s.transferMarket.loan);
  const [draft, edit] = useState(initial);
  const [preset, choose] = useState('均衡新秀');
  const [outgoingId, chooseOutgoing] = useState('');
  const [agentId, chooseAgent] = useState('');
  const [result, say] = useState('');
  const set = (fields:Partial<Draft>) => { edit({...draft,...fields}); say(''); };
  const issues = draftIssues({teams,freeAgents},draft);
  const invalid = Object.keys(issues).length > 0;
  const eligibleFree = team ? freeAgents.filter(p => p.originRegion && (p.customProfile || p.customRelease === clubKey(team.id))) : [];
  const agent = eligibleFree.find(p => p.id === agentId);
  const igl = team && getTeamIgl(team)?.id;
  const error = team && !loanLocked && eligibility(team, outgoingId, draft.originRegion);
  const agentError = team && !loanLocked && agent?.originRegion && eligibility(team, outgoingId, agent.originRegion);
  const blocked = disabled || !team;
  const starterBlocked = blocked || loanLocked;
  const seatIssue = !starterBlocked && !!(error || agentError);
  function save(input: CustomRegistration, destination: Destination) {
    if (disabled || !team) return;
    const next = useCareerStore.getState().registerCustomPlayer(input, destination);
    if (!next.ok) return say(next.reason);
    say(destination.kind === 'market' ? next.player.handle + ' 已投入自由市场。' : next.player.handle + ' 已加入我队阵容。');
    if ('freeAgentId' in input) chooseAgent('');
    else edit({...draft,handle:''});
    if (destination.kind === 'starter') chooseOutgoing('');
  }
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
        <label><span>选手 ID <span className="mx-required" aria-hidden="true">必填</span></span>
          <input id="mx-handle" aria-label="选手 ID" required aria-invalid={!!issues.handle}
            aria-describedby={issues.handle ? 'mx-handle-issue' : undefined}
            autoComplete="off" value={draft.handle} maxLength={16} placeholder="1–16 位" onChange={e => set({handle:e.target.value})}/></label>
        <label>所属赛区<select value={draft.originRegion} onChange={e => set({originRegion:e.target.value as RegionId})}>
          {REGION_IDS.map(r => <option key={r}>{r}</option>)}</select></label>
        <label>国籍<input id="mx-nationality" required aria-invalid={!!issues.nationality}
          aria-describedby={issues.nationality ? 'mx-nationality-issue' : undefined} value={draft.nationality} maxLength={24} onChange={e => set({nationality:e.target.value})}/></label>
        <label>年龄<input id="mx-age" type="number" required aria-invalid={!!issues.age}
          aria-describedby={issues.age ? 'mx-age-issue' : undefined} min={16} max={45} value={draft.age || ''} onChange={e => set({age:Number(e.target.value)})}/></label>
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
        {team && <label>替换首发（仅入队时需要）
          <select aria-label="自创替换首发" disabled={starterBlocked} aria-invalid={seatIssue}
            aria-describedby={seatIssue ? 'mx-seat-issue' : undefined}
            value={outgoingId} onChange={e => { chooseOutgoing(e.target.value); say(''); }}>
            <option value="">请选择</option>
            {team.roster.map(p => <option key={p.id} value={p.id}>{p.handle} · {playerRoleLabel[p.role]}{p.id === igl ? ' · 指挥' : ''}</option>)}
          </select>
        </label>}
        {outgoingId === igl && <p className="text-warn">将换下当前指挥；新阵容会自动补任，可在阵容页重新指定。</p>}
        <div role="status" className="mx-hints">
          <div id="mx-draft-issues">
            {Object.entries(issues).map(([field,text]) => <button type="button" key={field}
              id={'mx-'+field+'-issue'} onClick={() => document.getElementById('mx-'+field)?.focus()}>{text}</button>)}
          </div>
          {loanLocked && <p id="mx-seat-issue">短租到期前不可更换首发，仍可投入自由市场。</p>}
          {seatIssue && <div id="mx-seat-issue">
            {error && <p>加入我队：{error}</p>}
            {agentError && error !== agentError && <p>注册自由人：{agentError}</p>}
          </div>}
        </div>
        <div className="mx-line">
          <button type="button" className="mx-primary" disabled={starterBlocked || invalid || !!error}
            aria-describedby="mx-draft-issues mx-seat-issue"
            onClick={() => save({draft},{kind:'starter',outgoingId})}>加入我队阵容</button>
          <button type="button" className="mx-secondary" disabled={blocked || invalid} aria-describedby="mx-draft-issues"
            onClick={() => save({draft},{kind:'market'})}>投入自由市场</button>
        </div>
        {eligibleFree.length > 0 && <label>从自由市场补回阵容
          <select aria-label="可直接注册的自由人" value={agentId} onChange={e => { chooseAgent(e.target.value); say(''); }}>
            <option value="">请选择</option>
            {eligibleFree.map(p => <option key={p.id} value={p.id}>{p.handle} · {p.originRegion}</option>)}
          </select>
        </label>}
        {agent && <button type="button" className="mx-secondary" disabled={starterBlocked || !!agentError} aria-describedby="mx-seat-issue"
          onClick={() => save({freeAgentId:agent.id},{kind:'starter',outgoingId})}>注册该自由选手</button>}
        <p role="status" className="empty:hidden" data-testid="custom-register-result">{result}</p>
      </div>
    </aside>
  </div>;
}
