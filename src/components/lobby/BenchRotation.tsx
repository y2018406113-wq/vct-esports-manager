import { useState } from 'react';
import { ArrowLeftRight } from 'lucide-react';
import { useCareerStore } from '../../store';
import { getTeamIgl } from '../../engine/IglModifiers';
import type { RotationSession } from '../../store/benchRotation';
import { MAX_BENCH, MAX_REGISTERED, registrationSummary, contractOf } from '../../store/transferEngine';
import { MAX_IMPORTS } from '../../store/playerRegions';
import type { Team } from '../../types';
import { money, pickOutgoing } from './manager/market';
import { RegionBadge } from './PlayerRegion';
import { profile } from '../../store/playerDevelopment';
import { academyIntakeIssue } from '../../store/youthAcademy';

const roles = { Duelist:'决斗', Initiator:'先锋', Sentinel:'哨位', Controller:'控场', Flex:'自由人' };

export function BenchRotation({ team, session, pending, onChange }: {
  team: Team; session?: RotationSession; pending?: boolean; onChange?: (team:Team) => void;
}) {
  const state = useCareerStore();
  const [choices, choose] = useState<Record<string,string>>({});
  const [notice, say] = useState('');
  if (!state.activeSlotId || state.userTeamId !== team.id) return null;
  const {bench,registered,imports,salary,benchSalary} = registrationSummary(state,team);
  if (session && !bench.length) return null;
  const captain = getTeamIgl(team)?.id;
  const full = team.roster.length === 5;
  const lock = state.activeLiveMatch ? '本场结束后可轮换。' : state.transferMarket.loan ? '短租期间锁定首发。'
    : !session && state.preparation ? '请进入本场备战轮换。' : pending ? '正在保存本场备战…' : '';
  const mismatch = registered > MAX_REGISTERED || bench.length > MAX_BENCH || imports > MAX_IMPORTS;
  function swap(id:string, outgoing:string) {
    const result = full ? state.rotateBench(id,outgoing,session) : state.academyAction({kind:'restore',id,outgoing:''});
    say(result.message);
    if (result.ok) onChange?.(useCareerStore.getState().teams[team.id]!);
  }
  return <section className="circuit-panel mb-3 min-w-0 space-y-2.5 p-3 text-sm text-copy tabular-nums sm:px-4"
    aria-label="首发轮换" data-testid="bench-rotation">
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <strong className="flex items-center gap-2 text-ink"><ArrowLeftRight size={16} className="text-good"/>首发轮换</strong>
        <span className={mismatch?'text-warn':''}>注册 {registered}/{MAX_REGISTERED} · 替补 {bench.length}/{MAX_BENCH} · 外援 {imports}/{MAX_IMPORTS}</span>
      </div>
      <span className="text-caption text-muted">全队年薪 <b className="text-copy">{money(salary)}</b> · 替补年薪 {money(benchSalary)}</span>
    </div>
    {mismatch && <p className="text-warn">旧档超出注册限制，名单已保留。请先补齐首发空位或在转会窗内转出超额选手。</p>}
    {!bench.length ? <p className="text-caption text-muted">在管理中心签入替补，或从青训营提拔。锁窗后仍可轮换。</p> :
      <div className="grid min-w-0 gap-2 xl:grid-cols-2">
        {bench.map(p=>{
          const age = profile(p,state.seasonYear).age;
          const mayDemote = !session && age>=16 && age<=20 && !p.emergencyCallUp;
          const intakeIssue = mayDemote ? academyIntakeIssue(state) : '';
          const out = team.roster.find(row=>row.id===choices[p.id]) ?? pickOutgoing(team,p);
          return <div key={p.id} className="flex min-w-0 flex-wrap items-center gap-2 rounded-control border border-rule bg-raised p-2.5">
            <div className="min-w-0 flex-1 basis-36 wrap-anywhere">
              <strong className="text-ink">{p.handle}</strong> <span className="text-good">{roles[p.role]} {p.rating}</span>
              <div className="text-caption text-muted"><RegionBadge player={p} team={team} showLocal/>
                {' · '}{money(contractOf(state.transferMarket,p).salary)}/年</div>
            </div>
            <div className="flex min-w-0 flex-1 basis-60 items-center gap-2">
              {out && full && <select aria-label={p.handle+' 换下首发'} value={out.id} disabled={!!lock}
                className="min-h-11 min-w-0 flex-1 rounded-control border border-rule bg-panel px-2 text-ink"
                onChange={e=>choose({...choices,[p.id]:e.target.value})}>
                {team.roster.map(row=><option value={row.id} key={row.id}>
                  换下 {row.handle} · {roles[row.role]} {row.rating}{row.id===captain?' · 指挥':''}
                </option>)}
              </select>}
              <button type="button" data-testid={'bench-in-'+p.id} aria-label={'换上 '+p.handle}
                disabled={!!lock || (mismatch && full)} className="circuit-cta min-h-11 shrink-0 px-4 disabled:opacity-50"
                onClick={()=>swap(p.id,out?.id??'')}>{full?'换上':'补入首发'}</button>
            </div>
            {mayDemote && <div className="basis-full">
              <button type="button" className="circuit-cta min-h-11 px-3 disabled:opacity-50" disabled={!!intakeIssue}
                onClick={()=>{const result=state.academyAction({kind:'demote',id:p.id});say(result.message);
                  if(result.ok)onChange?.(useCareerStore.getState().teams[team.id]!);
                }}>下放青训营历练</button>
              {intakeIssue && <span className="ml-2 text-caption text-muted">{intakeIssue}</span>}
            </div>}
          </div>;
        })}
      </div>}
    {session && <p className="text-caption text-muted">本次调整适用于整场系列赛及后续比赛。保留其他四人的配阵，新人优先选用擅长的特工。</p>}
    {(!!bench.length || !!notice) && <p role="status" className="text-good empty:hidden">{lock || notice}</p>}
  </section>;
}
