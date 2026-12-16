import { useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import {
  Check, ChevronRight, Download, FolderOpen, Pencil, RotateCcw, Search,
  SlidersHorizontal, Star, Upload, UserRound, X,
} from 'lucide-react';
import { AGENT_CATALOG } from '../../data/agentCatalog';
import { AGENTS_BY_ID, contractedPlayers, FREE_AGENTS_2026, REGIONS, TEAMS_2026 } from '../../data';
import { historicalEdition, isArchivedSeasonYear, parseHistoricalYear, type CoachingEdition } from '../../data/eras/historicalSeasons';
import { useCareerStore } from '../../store';
import {
  MAX_PATCH_BYTES, editOf, editedPlayer, officialPlayer, projectTeam, ratingForEdit,
  type EditorScope, type PlayerEdit,
} from '../../store/playerEditor';
import type { Player, PlayerRole, Team } from '../../types';
import { ClubMark } from './ClubMark';
import { useCoachDialog } from './useCoachDialog';
import './player-workshop.css';

const stats = [
  ['aim', '枪法'], ['gameSense', '意识'], ['clutch', '残局'],
  ['utility', '道具'], ['composure', '抗压'],
] as const;
const roles: Record<PlayerRole, string> = {
  Duelist: '决斗', Initiator: '先锋', Controller: '控场', Sentinel: '哨卫', Flex: '自由人',
};
const scopes = { slot: '当前存档', global: '个人默认库' };
type Entry = { player: Player; team?: Team };
type Notice = { message: string; error?: boolean };

function failure(error: unknown): Notice {
  return { message: error instanceof Error ? error.message : '操作未完成，请重试。', error: true };
}

function Status({ notice }: { notice?: Notice }) {
  if (!notice) return null;
  return <p className="pw-status" role={notice.error ? 'alert' : 'status'}>{notice.message}</p>;
}

function Sheet({ name, variant, onClose, children }: {
  name: string; variant: string; onClose: () => void; children: ReactNode;
}) {
  const dialog = useCoachDialog();
  return createPortal(
    <dialog ref={dialog} aria-label={name} className={'pw-sheet pw-' + variant}
      onCancel={e => { e.preventDefault(); e.stopPropagation(); onClose(); }}
      onClick={e => { e.stopPropagation(); if (e.target === e.currentTarget) onClose(); }}>
      <div className="pw-layout">{children}</div>
    </dialog>, document.body,
  );
}

function Confirm({ title, detail, action, onAccept, onCancel }: {
  title: string; detail: string; action: string; onAccept: () => void; onCancel: () => void;
}) {
  return <Sheet name={title} variant="confirm" onClose={onCancel}>
    <div className="pw-confirm-info"><h3>{title}</h3><p>{detail}</p></div>
    <footer className="pw-actions">
      <button data-dialog-start type="button" className="pw-btn" onClick={onCancel}>取消</button>
      <button type="button" data-testid="editor-confirm" className="pw-btn pw-main" onClick={onAccept}>{action}</button>
    </footer>
  </Sheet>;
}

function useSlotLocked() {
  return useCareerStore(s => !!(s.activeLiveMatch || s.preparation));
}

export function CustomMark({ id, scope = 'slot' }: { id: string; scope?: EditorScope }) {
  const custom = useCareerStore(s => !!(scope === 'slot' ? s.playerPatches : s.globalPlayerPatches)?.[id]);
  return custom ? <span className="pw-mark">自定义</span> : null;
}

function AgentGrid({ pool, onChange }: { pool: string[]; onChange: (pool: string[]) => void }) {
  return <section className="pw-pool" aria-label="英雄池">
    <h3>英雄池 <small>已选 {pool.length} / {AGENT_CATALOG.length}</small></h3>
    <p className="pw-pool-tip">点选常用特工，点星标设为招牌。至少保留 1 位。</p>
    {(['Duelist', 'Initiator', 'Controller', 'Sentinel'] as const).map(role => {
      const agents = AGENT_CATALOG.filter(agent => agent.role === role);
      return <div className="pw-agents" key={role}>
      <h4>{roles[role]} <span>{agents.length}</span></h4>
      {agents.map(agent => {
        const picked = pool.includes(agent.id);
        const primary = pool[0] === agent.id;
        const others = pool.filter(id => id !== agent.id);
        return <div key={agent.id} style={{ '--agent': agent.color } as CSSProperties}
          className="pw-agent" data-selected={picked} data-primary={primary}>
          <button type="button" data-testid={'editor-agent-' + agent.id} aria-pressed={picked}
            disabled={primary && !others.length} title={roles[agent.role] + ' · ' + agent.name}
            onClick={() => onChange(picked ? others : [...pool, agent.id])}>
            <span className="pw-swatch" aria-hidden>{picked ? <Check size={13} strokeWidth={3} /> :
              <img src={agent.iconPath} alt="" width="16" height="16" />}</span>
            {agent.nameZh}
          </button>
          <button type="button" data-testid={'editor-star-' + agent.id} aria-label={'招牌特工 ' + agent.nameZh}
            aria-pressed={primary} title={primary ? '当前招牌' : '设为招牌'}
            onClick={() => onChange([agent.id, ...others])}>
            <Star size={16} strokeWidth={1.8} fill={primary ? 'currentColor' : 'none'} />
          </button>
        </div>;
      })}
      </div>;
    })}
  </section>;
}

export { Sheet as WorkshopSheet, Confirm as WorkshopConfirm, AgentGrid };

function PlayerEditor({ player, team, scope, onClose }: Entry & {
  scope: EditorScope; onClose: (result?: Notice) => void;
}) {
  const [draft, setDraft] = useState(() => editOf(player));
  const [notice, setNotice] = useState<Notice>();
  const [confirm, setConfirm] = useState<'reset' | 'discard'>();
  const [busy, setBusy] = useState(false);
  const slotLocked = useSlotLocked();
  const locked = scope === 'slot' && slotLocked;
  const official = officialPlayer(player.id);
  const custom = useCareerStore(s => !!(scope === 'slot' ? s.playerPatches : s.globalPlayerPatches)[player.id]);
  const dirty = stats.some(([key]) => draft[key] !== player[key]) || draft.role !== player.role ||
    draft.agentPool.join(',') !== player.agentPool.join(',');
  const rating = ratingForEdit(player, draft);
  const delta = rating - (official?.rating ?? player.rating);

  function update(edit: Partial<PlayerEdit>) {
    setDraft(current => ({ ...current, ...edit }));
    setNotice(undefined);
  }
  function close() {
    if (!busy) {
      if (dirty) setConfirm('discard');
      else onClose();
    }
  }
  async function commit(reset: boolean) {
    setConfirm(undefined);
    setBusy(true);
    try {
      const store = useCareerStore.getState();
      if (reset) await store.resetPlayerEdit(scope, player.id);
      else await store.savePlayerEdit(scope, player.id, draft);
      onClose({ message: player.handle + (reset ? ' 已恢复官方默认' : ' 已保存至' + scopes[scope]) });
    } catch (error) {
      setNotice(failure(error));
      setBusy(false);
    }
  }
  return <Sheet variant="editor" name={'编辑选手 ' + player.handle} onClose={close}>
    <header className="pw-identity" style={{ '--club': team?.primaryColor ?? '#82c6f7' } as CSSProperties}>
      {team ? <ClubMark team={team} /> : <UserRound size={30} />}
      <div className="pw-name">
        <div><span>{team?.shortName ?? '自由选手'}</span> / {scopes[scope]}</div>
        <h2>{player.handle}</h2>
      </div>
      <div className="pw-rating">
        <span>OVR</span>
        <strong data-testid="editor-rating" aria-live="polite">{rating}</strong>
        <small>原始 {official?.rating ?? player.rating}
          {delta !== 0 && <b data-down={delta < 0}>{delta > 0 ? '+' : ''}{delta}</b>}
        </small>
      </div>
      <button type="button" data-dialog-start className="pw-icon" data-testid="editor-close"
        aria-label="关闭编辑" onClick={close} disabled={busy}><X size={20} /></button>
    </header>
    <div className="pw-scroll">
      <fieldset className="pw-fields" disabled={locked || busy}>
        <div className="pw-stats">
          <label className="pw-role">主定位
            <select aria-label="主定位" data-testid="editor-role" value={draft.role}
              onChange={e => update({ role: e.target.value as PlayerRole })}>
              {Object.entries(roles).map(([key, label]) => <option value={key} key={key}>{label}</option>)}
            </select>
          </label>
          <h3>五维数值 <small>50 – 99</small></h3>
          {stats.map(([key, label]) => <label className="pw-stat" key={key}>
            <span>{label}</span>
            <input type="range" min={50} max={99} step={1} value={draft[key]} aria-label={label}
              style={{ '--fill': (draft[key] - 50) / 49 * 100 + '%' } as CSSProperties}
              data-testid={'editor-' + key} onChange={e => update({ [key]: e.target.valueAsNumber })} />
            <strong data-dirty={draft[key] !== player[key]}>{draft[key]}</strong>
          </label>)}
        </div>
        <AgentGrid pool={draft.agentPool} onChange={agentPool => update({ agentPool })} />
      </fieldset>
    </div>
    <Status notice={notice} />
    <footer className="pw-actions">
      {locked ? <span>本场备战或比赛已开始，结束后可编辑当前存档。</span> : <>
        <button type="button" className="pw-btn" data-testid="editor-restore" disabled={busy || !custom && !dirty}
          onClick={() => setConfirm('reset')}><RotateCcw size={15} />恢复默认</button>
        <span className="pw-scope-note">{scope === 'slot' ? '仅此存档生效' : '仅新开档继承'}</span>
        <button type="button" className="pw-btn pw-main" data-testid="editor-save"
          disabled={busy || !dirty || !draft.agentPool.length} onClick={() => void commit(false)}>
          <Check size={17} />{busy ? '保存中' : '保存'}
        </button>
      </>}
    </footer>
    {confirm === 'reset' && <Confirm title="恢复官方默认？" detail={'仅恢复' + scopes[scope] + '中 ' + player.handle + ' 的五维、定位与英雄池。'}
      action="确认恢复" onAccept={() => void commit(true)} onCancel={() => setConfirm(undefined)} />}
    {confirm === 'discard' && <Confirm title="放弃未保存的修改？" detail={'退出后，' + player.handle + ' 的本次修改不会保留。'}
      action="放弃修改" onAccept={() => onClose()} onCancel={() => setConfirm(undefined)} />}
  </Sheet>;
}

export function RosterEdit({ player, team }: Entry) {
  const [open, setOpen] = useState(false);
  const scope = useCareerStore(s => s.activeSlotId ? 'slot' : 'global');
  if (!officialPlayer(player.id)) return null;
  return <div className="pw-card-tools">
    <CustomMark id={player.id} scope={scope} />
    <button type="button" data-testid={'player-edit-' + player.id} aria-label={'编辑 ' + player.handle}
      title={'编辑' + scopes[scope]} onClick={() => setOpen(true)}><Pencil size={13} />编辑</button>
    {open && <PlayerEditor player={player} team={team} scope={scope} onClose={() => setOpen(false)} />}
  </div>;
}

// Always project the published source, not a previously opened card: a reset must
// remove the previous override even when the roster dialog stays open.
function publishedTeams(edition: CoachingEdition) {
  return edition === 'classic' ? TEAMS_2026 : historicalEdition(edition).playableTeams;
}

export function useInspectedTeam(team: Team | null) {
  const active = useCareerStore(s => s.activeSlotId);
  const current = useCareerStore(s => active && team ? s.teams[team.id] : undefined);
  const defaults = useCareerStore(s => s.globalPlayerPatches);
  if (!team || active) return current ?? team;
  const year = parseHistoricalYear(team.id);
  const source = publishedTeams(year && isArchivedSeasonYear(year) ? year : 'classic').find(t => t.id === team.id);
  return source && defaults ? projectTeam(source, defaults) : team;
}

function Library({ scope, edition, setEdition }: {
  scope: EditorScope; edition: CoachingEdition; setEdition: (edition: CoachingEdition) => void;
}) {
  const [region, setRegion] = useState('');
  const [club, setClub] = useState('');
  const [query, setQuery] = useState('');
  const [customOnly, setCustomOnly] = useState(false);
  const [entry, setEntry] = useState<Entry>();
  const [notice, setNotice] = useState<Notice>();
  const [pending, setPending] = useState<'reset' | File>();
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const global = scope === 'global';
  const patches = useCareerStore(s => global ? s.globalPlayerPatches : s.playerPatches);
  const activeTeams = useCareerStore(s => s.teams);
  const activeFree = useCareerStore(s => s.freeAgents);
  const userTeamId = useCareerStore(s => s.userTeamId);
  const slotLocked = useSlotLocked();
  const locked = !global && slotLocked;
  const target = global ? '个人默认库（全部赛季）' : '当前存档';
  const count = Object.keys(patches).length;
  const teams = useMemo(() => global ? publishedTeams(edition).map(t => projectTeam(t, patches)) :
    Object.values(activeTeams).sort((a, b) => Number(b.id === userTeamId) - Number(a.id === userTeamId)),
    [global, edition, patches, activeTeams, userTeamId]);
  const free = global ? (edition === 'classic' ? FREE_AGENTS_2026.map(p => editedPlayer(p, patches)) : []) : activeFree;
  const clubs = teams.filter(t => !region || t.region === region);
  const players: Entry[] = clubs.filter(t => !club || t.id === club)
    .flatMap(team => contractedPlayers(team).map(player => ({ player, team })));
  if (!region && (!club || club === 'free')) {
    for (const player of free) players.push({ player });
  }
  const term = query.toLowerCase().trim();
  const entries = players.filter(({ player, team }) =>
    (!customOnly || patches[player.id]) && (!term ||
      [player.handle, player.name, team?.shortName, team?.name].some(s => s?.toLowerCase().includes(term))));
  function clear() {
    setRegion(''); setClub(''); setQuery(''); setCustomOnly(false); setNotice(undefined);
  }
  function exportPatch() {
    try {
      const json = useCareerStore.getState().exportPlayerLibrary(scope);
      const link = document.createElement('a');
      const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
      link.href = url;
      link.download = '电竞经理-' + scopes[scope] + '-选手补丁.json';
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 30000);
      setNotice({ message: '已导出' + target + '的 ' + count + ' 项修改。' });
    } catch (error) { setNotice(failure(error)); }
  }
  async function replace() {
    if (!pending) return;
    setBusy(true);
    setPending(undefined);
    try {
      const store = useCareerStore.getState();
      if (pending === 'reset') await store.resetPlayerLibrary(scope);
      else await store.importPlayerLibrary(scope, await pending.text());
      clear();
      setNotice({ message: target + (pending === 'reset' ? '已恢复官方默认。' : '已导入补丁。') });
    } catch (error) { setNotice(failure(error)); }
    finally { setBusy(false); }
  }

  return <>
    <div className="pw-tools">
      <div className="pw-filters">
        <label className="pw-search"><Search size={17} />
          <input type="search" data-testid="workshop-search" value={query} aria-label="搜索选手或战队"
            placeholder="搜索选手或战队" onChange={e => setQuery(e.target.value)} />
        </label>
        {global && <select data-testid="workshop-edition" value={edition} aria-label="选择赛季"
          onChange={e => { clear(); setEdition(e.target.value === 'classic' ? 'classic' : Number(e.target.value) as CoachingEdition); }}>
          <option value="classic">经典模式</option>
          {[2024, 2025, 2026].map(year => <option key={year} value={year}>{year} 赛季</option>)}
        </select>}
        <select data-testid="workshop-region" value={region} aria-label="选择赛区" onChange={e => { setRegion(e.target.value); setClub(''); }}>
          <option value="">全部赛区</option>
          {REGIONS.map(r => <option key={r.id} value={r.id} title={r.nameZh}>{r.shortName}</option>)}
        </select>
        <select data-testid="workshop-team" value={club} aria-label="选择战队" onChange={e => setClub(e.target.value)}>
          <option value="">全部战队</option>
          {clubs.map(t => <option value={t.id} key={t.id} title={t.name}>{t.shortName}</option>)}
          {!region && free.length > 0 && <option value="free">自由选手</option>}
        </select>
      </div>
      <div className="pw-meta">
        <span aria-live="polite">{entries.length} 名选手</span>
        <label className="pw-filter-toggle"><input type="checkbox" checked={customOnly} onChange={e => setCustomOnly(e.target.checked)} />仅看自定义</label>
      </div>
    </div>
    <div className="pw-list" key={[query, region, club, edition, customOnly].join('/')}>
      {entries.map(item => {
        const { player, team } = item;
        const agent = AGENTS_BY_ID[player.agentPool[0] ?? ''];
        return <button type="button" key={player.id} className="pw-row" data-testid={'workshop-row-' + player.id}
          disabled={busy || !officialPlayer(player.id)} onClick={() => { setNotice(undefined); setEntry(item); }}>
          {team ? <ClubMark team={team} size="sm" /> : <UserRound size={23} />}
          <span className="pw-row-id">
            <span><b>{player.handle}</b>{patches[player.id] && <span className="pw-mark">自定义</span>}</span>
            <small>{team?.shortName ?? '自由选手'} · {roles[player.role]}</small>
          </span>
          {agent && <span className="pw-signature"><i style={{ backgroundColor: agent.color }} />{agent.nameZh}</span>}
          <span className="pw-row-score"><strong>{player.rating}</strong> OVR</span>
          <ChevronRight size={15} />
        </button>;
      })}
      {!entries.length && <div className="pw-empty">
        <p>{customOnly && !count ? '这个库还没有自定义选手。' : '没有符合条件的选手。'}</p>
        <button className="pw-btn" type="button" onClick={clear}>清除筛选</button>
      </div>}
    </div>
    <Status notice={notice} />
    <footer className="pw-actions">
      <span className="pw-file-count">{scopes[scope]} · {count} 项修改</span>
      <button type="button" className="pw-btn" data-testid="workshop-export" onClick={exportPatch} disabled={busy}>
        <Download size={15} />导出 JSON
      </button>
      <button type="button" className="pw-btn" disabled={busy || locked} onClick={() => file.current?.click()}>
        <Upload size={15} />导入
      </button>
      <input type="file" hidden accept=".json,application/json" ref={file} data-testid="workshop-import" aria-label="导入选手补丁"
        disabled={busy || locked} onChange={e => {
          const selected = e.target.files?.[0];
          e.target.value = '';
          if (!selected) return;
          if (selected.size > MAX_PATCH_BYTES) {
            setNotice({ error: true, message: '文件过大，补丁上限 ' + Math.round(MAX_PATCH_BYTES / 1024) + ' KB。' });
          } else setPending(selected);
        }} />
      <button type="button" className="pw-btn pw-warn" data-testid="workshop-reset" disabled={busy || locked || !count}
        onClick={() => setPending('reset')}><RotateCcw size={15} />全部重置</button>
    </footer>
    {pending && <Confirm title={pending === 'reset' ? '重置' + target + '？' : '导入并替换' + target + '？'}
      detail={pending === 'reset'
        ? '将清除' + target + '的全部 ' + count + ' 项修改。建议先导出备份。'
        : '“' + pending.name + '” 校验通过后将完整替换' + target + '中的自定义数据，不是追加。建议先导出备份。'}
      action={pending === 'reset' ? '确认重置' : '确认导入'}
      onAccept={() => void replace()} onCancel={() => setPending(undefined)} />}
    {entry && <PlayerEditor {...entry} scope={scope} onClose={result => { setEntry(undefined); setNotice(result); }} />}
  </>;
}

function Workshop({ initialEdition, onClose }: { initialEdition: CoachingEdition; onClose: () => void }) {
  const active = useCareerStore(s => !!s.activeSlotId);
  const [scope, setScope] = useState<EditorScope>(active ? 'slot' : 'global');
  const [edition, setEdition] = useState<CoachingEdition>(initialEdition === 2027 ? 'classic' : initialEdition);
  const locked = useSlotLocked();
  return <Sheet variant="library" name="选手数据工坊" onClose={onClose}>
    <header className="pw-head">
      <h2><SlidersHorizontal size={20} />选手数据工坊</h2>
      <div className="pw-scope" role="group" aria-label="修改范围">
        {(['slot', 'global'] as const).map(value =>
          <button type="button" data-testid={'workshop-scope-' + value} key={value} aria-pressed={scope === value}
            disabled={value === 'slot' && !active} onClick={() => setScope(value)}>{scopes[value]}</button>)}
      </div>
      <button type="button" className="pw-icon" data-dialog-start data-testid="workshop-close"
        aria-label="关闭工坊" onClick={onClose}><X size={20} /></button>
      <p>{scope === 'global' ? '新开档自动继承，已有存档不变。' :
        locked ? '备战或比赛进行中，当前存档只读。' : '仅修改当前存档，不影响其他存档或默认库。'}</p>
    </header>
    <Library scope={scope} key={scope} edition={edition} setEdition={setEdition} />
  </Sheet>;
}

export function WorkshopButton({ edition }: { edition: CoachingEdition }) {
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" aria-label="选手数据工坊" aria-haspopup="dialog" data-testid="workshop-open"
      className="pw-nav circuit-link" onClick={() => setOpen(true)}>
      <FolderOpen className="size-4" /><span>选手<span>数据</span>工坊</span>
    </button>
    {open && <Workshop initialEdition={edition} onClose={() => setOpen(false)} />}
  </>;
}
