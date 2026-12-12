import { ArrowRightLeft } from 'lucide-react';
import { useState } from 'react';
import { useCareerStore } from '../../store';
import { transferFee } from '../../store/dynasty';

export const playerRoleLabel = { Duelist: '决斗', Initiator: '先锋', Controller: '控场', Sentinel: '哨位', Flex: '自由人' };
const money = new Intl.NumberFormat('zh-CN');
const selectStyle = 'mt-2 block min-h-11 w-full rounded-control border border-rule bg-raised px-3 text-body font-semibold text-ink disabled:cursor-not-allowed disabled:opacity-60';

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
    <div className="circuit-panel px-4 py-2 sm:px-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-base font-bold text-ink"><ArrowRightLeft className="size-4 text-muted" />同赛区转会市场</h2>
        <div className="flex flex-wrap items-center gap-2">
          {!defaultOpen && <span className="text-body text-copy">转会余额 {money.format(clubFinance.balance)} 游戏币</span>}
          <button type="button" className="circuit-link min-h-11 px-3" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? '收起' : '展开交易'}
          </button>
        </div>
      </div>
      {open && <>
        <p className="mb-4 border-t border-line pt-3 text-body leading-6 text-muted">用一名首发加补差费换同赛区另一名首发。两队都保留五人，交易立即生效。所有金额均为游戏数值。</p>
        {blocked && <p className="my-2 text-sm text-warn">当前有一场对局进行中，结束后再交易。</p>}
        <div className="grid gap-4 text-caption font-semibold text-copy sm:grid-cols-3">
          <label className="min-w-0">送出选手<select className={selectStyle} value={outgoingId} onChange={e => setOutgoing(e.target.value)}>
            <option value="">选择本队选手</option>{team.roster.map(p => <option key={p.id} value={p.id}>{p.handle} · {playerRoleLabel[p.role]} · {p.rating}</option>)}
          </select></label>
          <label className="min-w-0">交易俱乐部<select className={selectStyle} value={partnerId} onChange={e => { setPartner(e.target.value); setTarget(''); }}>
            <option value="">选择俱乐部</option>{partners.map(t => <option key={t.id} value={t.id}>{t.shortName}</option>)}
          </select></label>
          <label className="min-w-0">引进选手<select className={selectStyle} value={targetId} disabled={!partner} onChange={e => setTarget(e.target.value)}>
            <option value="">选择目标选手</option>{partner?.roster.map(p => <option key={p.id} value={p.id}>{p.handle} · {playerRoleLabel[p.role]} · {p.rating}</option>)}
          </select></label>
        </div>
        <div className="mt-5 mb-2 flex flex-wrap items-center gap-3">
          <button type="button" className="circuit-cta min-h-11 px-5 text-body" disabled={fee === null || fee > clubFinance.balance || blocked} onClick={() => {
            if (tradeStarter(outgoingId, partnerId, targetId)) {
              setNotice(`交易完成：${target?.handle} 加盟，${outgoing?.handle} 离队。`);
              setOutgoing(''); setTarget('');
            } else setNotice('交易未完成，阵容与余额未改变。');
          }}>确认选手交换</button>
          {fee !== null && <span className="wrap-anywhere text-body font-semibold text-copy">{outgoing?.handle} 换入 {target?.handle} · 补差 {money.format(fee)}{fee > clubFinance.balance ? '（余额不足）' : ''}</span>}
        </div>
        <p className="my-3 text-body text-copy empty:hidden" role="status">{notice}</p>
        {trades.length > 0 && <ul className="my-3 divide-y divide-line border-t border-line text-body text-muted">{trades.map(t => <li key={t.id} className="wrap-anywhere py-2">{t.note} · 支出 {money.format(-t.amount)}</li>)}</ul>}
      </>}
    </div>
  );
}
