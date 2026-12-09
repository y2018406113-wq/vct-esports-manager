import { useState } from 'react';
import { useCareerStore } from '../../store';
import { transferFee } from '../../store/dynasty';

const money = new Intl.NumberFormat('zh-CN');
const selectStyle = 'mt-1 block w-full rounded border border-slate-600 bg-slate-900 p-2 text-white';

// Same-region starter swap market, available at any point in a career
// (lobby hubs and the dynasty offseason). The store action enforces the
// rules: same region, fee covered by balance, no trade while a live
// match is in progress.
export function TransferMarketPanel({ defaultOpen = false }: { defaultOpen?: boolean }) {
  const userTeamId = useCareerStore(s => s.userTeamId);
  const teams = useCareerStore(s => s.teams);
  const clubFinance = useCareerStore(s => s.clubFinance);
  const activeLiveMatch = useCareerStore(s => s.activeLiveMatch);
  const tradeStarter = useCareerStore(s => s.tradeDynastyStarter);
  const [open, setOpen] = useState(defaultOpen);
  const [outgoingId, setOutgoing] = useState('');
  const [partnerId, setPartner] = useState('');
  const [targetId, setTarget] = useState('');
  const [notice, setNotice] = useState('');

  const team = userTeamId ? teams[userTeamId] : undefined;
  if (!team) return null;
  const partners = Object.values(teams).filter(t => t.id !== team.id && t.region === team.region);
  const partner = partners.find(t => t.id === partnerId);
  const outgoing = team.roster.find(p => p.id === outgoingId);
  const target = partner?.roster.find(p => p.id === targetId);
  const fee = target && outgoing ? transferFee(target, outgoing) : null;
  const trades = clubFinance.ledger.filter(e => e.category === 'TRANSFER').slice(-5).reverse();
  const blocked = !!activeLiveMatch;

  return (
    <div className="circuit-panel p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="vct-display text-xl text-white">同赛区转会市场</h2>
        <div className="flex items-center gap-3">
          <span className="text-sm text-slate-300">转会余额：{money.format(clubFinance.balance)} 游戏币</span>
          <button type="button" className="circuit-link min-h-11 px-3" onClick={() => setOpen(!open)}>
            {open ? '收起' : '展开交易'}
          </button>
        </div>
      </div>
      {open && <>
        <p className="my-2 text-sm text-slate-300">用一名首发加补差费换同赛区另一名首发。两队都保留五人，交易立即生效。所有金额均为游戏数值。</p>
        {blocked && <p className="my-2 text-sm text-amber-300">当前有一场对局进行中，结束后再交易。</p>}
        <div className="grid gap-4 sm:grid-cols-3">
          <label>送出选手<select className={selectStyle} value={outgoingId} onChange={e => setOutgoing(e.target.value)}>
            <option value="">选择本队选手</option>{team.roster.map(p => <option key={p.id} value={p.id}>{p.handle} · {p.role} · {p.rating}</option>)}
          </select></label>
          <label>交易俱乐部<select className={selectStyle} value={partnerId} onChange={e => { setPartner(e.target.value); setTarget(''); }}>
            <option value="">选择俱乐部</option>{partners.map(t => <option key={t.id} value={t.id}>{t.shortName}</option>)}
          </select></label>
          <label>引进选手<select className={selectStyle} value={targetId} disabled={!partner} onChange={e => setTarget(e.target.value)}>
            <option value="">选择目标选手</option>{partner?.roster.map(p => <option key={p.id} value={p.id}>{p.handle} · {p.role} · {p.rating}</option>)}
          </select></label>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button type="button" className="circuit-cta min-h-11 px-4 disabled:opacity-50" disabled={fee === null || fee > clubFinance.balance || blocked} onClick={() => {
            if (tradeStarter(outgoingId, partnerId, targetId)) {
              setNotice(`交易完成：${target?.handle} 加盟，${outgoing?.handle} 离队。`);
              setOutgoing(''); setTarget('');
            } else setNotice('交易未完成，阵容与余额未改变。');
          }}>确认选手交换</button>
          {fee !== null && <span>补差：{money.format(fee)}{fee > clubFinance.balance ? '（余额不足）' : ''}</span>}
        </div>
        <p className="mt-3 text-sm text-slate-300" role="status">{notice}</p>
        {trades.length > 0 && <ul className="mt-3 space-y-1 text-sm">{trades.map(t => <li key={t.id}>{t.note} · 支出 {money.format(-t.amount)}</li>)}</ul>}
      </>}
    </div>
  );
}
