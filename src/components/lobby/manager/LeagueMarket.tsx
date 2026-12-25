import { useState } from 'react';
import { ArrowRight, Megaphone, Newspaper } from 'lucide-react';
import { REGION_IDS } from '../../../data';
import type { Team } from '../../../types';
import type { TransferCommand } from '../../../types/transfer';
import { useCareerStore } from '../../../store';
import { salePlan, teamSales } from '../../../store/transferEngine';
import { crossTeamLock } from '../../../store/transferWindow';
import { ClubMark } from '../ClubMark';
import { useCoachDialog } from '../useCoachDialog';
import { playerRoleLabel } from '../TransferMarket';
import { Dossier } from './Dossier';
import { marketAgeLabel } from './marketAge';
import { marketHelpers, money } from './market';

const actions = { free:'联盟免签', swap:'队际互换', sign:'我队签约', sale:'我队转出' };

export function NewsFeed() {
  const book = useCareerStore(s => s.transferMarket);
  return <section className="mx-panel mx-inbox" aria-label="联盟转会动态">
    <h2 className="mx-line"><Newspaper size={18}/>联盟转会动态 <small>最近 36 笔</small></h2>
    <p className="mx-tip">仅在休赛期或赛段间歇开窗，转会窗结束时 AI 补齐五人并公示操作。比赛期间不跨队换人。</p>
    {book.news?.length ? <ol className="mx-wire">{book.news.map((entry,i) =>
      <li key={i} data-deal={entry.kind}>
        <span>{entry.year} · 窗口 {entry.window}</span>
        <b>{actions[entry.kind]}</b>{entry.headline}
      </li>)}</ol> : <p className="mx-empty">暂无转会。推进赛程或完成一笔交易后，可在这里回看。</p>}
  </section>;
}

type Sale = Extract<TransferCommand, { type:'sell' }>;
export function Sales({home, disabled}: {home:Team; disabled:boolean}) {
  const state = useCareerStore(), book = state.transferMarket;
  const players = teamSales(state, home).filter(p=>!p.emergencyCallUp);
  const [playerId, pick] = useState('');
  const [region, filter] = useState('ALL');
  const [buyerId, target] = useState('');
  const [cash, setCash] = useState<number>();
  const [pending, review] = useState<Sale>();
  const [result, say] = useState('');
  const dialog = useCoachDialog(!!pending);
  const player = players.find(p => p.id === playerId);
  if (!players.length && !pending) return <p className="mx-panel">我队暂无可推销选手。可在自由市场或青训营补位。</p>;
  const buyers = Object.values(state.teams).filter(t => t.id !== home.id && (region === 'ALL' || t.region === region))
    .sort((a,b) => a.shortName.localeCompare(b.shortName));
  const buyer = buyers.find(t => t.id === buyerId) ?? buyers[0];
  const deal = buyer && player && salePlan(state,player.id,buyer.id);
  const amount = cash ?? (deal ? Math.ceil(deal.ceiling*.9) : 0);
  const blocked = crossTeamLock(state) || (book.talk ? '请先完成或放弃已暂存的谈判。' : book.loan ? '短租到期前锁定阵容。' :
    !player ? '请先选择一名要推销的选手。' : !deal ? '对方预算、补强意愿或外援名额不足，试试其他俱乐部。' : '');
  const current = pending && deal && pending.serial === book.serial && pending.buyerId === buyer?.id
    && pending.playerId === deal.player.id && pending.cash === amount && pending.cash <= deal.ceiling;
  function reset() { review(undefined); setCash(undefined); say(''); }
  function submit() {
    if (!deal || pending || disabled || blocked || !Number.isSafeInteger(amount) || amount <= 0) return;
    if (amount > deal.ceiling) return say('对方拒绝了报价，最高接受 ' + money(deal.ceiling) + '。');
    review({type:'sell', buyerId:deal.buyer.id, playerId:deal.player.id, cash:amount, serial:book.serial});
    say('');
  }
  function confirmSale() {
    if (!pending || !current || disabled || blocked) return;
    const response = state.negotiateTransfer(pending);
    reset(); say(response.message);
    if (response.ok) pick('');
  }
  return <div className="mx-grid">
    <section className="mx-panel mx-form mx-sell">
      <h2 className="mx-line"><Megaphone size={19}/>主动推销 <small>先询价，确认后才会转出</small></h2>
      <fieldset disabled={disabled || !!pending} className="mx-fields">
        <label>推销选手<select value={player?.id ?? ''} onChange={e => {pick(e.target.value);reset();}}>
          <option value="">请选择一名选手</option>
          {players.map(p => <option key={p.id} value={p.id}>
            {home.roster.some(x => x.id === p.id) ? '首发' : '替补'} · {p.handle} / {marketAgeLabel(p,state.seasonYear)} / {playerRoleLabel[p.role]} {p.rating}
          </option>)}</select></label>
        <label>买方赛区<select value={region} onChange={e => {filter(e.target.value);target('');reset();}}>
          <option value="ALL">全部赛区</option>{REGION_IDS.map(r => <option key={r}>{r}</option>)}</select></label>
        <label>目标战队<select value={buyer?.id ?? ''} onChange={e => {target(e.target.value);reset();}}>
          {buyers.map(t => <option value={t.id} key={t.id}>{t.shortName} · {t.name}</option>)}</select></label>
        <label>转会要价<input type="number" min={1} value={amount}
          onChange={e => { setCash(Number(e.target.value)); say(''); }}/></label>
      </fieldset>
      {buyer && player && <div className="mx-recap">
        <div className="mx-line"><ClubMark team={home} size="sm"/>{player.handle}<ArrowRight size={15}/>
          <ClubMark team={buyer} size="sm"/>{buyer.shortName} · 预算 {money(buyer.budget)}</div>
        {deal && <>
          <strong>{deal.short ? '位置补强' : '阵容调整'} · 对方最高接受 {money(deal.ceiling)}</strong>
          <span>{buyer.shortName} 负担 {money(deal.salary)} 薪资，其他队员不离队。</span>
          <span>我队首发 {home.roster.length}/5 → {deal.mine.roster.length}/5 · 不自动补人或扣费</span>
          <span>我队实收 {money(amount)} · 结余 {money(state.clubFinance.balance+amount)}</span>
        </>}
      </div>}
      {blocked && <p className="mx-tip">{blocked}</p>}
      {result && <p role="status">{result}</p>}
      <div className="mx-line">
        <button className="mx-primary" disabled={disabled || !!blocked || !Number.isSafeInteger(amount) || amount <= 0}
          onClick={submit}>提交推销报价<ArrowRight size={16}/></button>
      </div>
      {pending && <dialog ref={dialog} className="mx-room mx-sale-review" aria-label="确认转出"
        onCancel={e => {e.preventDefault(); review(undefined);}}>
        <h2>确认转出</h2>
        {current && deal ? <div className="mx-recap">
          <strong>我方送出名单：{deal.player.handle}（仅 1 人）</strong>
          <strong>对方给出筹码：{deal.buyer.shortName} 现金 {money(pending.cash)}</strong>
          <span>其他队员不离队，不自动补人或扣费。</span>
        </div> : <p role="alert">名单或报价已变化，请返回重新核对。</p>}
        <div className="mx-line">
          <button className="mx-secondary" data-dialog-start onClick={() => review(undefined)}>返回修改</button>
          <button className="mx-primary" disabled={disabled || !!blocked || !current} onClick={confirmSale}>确认转出</button>
        </div>
      </dialog>}
    </section>
    {player && <aside className="mx-panel">
      <Dossier listing={{player, seller:home, value:marketHelpers.contractOf(book,player).value}} home={home}/>
    </aside>}
  </div>;
}
