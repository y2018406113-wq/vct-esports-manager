import type { Team } from '../../types';
import { defaultFive, legalMapLineup, registerForMaps } from '../../engine/MapLineups';

const role={Duelist:'决斗',Initiator:'先锋',Controller:'控场',Sentinel:'哨位',Flex:'自由人'};

export function MapRosterEditor({team,ids,onChange}:{team:Team;ids:readonly string[];onChange:(ids?:string[])=>void}) {
  const registered=registerForMaps(team);
  if (registered.length<=5) return null;
  const locked = !legalMapLineup(team,defaultFive(team));
  const choices = new Set(ids);
  const rotated = ids.some((id,i)=>id!==team.roster[i]?.id);
  return <section className="circuit-panel grid min-w-0 gap-2 p-3 sm:px-4" data-testid="map-roster-editor" aria-label="本图出场阵容">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <strong className="text-ink">本图出场阵容</strong>
      {rotated && <button type="button" className="mdm-secondary" onClick={()=>onChange()}>恢复默认五人</button>}
    </div>
    <p className="text-caption text-muted">{locked
      ? '当前注册名单不符合人数或外援限制，旧档默认名单保留。请先在管理中心纠正注册。'
      : '仅调整当前地图，不改俱乐部首发或其他地图。开赛后名单锁定；没有打到的图不计出场。'}</p>
    {!locked && <div className="grid min-w-0 gap-2 sm:grid-cols-2 lg:grid-cols-5">
      {ids.map((id,i)=>{
        const active=registered.find(p=>p.id===id);
        if (!active) return null;
        return <label key={i} className="grid min-w-0 gap-0.5 text-caption text-muted">
          <span>第 {i+1} 席 · {role[active.role]}</span>
          <select className="min-h-11 w-full min-w-0 rounded-control border border-rule bg-panel px-2 py-1 text-sm text-ink"
            data-testid={'map-roster-seat-'+i} aria-label={'替换 '+active.handle} value={id} onChange={e=>{
              const next=ids.map((p,j)=>i===j?e.target.value:p);
              if (legalMapLineup(team,next)) onChange(next);
            }}>
            {registered.filter(p=>p.id===id||!choices.has(p.id) && legalMapLineup(team,ids.map((q,j)=>j===i?p.id:q))).map(p=>
              <option key={p.id} value={p.id}>{p.handle} · {role[p.role]}{team.roster.includes(p)?'':' · 替补'}</option>)}
          </select>
        </label>;
      })}
    </div>}
  </section>;
}
