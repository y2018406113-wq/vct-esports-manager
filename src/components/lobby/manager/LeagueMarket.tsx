import { useState } from 'react';
import { ArrowRight, Megaphone, Newspaper } from 'lucide-react';
import { REGION_IDS } from '../../../data';
import type { Team } from '../../../types';
import type { TransferCommand } from '../../../types/transfer';
import { useCareerStore } from '../../../store';
import { salePlan, teamSales } from '../../../store/transferEngine';
import { ClubMark } from '../ClubMark';
import { playerRoleLabel } from '../TransferMarket';
import { Dossier } from './Dossier';
import { marketHelpers, money } from './market';

const actions = { free:'联盟免签', swap:'队际互换', sign:'我队签约', sale:'我队转出' };

export function NewsFeed() {
  const book = useCareerStore(s => s.transferMarket);
  return <section className="mx-panel mx-inbox" aria-label="联盟转会动态">
    <h2 className="mx-line"><Newspaper size={18}/>联盟转会动态 <small>最近 36 笔</small></h2>
    <p className="mx-tip">启点赛结束、常规赛首轮及每三轮、休赛期交接时，AI 会按阵容、战绩和预算评估交易。AI 签约后有两个窗口的磨合期。</p>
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
  const players = teamSales(state, home);
  const [playerId, pick] = useState('');
  const [region, filter] = useState('ALL');
  const [buyerId, target] = useState('');
  const [cash, setCash] = useState<number>();
  const [pending, review] = useState<Sale>();
  const [result, say] = useState('');
  const player = players.find(p => p.id === playerId) ?? players[0]!;
  const buyers = Object.values(state.teams).filter(t => t.id !== home.id && (region === 'ALL' || t.region === region))
    .sort((a,b) => a.shortName.localeCompare(b.shortName));
  const buyer = buyers.find(t => t.id === buyerId) ?? buyers[0];
  const deal = buyer && salePlan(state,player.id,buyer.id);
  const amount = cash ?? (deal ? Math.ceil(deal.ceiling*.9) : 0);
  const blocked = book.talk ? '请先完成或放弃已暂存的谈判。' : book.loan ? '短租到期前锁定阵容。' :
    !deal ? '对方预算、补强意愿或外援名额不足，试试其他俱乐部。' : '';
  const current = pending && deal && pending.serial === book.serial && pending.buyerId === buyer?.id
    && pending.playerId === player.id && pending.replaces === deal.vacancy.p.id && pending.coverId === deal.coverPlayer?.id;
  function reset() { review(undefined); setCash(undefined); say(''); }
  function submit() {
    if (!deal || disabled || blocked || !Number.isSafeInteger(amount) || amount <= 0) return;
    if (amount > deal.ceiling) return say('对方拒绝了报价，最高接受 ' + money(deal.ceiling) + '。');
    if (!pending) {
      review({type:'sell', buyerId:deal.buyer.id, playerId:player.id, cash:amount,
        coverId:deal.coverPlayer?.id, replaces:deal.vacancy.p.id, serial:book.serial});
      say(''); return;
    }
    if (!current) return;
    const response = state.negotiateTransfer(pending);
    reset(); say(response.message);
    if (response.ok) pick('');
  }
  return <div className="mx-grid">
    <section className="mx-panel mx-form mx-sell">
      <h2 className="mx-line"><Megaphone size={19}/>主动推销 <small>先询价，确认后才会转出</small></h2>
      <fieldset disabled={disabled || !!pending} className="mx-fields">
        <label>推销选手<select value={player.id} onChange={e => {pick(e.target.value);reset();}}>
          {players.map(p => <option key={p.id} value={p.id}>
            {home.roster.some(x => x.id === p.id) ? '首发' : '替补'} · {p.handle} / {playerRoleLabel[p.role]} {p.rating}
          </option>)}</select></label>
        <label>买方赛区<select value={region} onChange={e => {filter(e.target.value);target('');reset();}}>
          <option value="ALL">全部赛区</option>{REGION_IDS.map(r => <option key={r}>{r}</option>)}</select></label>
        <label>目标战队<select value={buyer?.id ?? ''} onChange={e => {target(e.target.value);reset();}}>
          {buyers.map(t => <option value={t.id} key={t.id}>{t.shortName} · {t.name}</option>)}</select></label>
        <label>转会要价<input type="number" min={1} value={amount}
          onChange={e => { setCash(Number(e.target.value)); say(''); }}/></label>
      </fieldset>
      {buyer && <div className="mx-recap">
        <div className="mx-line"><ClubMark team={home} size="sm"/>{player.handle}<ArrowRight size={15}/>
          <ClubMark team={buyer} size="sm"/>{buyer.shortName} · 预算 {money(buyer.budget)}</div>
        {deal && <>
          <strong>{deal.vacancy.short ? '补齐空缺' : '阵容调整'} · 对方最高接受 {money(deal.ceiling)}</strong>
          <span>{buyer.shortName} 将另外负担 {money(deal.salary)} 薪资，{deal.vacancy.p.handle} 转为自由身。</span>
          <span>{deal.coverPlayer ? '我队将签下 ' + deal.coverPlayer.handle + ' 补位，预扣薪资 ' + money(deal.coverCost) + '。' : '本次转出替补，我队首发不变。'}</span>
          <span>我队净收入 {money(amount-deal.coverCost)} · 结余 {money(state.clubFinance.balance+amount-deal.coverCost)}</span>
        </>}
      </div>}
      {blocked && <p className="mx-tip">{blocked}</p>}
      {pending && <p className="text-warn">{current ? buyer?.shortName + ' 接受报价，确认将 ' + player.handle + ' 以 ' + money(pending.cash) + ' 转出？' : '名单或报价已变化，请返回重新核对。'}</p>}
      {result && <p role="status">{result}</p>}
      <div className="mx-line">
        {pending && <button className="mx-secondary" onClick={() => review(undefined)}>返回修改</button>}
        <button className="mx-primary" disabled={disabled || !!blocked || (!!pending && !current) || !Number.isSafeInteger(amount) || amount <= 0}
          onClick={submit}>{pending ? '确认转出' : '提交推销报价'}<ArrowRight size={16}/></button>
      </div>
    </section>
    <aside className="mx-panel">
      <Dossier listing={{player, seller:home, value:marketHelpers.contractOf(book,player).value}} home={home}/>
    </aside>
  </div>;
}
