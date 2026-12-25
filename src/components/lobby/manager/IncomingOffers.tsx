import { Inbox } from 'lucide-react';
import { useState } from 'react';
import { useCareerStore } from '../../../store';
import { isFinanceCrisis } from '../../../store/financeCrisis';
import { clubPlayers, teamSales } from '../../../store/transferEngine';
import type { Team } from '../../../types';
import { ClubMark } from '../ClubMark';
import { marketAgeLabel } from './marketAge';
import { engineFor, marketHelpers, marketLock, money, pendingOffers, type Bid } from './market';

export function IncomingOffers({ home, disabled }: { home?:Team; disabled:boolean }) {
  const state = useCareerStore();
  const offers = pendingOffers(state);
  const crisis = isFinanceCrisis(state.clubFinance.balance);
  const [result, setResult] = useState('');
  const ledger = home ? state.clubFinance.ledger.filter(row => row.category === 'TRANSFER').slice(-5).reverse() : [];
  return <div className="mx-panel mx-inbox">
    <h2>收到报价 <small>AI 挖角 · {offers.length} 份待处理</small></h2>
    {result && <p role="status">{result}</p>}
    {home && offers.length ? offers.map(bid => <OfferCard key={bid.id + ':' + bid.cash + ':' + bid.swapId}
      home={home} buyer={state.teams[bid.buyerId]!} bid={bid} disabled={disabled} crisis={crisis} onResult={setResult}/>) :
      <div className="mx-empty"><Inbox size={38}/><h3>暂无待处理报价</h3>
        <p>其他俱乐部发来报价时，管理中心会显示数量。</p></div>}
    {ledger.length > 0 && <><h3>最近转会</h3>
      <ul>{ledger.map(item => <li key={item.id}>{item.note} <strong>{money(item.amount)}</strong></li>)}</ul></>}
  </div>;
}

function OfferCard({ home, buyer, bid, disabled, crisis, onResult }:{
  home:Team; buyer:Team; bid:Bid; disabled:boolean; crisis:boolean; onResult:(message:string)=>void;
}) {
  const year = useCareerStore(s=>s.seasonYear);
  const target = teamSales(useCareerStore.getState(),home).find(p => p.id === bid.playerId)!;
  const swap = clubPlayers(buyer).find(p => p.id === bid.swapId);
  const [cash, setCash] = useState(bid.cash);
  const [swapId, setSwap] = useState(bid.swapId ?? '');
  const [reviewedId, review] = useState<string>();
  const edited = cash !== bid.cash || swapId !== (bid.swapId ?? '');
  const replacement = marketHelpers.bidReplacement(useCareerStore.getState(),bid);
  const confirmed = !!replacement && replacement.reviewId === reviewedId && !(crisis&&bid.swapId);
  const blocked = crisis && !!(edited ? swapId : bid.swapId);
  function reply(action:'reject'|'counter'|'accept') {
    const s = useCareerStore.getState();
    const engine = engineFor(s);
    if (!engine || marketLock(s) || !pendingOffers(s).includes(bid) || s.teams[home.id] !== home || s.teams[buyer.id] !== buyer)
      return onResult('当前报价或阵容已更新，请重新核对。');
    if (action === 'accept' && (!confirmed || marketHelpers.bidReplacement(s,bid)?.reviewId !== reviewedId))
      return onResult('交易条件已变，请返回核对。');
    const result = engine.negotiateTransfer({type:'reply', id:bid.id, action,
      ...(action === 'accept' ? {confirmReplacementId:reviewedId} : {}),
      ...(action === 'counter' ? {cash, swapId:swapId || undefined} : {})});
    review(undefined); onResult(result.message);
  }
  return <section className="mx-bid">
    <h3 className="mx-line"><ClubMark team={buyer} size="sm"/>{buyer.shortName} 求购 {target.handle} · {marketAgeLabel(target,year)}</h3>
    <p>来价 {money(bid.cash)} {swap && ' + ' + swap.handle + ' · ' + marketAgeLabel(swap,year)} · 本转会窗有效
      {bid.acs != null && ' · ACS ' + Math.round(bid.acs) + (bid.estimated ? '（快算估算）' : '')}</p>
    {crisis&&<p className="mx-tip">资金危机期间暂停互换。仍可拒绝报价、纯现金还价或卖人。</p>}
    <fieldset disabled={disabled} className="mx-line">
      {reviewedId ? <>
        {confirmed ? <p>确认让 {target.handle} 离队{swap ? '，换入 ' + swap.handle :
          '，不自动补买任何选手'}？本次实收 {money(bid.cash)}，首发 {replacement.mine.roster.length}/5。</p> :
          <p role="alert">交易不再符合名额或预算，请重新报价。</p>}
        <button className="mx-secondary" onClick={() => review(undefined)}>返回</button>
        <button className="mx-primary" disabled={!confirmed} onClick={() => reply('accept')}>确认接受</button>
      </> : <>
        <label>现金还价<input type="number" min="0" step="100" value={cash}
          onChange={e => setCash(Number(e.target.value))}/></label>
        <label>要求互换<select value={swapId} onChange={e => setSwap(e.target.value)}>
          <option value="">无</option>{buyer.roster.filter(p=>!crisis||p.id===swapId)
            .map(p => <option value={p.id} key={p.id} disabled={crisis}>{p.handle} · {marketAgeLabel(p,year)} · {p.rating}</option>)}
          {swapId&&swap&&!buyer.roster.includes(swap)&&<option value={swap.id} disabled={crisis}>{swap.handle} · {marketAgeLabel(swap,year)} · 替补</option>}</select></label>
        <button className="mx-secondary" onClick={() => reply('reject')}>拒绝</button>
        <button className="mx-primary" disabled={blocked || !Number.isSafeInteger(cash) || cash < 0 || (!edited && !replacement)}
          onClick={() => edited ? reply('counter') : review(replacement?.reviewId)}>{edited ? '提交还价' : '接受报价'}</button>
        {!edited && !replacement && <p>暂无合规方案，请要求互换或拒绝报价。</p>}
      </>}
    </fieldset>
  </section>;
}
