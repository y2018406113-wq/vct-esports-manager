import { useState } from 'react';
import { Pencil, Plus, Save } from 'lucide-react';
import { REGION_IDS, TRAIT_DEFINITIONS, TRAIT_IDS } from '../../../data';
import { playerStyle, STYLE_AXES } from '../../../data/playerStyle';
import { AGENT_CATALOG } from '../../../data/agentCatalog';
import { nationalityResidency, normalizeCountryRegion, playerResidency } from '../../../data/residency';
import { MAX_SKILL, MIN_SKILL, NEUTRAL_SIDE_SKILL, projectCustomRating, validSkillScore } from '../../../data/playerSideSkills';
import type { Player, PlayerRole, RegionId } from '../../../types';
import { useCareerStore } from '../../../store';
import { getTeamIgl } from '../../../engine/IglModifiers';
import { createdPlayers, customDraftOf, draftIssues, eligibility, reviewStarterRelease, rosterCapHint, templates, type CustomDraft,
  type CustomRegistration, type Destination, type StarterReleaseReview } from '../../../store/customPlayer';
import { playerKey, registeredPlayers } from '../../../store/playerRegions';
import { MAX_REGISTERED } from '../../../store/transferEngine';
import { ConfirmCustomReplacement } from '../ConfirmCustomReplacement';
import { clubKey } from '../../../store/dynasty';
import { academyIntakeIssue } from '../../../store/youthAcademy';
import { AGENT_POOL_CAP } from '../../../store/agentStudy';
import { customStarterLock } from '../customDraftLock';
import { playerRoleLabel } from '../TransferMarket';
import { attributes } from './market';

const axes = [...attributes, ['leadership','指挥']] as const;
const sideAxes = [['attackSkill','个人进攻'], ['defenseSkill','个人防守']] as const;
type Skill = typeof axes[number][0] | typeof sideAxes[number][0];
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

type SelectCustom = (id?: string) => void;

export function PlayerDraft({ disabled, customId, onSelect }: {
  disabled: boolean; customId?: string; onSelect: SelectCustom;
}) {
  const state = useCareerStore();
  const list = state.activeSlotId ? createdPlayers(state) : [];
  const selected = customId ? list.find(e => playerKey(e.player)===customId.split(':p:').at(-1)) : undefined;
  function select(id?: string) {
    onSelect(id);
    requestAnimationFrame(() => {
      const title = document.getElementById('mx-draft-title');
      // Touch users can already be typing by the first animation frame.
      if (!title || title.closest('.mx-create')?.contains(document.activeElement)) return;
      title.focus({ preventScroll: true });
      title.scrollIntoView({ block: 'start' });
    });
  }
  return <>
    {state.activeSlotId && <section className="mx-panel mx-created" aria-label="已创建自创选手列表">
      <div className="mx-top">
        <h2>已创建自创选手 <small>{list.length} 人</small></h2>
        {customId && <button type="button" className="mx-secondary" onClick={() => select()}>
          <Plus size={15} aria-hidden="true"/> 新建选手
        </button>}
      </div>
      {list.length ? <ul>{list.map(({ player, team, source }) => (
        <li key={player.id}>
          <button type="button" onClick={() => select(player.id)}
            aria-label={'编辑 ' + player.handle} aria-pressed={selected ? selected.player.id === player.id : false}>
            <b>{player.rating}</b>
            <span><strong>{player.handle}</strong><small>
              {team ? (team.id === state.userTeamId ? '我队 · ' : '') + team.shortName : '自由市场'}
              {source === 'camp' ? ' · 青训营' : (source === 'academy' || source === 'reserves') && ' · 替补'} · {playerRoleLabel[player.role]}
              {player.customProfile?.academy && ' · POT ' + player.customProfile.academy.potential}
            </small></span>
            <span><Pencil size={13} aria-hidden="true"/>{selected && selected.player.id === player.id ? '编辑中' : '编辑'}</span>
          </button>
        </li>
      ))}</ul> : <p>创建选手后，无论签约哪家俱乐部或成为自由人，都能在这里继续编辑。</p>}
    </section>}
    {customId && !selected?.player.originRegion
      ? <p role="alert">当前名单里找不到这名选手的完整资料，请重新选择。</p>
      : <DraftForm key={customId ?? 'new'} disabled={disabled} player={selected ? selected.player : undefined}
          location={selected && selected.source==='camp'?'本队青训营':selected && selected.team?.shortName || '自由市场'} onCancel={() => select()}/>}
  </>;
}

function DraftForm({ disabled, player, location, onCancel }: {
  disabled: boolean; player?: Player; location: string; onCancel: () => void;
}) {
  const year = useCareerStore(s => s.seasonYear);
  const youthAcademy = useCareerStore(s => s.youthAcademy);
  const live = useCareerStore(s => !!s.activeLiveMatch);
  const [saving, setSaving] = useState(false);
  const team = useCareerStore(s => s.userTeamId ? s.teams[s.userTeamId] : undefined);
  const teams = useCareerStore(s => s.teams);
  const freeAgents = useCareerStore(s => s.freeAgents);
  const intakeIssue = useCareerStore(academyIntakeIssue);
  const loanLocked = useCareerStore(s => !!s.transferMarket.loan);
  const starterLock = useCareerStore(customStarterLock);
  const [draft, edit] = useState(() => player ? customDraftOf(player, year) : initial);
  const [invalidSkills, setInvalidSkills] = useState<Partial<Record<Skill, string>>>({});
  const [preset, choose] = useState(player ? '自定义自由捏人' : '均衡新秀');
  const [outgoingId, chooseOutgoing] = useState('');
  const [agentId, chooseAgent] = useState('');
  const [result, say] = useState('');
  const [pending, requestReview] = useState<{ input: CustomRegistration; outgoingId: string; review: StarterReleaseReview }>();
  const set = (fields:Partial<Draft>) => { edit({...draft,...fields}); say(''); };
  const issues = draftIssues({teams,freeAgents,youthAcademy},draft,player,year);
  const skillIssue = Object.values(invalidSkills).some(v => v !== undefined);
  const academy = draft.developmentMode === 'academy';
  const lockedSkills = !!player?.customProfile?.academy;
  const rating = projectCustomRating(draft, player);
  const ratingIssue = academy && !player && (rating < 65 || rating > 72);
  const invalid = Object.keys(issues).length > 0 || skillIssue || ratingIssue;
  const residency = nationalityResidency(draft.nationality);
  const style = draft.microStyle ?? playerStyle({ ...draft, isIgl: player?.isIgl });
  function skillControl(key: Skill, label: string) {
    const value = draft[key] ?? NEUTRAL_SIDE_SKILL;
    const pending = invalidSkills[key];
    function apply(next: number, raw: string) {
      if (!validSkillScore(next)) return setInvalidSkills(p => ({...p, [key]: raw}));
      setInvalidSkills(p => ({...p, [key]: undefined}));
      choose('自定义自由捏人');
      set({[key]: next});
    }
    return (
      <div key={key} className="mx-stat">
        <span>{label}</span>
        <input type="range" min={MIN_SKILL} max={MAX_SKILL} aria-label={label} value={value} disabled={lockedSkills}
          onChange={e => apply(e.currentTarget.valueAsNumber, e.currentTarget.value)}/>
        <input type="number" inputMode="numeric" min={MIN_SKILL} max={MAX_SKILL} disabled={lockedSkills}
          aria-label={label + '数值'} value={pending ?? value} aria-invalid={pending !== undefined}
          aria-describedby={pending === undefined ? undefined : 'mx-skill-issue'}
          onChange={e => apply(e.currentTarget.valueAsNumber, e.currentTarget.value)}/>
      </div>
    );
  }
  const eligibleFree = team ? freeAgents.filter(p => p.customProfile || p.customRelease === clubKey(team.id)) : [];
  const agent = eligibleFree.find(p => p.id === agentId);
  const igl = team && getTeamIgl(team)?.id;
  const reserves = youthAcademy.reserves.map(s => s.player);
  const full = !!team && registeredPlayers(team,reserves).length >= MAX_REGISTERED;
  const error = team && !starterLock && eligibility(team, outgoingId, residency, reserves);
  const agentError = team && !loanLocked && agent && eligibility(team, outgoingId, playerResidency(agent), reserves);
  const blocked = disabled || !team;
  const freeBlocked = blocked || loanLocked;
  const starterBlocked = blocked || !!starterLock;
  const seatIssue = !player && !freeBlocked && !!(error || agentError);
  const fromOwnBench = !!player && !!team && [...team.reserves ?? [],...reserves].some(p=>p.id===player.id&&p.teamId===team.id);
  const canMove = player && (player.teamId==='free-agent' || fromOwnBench);
  const moveIssue = intakeIssue || (draft.age<16||draft.age>20 ? '仅 16–20 岁可入营。' : '');
  async function update(destination?: 'academy') {
    if (!player || saving || invalid) return;
    setSaving(true);
    try {
      const next = await useCareerStore.getState().editCustomPlayer(player.id, draft,destination);
      if (!next.ok) return say(next.reason);
      edit(customDraftOf(next.player, year));
      say(next.player.handle + (destination ? ' 已送入本队青训营。' : ' 的修改已保存。'));
    } finally { setSaving(false); }
  }
  function save(input: CustomRegistration, destination: Destination) {
    if (disabled || !team) return;
    const state = useCareerStore.getState();
    const review = destination.kind === 'starter' && destination.confirmRelease === undefined
      ? reviewStarterRelease(state,input,destination.outgoingId) : null;
    if (review?.full && destination.kind === 'starter') {
      return requestReview({input,outgoingId:destination.outgoingId,review});
    }
    const next = state.registerCustomPlayer(input, destination);
    if (!next.ok) return say(next.reason);
    say(destination.kind === 'market' ? next.player.handle + ' 已投入自由市场。' : next.player.handle + (destination.kind==='academy'?' 已送入本队青训营。':' 已加入我队阵容。'));
    if ('freeAgentId' in input) chooseAgent('');
    else edit({...draft,handle:''});
    if (destination.kind === 'starter') chooseOutgoing('');
  }
  return <div className="mx-grid mx-create">
    <fieldset className="mx-panel mx-form" disabled={saving}>
      <div className="mx-top">
        <h2 id="mx-draft-title" tabIndex={-1}>{player ? '编辑 · ' + player.handle : '自创选手'}</h2>
        <div className="mx-pills" role="group" aria-label="属性模板">
          {['均衡新秀','明星即战力','自定义自由捏人'].map((item,i) => <button key={item} aria-pressed={preset===item}
            disabled={lockedSkills || (academy && i < 2)}
            onClick={() => {
              choose(item);
              if (i === 2) return;
              set(i ? star : rookie);
              setInvalidSkills(p => ({attackSkill: p.attackSkill, defenseSkill: p.defenseSkill}));
            }}>{item}</button>)}
        </div>
      </div>
      {!player && <div className="mx-pills" role="group" aria-label="选手成长模式">
        <button type="button" aria-pressed={!academy} onClick={() => {
          set({ developmentMode: 'free', potential: undefined }); choose('自定义自由捏人');
        }}>自由定制</button>
        <button type="button" aria-pressed={academy} onClick={() => {
          if (academy) return;
          set({ developmentMode: 'academy', potential: 90, age: Math.max(16, Math.min(18, draft.age || 18)),
            attackSkill: undefined, defenseSkill: undefined, ...templates.academy });
          choose('自定义自由捏人'); setInvalidSkills({});
        }}>青训养成</button>
      </div>}
      {academy && <p className="mx-stat-help">{lockedSkills ? '青训能力由训练和赛季成长记录决定。' :
        '16–18 岁、初始 OVR 65–72。正式赛、练图与赛季结算累积成长，不超过潜力上限。'}</p>}
      <div className="mx-fields mx-bio">
        <label><span>选手 ID <span className="mx-required" aria-hidden="true">必填</span></span>
          <input id="mx-handle" aria-label="选手 ID" required aria-invalid={!!issues.handle}
            aria-describedby={issues.handle ? 'mx-handle-issue' : undefined}
            autoComplete="off" value={draft.handle} maxLength={16} placeholder="1–16 位" onChange={e => set({handle:e.target.value})}/></label>
        <label>档案赛区<select disabled={!!player} value={draft.originRegion} onChange={e => set({originRegion:e.target.value as RegionId})}>
          {REGION_IDS.map(r => <option key={r}>{r}</option>)}</select></label>
        <label>国家/地区<input id="mx-nationality" required aria-invalid={!!issues.nationality}
          aria-describedby={issues.nationality ? 'mx-nationality-issue' : undefined} value={draft.nationality} maxLength={24} onChange={e => set({nationality:e.target.value})} onBlur={e => set({nationality:normalizeCountryRegion(e.target.value)})}/></label>
        <label>年龄<input id="mx-age" type="number" required disabled={lockedSkills} aria-invalid={!!issues.age}
          aria-describedby={issues.age ? 'mx-age-issue' : undefined} min={16} max={academy && !player ? 18 : player?.customProfile ? Math.max(45, year - player.customProfile.birthYear) : 45} value={draft.age || ''} onChange={e => set({age:Number(e.target.value)})}/></label>
        {academy && <label>潜力上限 POT<input id="mx-potential" aria-label="潜力上限" type="number" min={86} max={99}
          disabled={lockedSkills} aria-invalid={!!issues.potential} value={draft.potential ?? ''} onChange={e => set({potential:Number(e.target.value)})}/></label>}
        <label>定位<select aria-label="定位" value={draft.role} onChange={e => set({role:e.target.value as PlayerRole})}>
          {Object.entries(playerRoleLabel).map(([k,n]) => <option key={k} value={k}>{n}</option>)}</select></label>
      </div>
      <p role="status" className="mx-stat-help">国家/地区归属：{residency ?? '待核实'}{team && residency &&
        (team.region === residency ? ' · 本土' : ' · 外援')}，不由档案赛区决定。</p>
      <div className="mx-stat-heading">
        <h3 id="mx-side-skills">个人攻防</h3>
        <output className="mx-inline-ovr" aria-label="即时总评"><b>{rating}</b> OVR</output>
      </div>
      <p className="mx-stat-help">80 为中性。对应攻方、守方时微调交火命中与首枪反应；两边均计入总评，不改球队攻防评分。</p>
      <div className="mx-sides" role="group" aria-labelledby="mx-side-skills">
        {sideAxes.map(([k,name]) => skillControl(k,name))}
      </div>
      <h3 id="mx-core-skills">核心六维 <small>指挥影响战术决策，不计入 OVR</small></h3>
      <div className="mx-six" role="group" aria-labelledby="mx-core-skills">
        {axes.map(([k,name]) => skillControl(k,name))}
      </div>
      {ratingIssue && <p role="status" className="text-warn">青训初始 OVR 须在 65–72。当前 {rating}，请调整能力数值。</p>}
      {skillIssue && <p id="mx-skill-issue" role="status" className="text-warn">能力数值须为 50–99 的整数，请修正高亮项。</p>}
      <div className="mx-stat-heading">
        <h3 id="mx-style-title">实战倾向</h3>
        <button type="button" className="mx-secondary" disabled={!draft.microStyle}
          onClick={() => set({ microStyle: null })}>恢复自动校准</button>
      </div>
      <p className="mx-stat-help">
        {draft.microStyle ? '手动设定' : '自动校准'} · 0–100，越高越常用。不影响总评。
      </p>
      <div className="mx-sides" role="group" aria-labelledby="mx-style-title">
        {STYLE_AXES.map(([key, label, hint]) => <div key={key}>
          <label className="mx-stat">
            <span>{label}</span>
            <input aria-label={label} aria-describedby={'mx-style-' + key} type="range" min={0} max={100}
              value={style[key]} onChange={e => set({ microStyle: { ...style, [key]: e.currentTarget.valueAsNumber } })} />
            <strong className="text-center text-good tabular-nums">{style[key]}</strong>
          </label>
          <p id={'mx-style-' + key} className="text-xs text-muted">{hint}</p>
        </div>)}
      </div>
      <h3>英雄池 <small>首位为招牌，可选最多 6 名</small></h3>
      <div className="mx-choices">
        {AGENT_CATALOG.map(a => <button key={a.id} aria-pressed={draft.agentPool.includes(a.id)}
          disabled={draft.agentPool.includes(a.id) ? draft.agentPool.length===1 : draft.agentPool.length>=AGENT_POOL_CAP}
          onClick={() => set({agentPool:toggle(draft.agentPool,a.id)})}>
          <img alt="" width="18" height="18" src={a.iconPath}/>{a.nameZh}</button>)}
      </div>
      <h3>特质 <small>选择 1–2 个</small></h3>
      <div className="mx-choices">
        {TRAIT_IDS.map(t => <button key={t} title={TRAIT_DEFINITIONS[t].description}
          disabled={draft.traits.includes(t) ? draft.traits.length===1 : draft.traits.length===2}
          aria-pressed={draft.traits.includes(t)} onClick={() => set({traits:toggle(draft.traits,t)})}>{TRAIT_DEFINITIONS[t].name}</button>)}
      </div>
    </fieldset>
    <aside className="mx-panel mx-draft">
      <div className="mx-top">
        <div><p className="mx-eyebrow">{draft.originRegion} / {playerRoleLabel[draft.role]} · {draft.age || '?'} 岁</p>
          <h2>{draft.handle || '待命名'}</h2></div>
        <div className="mx-ovr"><strong>{rating}</strong> OVR</div>
      </div>
      {academy && <p><strong>潜力上限 POT {draft.potential || '—'}</strong>{player?.customProfile?.academy &&
        ' · 起点 OVR ' + player.customProfile.academy.initialRating}</p>}
      <RatingChart draft={draft}/>
      <p>招牌特工 · {AGENT_CATALOG.find(a => a.id === draft.agentPool[0])?.nameZh}</p>
      <p>{draft.traits.map(t => TRAIT_DEFINITIONS[t].name).join(' / ')}</p>
      <div className="mx-export">
        {full && <p className="text-warn" data-testid="custom-registration-cap">正式名单已满，{rosterCapHint}。</p>}
        {player && <p className="mx-preserve"><strong>{location}</strong> · 注册赛区、合同、指挥绑定与历史战绩不变。
          {live && '当前实况沿用赛前资料，下场启用修改。'}</p>}
        {!player && team && <label>{team.roster.length<5?'首发席位 · 可直接补入或选择替换':'替换首发（仅入队时需要）'}
          <select aria-label="自创替换首发" disabled={freeBlocked || (starterBlocked && !eligibleFree.length)} aria-invalid={seatIssue}
            aria-describedby={seatIssue || starterLock ? 'mx-seat-issue' : undefined}
            value={outgoingId} onChange={e => { chooseOutgoing(e.target.value); say(''); }}>
            <option value="">{team.roster.length<5?'直接补入空缺首发席位（不替换现有队员）':'请选择'}</option>
            {team.roster.map(p => <option key={p.id} value={p.id}>{p.handle} · {playerRoleLabel[p.role]}{p.id === igl ? ' · 指挥' : ''}</option>)}
          </select>
        </label>}
        {!player && outgoingId === igl && <p className="text-warn">将换下当前指挥；新阵容会自动补任，可在阵容页重新指定。</p>}
        <div role="status" className="mx-hints">
          <div id="mx-draft-issues">
            {Object.entries(issues).map(([field,text]) => <button type="button" key={field}
              id={'mx-'+field+'-issue'} onClick={() => document.getElementById('mx-'+field)?.focus()}>{text}</button>)}
          </div>
          {!player && <div id="mx-seat-issue">
            {starterLock && <p className="text-warn" data-testid="custom-starter-lock">{starterLock}</p>}
            {error && <p>加入我队：{error}</p>}
            {agentError && error !== agentError && <p>注册自由人：{agentError}</p>}
          </div>}
        </div>
        {player ? <div className="mx-line">
          <button type="button" className="mx-primary" disabled={invalid || saving} onClick={() => void update()}
            aria-describedby={skillIssue ? 'mx-draft-issues mx-skill-issue' : 'mx-draft-issues'}><Save size={15} aria-hidden="true"/>{saving ? '保存中…' : '保存修改'}</button>
          {canMove && <button type="button" className="mx-secondary" disabled={invalid || saving || !!moveIssue}
            onClick={()=>void update('academy')}>保存并送入本队青训营</button>}
          {canMove && moveIssue && <p className="mx-stat-help">{moveIssue}</p>}
          <button type="button" className="mx-secondary" disabled={saving} onClick={onCancel}>退出编辑</button>
        </div> : <div className="mx-line">
          <button type="button" className="mx-primary" disabled={starterBlocked || invalid || !!error}
            aria-describedby="mx-draft-issues mx-seat-issue"
            onClick={() => save({draft},{kind:'starter',outgoingId})}>{team && team.roster.length<5 && !outgoingId?'直接补入空缺首发':'加入我队阵容'}</button>
          <button type="button" className="mx-secondary" disabled={blocked || invalid} aria-describedby="mx-draft-issues"
            onClick={() => save({draft},{kind:'market'})}>投入自由市场</button>
          <button type="button" className="mx-secondary" disabled={blocked || !!intakeIssue || (academy && invalid)}
            onClick={() => {
              if (academy) { save({draft},{kind:'academy'}); return; }
              set({developmentMode:'academy',potential:90,age:Math.max(16,Math.min(18,draft.age||18)),
                attackSkill:undefined,defenseSkill:undefined,...templates.academy});
              choose('自定义自由捏人');setInvalidSkills({});
              say('已切换青训养成，请核对资料后再次点击送入本队青训营。');
            }}>送入本队青训营</button>
          {!!intakeIssue && <p className="mx-stat-help">{intakeIssue}</p>}
        </div>}
        {!player && eligibleFree.length > 0 && <label>从自由市场补回阵容
          <select aria-label="可直接注册的自由人" value={agentId} onChange={e => { chooseAgent(e.target.value); say(''); }}>
            <option value="">请选择</option>
            {eligibleFree.map(p => <option key={p.id} value={p.id}>{p.handle} · {playerResidency(p) ?? '待核实'}</option>)}
          </select>
        </label>}
        {!player && agent && <button type="button" className="mx-secondary" disabled={freeBlocked || !!agentError} aria-describedby="mx-seat-issue"
          onClick={() => save({freeAgentId:agent.id},{kind:'starter',outgoingId})}>注册该自由选手</button>}
        <p role="status" className="empty:hidden" data-testid="custom-register-result">{result}</p>
        {pending && <ConfirmCustomReplacement review={pending.review} close={()=>requestReview(undefined)}
          confirm={()=>{
            requestReview(undefined);
            save(pending.input,{kind:'starter',outgoingId:pending.outgoingId,confirmRelease:pending.review.key});
          }}/>}
      </div>
    </aside>
  </div>;
}
