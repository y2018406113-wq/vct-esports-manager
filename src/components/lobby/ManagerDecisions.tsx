import { pendingDecision } from '../../store/managerDecisions';
import { useCareerStore } from '../../store/useCareerStore';

export default function ManagerDecisions(){
  const s=useCareerStore();
  const item=pendingDecision(s), history=s.coachOffice.decisions;
  const locked=!!(s.activeLiveMatch||s.activeChallengersMatch||s.preparation);
  return <section className="circuit-panel coach-office-box" data-testid="manager-decisions">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2>经理人抉择 {item&&<small className="text-good">{item.done+1} / {item.total}</small>}</h2>
      <button type="button" role="switch" aria-checked={!!history?.auto} disabled={locked}
        className="circuit-link min-h-11" onClick={()=>s.manageDecision(!history?.auto)}>
        秘书全托管 · {history?.auto?'开':'关'}
      </button>
    </div>
    {item&&!history?.auto&&<>
      <p className="my-2 text-sm text-ink">{item.fact}。今天的沟通时间怎么安排？</p>
      <div className="grid gap-2 sm:grid-cols-2">
        <button type="button" disabled={locked} className="rounded-xl border border-good/40 bg-good/10 p-3 text-left text-sm text-good" onClick={()=>s.manageDecision('focus',item.key)}>
          单谈 · {item.focus.handle}<small className="block text-copy">本人士气 +4，其他队员不变</small></button>
        <button type="button" disabled={locked} className="rounded-xl border border-sky-400/40 bg-sky-400/10 p-3 text-left text-sm text-sky-300" onClick={()=>s.manageDecision('team',item.key)}>
          首发团建<small className="block text-copy">五人士气各 +1，放弃单人重点激励</small></button>
        {item.fee>0&&<button type="button" disabled={locked} className="rounded-xl border border-amber-400/40 bg-amber-400/10 p-3 text-left text-sm text-amber-300 sm:col-span-2" onClick={()=>s.manageDecision('sponsor',item.key)}>
          出席品牌活动<small className="block text-copy">俱乐部资金 +{item.fee}，放弃本次士气提升</small></button>}
      </div>
    </>}
    <p className="mt-2 text-caption text-muted">{locked?'备战或实况中，归队后处理。':history?.auto?'秘书将自动安排首发团建。':'每阶段 1 至 2 次，跨阶段未处理的机会失效。'}士气上限 100。</p>
    {history?.summary&&<p role="status" className="mt-2 text-sm text-good">{history.summary}</p>}
  </section>;
}
