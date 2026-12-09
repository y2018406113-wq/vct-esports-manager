import { useState } from 'react';
import { useCareerStore } from '../../store';
import { dynastyOpeningYear, nextDynastySeason, transferFee } from '../../store/dynasty';

const money = new Intl.NumberFormat('zh-CN');
const selectStyle = 'mt-1 block w-full rounded border border-slate-600 bg-slate-900 p-2 text-white';

export function DynastySeasonEnd() {
  const history = useCareerStore(s => s.historical);
  const teamId = useCareerStore(s => s.userTeamId);
  const phase = useCareerStore(s => s.phase);
  const stage2 = useCareerStore(s => s.stage2Regular);
  const open = useCareerStore(s => s.openDynastyOffseason);
  const [error,setError] = useState(false);
  if (!history || !teamId || history.dynasty?.offseason) return null;
  if (history.year === 2024 ? phase !== 'COMPLETED' :
    phase !== 'STAGE_2_REGULAR' || stage2.length === 0 || stage2.some(m => m.status !== 'COMPLETED')) return null;
  const next = nextDynastySeason(teamId);
  return <section className="circuit-panel mx-4 mt-5 p-4 sm:mx-8" aria-label="生涯续季">
    <h2 className="vct-display text-xl text-white">{history.year} {history.year === 2024 ? '赛季结束' : '已完成当前版本开放的赛程'}</h2>
    <p className="my-2 text-sm text-slate-300">{next
      ? '同一个存档继续执教：休赛期可转会，阵容、余额和已获荣誉不会重置。'
      : '你的俱乐部暂无下一年可接续的赛程。当前进度可保存，不会替你换队。'}</p>
    {next && <button type="button" className="circuit-cta px-4 py-2" onClick={() => setError(!open())}>进入休赛期 · 备战 {next.meta.year}</button>}
    {error && <p role="alert">下一年阵容暂未准备好，当前存档未改动。</p>}
  </section>;
}

export function DynastyOffseason({onInspect}: {onInspect: () => void}) {
  const state = useCareerStore();
  const team = state.userTeamId ? state.teams[state.userTeamId] : undefined;
  const [outgoingId,setOutgoing] = useState('');
  const [partnerId,setPartner] = useState('');
  const [targetId,setTarget] = useState('');
  const [notice,setNotice] = useState('');
  const [confirmStart,setConfirmStart] = useState(false);
  const history = state.historical;
  if (!team || !history?.dynasty?.offseason) return null;
  const partners = Object.values(state.teams).filter(t => t.id !== team.id && t.region === team.region);
  const partner = partners.find(t => t.id === partnerId);
  const outgoing = team.roster.find(p => p.id === outgoingId);
  const target = partner?.roster.find(p => p.id === targetId);
  const fee = target && outgoing ? transferFee(target,outgoing) : null;
  const trades = state.clubFinance.ledger.filter(e => e.category === 'TRANSFER' && e.id.startsWith(`dynasty-${history.year}-`));
  return <section className="broadcast-grid-bg min-h-screen p-4 sm:p-8" aria-label="休赛期">
    <div className="mx-auto max-w-6xl space-y-4">
      <header className="circuit-banner p-5">
        <p className="circuit-eyebrow">王朝生涯 · {dynastyOpeningYear(history)} 开档</p>
        <h1 className="vct-display text-3xl text-white">{team.shortName} · {history.year} 赛季前休赛期</h1>
        <p className="mt-2 text-slate-300">转会余额：{money.format(state.clubFinance.balance)} 游戏币</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" className="circuit-link min-h-11" onClick={onInspect}>查看我的阵容</button>
          <button type="button" className="circuit-link min-h-11" onClick={async () => {const saved = await state.saveCurrentCareer();setNotice(saved ? '已保存休赛期进度。' : '未能保存，请重试。');}}>保存休赛期</button>
          <button type="button" className="circuit-link min-h-11" onClick={state.returnToLobby}>选队大厅</button>
        </div>
      </header>
      <div className="circuit-panel p-5">
        <h2 className="vct-display text-xl text-white">同赛区转会市场</h2>
        <p className="my-2 text-sm text-slate-300">用一名首发加补差费换另一名首发。两队都保留五人，转会会影响下一年的比赛。所有金额均为游戏数值。</p>
        <div className="grid gap-4 sm:grid-cols-3">
          <label>送出选手<select className={selectStyle} value={outgoingId} onChange={e=>setOutgoing(e.target.value)}>
            <option value="">选择本队选手</option>{team.roster.map(p=><option key={p.id} value={p.id}>{p.handle} · {p.role} · {p.rating}</option>)}
          </select></label>
          <label>交易俱乐部<select className={selectStyle} value={partnerId} onChange={e=>{setPartner(e.target.value);setTarget('');}}>
            <option value="">选择俱乐部</option>{partners.map(t=><option key={t.id} value={t.id}>{t.shortName}</option>)}
          </select></label>
          <label>引进选手<select className={selectStyle} value={targetId} disabled={!partner} onChange={e=>setTarget(e.target.value)}>
            <option value="">选择目标选手</option>{partner?.roster.map(p=><option key={p.id} value={p.id}>{p.handle} · {p.role} · {p.rating}</option>)}
          </select></label>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button type="button" className="circuit-cta min-h-11 px-4 disabled:opacity-50" disabled={fee === null || fee > state.clubFinance.balance} onClick={()=>{
            if (state.tradeDynastyStarter(outgoingId,partnerId,targetId)) {
              setNotice(`交易完成：${target?.handle} 加盟，${outgoing?.handle} 离队。`);
              setOutgoing('');setTarget('');
            } else setNotice('交易未完成，阵容与余额未改变。');
          }}>确认选手交换</button>
          {fee !== null && <span>补差：{money.format(fee)}{fee > state.clubFinance.balance ? '（余额不足）' : ''}</span>}
        </div>
        <p className="mt-3 text-sm text-slate-300" role="status">{notice}</p>
        {trades.length > 0 && <ul className="mt-3 space-y-1 text-sm">{trades.map(t=><li key={t.id}>{t.note} · 支出 {money.format(-t.amount)}</li>)}</ul>}
      </div>
      <div className="circuit-panel p-5">
        <h2 className="vct-display text-xl">新赛季揭幕</h2>
        <p className="my-2 text-sm text-slate-300">从 {history.year} 年实际第一赛段常规赛开打。赛历按当年，阵容按你的存档；未接入的赛事不会冒充官方赛制。</p>
        {confirmStart ? <div className="flex flex-wrap items-center gap-3">
          <span>开打后，本年的转会窗口关闭。</span>
          <button type="button" className="circuit-cta min-h-11 px-4" onClick={state.completeDynastyOffseason}>确认开打</button>
          <button type="button" className="circuit-link min-h-11" onClick={()=>setConfirmStart(false)}>留在休赛期</button>
        </div> : <button type="button" className="circuit-cta min-h-11 px-4" onClick={()=>setConfirmStart(true)}>开始 {history.year} 赛季</button>}
      </div>
    </div>
  </section>;
}
