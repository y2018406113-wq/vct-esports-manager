import { sanitizeMatchEntryState } from '../../store/matchEntry';
import { useMemo, useState } from 'react';
import { TacticScripts } from './TacticScripts';
import { AGENTS, MAPS_BY_ID } from '../../data';
import { makeMapAgentPreset, mapPresetLocks, presetPoolConflicts } from '../../data/mapAgentPresets';
import { draftWithMapAgentPreset, recommendMapAgents } from '../../engine/BPEngine';
import { useCareerStore } from '../../store/useCareerStore';
import type { MapId, Team } from '../../types';

export function MapAgentPresets({ team:raw, maps, scope, locked }: { team: Team; maps: MapId[]; scope: string; locked: boolean }) {
  const team=useMemo(()=>sanitizeMatchEntryState(raw),[raw]);
  const [selected, setSelected] = useState<MapId>();
  const mapId = selected && maps.includes(selected) ? selected : maps[0];
  if (!mapId) return null;
  return <>
  <TacticScripts team={team} maps={maps} scope={scope} locked={locked} />
  <details className="my-2 rounded-board border border-rule bg-raised/60 px-3 py-2">
    <summary className="min-h-10 cursor-pointer py-2 text-sm font-semibold text-ink">分图默认英雄预设</summary>
    <div className="mb-2 flex flex-wrap items-center gap-2">
      <label className="text-caption text-copy">选择地图 <select aria-label="预设地图" value={mapId}
        onChange={e => setSelected(e.target.value as MapId)} className="ml-1 min-h-11 rounded-control border border-rule bg-void px-2 text-ink">
        {maps.map(id => <option key={id} value={id}>{MAPS_BY_ID[id].nameZh}</option>)}
      </select></label>
    </div>
    <PresetEditor key={JSON.stringify([scope, team.id, mapId, team.roster.map(p => p.id)])}
      team={team} mapId={mapId} scope={scope} locked={locked} />
  </details></>;
}

function PresetEditor({ team, mapId, scope, locked }: { team: Team; mapId: MapId; scope: string; locked: boolean }) {
  const [changed, setChanged] = useState<Record<string, string>>();
  const [notice, setNotice] = useState<{ text: string; error?: boolean }>();
  const [pending, setPending] = useState(false);
  const save = useCareerStore(s => s.saveMapAgentPreset);
  const held = mapPresetLocks(team, mapId);
  const count = Object.keys(held ?? {}).length;
  const picks = changed ?? (held ? draftWithMapAgentPreset(team, mapId) : undefined) ?? recommendMapAgents(team, mapId);
  const blocked = pending || locked;
  const valid = !!makeMapAgentPreset(team, picks);
  const unmet = presetPoolConflicts(team, mapId, picks);
  async function persist(next: Record<string, string> | null) {
    const unfamiliar = next ? team.roster.filter(p => !p.agentPool.includes(next[p.id] ?? '')) : [];
    if (unfamiliar.length && !window.confirm(unfamiliar.map(p => p.handle).join('、') + ' 当前选的是非熟练英雄。确认写入默认阵容？')) return;
    setPending(true);
    setNotice(undefined);
    const ok = await save(scope, team.id, mapId, next).catch(() => false);
    setPending(false);
    if (ok) setChanged(undefined);
    setNotice({ text: ok ? next ? '已保存 ' + MAPS_BY_ID[mapId].nameZh + ' 默认阵容' : '已清除本图默认阵容'
      : '未能保存，请核对首发名单或本机存储。', error: !ok });
  }

  return <section aria-label="首发五人默认英雄" className="space-y-2 pb-1">
    <p className="text-caption leading-5 text-copy">
      {held ? '沿用 ' + count + ' 名首发的预设' + (count < team.roster.length ? '，仅为空缺首发补位。' : '。')
        : '本图尚未保存，开赛沿用原自动选角。'} 以后进图自动带出，赛前仍可临时调整。
      {locked && ' 进行中的比赛不受影响，请赛后编辑。'}
    </p>
    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
      {team.roster.map(p => {
        const chosen = picks[p.id] ?? '';
        const used = new Set(Object.entries(picks).filter(([pid]) => pid !== p.id).map(([, id]) => id));
        const order = [...AGENTS.filter(a => p.agentPool.includes(a.id)).sort((a, b) => p.agentPool.indexOf(a.id) - p.agentPool.indexOf(b.id)),
          ...AGENTS.filter(a => !p.agentPool.includes(a.id))];
        return <label key={p.id} className="min-w-0 rounded-control border border-rule bg-void p-2 text-sm text-ink">
          <span className="mb-1 flex flex-wrap justify-between gap-1"><strong className="wrap-anywhere">{p.handle}</strong>
            {chosen && <small className={p.agentPool.includes(chosen) ? 'text-good' : 'text-warn'}>
              {p.agentPool[0] === chosen ? '招牌' : p.agentPool.includes(chosen) ? '擅长' : '池外 · 磨合'}
            </small>}
          </span>
          <select aria-label={p.handle + ' 默认英雄'} value={chosen} disabled={blocked}
            onChange={e => { setChanged({ ...picks, [p.id]: e.target.value }); setNotice(undefined); }}
            className="min-h-11 w-full rounded-control border border-rule bg-raised px-2 text-ink">
            <option value="">未选择</option>
            {order.map(a => <option key={a.id} value={a.id} disabled={used.has(a.id)}>{a.nameZh}{p.agentPool.includes(a.id) ? ' · 擅长' : ''}</option>)}
          </select>
        </label>;
      })}
    </div>
    {unmet.length > 0 && <p role="status" className="text-caption text-warn">
      {unmet.map(p => p.handle).join('、')} 的熟练英雄已被队友占用，已列出临时补位，可手动调整。
    </p>}
    {!valid && <p className="text-caption text-warn">请给 5 名首发分别选不同的英雄；想互换可先空出一个位置。</p>}
    <div className="flex flex-wrap items-center gap-2">
      <button className="min-h-11 rounded-control border border-rule px-3 text-copy hover:border-good disabled:opacity-60" type="button" disabled={blocked}
        onClick={() => { setChanged(recommendMapAgents(team, mapId)); setNotice(undefined); }}>一键按熟练度推荐</button>
      <button className="circuit-cta min-h-11 px-3" type="button" disabled={!valid || blocked}
        onClick={() => { void persist(picks); }}>{pending ? '正在保存…' : '保存本图阵容'}</button>
      {held && <button type="button" className="min-h-11 px-2 text-caption text-muted hover:underline disabled:opacity-60" disabled={blocked}
        onClick={() => { void persist(null); }}>清除本图预设</button>}
      {notice && <span role={notice.error ? 'alert' : 'status'} className={notice.error ? 'text-caption text-warn' : 'text-caption text-good'}>{notice.text}</span>}
    </div>
  </section>;
}
