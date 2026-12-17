import { useState, type CSSProperties } from 'react';
import { UserRoundPlus, X } from 'lucide-react';
import { REGION_IDS, TRAIT_DEFINITIONS, TRAIT_IDS } from '../../data';
import { playerStyle, STYLE_AXES } from '../../data/playerStyle';
import { computeLegacyPlayerRating } from '../../data/teams2026';
import { nationalityResidency, normalizeCountryRegion, playerResidency } from '../../data/residency';
import { liveMatchScope, useCareerStore } from '../../store';
import { customRoles, customSuitors, eligibility, reviewStarterRelease, rosterCapHint, templates, type CustomDraft,
  type CustomRegistration, type Destination, type StarterReleaseReview } from '../../store/customPlayer';
import { MAX_REGISTERED } from '../../store/transferEngine';
import { ConfirmCustomReplacement } from './ConfirmCustomReplacement';
import { clubKey } from '../../store/dynasty';
import { importCount, MAX_IMPORTS, registeredPlayers } from '../../store/playerRegions';
import type { Player, PlayerRole, PlayerTraitId, RegionId, Team } from '../../types';
import { customStarterLock } from './customDraftLock';
import { AgentGrid, WorkshopSheet } from './PlayerWorkshop';
import './custom-player.css';

const fields = {
  aim: '枪法', gameSense: '意识', clutch: '残局', utility: '道具', composure: '抗压', leadership: '指挥',
} as const;
const presets = { rookie: '均衡新秀', star: '明星即战力', custom: '自定义自由捏人' };
const initialDraft = (region: RegionId): CustomDraft => ({
  handle: '', nationality: region === 'CN' ? '中国' : '', originRegion: region,
  age: 18, role: 'Flex', traits: ['refrag_specialist'], agentPool: ['omen', 'sova', 'jett'], ...templates.rookie,
});

function StarterPicker({ team, outgoing, choose }: { team: Team; outgoing: string; choose: (id: string) => void }) {
  return <select aria-label="替换首发" value={outgoing} onChange={e => choose(e.target.value)}>
    <option value="">选择替换的首发</option>
    {team.roster.map(p => <option key={p.id} value={p.id}>
      {p.handle} · {customRoles[p.role]} {p.rating}{p.isIgl ? ' · 指挥' : ''}
    </option>)}
  </select>;
}

type StudioProps = { initialDraft?: CustomDraft };

function PlayerStudio({ team, close, initialDraft: seed }: StudioProps & { team: Team; close: () => void }) {
  const state = useCareerStore();
  const [draft, setDraft] = useState(() => seed ?? initialDraft(team.region));
  const [preset, setPreset] = useState<keyof typeof presets>(seed ? 'custom' : 'rookie');
  const [list, showList] = useState(false);
  const [market, setMarket] = useState(false);
  const [outgoing, choose] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [pending, requestReview] = useState<{ input: CustomRegistration; outgoingId: string; review: StarterReleaseReview }>();
  const locked = !!(state.preparation || state.activeLiveMatch);
  const starterLock = customStarterLock(state);
  const style = draft.microStyle ?? playerStyle(draft);
  const placement = team.roster.find(p => p.id === outgoing);
  const bench = state.youthAcademy.reserves.map(s => s.player);
  const full = registeredPlayers(team,bench).length >= MAX_REGISTERED;
  const problem = !market && outgoing && eligibility(team, outgoing, nationalityResidency(draft.nationality), bench);
  const created = Object.values(state.teams).flatMap(t => t.roster.filter(p => p.customProfile));
  const unassigned = state.freeAgents.filter(p => p.customProfile || p.customRelease === clubKey(team.id));

  function change(values: Partial<CustomDraft>) {
    setDraft({ ...draft, ...values }); setError('');
  }
  function trait(id: PlayerTraitId) {
    change({ traits: draft.traits.includes(id) ? draft.traits.filter(t => t !== id) : [...draft.traits, id] });
  }
  function commit(input: CustomRegistration, destination: Destination) {
    const current = useCareerStore.getState();
    const result = current.registerCustomPlayer(input,destination);
    if (!result.ok) { setError(result.reason); return; }
    setNotice(result.player.handle + (result.player.teamId === 'free-agent'
      ? ' 已投入自由市场，我队下一场完赛后结算竞签。'
      : ' 已加入 ' + team.shortName + ' 首发，' + placement?.handle + ' 进入自由市场。'));
    if ('draft' in input) { setDraft(initialDraft(team.region)); setPreset('rookie'); }
    setError(''); choose(''); showList(true);
  }
  function submit(free?: Player) {
    const input = free ? {freeAgentId:free.id} : {draft};
    if (!free && market) return commit(input,{kind:'market'});
    const review = reviewStarterRelease(useCareerStore.getState(),input,outgoing);
    if (review?.full) return requestReview({input,outgoingId:outgoing,review});
    commit(input,{kind:'starter',outgoingId:outgoing});
  }
  function switchView(roster: boolean) {
    setError(''); setNotice(''); choose(''); showList(roster);
  }
  return <WorkshopSheet name="自创选手" variant="editor cp-sheet" onClose={close}>
    <header className="pw-head">
      <h2><UserRoundPlus size={20} />自创选手</h2>
      <div className="pw-scope">
        <button type="button" aria-pressed={!list} onClick={() => switchView(false)}>创建选手</button>
        <button type="button" aria-pressed={list} onClick={() => switchView(true)}>注册去向 · {created.length + unassigned.length}</button>
      </div>
      <button type="button" className="pw-icon" aria-label="关闭自创选手" data-dialog-start onClick={close}><X /></button>
      <p>{team.shortName} · {team.region}　外援 {importCount(team, bench)}/{MAX_IMPORTS}　仅当前存档 · {state.seasonYear} 赛季</p>
    </header>
    {full && <p className="pw-status" data-testid="custom-registration-cap">正式名单已满，{rosterCapHint}。</p>}
    {pending && <ConfirmCustomReplacement review={pending.review} close={()=>requestReview(undefined)}
      confirm={()=>{
        requestReview(undefined);
        commit(pending.input,{kind:'starter',outgoingId:pending.outgoingId,confirmRelease:pending.review.key});
      }}/>}
    {locked && <p className="pw-status" role="alert">当前已备战或比赛中，结束后可调整名单。</p>}
    {notice && <p className="pw-status" role="status">{notice}</p>}
    {error && <p className="pw-status" role="alert">{error}</p>}
    {list ? <div className="pw-scroll cp-list" key="list">
      <h3>联盟在役 · {created.length}</h3>
      {created.map(p => <p className="cp-signed" key={p.id}>
        <b>{p.handle}</b>{state.teams[p.teamId]?.shortName} · {customRoles[p.role]} · {state.seasonYear - p.customProfile!.birthYear} 岁
        <strong>OVR {p.rating}{p.customProfile?.academy && ' · POT ' + p.customProfile.academy.potential}</strong>
      </p>)}
      <h3>自由市场 · {unassigned.length}</h3>
      {!unassigned.length ? <p>还没有待签的自创选手或本队换下的首发。</p> : <>
        <p>自创选手会在我队比赛结束后由全联盟竞签，也可以直接替换我队首发。换下的原班选手可在此召回。</p>
        <StarterPicker team={team} outgoing={outgoing} choose={id => { choose(id); setError(''); }} />
        {placement && <p className="text-warn">签约后 {placement.handle} 进入自由市场，更衣室重置。</p>}
        {unassigned.map(p => {
          const bids = customSuitors(state, p);
          const issue = outgoing && eligibility(team, outgoing, playerResidency(p), bench);
          return <div key={p.id} className="cp-signed">
            <span><b>{p.handle}</b> · {playerResidency(p) ?? '待核实'} · {customRoles[p.role]} · {p.rating}
              <small>{!p.customProfile ? '原队首发' : !bids.length ? '暂无意向俱乐部'
                : bids.length + ' 家有意：' + bids.slice(0, 3).map(b => b.team.shortName).join('、')}</small>
              {issue && <small className="text-warn">{issue}</small>}
            </span>
            <button type="button" disabled={locked || !!state.transferMarket.loan || !placement || !!issue} className="pw-btn"
              onClick={() => submit(p)}>签入首发</button>
          </div>;
        })}
      </>}
    </div> : <>
      <div className="pw-scroll" key="create">
        <fieldset disabled={locked} className="pw-fields">
          <section className="pw-stats">
            <div className="cp-id"><div className="pw-name"><div>{customRoles[draft.role]} · {draft.originRegion}</div>
              <h2>{draft.handle.trim() || '新选手'}</h2></div>
              <div className="pw-rating"><strong>{computeLegacyPlayerRating(draft)}</strong>OVR</div>
            </div>
            <div className="cp-data">
              <label>选手成长模式<select value={draft.developmentMode ?? 'free'} onChange={e => {
                if (e.target.value === 'academy') {
                  setPreset('custom'); change({ developmentMode: 'academy', potential: 90, age: 18, ...templates.academy });
                } else change({ developmentMode: 'free', potential: undefined });
              }}><option value="free">自由定制</option><option value="academy">青训养成</option></select></label>
              {draft.developmentMode === 'academy' && <label>潜力上限 POT<input type="number" min={86} max={95}
                value={draft.potential ?? ''} onChange={e => change({ potential: e.target.valueAsNumber })} /></label>}
              <label>选手 ID<input value={draft.handle} placeholder="输入比赛 ID" maxLength={16} onChange={e => change({ handle: e.target.value })} /></label>
              <label>年龄<input type="number" min={16} max={draft.developmentMode === 'academy' ? 18 : 45} value={draft.age || ''} onChange={e => change({ age: Number(e.target.value) })} /></label>
              <label>国家/地区<input maxLength={24} value={draft.nationality} placeholder="例如：中国" onChange={e => change({ nationality: e.target.value })} onBlur={e => change({nationality:normalizeCountryRegion(e.target.value)})} /></label>
              <label>注册赛区<select value={draft.originRegion} onChange={e => change({ originRegion: e.target.value as RegionId })}>
                {REGION_IDS.map(id => <option key={id}>{id}</option>)}
              </select></label>
              <label>能力模板<select value={preset} onChange={e => {
                const name = e.target.value as keyof typeof presets;
                setPreset(name);
                if (name !== 'custom') change(templates[name]);
              }}>{Object.entries(presets).map(([id, label]) => <option value={id} key={id}>{label}</option>)}</select></label>
              <label>主定位<select value={draft.role} onChange={e => change({ role: e.target.value as PlayerRole })}>
                {Object.entries(customRoles).map(([id, label]) => <option value={id} key={id}>{label}</option>)}
              </select></label>
            </div>
            <h3>六维属性 <small>50 – 99</small></h3>
            {(Object.keys(fields) as (keyof typeof fields)[]).map(key => <label className="pw-stat" key={key}>
              <span>{fields[key]}</span>
              <input aria-label={fields[key]} type="range" min={50} max={99} value={draft[key]}
                style={{ '--fill': (draft[key] - 50) / 49 * 100 + '%' } as CSSProperties}
                onChange={e => { setPreset('custom'); change({ [key]: e.target.valueAsNumber }); }} />
              <strong>{draft[key]}</strong>
            </label>)}
            <p className="pw-pool-tip">OVR 沿用自由人五维。指挥值用于接任指挥后的阅读和战术，不叠加到个人评分。</p>
            <h3>实战倾向 <small>0–100 · 不加总评</small></h3>
            {STYLE_AXES.map(([key, label, hint]) => <label className="pw-stat" key={key} title={hint}>
              <span>{label}</span>
              <input aria-label={label} type="range" min={0} max={100} value={style[key]}
                style={{ '--fill': style[key] + '%' } as CSSProperties}
                onChange={e => change({ microStyle: { ...style, [key]: e.currentTarget.valueAsNumber } })} />
              <strong>{style[key]}</strong>
            </label>)}
            <button type="button" className="pw-btn" disabled={!draft.microStyle}
              onClick={() => change({ microStyle: null })}>恢复自动校准</button>
          </section>
          <div className="cp-picks">
            <div className="cp-traits">
              <h3>实战特质 <small>选 1–2 项</small></h3>
              <div>{TRAIT_IDS.map(id => <button type="button" key={id} title={TRAIT_DEFINITIONS[id].description}
                aria-pressed={draft.traits.includes(id)} disabled={!draft.traits.includes(id) && draft.traits.length >= 2}
                onClick={() => trait(id)}>{TRAIT_DEFINITIONS[id].name}</button>)}</div>
            </div>
            <AgentGrid pool={draft.agentPool} onChange={agentPool => change({ agentPool })} />
          </div>
        </fieldset>
      </div>
      <footer className="pw-actions cp-place">
        <div className="pw-scope">
          <button type="button" aria-pressed={!market} onClick={() => { setMarket(false); setError(''); }}>加入我队</button>
          <button type="button" aria-pressed={market} onClick={() => { setMarket(true); setError(''); }}>自由市场</button>
        </div>
        {!market && <StarterPicker team={team} outgoing={outgoing} choose={id => { choose(id); setError(''); }} />}
        <button type="button" className="pw-btn pw-main" disabled={locked || !!problem || (!market && (!!starterLock || !placement))}
          onClick={() => submit()}>{market ? '投入自由市场' : '确认加入首发'}</button>
        <p className={problem || (!market && placement) ? 'text-warn' : undefined} aria-live="polite">
          {market ? '我队下场完赛后联盟按补强需求自动竞签，无人报价则继续待签。'
            : starterLock || problem || (placement ? placement.handle + ' 进入自由市场，更衣室重置。'
              + (team.roster.some(p => p.isIgl && p.id !== outgoing) ? '' : '新选手接任指挥。')
              : '需先选一位替换；外援按国家/地区归属、首发与替补合计。')}
        </p>
      </footer>
    </>}
  </WorkshopSheet>;
}

export function CustomPlayerPanel({ initialDraft }: StudioProps) {
  const [open, setOpen] = useState(false);
  const team = useCareerStore(s => s.userTeamId ? s.teams[s.userTeamId] : undefined);
  const scope = useCareerStore(liveMatchScope);
  if (!team) return null;
  return <>
    <button type="button" className="pw-btn cp-launch" onClick={() => setOpen(true)}>
      <UserRoundPlus size={16} /> 自创选手
    </button>
    {open && <PlayerStudio key={scope} team={team} initialDraft={initialDraft} close={() => setOpen(false)} />}
  </>;
}
