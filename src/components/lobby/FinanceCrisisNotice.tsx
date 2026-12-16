import { AlertTriangle } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { useCareerStore } from '../../store';
import { CRISIS_REPUTATION_LOSS, CRISIS_SIGNING_MAX_SALARY, isFinanceCrisis, isSeasonRescue, MIN_RESCUE_BALANCE } from '../../store/financeCrisis';
import { useCoachDialog } from './useCoachDialog';
import './club-finance.css';

const money = (n: number) => n.toLocaleString('zh-CN');

export function FinanceCrisisNotice({ active, onMarket, onAcademy, onSell }: {
  active: boolean; onMarket: () => void; onAcademy: () => void; onSell: () => void;
}) {
  const finance = useCareerStore(s => s.clubFinance);
  const slot = useCareerStore(s => s.activeSlotId);
  const career = useCareerStore(s => s.careerId);
  const year = useCareerStore(s => s.seasonYear);
  const owner = useCareerStore(s => s.userTeamId);
  const size = useCareerStore(s => s.userTeamId ? s.teams[s.userTeamId]?.roster.length ?? 0 : 0);
  const fill = useCareerStore(s => s.fillCrisisLineup);
  const inCrisis = !!slot && isFinanceCrisis(finance.balance);
  const rescued = !!slot && !!owner && isSeasonRescue(finance,year,owner);
  const key = 'vct-crisis-seen:' + (career ?? slot) + ':' + year;
  const seen = useRef<string | undefined>(undefined);
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState('');
  const dialog = useCoachDialog(open && active && inCrisis);
  const title = useId();

  useEffect(() => {
    if (!active || !inCrisis || seen.current === key) return;
    try { if (window.sessionStorage.getItem(key)) return; } catch { /* private browsing */ }
    function show() {
      if (seen.current === key || document.querySelector('dialog[open]')) return;
      seen.current = key;
      try { window.sessionStorage.setItem(key,'1'); } catch { /* use in-memory marker */ }
      setOpen(true);
    }
    // Preserve the current modal (e.g. the just-finished match or update notice).
    const pending = new MutationObserver(show);
    pending.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['open']});
    const frame = requestAnimationFrame(show);
    return () => { cancelAnimationFrame(frame); pending.disconnect(); };
  },[active,inCrisis,key]);

  function navigate(action: () => void) { setOpen(false); action(); }
  if (!active || (!inCrisis && !rescued)) return null;
  const freeFill = <button type="button" className="circuit-link min-h-11"
    onClick={() => { const result = fill(); setMessage(result.message); if(result.ok)setOpen(false); }}>免费补齐首发</button>;
  return <>
    <aside className="circuit-panel mx-gutter my-3 p-3 text-sm" aria-label="财政状态" data-testid="finance-crisis-status">
      <p className="flex flex-wrap items-center gap-2 font-bold text-warn"><AlertTriangle size={17} aria-hidden="true"/>
        {inCrisis ? '财政预警 · 现金 ' + money(finance.balance) : '母公司应急保底 · 本季锁定稳健赞助'}
      </p>
      {rescued && <p className="mt-1 text-copy">本季已补至 {money(MIN_RESCUE_BALANCE)} 安全线，赞助声望 −{CRISIS_REPUTATION_LOSS}，不会重复注资。</p>}
      {inCrisis && <p className="mt-1 text-copy">付费引援已冻结。可出售高薪球员、免签合规低薪自由人或免费补位，存档仍可继续。</p>}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {inCrisis && <button type="button" className="circuit-link min-h-11" onClick={()=>setOpen(true)}>查看财政预警</button>}
        {size<5 && freeFill}
      </div>
      {message && <p role="status" className="mt-1 text-copy">{message}</p>}
    </aside>
    {open && inCrisis && <dialog ref={dialog} className="finance-dialog" aria-labelledby={title}
      onCancel={e=>{e.preventDefault();setOpen(false);}}>
      <header className="finance-head">
        <div><p>俱乐部经营 · 赤字处理</p><h2 id={title}>俱乐部触发财政预警</h2></div>
        <button type="button" data-dialog-start className="circuit-link" aria-label="关闭财政预警" onClick={()=>setOpen(false)}>×</button>
      </header>
      <div className="finance-body space-y-3 text-copy">
        <p>当前余额 <strong className="text-warn">{money(finance.balance)}</strong>。不会强制结束生涯，也不会自动卖掉球员。</p>
        <p>出售高薪球员可回血；补阵容时可免签年薪不超过 {money(CRISIS_SIGNING_MAX_SALARY)} 的自由人，或用本队替补／青训免费补齐五人。</p>
        <p>下赛季开局若资金仍低于安全线，母公司一次性托底至 {money(MIN_RESCUE_BALANCE)}，声望 −{CRISIS_REPUTATION_LOSS}，该季仅能签稳健保底赞助。</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="circuit-cta min-h-11 px-3" onClick={()=>navigate(onSell)}>去转会市场卖人</button>
          <button type="button" className="circuit-link min-h-11" onClick={()=>navigate(onMarket)}>看低薪自由人</button>
          <button type="button" className="circuit-link min-h-11" onClick={()=>navigate(onAcademy)}>去青训营</button>
          {size<5 && freeFill}
        </div>
        {message && <p role="status">{message}</p>}
      </div>
    </dialog>}
  </>;
}
