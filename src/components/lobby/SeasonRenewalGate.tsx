import { useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useCareerStore } from '../../store';
import { expiringAcademy, expiringGrassroots, renewalQuote, type RenewalRequest } from '../../store/contractRenewal';
import { ContractDesk } from './ContractDesk';
import { useCoachDialog } from './useCoachDialog';

export function SeasonRenewalGate({onAdvance,disabled,children,className}:{
  onAdvance?:()=>void;disabled?:boolean;children:ReactNode;className:string;
}) {
  const [open,setOpen]=useState(false);
  const pending=useCareerStore(s=>{
    const team=s.userTeamId?s.teams[s.userTeamId]:undefined;
    return team?expiringAcademy(s,team).length+expiringGrassroots(s,team).length:0;
  });
  if(!onAdvance&&!pending&&!open)return null;
  return <>
    <button type="button" className={className} disabled={disabled} data-testid={onAdvance?'season-renewal-gate':'bulk-renewal-desk'}
      onClick={()=>{if(pending||!onAdvance)setOpen(true);else onAdvance();}}>{children}</button>
    {onAdvance&&pending>0&&<p className="text-xs text-warn">还有 {pending} 名选手合同待处理。</p>}
    {open&&createPortal(<Review close={()=>setOpen(false)} onAdvance={onAdvance}/>,document.body)}
  </>;
}

type Group='academy'|'grassroots';
function offers(s:ReturnType<typeof useCareerStore.getState>,group:Group) {
  const team=s.userTeamId?s.teams[s.userTeamId]:undefined;
  return (team?(group==='academy'?expiringAcademy(s,team):expiringGrassroots(s,team)):[]).flatMap(p=>{
    const q=renewalQuote(s,p.id,1,'starter');
    return q&&!q.blocked&&!q.roleRefusal?[{
      handle:p.handle, request:{playerId:p.id,quoteId:q.quoteId,years:1,promise:'starter' as const,salary:q.floor},
    }]:[];
  });
}

function Review({close,onAdvance}:{close:()=>void;onAdvance?:()=>void}) {
  const s=useCareerStore();
  const team=s.userTeamId?s.teams[s.userTeamId]:undefined;
  const pending=team?expiringAcademy(s,team):[];
  const seniors=team?expiringGrassroots(s,team):[];
  const totalPending=pending.length+seniors.length;
  const lists={academy:offers(s,'academy'),grassroots:offers(s,'grassroots')};
  const title=useId(), ref=useCoachDialog();
  const [draft,setDraft]=useState<{group:Group;items:ReturnType<typeof offers>}>();
  const [notice,setNotice]=useState<{ok:boolean;message:string}>();
  const [busy,setBusy]=useState(false), saving=useRef(false);
  const total=(items:ReturnType<typeof offers>)=>items.reduce((n,q)=>n+q.request.salary,0);
  const cost=total(draft?.items??[]);
  const blocked=cost>s.clubFinance.balance;
  const unaffordable=Object.values(lists).some(items=>total(items)>s.clubFinance.balance);
  async function renew(group:Group,accepted:{request:RenewalRequest}[]) {
    if (saving.current||blocked||!accepted.length) return;
    saving.current=true;setBusy(true);
    try {
      const result=await s.renewAcademyContracts(accepted.map(q=>q.request),group);
      setNotice(result);
      setDraft(undefined);
    } finally { saving.current=false;setBusy(false); }
  }
  if (!team) return null;
  return <dialog ref={ref} className="finance-dialog" aria-labelledby={title} data-testid="season-renewal-review"
    onCancel={e=>{e.preventDefault();e.stopPropagation();if(!saving.current)close();}}>
    <header className="finance-head">
      <div><p>{s.seasonYear} 赛季 · 合同交接</p><h2 id={title}>{onAdvance?'推进前检查续约':'批量续约 · 合同管理'}</h2></div>
      <button type="button" className="circuit-link min-h-11" disabled={busy} data-dialog-start onClick={close}>返回</button>
    </header>
    <div className="finance-body space-y-3">
      {totalPending>0 ? <p data-testid="academy-expiry-warning" className="rounded-control border border-warn/30 bg-warn/10 p-3 text-sm text-warn">
        还有 <strong>{[seniors.length?''+seniors.length+' 名草根队选手':'',pending.length?''+pending.length+' 名青训':''].filter(Boolean).join('、')}</strong>未续约；{onAdvance?'直接推进，他们将离队进入自由市场。':'可在跨年前决定去留。'}
      </p>:<p className="text-good">到期合同已处理，可以继续。</p>}
      {draft&&<section className="space-y-2" aria-label="一键续约报价">
        <p>以下 {draft.items.length} 名{draft.group==='grassroots'?'草根队选手':'青训'}按各自的最低接受年薪续约 1 年，下赛季起生效：</p>
        <ul className="space-y-1">{draft.items.map(x=><li key={x.request.playerId} className="wrap-anywhere">{x.handle} · {x.request.salary.toLocaleString('zh-CN')}</li>)}</ul>
        <p>合计预付 <strong>{cost.toLocaleString('zh-CN')}</strong> 游戏币，不重复收取当前合同工资。</p>
      </section>}
      {(draft?blocked:unaffordable)&&<p role="alert" className="text-warn">余额不足以预付全部续约。可逐个选择续约，不会自动扣款。</p>}
      {notice&&<p role={notice.ok?'status':'alert'} className={notice.ok?'text-good':'text-warn'}>{notice.message}</p>}
      <div className="flex flex-wrap gap-2">
        {draft ? <>
          <button type="button" className="circuit-cta min-h-11 px-3" disabled={busy||blocked} onClick={()=>void renew(draft.group,draft.items)}>确认预付并续约</button>
          <button type="button" className="circuit-link min-h-11" disabled={busy} onClick={()=>setDraft(undefined)}>取消批量续约</button>
        </> : <>
          {(['grassroots','academy'] as const).map(group=>lists[group].length>0&&<button key={group} type="button"
            className="circuit-cta min-h-11 px-3" disabled={busy||total(lists[group])>s.clubFinance.balance}
            onClick={()=>{setNotice(undefined);setDraft({group,items:lists[group]});}}>
            一键续约{group==='grassroots'?'草根阵容':'青训'}（{lists[group].length} 人）</button>)}
          {onAdvance&&<button type="button" data-testid="confirm-season-advance" className={totalPending?'circuit-link min-h-11 text-warn':'circuit-cta min-h-11 px-3'}
            disabled={busy} onClick={()=>{close();onAdvance();}}>
            {totalPending?'不续约，确认推进':'确认推进新赛季'}</button>}
        </>}
      </div>
      {!draft&&<ContractDesk team={team} review/>}
    </div>
  </dialog>;
}
