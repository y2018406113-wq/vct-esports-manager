import { FileCheck2, X } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { academyRenewalPlayer, contractYearsLeft, expiringPlayers, renewalBlock, renewalQuote, renewalRoster } from '../../store/contractRenewal';
import { playerKey } from '../../store/playerRegions';
import { contractOf } from '../../store/transferEngine';
import { useCareerStore } from '../../store';
import type { Team } from '../../types';
import type { PromiseRole } from '../../types/transfer';
import { useCoachDialog } from './useCoachDialog';
import './club-finance.css';

const currency=new Intl.NumberFormat('zh-CN');
const money=(n:number)=>currency.format(n);

function RenewalDialog({playerId,close}:{playerId:string;close:()=>void}) {
  const state=useCareerStore();
  const dialog=useCoachDialog(), title=useId();
  const [years,setYears]=useState(1), [promise,setPromise]=useState<PromiseRole>('starter');
  const quote=renewalQuote(state,playerId,years,promise);
  const [salary,setSalary]=useState(quote?.floor??0);
  const [saving,setSaving]=useState(false), [result,setResult]=useState<{ok:boolean;message:string}>();
  const busy=useRef(false);
  const total=salary*years;
  const budgetOk=Number.isSafeInteger(total)&&salary>0&&total<=state.clubFinance.balance;
  const denied=quote?.blocked || quote?.roleRefusal || (!budgetOk ? '俱乐部余额不足以预付这份续约。' : '');

  async function offer() {
    if (busy.current || !quote || denied || result?.ok) return;
    busy.current=true; setSaving(true);
    try {
      setResult(await state.renewPlayerContract({playerId,quoteId:quote.quoteId,years,promise,salary}));
    } finally { busy.current=false; setSaving(false); }
  }
  return <dialog ref={dialog} className="finance-dialog" aria-labelledby={title}
    onCancel={e=>{e.preventDefault();e.stopPropagation();if(!saving)close();}}>
    <header className="finance-head">
      <div><p>合同管理 · 与原队续约</p><h2 id={title}>{quote?.player.handle ?? '选手'} · 续约谈判</h2></div>
      <button type="button" data-dialog-start className="circuit-link" aria-label="关闭续约谈判" disabled={saving}
        onClick={close}><X size={19}/></button>
    </header>
    <form className="finance-body space-y-3 text-sm" onSubmit={e=>{e.preventDefault();void offer();}}>
      {!quote ? <p role="alert">选手已不在名单中。请在自由市场查看。</p> : !result?.ok && <>
        <p className="text-copy">旧合同：{quote.current.expiresAfter} 赛季结束到期 · 年薪 {money(quote.current.salary)}。
          续约从 {quote.start} 赛季开始，当前合同和工资不变。</p>
        <fieldset disabled={saving} className="grid min-w-0 gap-2 sm:grid-cols-3">
          <label className="grid min-w-0 gap-1">续约年限
            <select aria-label="续约年限" className="min-h-11 rounded-control border border-rule bg-panel px-2" value={years}
              onChange={e=>setYears(Number(e.target.value))}>{[1,2,3].map(y=><option key={y} value={y}>{y} 年</option>)}</select>
          </label>
          <label className="grid min-w-0 gap-1">定位承诺
            <select aria-label="定位承诺" className="min-h-11 rounded-control border border-rule bg-panel px-2" value={promise}
              onChange={e=>setPromise(e.target.value as PromiseRole)}>
              <option value="core">绝对核心</option><option value="starter">继续首发</option><option value="rotation">轮换选手</option></select>
          </label>
          <label className="grid min-w-0 gap-1">续约年薪
            <input type="number" min={1} max={10_000_000} step={1} inputMode="numeric"
              className="min-h-11 min-w-0 rounded-control border border-rule bg-panel px-2"
              value={salary} onChange={e=>setSalary(Number(e.target.value))}/>
          </label>
        </fieldset>
        <p className="text-muted" aria-live="polite">球员期望年薪至少 {money(quote.floor)} · {quote.notes.join(' · ')}</p>
        <button type="button" className="circuit-link min-h-10" disabled={saving} onClick={()=>setSalary(quote.floor)}>按球员期望报价</button>
        <p className="text-copy">续至 {quote.end} 赛季末 · 只预付延长期间共 <strong>{money(total)}</strong>，
          不重复计入旧合同。可用资金 {money(state.clubFinance.balance)}。</p>
        {denied && <p className="text-warn" role="alert">{denied}</p>}
      </>}
      {result && <p role={result.ok?'status':'alert'} className={result.ok?'text-good':'text-warn'}>{result.message}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className="circuit-link min-h-11" disabled={saving} onClick={close}>{result?.ok?'返回合同管理':'暂不续约'}</button>
        {quote&&!result?.ok&&<button type="submit" className="circuit-cta min-h-11 px-3 disabled:opacity-50" disabled={saving||!!denied}>
          {saving?'正在确认并保存…':'提交续约报价'}</button>}
      </div>
    </form>
  </dialog>;
}

/** Synthetic second-team rows resolve back to the contract with the real parent. */
export function PlayerRenewal({playerId,prominent=false}:{playerId:string;prominent?:boolean}) {
  const state=useCareerStore();
  const [open,setOpen]=useState(false);
  const own=state.userTeamId ? state.teams[state.userTeamId] : undefined;
  const p=own && renewalRoster(state,own).find(p=>playerKey(p)===playerId.split(':p:').at(-1));
  if (!own || !p || !state.activeSlotId || p.emergencyCallUp) return null;
  const c=contractOf(state.transferMarket,p);
  const final=!c.renewal && c.expiresAfter!==undefined && c.expiresAfter<=state.seasonYear;
  const reason=renewalBlock(state,own,p,c);
  return <div className="flex min-w-0 flex-wrap items-center justify-between gap-1 text-xs text-muted">
    <span className="wrap-anywhere">合同：{c.expiresAfter ?? '待初始化'}{c.expiresAfter && ' 赛季末到期'}{c.renewal && ' · 已续约'}</span>
    {final && <button type="button" className={prominent?'circuit-cta min-h-11 shrink-0 px-3':'circuit-link min-h-11'}
      disabled={!!reason} aria-haspopup="dialog" aria-label={p.handle+' 续约谈判'} onClick={()=>setOpen(true)}>
      {prominent?'续约':'谈续约'}</button>}
    {final && reason && <p className="basis-full">{reason}</p>}
    {open && createPortal(<RenewalDialog key={p.id} playerId={p.id} close={()=>setOpen(false)}/>,document.body)}
  </div>;
}

export function ContractDesk({team,review=false,focus=false}:{team:Team;review?:boolean;focus?:boolean}) {
  const desk=useRef<HTMLElement>(null);
  useEffect(()=>{if(focus)desk.current?.scrollIntoView({block:'start'});},[focus]);
  const state=useCareerStore();
  const [selected,select]=useState<string>();
  if (!state.activeSlotId||state.userTeamId!==team.id) return null;
  const expiry=new Set(expiringPlayers(state,team).map(p=>p.id));
  const players=renewalRoster(state,team);
  if(review)players.sort((a,b)=>Number(expiry.has(b.id))-Number(expiry.has(a.id)));
  return <section ref={desk} className="circuit-panel min-w-0 scroll-mt-16 space-y-2 p-3 text-sm text-copy" aria-label="俱乐部合同管理">
    <h3 className="flex items-center gap-2 font-bold text-ink"><FileCheck2 size={17} aria-hidden="true"/> 合同管理</h3>
    <p className="text-xs text-muted">合同最后一年可续约。{state.grassroots?.tier==='challengers'
      ? '草根队和青训到期合同会保留至跨年前确认。'
      : '未续约的一线选手在本季结算后进入自由市场；青训可在跨年前最后确认。'}</p>
    <ul className="grid min-w-0 gap-2 lg:grid-cols-2">
      {players.map(p=>{
        const contract=contractOf(state.transferMarket,p);
        const block=renewalBlock(state,team,p,contract);
        const academy=academyRenewalPlayer(state,team,p);
        const expiring=expiry.has(p.id);
        const status=p.emergencyCallUp?'临时补位':contract.expiresAfter===undefined?'未载到期季':
          `${contract.expiresAfter} 赛季末到期 · 剩 ${contractYearsLeft(contract,state.seasonYear)} 季（含本季）`;
        return <li key={p.id} className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-control border border-rule bg-raised p-2.5">
          <div className="min-w-0 flex-1 basis-36 wrap-anywhere">
            <strong className="text-ink">{p.handle}</strong>
            {academy && <span className="ml-2 rounded bg-info/15 px-1.5 text-xs text-info">青训</span>}
            {expiring && <span className="ml-2 rounded bg-warn/15 px-1.5 text-xs text-warn">本季到期</span>}
            <p className="text-xs text-muted">{status}</p>
            {!p.emergencyCallUp && <p className="text-xs text-muted">当前年薪 {money(contract.salary)}
              {contract.renewal && <span className="text-good"> · 已续约，{contract.renewal.startsSeason} 起年薪 {money(contract.renewal.salary)}</span>}</p>}
          </div>
          {!block ? <button type="button" className={review&&expiring?'circuit-cta min-h-11 px-3':'circuit-link min-h-11'} aria-haspopup="dialog"
            aria-label={p.handle+' 续约谈判'} onClick={()=>select(p.id)}>谈续约</button> :
            expiring && <span className="basis-full text-xs text-warn">{block}</span>}
        </li>;
      })}
    </ul>
    {selected && createPortal(<RenewalDialog key={selected} playerId={selected} close={()=>select(undefined)}/>,document.body)}
  </section>;
}
