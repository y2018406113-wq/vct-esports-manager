import { useRef,useState } from 'react';
import { ArrowRight, Check, Handshake, X } from 'lucide-react';
import { isListed } from '../../../store/departureRequests';
import { useCareerStore } from '../../../store';
import type { Signing } from '../../../store/smartAdvisor';
import { clubPlayers, contractOf, crisisContractNotice, dealTerms, marqueeRate, planDeal, starInterest, teamSales, transferCrisisError } from '../../../store/transferEngine';
import { CRISIS_SIGNING_MAX_SALARY, isFinanceCrisis } from '../../../store/financeCrisis';
import { crossTeamLock, transferWindow } from '../../../store/transferWindow';
import { getTeamIgl } from '../../../engine/IglModifiers';
import type { Player, Team } from '../../../types';
import type { SigningSeat, Terms } from '../../../types/transfer';
import { ClubMark } from '../ClubMark';
import { reconcileCohesion } from '../../../store/lineupCohesion';
import { useCoachDialog } from '../useCoachDialog';
import { Dossier, Kit } from './Dossier';
import { marketHelpers, marketLock, money, type DealKind, type Listing, type PromiseRole } from './market';

const kinds={swap:'选手组合互换 + 现金',cash:'纯现金买入',clause:'支付违约金',loan:'短约租借',free:'自由身免签'};
const positions={core:'绝对核心',starter:'首发',rotation:'轮换'};
const labels=['俱乐部谈判','选手合同','官宣加盟'];
const joined=(rows:Player[])=>rows.map(p=>p.handle).join('、');

function ContractFields({terms,update,deferred=false,bench=false}: {terms:Terms;update:(t:Terms)=>void;deferred?:boolean;bench?:boolean}) {
  return <div className="mx-fields">
    <label>年薪<input type="number" min={1} max={deferred?CRISIS_SIGNING_MAX_SALARY:undefined}
      value={terms.salary} onChange={e=>update({...terms,salary:Number(e.target.value)})}/></label>
    <label>合同年限<select value={terms.years} onChange={e=>update({...terms,years:Number(e.target.value)})}>
      {[1,2,3].map(y=><option key={y} value={y} disabled={deferred&&y!==1}>{y} 年</option>)}</select></label>
    <label>定位承诺<select value={terms.promise} onChange={e=>update({...terms,promise:e.target.value as PromiseRole})}>
      {Object.entries(positions).map(([id,name])=><option key={id} value={id} disabled={bench&&id!=='rotation'}>{name}</option>)}</select></label>
    <label>解约金<input type="number" min={1} value={terms.clause} onChange={e=>update({...terms,clause:Number(e.target.value)})}/></label>
  </div>;
}
export interface NegotiationDraft {
  talkId:string;
  counter:number|null;
  bonus:number;
  terms:Terms;
  extra:Record<string,Terms>;
}

export function NegotiationRoom({listing,home,draft,recommendation,onClose}:{
  listing:Listing;home:Team;draft?:NegotiationDraft;recommendation?:Signing;onClose:(draft?:NegotiationDraft)=>void;
}) {
  const dialog=useCoachDialog(),state=useCareerStore(),book=state.transferMarket,talk=book.talk;
  const {player,seller}=listing;
  const saved=draft?.talkId===talk?.id?draft:undefined;
  const [kind,setKind]=useState<DealKind>(talk?.kind??(seller?'cash':'free'));
  const advisedSeat=recommendation?.seat;
  const [place,setPlace]=useState(typeof advisedSeat==='object'?advisedSeat.starterId:advisedSeat??(home.roster.length===5?'bench':'vacancy'));
  const seat: SigningSeat = place==='bench'||place==='vacancy' ? place : {starterId:place};
  // A resumed negotiation reads its frozen list from talk. New deals never
  // take the bench-rotation recommendation as consent to sell a teammate.
  const [targets,chooseTargets]=useState([player.id]);
  const [outgoing,chooseOutgoing]=useState<string[]>([]);
  const [counter,setCash]=useState<number|null>(saved?.counter??null);
  const [bonus,setBonus]=useState(saved?.bonus??0);
  const bench=talk?talk.seat==='bench':kind!=='swap'&&kind!=='loan'&&seat==='bench';
  const [draftTerms,update]=useState<Terms>(()=>saved?.terms??recommendation?.terms??dealTerms(state,player,talk?.seat??seat));
  const terms:Terms=bench && draftTerms.promise!=='rotation'?{...draftTerms,promise:'rotation'}:draftTerms;
  const [extra,setExtra]=useState<Record<string,Terms>>(saved?.extra ?? {});
  const [message,say]=useState('');
  const [done,announce]=useState<string>();
  const [dead,retire]=useState(false);
  const busy=useRef(false);
  const exchange=kind==='swap'||kind==='loan';
  const planInput={targetId:player.id,targetIds:kind==='swap'?targets:[player.id],sellerId:seller?.id??null,
    seat:exchange?undefined:seat, kind,
    ...(exchange && outgoing.length===1 ? {outgoingId:outgoing[0]} : {outgoingIds:exchange?outgoing:[]})};
  const plan=planDeal(state,talk??planInput);
  const extraTargets=plan?.targets.slice(1)??[];
  const actualExtra=Object.fromEntries(extraTargets.map(p=>[p.id,extra[p.id]??dealTerms(state,p)]));
  const step=done?2:talk?.stage==='personal'?1:0;
  const ask=talk?.asking??0,cash=step===1?talk!.cash:counter??ask,heldBonus=step===1?talk!.bonus:bonus;
  const deferred=kind==='free'&&isFinanceCrisis(state.clubFinance.balance);
  const payroll=deferred?0:kind==='loan'?marketHelpers.loanWages(contractOf(book,player).salary):
    terms.salary*terms.years+Object.values(actualExtra).reduce((n,p)=>n+p.salary*p.years,0);
  const expense=cash+heldBonus+(step===1?payroll:0);
  const block=marketLock(state)||(kind==='free'?'':crossTeamLock(state))
    ||(book.loan?'短租到期前锁定阵容。':'')||(talk&&talk.targetId!==player.id?'请先继续已暂存的谈判。':'')
    ||transferCrisisError(state,kind,player)
    ||(!talk&&exchange&&!outgoing.length?'请手动选择要送出的选手。':'')
    ||(!plan?'请选择有效选手，每方最多 3 名。':plan.error??'')
    ||(deferred&&step===1&&(terms.years!==1||terms.salary>CRISIS_SIGNING_MAX_SALARY)?crisisContractNotice:'')
    ||(talk&&!deferred&&expense>state.clubFinance.balance?'余额不足，请修改报价或合同。':'')
    ||(kind==='loan'&&transferWindow(state).offseason?'休赛期不支持租借。':'');
  const options=seller?clubPlayers(seller).filter(p=>p.id!==player.id&&!p.emergencyCallUp):[];
  const mine=teamSales(state,home).filter(p=>!p.emergencyCallUp);
  const igl=getTeamIgl(home)?.id;
  function close() {
    dialog.current?.close();
    onClose(talk&&!done?{talkId:talk.id,counter,bonus,terms,extra}:undefined);
  }
  function toggle(ids:string[],id:string,change:(v:string[])=>void) {
    if(ids.includes(id)) change(ids.filter(p=>p!==id));
    else if(ids.length<3) change([...ids,id]);
  }
  function submit() {
    if(dead) return close();
    if(block||busy.current||done) return;
    const s=useCareerStore.getState();
    if(s.transferMarket.talk!==talk) return say('谈判已更新，请重新核对。');
    const res=s.negotiateTransfer(!talk?{type:'start',...planInput}:step===0?
      {type:'club',id:talk.id,cash,bonus}:{type:'personal',id:talk.id,...terms,extraTerms:actualExtra});
    say(res.message);
    if(!talk) setCash(null);
    if(talk&&!res.ok&&!useCareerStore.getState().transferMarket.talk) retire(true);
    if(step===1&&res.ok){busy.current=true;announce(res.message);dialog.current?.scrollTo({top:0});}
  }
  const moneySide=cash<0?'我队收差价 '+money(-cash):'我队付转会费 '+money(cash);
  return <dialog ref={dialog} aria-label="转会谈判室" className="mx-room" onCancel={e=>{e.preventDefault();close();}}>
    <div className="mx-room-head">
      <h2 className="mx-line"><Handshake size={21}/>转会谈判室</h2>
      <button type="button" className="mx-close" data-dialog-start aria-label="关闭谈判室" onClick={close}><X size={21}/></button>
    </div>
    <ol className="mx-steps">{labels.map((label,i)=><li key={label} aria-current={i===step?'step':undefined}><b>0{i+1}</b>{label}</li>)}</ol>
    {done?<section className="mx-signed">
      <Kit club={home} handle={player.handle}/><h3><Check size={22}/> HERE WE GO · 官宣加盟</h3><p>{done}</p>
      <button className="mx-primary" onClick={close}>返回转会市场</button>
    </section>:<div className="mx-negotiation">
      <aside><Dossier listing={listing} home={home}/><p className="mx-funds">可用资金 <strong>{money(state.clubFinance.balance)}</strong></p></aside>
      <form className="mx-discussion" onSubmit={e=>{e.preventDefault();submit();}}>
        <div className="mx-line mx-speaker"><ClubMark team={seller??home} size="sm"/><strong>{seller?.shortName??'自由市场'}</strong>
          <span className="mx-patience" aria-label={'谈判耐心 '+(dead?0:talk?.patience??3)+'/3'}>耐心
            {[1,2,3].map(n=><i key={n} data-on={!dead&&n<=(talk?.patience??3)}/>)}</span></div>
        <p className="mx-bubble" aria-live="polite">{message||talk?.message||'先选交易方式和组合。纯现金买入不会释放任何现有队员。'}</p>
        {deferred&&<p className="mx-tip">{crisisContractNotice} 签约不扣款，后续照常结算年薪。</p>}
        {!dead && plan && plan.targets.map((p,i)=>{
          const interest=starInterest(state,p,plan.mine,kind==='loan'?undefined:i===0?terms:actualExtra[p.id]);
          if (!interest) return null;
          const protectedStar=step===0 && plan.seller && !isListed(state,plan.seller,p) && marqueeRate(plan.seller,p)>0;
          return <div key={p.id} className="mx-interest" data-low={!!interest.refusal} aria-live="polite">
            <strong>{p.handle} · {step===0?'预估':''}加盟意愿 {interest.score}/100 · {interest.refusal?'暂不接受':'愿意加盟'}</strong>
            {protectedStar && <span>母队非卖品溢价 · 付解约金也须选手同意</span>}
            {interest.reasons && <span>{interest.reasons}</span>}
            <small>意愿需达 55 分{kind!=='loan'?'且满足年薪要求':''}。{interest.refusal==='年薪低于预期'?'当前年薪低于预期。':interest.refusal?'加薪最多提升 10 分，首发机会和战绩同样重要。':''}</small>
          </div>;
        })}
        {!talk&&seller&&<label>转会形式<select value={kind} onChange={e=>{
          setKind(e.target.value as DealKind); chooseOutgoing([]); chooseTargets([player.id]); say('');
        }}>
          {(['cash','swap','clause','loan'] as const).filter(k=>k!=='loan'||!listing.bench).map(k=><option key={k} value={k}>{kinds[k]}</option>)}</select></label>}
        {!talk&&!exchange&&<label>签入位置<select aria-label="签入位置" value={place} onChange={e=>{
          const next=e.target.value; setPlace(next);
          update(next==='bench'?dealTerms(state,player,'bench'):next===advisedSeat||(typeof advisedSeat==='object'&&next===advisedSeat.starterId)?recommendation!.terms:dealTerms(state,player));
        }}>
          <option value="bench">签至替补席 · 原首发不变</option>
          {home.roster.length<5 ? <option value="vacancy">补入空缺首发</option> :
            home.roster.map(p=><option key={p.id} value={p.id}>直接首发 · {p.handle} 转替补</option>)}
        </select></label>}
        {!talk&&kind==='loan'&&<label>短租交换首发<select aria-label="交换选手" value={outgoing[0]??''} onChange={e=>chooseOutgoing(e.target.value?[e.target.value]:[])}>
          <option value="">请选择短租送出的首发</option>
          {home.roster.map(p=><option key={p.id} value={p.id}>{p.handle}</option>)}</select></label>}
        {!talk&&kind==='swap'&&<div className="mx-fields mx-bundle">
          <fieldset><legend>送出选手 · {outgoing.length}/3</legend>
            {mine.map(p=><label key={p.id}><input type="checkbox" aria-label={'送出 '+p.handle}
              checked={outgoing.includes(p.id)} disabled={outgoing.length>=3&&!outgoing.includes(p.id)}
              onChange={()=>toggle(outgoing,p.id,chooseOutgoing)}/>{p.handle}{p.id===igl?' · 指挥':''}</label>)}</fieldset>
          <fieldset><legend>引进选手 · {targets.length}/3</legend>
            <label><input type="checkbox" checked disabled aria-label={'引进 '+player.handle}/>{player.handle} · 初始目标</label>
            {options.map(p=><label key={p.id}><input type="checkbox" aria-label={'引进 '+p.handle}
              checked={targets.includes(p.id)} disabled={targets.length>=3&&!targets.includes(p.id)}
              onChange={()=>toggle(targets,p.id,chooseTargets)}/>{p.handle}</label>)}</fieldset>
        </div>}
        {talk&&step===0&&<div className="mx-fields">
          <label>现金报价<input type="number" min={kind==='swap'?-10000000:0} value={cash} onChange={e=>setCash(Number(e.target.value))}/></label>
          <button type="button" className="mx-secondary" onClick={()=>setCash(ask)}>按要价 · {money(ask)}</button>
          {kind!=='loan'&&!transferWindow(state).offseason&&<label>夺冠奖金（预留）<input type="number" min={0} value={bonus} onChange={e=>setBonus(Number(e.target.value))}/></label>}
        </div>}
        {step===1&&kind!=='loan'&&<>
          <strong>{player.handle} · 期望年薪 {money(marketHelpers.salaryRequest(state,player,terms,plan?.mine).minimum)}</strong>
          <ContractFields terms={terms} update={update} deferred={deferred} bench={bench}/>
          {extraTargets.map(p=><details key={p.id}>
            <summary>{p.handle} · {actualExtra[p.id]!.years} 年 / 每年 {money(actualExtra[p.id]!.salary)}</summary>
            <ContractFields terms={actualExtra[p.id]!} update={t=>setExtra({...extra,[p.id]:t})}/>
          </details>)}
        </>}
        {plan&&<div className="mx-recap">
          <strong>我方送出名单：{joined(plan.outgoing)||'无人离队'}{talk&&cash>0?' ＋ '+money(cash):''}</strong>
          <strong>对方给出筹码：{joined(plan.targets)}{talk&&cash<0?' ＋ '+money(-cash):''}</strong>
          <span>我队首发 {home.roster.length}/5 → {plan.mine.roster.length}/5{plan.theirs&&' · 对方 '+plan.theirs.roster.length+'/5'}</span>
          {plan.mine.roster.length === 5 && <span>阵容磨合度 {home.lineupCohesion ?? 100}% → {reconcileCohesion(home,plan.mine).lineupCohesion}%</span>}
          <span>{!exchange && (plan.mine.roster.some(p=>!home.roster.some(q=>q.id===p.id))?'签入首发':'签至替补席')}{!exchange&&' · '}
            注册上限 7 人（含 2 名替补），不自动解约。</span>
          {step===1&&(deferred ? <span>签约付款 0 · 年薪 {money(terms.salary)} 待常规结算</span> :
            <span>{moneySide} · 全期薪资 {money(payroll)}{heldBonus>0?' · 预留夺冠奖 '+money(heldBonus):''}
              {' · '}{expense<0?'净收入 '+money(-expense):'总支出 '+money(expense)}</span>)}
        </div>}
        {block&&!dead&&<p role="alert">{block}</p>}
        <div className="mx-room-actions">
          {talk&&<><button type="button" className="mx-secondary" onClick={close}>暂存谈判</button>
            <button type="button" className="mx-abandon" onClick={()=>{
              state.negotiateTransfer({type:'cancel',id:talk.id});dialog.current?.close();onClose();
            }}>放弃谈判</button></>}
          {!talk&&!dead&&<button type="button" className="mx-secondary" onClick={close}>暂不考虑</button>}
          <button type="submit" className="mx-primary" disabled={!!block&&!dead}>
            {dead?'离开谈判室':step===1?'确认签约':talk?'提交报价':'开始谈判'}<ArrowRight size={17}/></button>
        </div>
      </form>
    </div>}
  </dialog>;
}
