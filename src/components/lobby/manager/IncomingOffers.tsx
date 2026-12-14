import { Inbox } from 'lucide-react';
import { useState } from 'react';
import { useCareerStore } from '../../../store';
import { playerKey } from '../../../store/playerRegions';
import type { Team } from '../../../types';
import { ClubMark } from '../ClubMark';
import { engineFor, marketHelpers, marketLock, money, pendingOffers, type Bid } from './market';

export function IncomingOffers({ home, disabled }: { home?:Team; disabled:boolean }) {
  const state = useCareerStore();
  const offers = pendingOffers(state);
  const [result, setResult] = useState('');
  const ledger = home ? state.clubFinance.ledger.filter(row => row.category === 'TRANSFER').slice(-5).reverse() : [];
  return <div className="mx-panel mx-inbox">
    <h2>收到报价 <small>AI 挖角 · {offers.length} 份待处理</small></h2>
    {result && <p role="status">{result}</p>}
    {home && offers.length ? offers.map(bid => <OfferCard key={bid.id + ':' + bid.cash + ':' + bid.swapId}
      home={home} buyer={state.teams[bid.buyerId]!} bid={bid} disabled={disabled} onResult={setResult}/>) :
      <div className="mx-empty"><Inbox size={38}/><h3>暂无待处理报价</h3>
        <p>{engineFor(state) ? '其他俱乐部发来新报价时，转会入口会显示数量。' : '当前版本尚未接入 AI 挖角。'}</p></div>}
    {ledger.length > 0 && <><h3>最近转会</h3>
      <ul>{ledger.map(item => <li key={item.id}>{item.note} <strong>{money(item.amount)}</strong></li>)}</ul></>}
  </div>;
}

function OfferCard({ home, buyer, bid, disabled, onResult }:{
  home:Team; buyer:Team; bid:Bid; disabled:boolean; onResult:(message:string)=>void;
}) {
  const target = home.roster.find(p => p.id === bid.playerId || playerKey(p) === bid.playerId)!;
  const swap = buyer.roster.find(p => p.id === bid.swapId || playerKey(p) === bid.swapId);
  const [cash, setCash] = useState(bid.cash);
  const [swapId, setSwap] = useState(swap?.id || '');
  const [reviewedId, review] = useState<string>();
  const edited = cash !== bid.cash || swapId !== (swap?.id || '');
  const expires = useCareerStore(s => bid.expires - (engineFor(s)?.transferMarket.round ?? 0));
  const replacement = marketHelpers?.bidReplacement(useCareerStore.getState(),bid);
  const confirmed = !!replacement && replacement.incoming.id === reviewedId;
  function reply(action:'reject'|'counter'|'accept') {
    const s = useCareerStore.getState();
    const engine = engineFor(s);
    if (!engine || marketLock(s) || !pendingOffers(s).includes(bid) || s.teams[home.id] !== home || s.teams[buyer.id] !== buyer)
      return onResult('当前报价或阵容已更新，请重新核对。');
    if (action === 'accept' && (!confirmed || marketHelpers?.bidReplacement(s,bid)?.incoming.id !== reviewedId))
      return onResult('补位人选已变，请返回核对。');
    const result = engine.negotiateTransfer({type:'reply', id:bid.id, action,
      ...(action === 'accept' ? {confirmReplacementId:reviewedId} : {}),
      ...(action === 'counter' ? {cash, swapId:swapId || undefined} : {})});
    review(undefined); onResult(result.message);
  }
  return <section className="mx-bid">
    <h3 className="mx-line"><ClubMark team={buyer} size="sm"/>{buyer.shortName} 求购 {target.handle}</h3>
    <p>来价 {money(bid.cash)} {swap && ' + ' + swap.handle} · {expires} 场后到期
      {bid.acs != null && ' · ACS ' + Math.round(bid.acs) + (bid.estimated ? '（快算估算）' : '')}</p>
    <fieldset disabled={disabled} className="mx-line">
      {reviewedId ? <>
        {confirmed ? <p>确认让 {target.handle} 离队{swap ? '，换入 ' + swap.handle :
          '，签入 ' + replacement.incoming.handle + ' 补位，预扣薪资 ' + money(replacement.salary)}？
          本次净收入 {money(bid.cash - replacement.salary)}。</p> :
          <p role="alert">暂无合规的补位方案，请调整互换选手或拒绝报价。</p>}
        <button className="mx-secondary" onClick={() => review(undefined)}>返回</button>
        <button className="mx-primary" disabled={!confirmed} onClick={() => reply('accept')}>确认接受</button>
      </> : <>
        <label>现金还价<input type="number" min="0" step="100" value={cash}
          onChange={e => setCash(Number(e.target.value))}/></label>
        <label>要求互换<select value={swapId} onChange={e => setSwap(e.target.value)}>
          <option value="">无</option>{buyer.roster.map(p => <option value={p.id} key={p.id}>{p.handle} · {p.rating}</option>)}</select></label>
        <button className="mx-secondary" onClick={() => reply('reject')}>拒绝</button>
        <button className="mx-primary" disabled={!Number.isSafeInteger(cash) || cash < 0 || (!edited && !replacement)}
          onClick={() => edited ? reply('counter') : review(replacement?.incoming.id)}>{edited ? '提交还价' : '接受报价'}</button>
        {!edited && !replacement && <p>暂无合规补位，请还价要求互换或拒绝报价。</p>}
      </>}
    </fieldset>
  </section>;
}
