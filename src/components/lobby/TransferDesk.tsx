import { useState } from 'react';
import { useCareerStore } from '../../store/useCareerStore';
import { bidReplacement, clubStyle, contractOf, loanWages, marketRegion, salaryRequest } from '../../store/transferEngine';
import { crossTeamLock } from '../../store/transferWindow';
import { playerKey } from '../../store/playerRegions';
import type { Player, Team } from '../../types';
import type { DealKind, IncomingBid, PromiseRole, Talk, TransferCommand } from '../../types/transfer';
import { useCoachDialog } from './useCoachDialog';

const input = 'mt-1 min-h-10 w-full rounded-control border border-rule bg-panel px-2 text-ink';
const button = 'min-h-10 rounded-control border border-rule px-3 font-semibold hover:bg-hover disabled:opacity-50';
const primary = 'circuit-cta min-h-10 px-4 disabled:opacity-50';
const box = 'my-3 rounded-board border border-rule bg-raised p-4 text-copy';
const fmt = (n: number) => Number.isFinite(n) ? n.toLocaleString('zh-CN') : '—';
const labels = { core: '绝对核心', starter: '首发', rotation: '轮换' };
const modes = { cash: '纯现金', swap: '互换 + 现金', clause: '支付违约金', loan: '短租 3 场', free: '自由身免签' };
type Send = (command: TransferCommand) => void;

function Amount({ name, value, change }: { name: string; value: number; change: (v: number) => void }) {
  return <label>{name}<input className={input} type="number" min={0} max={10000000} step={1}
    value={Number.isFinite(value) ? value : ''} onChange={e => change(e.target.valueAsNumber)} /></label>;
}

function Negotiation({ talk: t, send, notice }: { talk: Talk; send: Send; notice: string }) {
  const s = useCareerStore(), dialog = useCoachDialog();
  const target = (t.sellerId ? s.teams[t.sellerId]?.roster : s.freeAgents)?.find(p => p.id === t.targetId);
  const leaving = s.teams[s.userTeamId!]?.roster.find(p => p.id === t.outgoingId);
  const info = target && contractOf(s.transferMarket, target);
  const [cash, setCash] = useState(t.asking);
  const [bonus, setBonus] = useState(0);
  const [promise, setPromise] = useState<PromiseRole>('starter');
  const [years, setYears] = useState(2);
  const [clause, setClause] = useState(info?.clause || Math.round((info?.value ?? 0) * 1.55));
  const [salary, setSalary] = useState(info?.salary ?? 0);
  const loan = t.kind === 'loan', club = t.stage === 'club';
  const release = false; // Cash registration no longer releases the existing starter.
  const [releaseId, setReleaseId] = useState<string>();
  const payroll = loan ? loanWages(info?.salary ?? 0) : salary * years;
  const total = club ? cash + bonus : t.cash + t.bonus + payroll;
  const balance = s.clubFinance.balance;
  const cancel = () => send({ type: 'cancel', id: t.id });
  return <dialog ref={dialog} aria-label="转会谈判室" onCancel={e => { e.preventDefault(); if (t.patience === 3) cancel(); }}
    className="fixed inset-0 m-auto max-h-[88dvh] w-[min(38rem,calc(100%-2rem))] overflow-y-auto rounded-board border border-rule bg-panel p-5 text-body text-copy backdrop:bg-black/75">
    <div className="flex flex-wrap justify-between gap-2 text-caption font-bold">
      <span><span className={club ? 'text-good' : ''}>01 俱乐部谈判</span>　›　<span className={!club ? 'text-good' : ''}>02 选手合同</span>　›　03 官宣加盟</span>
      <span className="text-warn">耐心 {'▰'.repeat(t.patience)}{'▱'.repeat(3 - t.patience)}</span>
    </div>
    <h3 className="my-3 text-xl font-bold text-ink">{target?.handle ?? '目标已离开'} · {modes[t.kind]}</h3>
    <p className="mb-2 text-muted">{t.sellerId ? s.teams[t.sellerId]?.shortName : '自由市场'} · {marketLabel(target)}
      {info && <> · 身价 {fmt(info.value)} · 解约金 {fmt(info.clause)}</>}</p>
    <p className="rounded-board border-l-2 border-good bg-raised p-3" aria-live="polite">{notice || t.message}</p>
    {club ? <>
      <div className="my-3 grid grid-cols-2 gap-2">
        <Amount name="即付转会费" value={cash} change={setCash} />
        {!loan && s.phase !== 'COMPLETED' && <Amount name="年度夺冠奖金" value={bonus} change={setBonus} />}
      </div>
      <input type="range" aria-label="调整现金报价" min={0} max={Math.max(0, balance)} value={Number.isFinite(cash) ? cash : 0}
        onChange={e => setCash(Number(e.target.value))} className="w-full accent-teal-400" />
      <p className="text-muted">{t.personality} · 对方期望 {fmt(t.asking)}。报价不及一半会直接离席；谈崩冷却 2 场。</p>
    </> : loan ? <p className="my-3">沿用原合同，折算短租薪资 {fmt(payroll)}。我队参加 3 场系列赛或本季结束即归队，期间锁定交易。</p>
    : <>
      <div className="my-3 grid grid-cols-2 gap-3">
        <Amount name="年薪" value={salary} change={setSalary} />
        <Amount name="合同解约金" value={clause} change={setClause} />
        <label>签约年限<select value={years} className={input} onChange={e => setYears(Number(e.target.value))}>
          {[1,2,3].map(year => <option key={year} value={year}>{year} 年</option>)}</select></label>
        <label>定位承诺<select value={promise} className={input} onChange={e => setPromise(e.target.value as PromiseRole)}>
          {Object.entries(labels).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label>
      </div>
      {target && <p className="flex flex-wrap items-center gap-2">按战绩、赛区和条款估计，期望年薪 {fmt(salaryRequest(s, target, { promise, years, clause }).minimum)}。
        <button type="button" className="circuit-link" onClick={() => setSalary(salaryRequest(s, target, { promise, years, clause }).minimum)}>匹配期望</button>
      </p>}
      <p className="text-muted">转会费 {fmt(t.cash)} · 全期薪资 {fmt(payroll)} · 预留冠军奖 {fmt(t.bonus)}（未夺冠退回）</p>
    </>}
    <p className="my-2 text-warn">{leaving?.handle} {loan ? '将双向短租至对方。' : t.kind === 'swap' ? '将永久转会至对方。' : '现有首发全部保留。'}更换首发会重置更衣室。</p>
    {release && leaving && <label className="my-3 flex cursor-pointer items-start gap-2 rounded-board border border-warn p-3 text-warn">
      <input type="checkbox" className="mt-1 size-4 shrink-0" checked={releaseId === leaving.id}
        onChange={e => setReleaseId(e.target.checked ? leaving.id : undefined)} />
      暂无替补席。我确认与 {leaving.handle} 解约，不收转会费；其将以自由身离队，原合同终止。
    </label>}
    <div className="flex flex-wrap items-center gap-2 border-t border-rule pt-3">
      <span className="mr-auto">{club ? '报价' : '签约扣款'} {fmt(total)} / {fmt(balance)}</span>
      <button type="button" className={button} onClick={cancel}>{t.patience < 3 ? '终止并冷却 2 场' : '退出谈判'}</button>
      <button type="button" disabled={!target || ((loan||t.kind==='swap')&&!leaving) || (t.kind!=='free'&&!!crossTeamLock(s)) || !!s.preparation || !!s.activeLiveMatch || (release && releaseId !== leaving?.id)}
        className={primary} onClick={() => send(club ? { type: 'club', id: t.id, cash, bonus }
          : { type: 'personal', id: t.id, salary, years, promise, clause, confirmReleaseId: releaseId })}>
        {club ? '提交报价' : release ? '确认签约并解约' : '确认签约'}</button>
    </div>
  </dialog>;
}

function marketLabel(p: Player | undefined) {
  return p ? `${marketRegion(p) ?? '赛区待核'} · OVR ${p.rating}` : '';
}

function Bid({ bid, send }: { bid: IncomingBid; send: Send }) {
  const s = useCareerStore();
  const [cash, setCash] = useState(bid.cash), [swapId, setSwap] = useState(bid.swapId ?? '');
  const buyer = s.teams[bid.buyerId]!, deal = bidReplacement(s, bid);
  const player = s.teams[s.userTeamId!]?.roster.find(p => p.id === bid.playerId);
  const reply = (action: 'reject' | 'accept' | 'counter') => send({ type: 'reply', id: bid.id, action, cash, swapId,
    confirmReplacementId: action === 'accept' ? deal?.reviewId : undefined });
  const changed = cash !== bid.cash || swapId !== (bid.swapId ?? '');
  return <article className={box}>
    <h4 className="font-bold text-ink">{buyer.shortName} 求购 {player?.handle} · {fmt(bid.cash)} {bid.swapId && '+ ' + deal?.incoming?.handle}</h4>
    <p className="text-muted">赛季 ACS {bid.acs === undefined ? '暂无数据' : bid.acs.toFixed(1)} {bid.estimated ? '（含模拟估算）' : ''} · {bid.expires - s.transferMarket.round} 场后过期</p>
    <div className="my-3 grid gap-2 sm:grid-cols-2">
      <Amount name="还价金额" value={cash} change={setCash} />
      <label>要求互换<select className={input} value={swapId} onChange={e => {
        const selected = buyer.roster.find(p => p.id === e.target.value);
        setSwap(e.target.value);
        setCash(selected ? Math.max(0, bid.cash - Math.round(contractOf(s.transferMarket, selected).value * .8)) : bid.cash);
      }}><option value="">只收现金</option>
        {buyer.roster.map(p => <option key={p.id} value={p.id}>{p.handle} · {marketLabel(p)}</option>)}</select></label>
    </div>
    <p className="text-warn">{changed ? '先提交还价。买方答应后需再次确认成交。' : !deal ? '阵容或外援名额冲突。' :
      deal.incoming ? '互换加盟：'+deal.incoming.handle : '只收现金，不自动补人。'}</p>
    <div className="mt-2 flex flex-wrap gap-2">
      <button type="button" className={button} onClick={() => reply('reject')}>拒绝</button>
      <button type="button" className={button} disabled={!changed} onClick={() => reply('counter')}>提交还价</button>
      <button type="button" className={primary} disabled={changed || !deal} onClick={() => reply('accept')}>接受并转出 {player?.handle}，{deal?.incoming&&' · 签入 '+deal.incoming.handle}</button>
    </div>
  </article>;
}

export function TransferDesk({ outgoing, partner, target, onSettlement }: {
  outgoing?: Player; partner?: Team; target?: Player; onSettlement: () => void;
}) {
  const s = useCareerStore(), book = s.transferMarket;
  const [notice, setNotice] = useState(''), [freeId, setFree] = useState('');
  const [talkId, setTalkId] = useState('');
  const available = s.freeAgents.find(p => p.id === freeId);
  const contract = target && contractOf(book, target);
  const send: Send = cmd => {
    const result = s.negotiateTransfer(cmd);
    setNotice(result.message);
    setTalkId(useCareerStore.getState().transferMarket.talk?.id ?? '');
    if (result.ok && (cmd.type === 'personal' || (cmd.type === 'reply' && cmd.action === 'accept'))) {
      setFree('');
      onSettlement();
    }
  };
  function start(kind: DealKind) {
    const pick = kind === 'free' ? available : target;
    if (pick) send({ type: 'start', targetId: pick.id, outgoingId: outgoing?.id,
      sellerId: kind === 'free' ? null : partner!.id, kind });
  }
  const due = target && book.cooldowns[playerKey(target)];
  const mine = s.teams[s.userTeamId!];
  if (!mine) return null;
  return <section aria-label="转会谈判台">
    <details className="my-2 text-muted"><summary className="cursor-pointer py-2">我队合同 · 余额 {fmt(s.clubFinance.balance)} · 奖金预留 {fmt(book.bonusReserve)}</summary>
      <p>选手按本档注册赛区计算，未登记的初始自由人使用游戏设定。首发到期后自动短续 1 年。</p>
      {mine.roster.map(p => {
        const c = contractOf(book, p);
        return <p key={p.id}>{p.handle} · 身价 {fmt(c.value)} · 解约金 {fmt(c.clause)} · 年薪 {fmt(c.salary)} · {c.years} 年 · {labels[c.promise]}</p>;
      })}
    </details>
    {book.loan ? <p className="py-3 text-warn">短租中，完成 {book.loan.due - book.round} 场我队比赛或赛季结束自动归队。</p> :
    <fieldset className="min-w-0" disabled={!!s.preparation || !!s.activeLiveMatch}>
      {s.preparation && <p className="text-warn">备战中，暂不能转会。</p>}
      {target && partner && contract && <div className={box}>
        <p className="font-bold text-ink">{target.handle} · {clubStyle(partner)} · 身价 {fmt(contract.value)} · 违约金 {fmt(contract.clause)}</p>
        <p className="mb-3 text-muted">年薪 {fmt(contract.salary)} · 合同剩 {contract.years} 年 · {labels[contract.promise]}</p>
        {due && <p className="text-warn">冷却剩余 {due - book.round} 场</p>}
        <div className="flex flex-wrap gap-2">
          {(['cash', 'swap', 'clause', 'loan'] as const).map(kind => <button type="button" key={kind} className={button}
            disabled={!!crossTeamLock(s)||((kind==='swap'||kind==='loan')&&!outgoing)||!!due} onClick={() => start(kind)}>{modes[kind]}</button>)}
        </div>
      </div>}
      <div className="my-3 flex flex-wrap items-end gap-2">
        <label className="min-w-0 grow">自由人免签<select value={freeId} className={input} onChange={e => setFree(e.target.value)}>
          <option value="">{s.freeAgents.length ? '选择自由人（无需解约）' : '暂时没有自由人'}</option>
          {s.freeAgents.map(p => <option value={p.id} key={p.id}>{p.handle} · {marketLabel(p)}</option>)}</select></label>
        <button className={button} type="button" disabled={!available} onClick={() => start('free')}>洽谈个人合同</button>
      </div>
      {book.inbox.length > 0 && <h3 className="text-ink">收到报价 · {book.inbox.length}</h3>}
      {book.inbox.map(b => <Bid key={b.id} bid={b} send={send} />)}
    </fieldset>}
    {book.talk && !s.preparation && !s.activeLiveMatch &&
      <Negotiation key={book.talk.id} talk={book.talk} send={send} notice={talkId === book.talk.id ? notice : ''} />}
    {!book.talk && <p role="status" className="my-2 text-info empty:hidden">{notice}</p>}
  </section>;
}
