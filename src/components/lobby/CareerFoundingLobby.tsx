import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { CAREER_FOUNDING_CONFIG as config } from '../../data/careerModeConfig';
import {
  deleteFoundingDraft,
  listFoundingDrafts,
  saveFoundingDraft,
  validateFoundingPlan,
  type FoundingDraft,
  type FoundingPlan,
} from '../../store/careerFoundingStorage';

const inputStyle = 'w-full rounded-lg border border-white/15 bg-[#0A0E14] px-3 py-2 text-white focus:border-[#00E5CC]';
const secondaryStyle = 'rounded-lg border border-white/15 px-3 py-2 text-sm font-semibold hover:bg-white/10';
const emptyPlan = (): FoundingPlan => ({ name: '', shortName: '', primaryColor: config.defaultPrimaryColor, playerIds: [] });

export function CareerFoundingLobby() {
  const [plan, setPlan] = useState(emptyPlan);
  const [drafts, setDrafts] = useState<FoundingDraft[]>([]);
  const [activeId, setActiveId] = useState<string>();
  const [query, setQuery] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);

  useEffect(() => {
    try {
      setDrafts(listFoundingDrafts());
    } catch {
      setError('无法读取本地草稿，请确认浏览器未禁用站点存储。');
    }
  }, []);

  const visibleCandidates = useMemo(() => {
    const search = query.trim().toLowerCase();
    if (!search) return config.previewCandidates;
    return config.previewCandidates.filter((player) =>
      [player.handle, player.name, player.teamId, player.role].some((part) => part.toLowerCase().includes(search)));
  }, [query]);

  function updatePlan(fields: Partial<FoundingPlan>) {
    setPlan((previous) => ({ ...previous, ...fields }));
    setNotice('');
    setError('');
  }

  function selectPlayer(playerId: string) {
    const ids = plan.playerIds;
    if (ids.includes(playerId)) updatePlan({ playerIds: ids.filter((id) => id !== playerId) });
    else if (ids.length < config.rosterSize) updatePlan({ playerIds: [...ids, playerId] });
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setNotice('');
    const invalid = validateFoundingPlan(plan);
    if (invalid) {
      setError(invalid);
      return;
    }
    try {
      const draft = saveFoundingDraft(plan, activeId);
      setDrafts((previous) => [draft, ...previous.filter((entry) => entry.slotId !== draft.slotId)]);
      setActiveId(draft.slotId);
      setPlan(draft);
      setError('');
      setNotice('建队草稿已保存。尚未签约或开赛。');
    } catch {
      setError('草稿未能写入，请检查浏览器站点存储。');
    }
  }

  function openDraft(draft?: FoundingDraft) {
    setActiveId(draft?.slotId);
    setPlan(draft ?? emptyPlan());
    setQuery('');
    setNotice('');
    setError('');
    setPendingDelete(null);
  }

  function removeDraft(slotId: string) {
    try {
      deleteFoundingDraft(slotId);
      setDrafts((previous) => previous.filter((entry) => entry.slotId !== slotId));
      setPendingDelete(null);
      if (activeId === slotId) openDraft();
      setError('');
      setNotice('草稿已删除。');
    } catch {
      setError('未能删除本地草稿。');
    }
  }

  return (
    <main className="broadcast-grid-bg min-h-screen px-4 py-6 sm:px-8">
      <div className="mx-auto max-w-7xl space-y-4">
        <header className="circuit-panel space-y-2 p-5">
          <p className="vct-section-label text-[#7CEEE0]">CHALLENGERS · 建队预览</p>
          <h1 className="text-2xl font-bold text-white">生涯模式 <span className="text-sm text-amber-200">测试版</span></h1>
          <p className="max-w-3xl text-sm leading-6 text-slate-300">
            当前可以从零设计队伍，保存五人名单草稿。次级队伍、正式签约预算与赛制待确认，暂未开放接管或开赛。
          </p>
        </header>

        <section aria-labelledby="career-drafts-heading" className="circuit-panel p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="career-drafts-heading" className="font-bold text-white">生涯模式存档 · 建队草稿</h2>
            <button type="button" className={secondaryStyle} onClick={() => openDraft()}>新建草稿</button>
          </div>
          {!drafts.length ? <p className="mt-2 text-sm text-slate-400">暂无已保存草稿。</p> : (
            <ul className="mt-3 grid gap-2 sm:grid-cols-2">
              {drafts.map((draft) => (
                <li key={draft.slotId} className="vct-inset flex flex-wrap items-center gap-2 rounded-lg p-3">
                  <span className="h-3 w-3 rounded-full border border-white/25" style={{ backgroundColor: draft.primaryColor }} />
                  <span className="flex-1 text-sm font-semibold text-white">{draft.name} · {draft.shortName}</span>
                  {pendingDelete === draft.slotId ? (
                    <>
                      <button type="button" className={secondaryStyle} onClick={() => removeDraft(draft.slotId)}>确认删除</button>
                      <button type="button" className={secondaryStyle} onClick={() => setPendingDelete(null)}>取消</button>
                    </>
                  ) : (
                    <>
                      <button type="button" className={secondaryStyle} aria-label={`读取 ${draft.name}`} onClick={() => openDraft(draft)}>读取</button>
                      <button type="button" className={secondaryStyle} aria-label={`删除 ${draft.name}`} onClick={() => setPendingDelete(draft.slotId)}>删除</button>
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>

        <form onSubmit={save} className="circuit-panel space-y-4 p-5" aria-labelledby="career-founding-heading">
          <h2 id="career-founding-heading" className="text-lg font-bold text-white">白手起家 · 组建新队</h2>
          <div className="grid gap-3 sm:grid-cols-[2fr_1fr_auto]">
            <label className="space-y-1 text-sm text-slate-300">
              <span>队名</span>
              <input required className={inputStyle} maxLength={config.maxTeamNameLength} value={plan.name} onChange={(event) => updatePlan({ name: event.target.value })} />
            </label>
            <label className="space-y-1 text-sm text-slate-300">
              <span>简称</span>
              <input required className={inputStyle} maxLength={config.maxShortNameLength} value={plan.shortName} onChange={(event) => updatePlan({ shortName: event.target.value })} />
            </label>
            <label className="space-y-1 text-sm text-slate-300">
              <span className="block">主色</span>
              <input type="color" value={plan.primaryColor} onChange={(event) => updatePlan({ primaryColor: event.target.value })} className="h-10 w-20 cursor-pointer rounded border border-white/15 bg-[#0A0E14] p-1" />
            </label>
          </div>

          <fieldset className="space-y-3">
            <legend className="font-bold text-white">首发名单 · {plan.playerIds.length}/{config.rosterSize}</legend>
            <p className="text-sm text-slate-400">
              候选人来自现有选手数据，名单仅供建队预览，并不代表这些选手可以签约。
            </p>
            <div className="flex flex-wrap gap-2" aria-label="已选选手">
              {plan.playerIds.map((id) => {
                const player = config.previewCandidates.find((item) => item.id === id);
                if (!player) return null;
                return <button key={id} type="button" className={secondaryStyle} aria-label={`移除 ${player.handle}`} onClick={() => selectPlayer(id)}>{player.handle} ×</button>;
              })}
            </div>
            <label className="block space-y-1 text-sm text-slate-300">
              <span>筛选选手</span>
              <input className={inputStyle} value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索选手、战队或位置" />
            </label>
            <ul className="vct-inset grid max-h-64 gap-1 overflow-y-auto rounded-lg p-2 sm:grid-cols-2 lg:grid-cols-3">
              {visibleCandidates.map((player) => {
                const checked = plan.playerIds.includes(player.id);
                return (
                  <li key={player.id}>
                    <label className="flex items-center gap-2 rounded px-2 py-1.5 text-sm text-slate-200 hover:bg-white/5 has-[:disabled]:opacity-50">
                      <input type="checkbox" checked={checked} disabled={!checked && plan.playerIds.length >= config.rosterSize} onChange={() => selectPlayer(player.id)} />
                      <span className="min-w-0 flex-1 truncate font-semibold">{player.handle}</span>
                      <span className="text-xs text-slate-400">{player.role}</span>
                      <span title="原有选手评分" className="w-7 text-right font-mono text-[#7CEEE0]">{player.rating}</span>
                    </label>
                  </li>
                );
              })}
            </ul>
            {visibleCandidates.length === 0 && <p className="text-sm text-slate-400">没有匹配的候选选手。</p>}
          </fieldset>
          {error && <p className="text-sm text-rose-300" role="alert">{error}</p>}
          {notice && <p className="text-sm text-[#7CEEE0]" role="status">{notice}</p>}
          <button type="submit" className="circuit-cta rounded-lg px-4 py-2 text-sm">保存建队草稿</button>
        </form>
      </div>
    </main>
  );
}
