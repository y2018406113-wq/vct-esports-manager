import { useRef, useState } from 'react';
import { ArrowRight, Check, Handshake, X } from 'lucide-react';
import { useCareerStore } from '../../../store';
import { playerKey } from '../../../store/playerRegions';
import type { Team } from '../../../types';
import { ClubMark } from '../ClubMark';
import { isCurrentTrade, previewTrade, type TradePreview } from '../transferPreview';
import { playerRoleLabel } from '../TransferMarket';
import { useCoachDialog } from '../useCoachDialog';
import { Dossier, Kit } from './Dossier';
import { closeSwap, engineFor, marketHelpers, marketLock, money, pickOutgoing, releaseFor, type Contract, type DealKind, type Listing, type PromiseRole } from './market';

const kinds = { swap:'选手互换 + 现金', cash:'现金转会', clause:'支付违约金', loan:'短约租借', free:'自由身免签' };
const positions = { core:'绝对核心', starter:'首发', rotation:'轮换' };
const steps = ['俱乐部谈判','选手合同','官宣加盟'];

function ContractFields({ terms, update }: {terms:Contract; update:(next:Contract)=>void}) {
  return <div className="mx-fields">
    <label>年薪<input type="number" min="1" value={terms.salary} onChange={e => update({...terms,salary:Number(e.target.value)})}/></label>
    <label>合同年限<select value={terms.years} onChange={e => update({...terms,years:Number(e.target.value)})}>
      {[1,2,3].map(y => <option key={y} value={y}>{y} 年</option>)}</select></label>
    <label>定位承诺<select value={terms.promise} onChange={e => update({...terms,promise:e.target.value as PromiseRole})}>
      {Object.entries(positions).map(([id,name]) => <option key={id} value={id}>{name}</option>)}</select></label>
    <label>解约金<input type="number" min="1" value={terms.clause} onChange={e => update({...terms,clause:Number(e.target.value)})}/></label>
  </div>;
}

export function NegotiationRoom({ listing, home, onClose }: {listing:Listing; home:Team; onClose:()=>void}) {
  const dialog = useCoachDialog();
  const state = useCareerStore();
  const { player, seller, value } = listing;
  const book = engineFor(state)?.transferMarket;
  const talk = book?.talk;
  const release = releaseFor(talk);
  const [consent, setConsent] = useState<ReturnType<typeof releaseFor>>();
  const approved = !!release && release.talkId === consent?.talkId && release.outgoingId === consent.outgoingId;
  const starter = pickOutgoing(home, player);
  const [outId, choose] = useState(talk?.outgoingId ?? starter?.id ?? '');
  const outgoing = home.roster.find(p => p.id === outId);
  const [kind, setKind] = useState<DealKind>(talk?.kind ?? (seller ? 'swap' : 'free'));
  const [counter, setCash] = useState<number|null>(null);
  const [bonus, setBonus] = useState(0);
  const [patience, setPatience] = useState(3);
  const [accepted, setAccepted] = useState<TradePreview>();
  const [message, say] = useState('');
  const [signed, announce] = useState(false);
  const busy = useRef(false);
  const contract = book && (marketHelpers?.contractOf(book,player) ?? book.contracts[playerKey(player)]);
  const [terms, update] = useState<Contract>(() => ({
    value, salary: Math.ceil((contract?.salary ?? value * .12) * 1.25 / 100) * 100,
    years:2, promise:'starter', clause: Math.round(value * 1.55),
  }));
  const step = signed ? 2 : accepted || talk?.stage === 'personal' ? 1 : 0;
  const currentPatience = talk?.patience ?? patience;
  const plan = seller && !book ? previewTrade(state, outId, seller.id, player.id) : null;
  const ask = talk?.asking ?? plan?.fee ?? 0;
  const cash = talk?.stage === 'personal' ? talk.cash :
    counter ?? (talk ? ask : Math.floor(ask * .85));
  const premium = kind === 'loan' ? 0 : talk?.bonus ?? bonus;
  const salary = step === 1 && book && kind !== 'loan'
    ? marketHelpers?.salaryRequest(state,player,terms).minimum : undefined;
  const payroll = kind === 'loan' ? marketHelpers?.loanWages(contract?.salary ?? 0) ?? 0 : terms.salary * terms.years;
  const expense = cash + (step === 1 && book ? payroll : 0)
    + (step === 1 ? premium : bonus);
  const stale = state.teams[home.id] !== home || (seller && state.teams[seller.id] !== seller)
    || (accepted && !isCurrentTrade(state,accepted)) || (talk && (talk.outgoingId !== outId || talk.targetId !== player.id));
  const block = marketLock(state) || (stale ? '阵容或报价已变，请关闭后重新核对。' : '')
    || (!outgoing || (!book && !plan) ? '暂无可用首发。' : '') || plan?.limitError
    || (!currentPatience ? '谈判破裂，本次未成交。' : '')
    || (expense > state.clubFinance.balance && !(book && !talk) ? '余额不足，请调整报价。' : '');
  const exchange = kind === 'swap' || kind === 'loan';
  const action = block && !currentPatience ? '离开谈判室' : step === 1 ? '确认签约' :
    book && !talk ? '开始谈判' : '提交报价';

  function submit() {
    if (busy.current || signed || (release && !approved)) return;
    if (!currentPatience) return onClose();
    const s = useCareerStore.getState();
    if (block || marketLock(s) || s.teams[home.id] !== home || (seller && s.teams[seller.id] !== seller)) return;
    const engine = engineFor(s);
    if (engine) {
      if (engine.transferMarket.talk !== talk) return say('谈判已更新，请重新核对。');
      if (!talk) {
        const response = engine.negotiateTransfer({type:'start',targetId:player.id,sellerId:seller?.id ?? null,outgoingId:outId,kind});
        say(response.message); setCash(null); return;
      }
      if (step === 0) {
        const response = engine.negotiateTransfer({type:'club',id:talk.id,cash,bonus});
        if (!engineFor(useCareerStore.getState())?.transferMarket.talk) setPatience(0);
        say(response.message); return;
      }
      const response = engine.negotiateTransfer({type:'personal',id:talk.id,salary:terms.salary,
        years:terms.years,promise:terms.promise,clause:terms.clause,
        ...(approved ? { confirmReleaseId:release.outgoingId } : {})});
      say(response.message);
      if (!response.ok && !engineFor(useCareerStore.getState())?.transferMarket.talk) setPatience(0);
      if (!response.ok || !useCareerStore.getState().teams[home.id]?.roster.some(p => playerKey(p) === playerKey(player))) return;
    } else if (!accepted) {
      if (!plan || !isCurrentTrade(s, plan)) return say('报价已失效，请刷新名单。');
      if (cash !== plan.fee) {
        setPatience(n => Math.max(0, n-1));
        say(patience === 1 ? '差价没有谈拢，今天就到这里吧。' :
          '你方的 ' + money(cash) + ' 不够。带上 ' + plan.outgoing.handle + '，再补 ' + money(ask) + ' 才能放行。');
        return;
      }
      setAccepted(plan); say('');
      return;
    } else if (!closeSwap(s, accepted, cash)) {
      return say('交换未完成。请重新核对双方阵容与预算。');
    }
    busy.current = true;
    announce(true);
    dialog.current?.scrollTo({top:0});
  }
  function leaveTalk() {
    if (!talk || marketLock(state)) return;
    const result = engineFor(useCareerStore.getState())?.negotiateTransfer({type:'cancel',id:talk.id});
    if (result?.ok) onClose();
    else {
      if (!engineFor(useCareerStore.getState())?.transferMarket.talk) setPatience(0);
      say(result?.message ?? '谈判状态已更新。');
    }
  }

  const bubble = message || talk?.message || (accepted
    ? '双方俱乐部已谈妥。我会接替 ' + outgoing?.handle + '，以首发身份加入 ' + home.shortName + '。'
    : book ? '先确认转会形式和让出首发位置的选手。' :
      '我们愿意谈。用 ' + outgoing?.handle + ' 交换 ' + player.handle + '，另补 ' + money(ask) + '，你看如何？');
  return <dialog ref={dialog} aria-label="转会谈判室" className="mx-room"
    onCancel={e => { e.preventDefault(); onClose(); }}>
    <header className="mx-room-head">
      <h2><Handshake size={20}/> 转会谈判室</h2>
      <button type="button" className="mx-close" data-dialog-start aria-label="关闭谈判室" onClick={onClose}><X size={20}/></button>
    </header>
    <ol className="mx-steps" aria-label="签约进度">{steps.map((label,i) =>
      <li key={label} aria-current={i === step ? 'step' : undefined} data-done={i < step}>
        <b>{i < step ? <Check size={16}/> : '0' + (i+1)}</b>{label}</li>)}</ol>
    {signed ? <section className="mx-signed" role="status">
      <Kit handle={player.handle} club={home}/><h3>HERE WE GO · 官宣加盟</h3>
      <p>{player.handle} <ArrowRight size={18}/> {home.shortName}</p>
      <button className="mx-primary" onClick={onClose}>返回转会市场</button>
    </section> : <div className="mx-negotiation">
      <aside><Dossier listing={listing} home={home}/>
        <p className="mx-funds">可用资金 <strong>{money(state.clubFinance.balance)}</strong></p>
      </aside>
      <form className="mx-discussion" onSubmit={e => {e.preventDefault(); submit();}}>
        <div className="mx-speaker">
          <div className="mx-line">{seller && <ClubMark team={seller} size="sm"/>}
            {step === 1 ? player.handle : seller?.shortName ?? player.handle}
            <span>{step === 1 || !seller ? '选手' : talk?.personality ?? '俱乐部代表'}</span></div>
          {step === 0 && <div className="mx-patience" aria-label={'谈判耐心 ' + currentPatience + '/3'}>耐心
            {[1,2,3].map(n => <i key={n} data-on={n <= currentPatience} />)}
          </div>}
        </div>
        <p className="mx-bubble" aria-live="polite">{bubble}</p>
        {step === 0 ? <>
          {book && !talk && seller && <label>转会形式<select value={kind} onChange={e => {setKind(e.target.value as DealKind); say('');}}>
            {(['swap','cash','clause','loan'] as const).map(k => <option key={k} value={k}>{kinds[k]}</option>)}
          </select></label>}
          <label>{exchange ? '交换选手' : '解除合同的首发'}<select aria-label="交换选手" disabled={!!talk || !currentPatience}
            value={outId} onChange={e => { choose(e.target.value); setCash(null); say(''); }}>
            {home.roster.map(p => <option value={p.id} key={p.id}>
              {p.handle} · {playerRoleLabel[p.role]}{p.isIgl ? ' / IGL' : ''} · OVR {p.rating}</option>)}</select></label>
          {(!book || talk) && <div className="mx-price">
            <div className="mx-line"><label htmlFor="mgr-range">现金报价</label>
              <output htmlFor="mgr-range">{money(cash)}</output>
              <button type="button" onClick={() => setCash(ask)} disabled={!currentPatience}>按要价</button>
            </div>
            <input id="mgr-range" type="range" min={0} max={book ? Math.max(ask * 2, 1000) : ask}
              step={1} disabled={!currentPatience} value={cash} onChange={e => setCash(Number(e.target.value))}/>
            <div className="mx-range-scale"><span>$0</span><span>要价 {money(ask)}</span></div>
          </div>}
          {talk && kind !== 'loan' && <label>夺冠奖金（预留）<input type="number" min={0} value={bonus}
            onChange={e => setBonus(Number(e.target.value))}/></label>}
        </> : <>
          {book && kind !== 'loan' && <ContractFields terms={terms} update={update}/>}
          <div className="mx-recap"><strong>{kinds[kind]} · {money(cash)}</strong>
            <span>首发：{outgoing?.handle} → {player.handle}</span>
            {salary != null && <span>对方期望年薪 {money(salary)}</span>}
            {book && <span>预留奖金 {money(premium)} · 锁定薪资 {money(payroll)}</span>}
            <span>签约后余额 {money(state.clubFinance.balance - expense)}</span>
          </div>
        </>}
        {plan && <p className="mx-tip">外援 {plan.home.imports}/2 → {plan.home.nextImports}/2 · 换后指挥 {plan.home.nextIgl.iglPlayer?.handle ?? '空缺'}
          {step === 1 ? '。签约即交换首发并重置更衣室，按现有规则只扣补差。' : ' · 首发一换一，仅按约定补差结算。'}</p>}
        {book && <p className="mx-tip">{kind === 'loan' ? '双向租借 3 场后归队。' : exchange
          ? '签约后永久交换，双方首发立即变动。' : outgoing?.handle + ' 将解约成为自由人。'}
          {kind === 'clause' && contract && ' 违约金 ' + money(contract.clause) + '。'}</p>}
        {release && <label className="mx-release">
          <input required type="checkbox" checked={approved} onChange={e => setConsent(e.target.checked ? release : undefined)}/>
          我确认签约同时解除 {outgoing?.handle} 的合同，放入自由市场。
        </label>}
        {block && <p role="alert">{block}</p>}
        <div className="mx-room-actions">
          {talk && <button type="button" className="mx-secondary" onClick={leaveTalk}>中止谈判（可能冷却）</button>}
          {!talk && <button type="button" className="mx-secondary" onClick={() => accepted ? setAccepted(undefined) : onClose()}>
            {accepted ? '返回报价' : '暂不考虑'}</button>}
          <button type="submit" className="mx-primary" disabled={(!!block && currentPatience > 0) || (!!release && !approved)}
            onClick={e => { if (e.detail > 1) e.preventDefault(); }}>{action}<ArrowRight size={17}/></button>
        </div>
      </form>
    </div>}
  </dialog>;
}
