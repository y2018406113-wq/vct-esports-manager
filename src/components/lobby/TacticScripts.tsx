import { useState } from 'react';
import { MAPS_BY_ID } from '../../data';
import { defaultScript, defOpening, defMid, defPost, dutyChoices, midChoices, openingChoices, postChoices, riskChoices, scriptFor,
  type ScriptSide, type TacticScript } from '../../data/tacticScripts';
import { useCareerStore } from '../../store/useCareerStore';
import type { MapId, Team } from '../../types';

const sideLabels = { attack: '进攻', defense: '防守' } as const;
const field = 'min-h-11 w-full min-w-0 max-w-full rounded-control border border-rule bg-void px-2 text-sm text-ink focus:border-good';
const options = (choices: Record<string, string>) =>
  Object.entries(choices).map(([id, label]) => <option key={id} value={id}>{label}</option>);

interface Props { team: Team; maps: MapId[]; scope: string; locked: boolean }

export function TacticScripts(props: Props) {
  return <details data-testid="tactic-scripts" className="my-2 min-w-0 rounded-board border border-rule bg-raised/60 px-3 py-2">
    <summary className="min-h-11 cursor-pointer py-2 pr-10 text-sm font-semibold text-ink">三阶段战术剧本
      <span className="ml-2 text-caption font-normal text-good">分图 · 攻防</span>
    </summary>
    <Editor key={JSON.stringify([props.scope, props.team.id, props.team.roster.map(p => p.id)])} {...props} />
  </details>;
}

function Editor({ team, maps, scope, locked }: Props) {
  const [selected, setSelected] = useState<MapId>();
  const [side, setSide] = useState<ScriptSide>('attack');
  const [drafts, setDrafts] = useState<Record<string, TacticScript>>({});
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<{ error: boolean; text: string }>();
  const save = useCareerStore(s => s.saveTacticScript);
  const map = selected && maps.includes(selected) ? selected : maps[0]!;
  const key = map + ':' + side;
  const saved = scriptFor(team, map, side);
  const draft = drafts[key] ?? saved ?? defaultScript;
  const isAttack = side === 'attack';
  const stages = [
    { key: 'opening', label: '开局控图', choices: isAttack ? openingChoices : defOpening },
    { key: 'mid', label: '中期执行', choices: isAttack ? midChoices : defMid },
    { key: 'post', label: isAttack ? '落包后守点' : '落包后回防', choices: isAttack ? postChoices : defPost },
  ] as const;
  const edit = (patch: Partial<TacticScript>) => {
    setResult(undefined);
    setDrafts({ ...drafts, [key]: { ...draft, ...patch } });
  };
  async function persist(clear: boolean) {
    setPending(true);
    setResult(undefined);
    const ok = await save(scope, team.id, map, side, clear ? null : draft).catch(() => false);
    setPending(false);
    if (ok) {
      const next = { ...drafts };
      delete next[key];
      setDrafts(next);
    }
    setResult({ error: !ok, text: ok ? MAPS_BY_ID[map].nameZh + ' · ' + sideLabels[side] + (clear ? '已交回指挥' : '剧本已保存') :
      '未能保存，请检查首发和本机存储后重试。' });
  }
  return <fieldset disabled={pending || locked} className="min-w-0 space-y-2 pt-1 pb-2 sm:space-y-3">
    <div className="grid min-w-0 grid-cols-2 gap-2">
      <select aria-label="剧本地图" data-testid="script-map" value={map} className={field}
        onChange={e => { setSelected(e.target.value as MapId); setResult(undefined); }}>
        {maps.map(id => <option key={id} value={id}>{MAPS_BY_ID[id].nameZh}</option>)}
      </select>
      <div className="grid grid-cols-2 overflow-hidden rounded-control border border-rule">
        {(['attack', 'defense'] as const).map(s => <button type="button" key={s} aria-pressed={s === side}
          data-testid={'script-' + s} onClick={() => { setSide(s); setResult(undefined); }}
          className={'min-h-11 text-sm font-semibold ' + (s === side ? 'bg-good/15 text-good' : 'text-copy')}>{sideLabels[s]}</button>)}
      </div>
    </div>
    <p className="text-caption leading-5 text-copy">{locked ? '比赛进行中，请赛后编辑。' :
      '攻防分别保存，实况与模拟均生效。临场指令优先。'}</p>
    <div className="grid min-w-0 gap-2 lg:grid-cols-3">
      {stages.map(({ key, label, choices }, index) => <label key={key}
        className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-center gap-2 rounded-control border border-rule px-2 py-1 sm:py-2 lg:grid-cols-1">
        <span className="text-caption font-semibold text-ink"><span className="mr-1 text-good">0{index + 1}</span>{label}</span>
        <select className={field} aria-label={label} data-testid={'script-' + key} value={draft[key]}
          onChange={e => edit({ [key]: e.target.value })}>{options(choices)}</select>
      </label>)}
    </div>
    <div className="grid min-w-0 grid-cols-2 gap-2">
      <label className="grid min-w-0 gap-1 text-caption text-copy">经济倾向
        <select className={field} data-testid="script-risk" value={draft.risk}
          onChange={e => edit({ risk: e.target.value as TacticScript['risk'] })}>{options(riskChoices)}</select>
      </label>
      <label className="grid min-w-0 gap-1 text-caption text-copy">主狙优先权
        <select className={field} data-testid="script-sniper" value={draft.sniper ?? ''}
          onChange={e => edit({ sniper: e.target.value || undefined })}>
          <option value="">自动分配</option>
          {team.roster.map(p => <option key={p.id} value={p.id}>{p.handle}</option>)}
        </select>
      </label>
    </div>
    <p className="text-caption leading-5 text-copy">仅调整临界局开销，不强买主狙。换人后，新人由指挥安排。</p>
    <div className="grid min-w-0 grid-cols-2 gap-2 lg:grid-cols-5">
      {team.roster.map((p, i) => <label key={p.id} className="grid min-w-0 gap-1 text-caption text-copy">
        <span className="truncate" title={p.handle}>{p.handle}</span>
        <select className={field} data-testid={'script-duty-' + i} aria-label={p.handle + ' 职责倾向'}
          value={draft.duties[p.id] ?? ''} onChange={e => {
            const duties = { ...draft.duties };
            if (e.target.value) duties[p.id] = e.target.value as TacticScript['duties'][string];
            else delete duties[p.id];
            edit({ duties });
          }}>
          <option value="">指挥安排</option>{options(dutyChoices)}
        </select>
      </label>)}
    </div>
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" className="circuit-cta min-h-11 px-3" data-testid="script-save"
        onClick={() => { void persist(false); }}>{pending ? '正在保存…' : '保存' + sideLabels[side] + '剧本'}</button>
      {(saved || drafts[key]) && <button type="button" className="min-h-11 px-2 text-caption text-copy hover:underline"
        onClick={() => { void persist(true); }}>交回指挥</button>}
      {result ? <span className={result.error ? 'text-caption text-warn' : 'text-caption text-good'}
        role={result.error ? 'alert' : 'status'}>{result.text}</span> :
        <span className="text-caption text-muted">{drafts[key] ? '本侧未保存' : saved ? '已载入本侧剧本' : '未设置 · 指挥接管'}</span>}
    </div>
  </fieldset>;
}
