import { useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useCareerStore } from '../../store';
import { expiringAcademy, renewalQuote, type RenewalRequest } from '../../store/contractRenewal';
import { ContractDesk } from './ContractDesk';
import { useCoachDialog } from './useCoachDialog';

export function SeasonRenewalGate({onAdvance,disabled,children,className}:{
  onAdvance:()=>void;disabled?:boolean;children:ReactNode;className:string;
}) {
  const [open,setOpen]=useState(false);
  const s=useCareerStore();
  const team=s.userTeamId?s.teams[s.userTeamId]:undefined;
  const pending=team?expiringAcademy(s,team).length:0;
  return <>
    <button type="button" className={className} disabled={disabled} data-testid="season-renewal-gate"
      onClick={()=>{if(pending)setOpen(true);else onAdvance();}}>{children}</button>
    {pending>0&&<p className="text-xs text-warn">还有 {pending} 名青训合同待处理。</p>}
    {open&&team&&createPortal(<Review close={()=>setOpen(false)} onAdvance={onAdvance}/>,document.body)}
  </>;
}

function offers(s:ReturnType<typeof useCareerStore.getState>) {
  const team=s.userTeamId?s.teams[s.userTeamId]:undefined;
  return (team?expiringAcademy(s,team):[]).flatMap(p=>{
    const q=renewalQuote(s,p.id,1,'starter');
    return q&&!q.blocked&&!q.roleRefusal?[{
      handle:p.handle, request:{playerId:p.id,quoteId:q.quoteId,years:1,promise:'starter' as const,salary:q.floor},
    }]:[];
  });
}

function Review({close,onAdvance}:{close:()=>void;onAdvance:()=>void}) {
  const s=useCareerStore();
  const team=s.userTeamId?s.teams[s.userTeamId]:undefined;
  const pending=team?expiringAcademy(s,team):[];
  const list=offers(s), title=useId(), ref=useCoachDialog();
  const [draft,setDraft]=useState<typeof list>();
  const [notice,setNotice]=useState<{ok:boolean;message:string}>();
  const [busy,setBusy]=useState(false), saving=useRef(false);
  const total=(items:typeof list)=>items.reduce((n,q)=>n+q.request.salary,0);
  const limit=draft??list;
  const cost=total(limit);
  const blocked=cost>s.clubFinance.balance;
  async function renew(accepted:{request:RenewalRequest}[]) {
    if (saving.current||blocked||!accepted.length) return;
    saving.current=true;setBusy(true);
    try {
      const result=await s.renewAcademyContracts(accepted.map(q=>q.request));
      setNotice(result);
      setDraft(undefined);
    } finally { saving.current=false;setBusy(false); }
  }
  if (!team) return null;
  return <dialog ref={ref} className="finance-dialog" aria-labelledby={title} data-testid="season-renewal-review"
    onCancel={e=>{e.preventDefault();e.stopPropagation();if(!saving.current)close();}}>
    <header className="finance-head">
      <div><p>{s.seasonYear} 赛季 · 合同交接</p><h2 id={title}>推进前检查续约</h2></div>
      <button type="button" className="circuit-link min-h-11" disabled={busy} data-dialog-start onClick={close}>返回</button>
    </header>
    <div className="finance-body space-y-3">
      {pending.length>0 ? <p data-testid="academy-expiry-warning" className="rounded-control border border-warn/30 bg-warn/10 p-3 text-sm text-warn">
        还有 <strong>{pending.length} 名青训</strong>未续约；直接推进，他们将离队进入自由市场。
      </p>:<p className="text-good">青训合同已全部处理，可以继续。</p>}
      {!draft&&<ContractDesk team={team} review/>}
      {draft&&<section className="space-y-2" aria-label="一键续约报价">
        <p>以下 {draft.length} 名青训按各自的最低接受年薪续约 1 年，下赛季起生效：</p>
        <ul className="space-y-1">{draft.map(x=><li key={x.request.playerId} className="wrap-anywhere">{x.handle} · {x.request.salary.toLocaleString('zh-CN')}</li>)}</ul>
        <p>合计预付 <strong>{cost.toLocaleString('zh-CN')}</strong> 游戏币，不重复收取当前合同工资。</p>
      </section>}
      {blocked&&<p role="alert" className="text-warn">余额不足以预付全部续约。可逐个选择续约，不会自动扣款。</p>}
      {notice&&<p role={notice.ok?'status':'alert'} className={notice.ok?'text-good':'text-warn'}>{notice.message}</p>}
      <div className="flex flex-wrap gap-2">
        {draft ? <>
          <button type="button" className="circuit-cta min-h-11 px-3" disabled={busy||blocked} onClick={()=>void renew(draft)}>确认预付并续约</button>
          <button type="button" className="circuit-link min-h-11" disabled={busy} onClick={()=>setDraft(undefined)}>取消批量续约</button>
        </> : <>
          {list.length>0&&<button type="button" className="circuit-cta min-h-11 px-3" disabled={busy||blocked}
            onClick={()=>{setNotice(undefined);setDraft(list);}}>一键续约青训（{list.length} 人）</button>}
          <button type="button" data-testid="confirm-season-advance" className={pending.length?'circuit-link min-h-11 text-warn':'circuit-cta min-h-11 px-3'}
            disabled={busy} onClick={()=>{close();onAdvance();}}>
            {pending.length?'不续约，确认推进':'确认推进新赛季'}</button>
        </>}
      </div>
    </div>
  </dialog>;
}
