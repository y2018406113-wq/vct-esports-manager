import { CheckCircle2, Circle, Handshake, X } from 'lucide-react';
import { useState } from 'react';
import { createPortal } from 'react-dom';
import { useCareerStore } from '../../store';
import { CASH_RESERVE } from '../../store/clubFinance';
import { canSignSponsor, currentSponsor, SPONSORS, sponsorGoalMet, sponsorReputation, sponsorResult, type SponsorId } from '../../store/seasonSponsor';
import { useCoachDialog } from './useCoachDialog';
import './season-sponsor.css';

const amount = (n: number) => n.toLocaleString('zh-CN');
const signed = (n: number) => (n>0?'+':'') + amount(n);

function SponsorOffers({ close }: {close: () => void}) {
  const ref=useCoachDialog();
  const year=useCareerStore(s=>s.seasonYear);
  const sign=useCareerStore(s=>s.signSponsor);
  const [choice,setChoice]=useState<SponsorId>();
  const [error,setError]=useState(false);
  const plan=SPONSORS.find(p=>p.id===choice);
  return <dialog ref={ref} className="sponsor-offers" aria-labelledby="sponsor-heading"
    onCancel={e=>{e.preventDefault();close();}}>
    <header>
      <div>
        <p className="circuit-eyebrow">{year} 赛季 · 三选一</p>
        <h2 id="sponsor-heading">选择赛季赞助商</h2>
      </div>
      <button className="circuit-link" data-dialog-start type="button" onClick={close}
        aria-label="关闭赞助方案"><X size={20}/></button>
    </header>
    <p>签约金立即到账，赛季结束时只结算一次奖金或违约金。签约后本赛季不可更换，不影响联盟分成。</p>
    <div className="sponsor-plans" role="group" aria-label="赞助合约">
      {SPONSORS.map(p=>
        <button type="button" key={p.id} data-testid={'sponsor-pick-'+p.id} aria-pressed={choice===p.id}
          onClick={()=>{setChoice(p.id);setError(false);}}>
          <span><strong>{p.name}</strong><em>{p.style}</em>
            {choice===p.id?<CheckCircle2 size={17}/>:<Circle size={17}/>}</span>
          <span className="sponsor-goal">{p.goal}</span>
          <span>签约即得 <b>+{amount(p.base)}</b></span>
          <span>达标加发 <b>+{amount(p.bonus)}</b></span>
          <span>未达标扣 <b className="text-warn">−{amount(p.penalty)}</b></span>
        </button>)}
    </div>
    <p>达标声望 +2，违约 −3，近三季累计影响球星加盟意愿。扣款保留 {amount(CASH_RESERVE)} 游戏币应急金，不足部分减免。</p>
    <footer>
      <div aria-live="polite">{plan ? <>全年净收入 · 达标 <b>{signed(plan.base+plan.bonus)}</b> / 未达标 {signed(plan.base-plan.penalty)}</> :
        '先选一个方案，再确认签约。'}</div>
      <button type="button" data-testid="sponsor-sign" className="circuit-cta" disabled={!plan}
        onClick={()=>{if (plan && sign(plan.id)) close(); else setError(true);}}>
        {plan?'签约 · '+plan.name:'确认签约'}
      </button>
    </footer>
    {error && <p role="alert">签约未生效，请关闭后检查赛程和资金。</p>}
  </dialog>;
}

export function SeasonSponsor({finance=false}:{finance?:boolean}) {
  const [open,setOpen]=useState(false);
  const year=useCareerStore(s=>s.seasonYear);
  const team=useCareerStore(s=>s.userTeamId);
  const plan=useCareerStore(currentSponsor);
  const result=useCareerStore(sponsorResult);
  const reputation=useCareerStore(sponsorReputation);
  const eligible=useCareerStore(canSignSponsor);
  const reached=useCareerStore(s=>!!plan && sponsorGoalMet(s,plan.id));
  if (!team || (!plan && !eligible && !finance)) return null;
  return <section className={'sponsor-bar'+(finance?' in-finance':'')} aria-label="赛季赞助">
    <Handshake size={21} aria-hidden="true"/>
    <div className="min-w-0" role="status">
      <strong>{year} 赛季赞助 · {plan?plan.name:eligible?'三选一':'未签约'}</strong>
      {(finance || reputation!==0) && <span className="ml-2 text-caption text-copy">赞助声望 {signed(reputation)}</span>}
      {plan ? <p>签约金 +{amount(plan.base)} 已到账 · {plan.goal} · {result?
        (result.kind==='sponsorBonus'?'已达标，奖励 ':'未达标，扣款 ')+signed(result.amount):
        reached?'已达标，季末加发 '+signed(plan.bonus):
        '季末达标 +'+amount(plan.bonus)+' / 未达标 −'+amount(plan.penalty)}</p> :
        <p>{eligible?'首场正式比赛前可签约，签约金立即到账。':'本赛季无对赌奖惩，下赛季可重新选择。'}</p>}
      {finance && <p>近三季声望计入球星加盟意愿：每次达标 +2，违约 −3。</p>}
    </div>
    {eligible && <button className="circuit-link" type="button" onClick={()=>setOpen(true)}>选择赞助商</button>}
    {open && eligible && createPortal(<SponsorOffers key={team+year} close={()=>setOpen(false)}/>,document.body)}
  </section>;
}
