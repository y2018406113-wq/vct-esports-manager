import { COUNTRY_REGION_LABEL, countryRegionLabel } from '../../data/residency';
import { lazy, Suspense, useEffect, useId, useMemo, useRef, useState } from 'react';
import { advisor, advisorRole, advisorTopic, credits, questions, type AdvisorTarget, type AdvisorTopic, type Signing } from '../../store/smartAdvisor';
import { Bell, ClipboardCheck, GraduationCap, UserCog } from 'lucide-react';
import { COACH_DUTIES, COACH_SKILLS, coachFor, type CoachDuty } from '../../engine/HeadCoach';
import { availableCoaches, coachHireBlock, staffBlockReason, confirmCoachAction, type CoachAction } from '../../store/coachOffice';
import { createPortal } from 'react-dom';
import { useCoachDialog } from './useCoachDialog';
import { expiringPlayers } from '../../store/contractRenewal';
import { lineupNotice, transferWindow } from '../../store/transferWindow';
import { useCareerStore } from '../../store';
import './coach-office.css';
import { pendingDecision } from '../../store/managerDecisions';
import { pendingLockerPromise } from '../../store/lockerPromises';
const ContractDesk=lazy(()=>import('./ContractDesk').then(m=>({default:m.ContractDesk})));
const ManagerDecisions=lazy(()=>import('./ManagerDecisions'));
const labels={bp:'BP 体系',timeout:'临场暂停',training:'赛训培养',locker:'更衣室管理'};
const money=(n:number)=>n.toLocaleString('zh-CN');
const instructions:Record<CoachDuty,[string,string]>={
 bp:['赛前 BP 与逐图选人','按实际图池选图；用熟练英雄配体系，若合法替补更适合该图才替换一人。'],
 training:['日常赛训','在有配额且下场赛程已知时，每周优先练一张薄弱地图。'],
 academy:['青训队管理','安排符合条件的青年选手参加二队；续约仍由经理确认。'],
 timeout:['临场战术暂停','实况每次新连丢三分，若有余次且无生效指令，教练自动暂停。每半场 2 次，首次加时追加 1 次。'],
};

function Ratings({skills}:{skills:NonNullable<ReturnType<typeof coachFor>>['skills']}){
 return <dl className="coach-office-stats">
  {COACH_SKILLS.map(k=><div key={k}><dt>{labels[k]}</dt><dd>{skills[k]}</dd></div>)}
 </dl>;
}

type CoachReceipt={ok:boolean;message:string};
function CoachConfirm({action,close,confirm}:{action:CoachAction;close:()=>void;confirm:()=>void}){
 const dialog=useCoachDialog(),title=useId(),busy=useRef(false);
 return createPortal(<dialog ref={dialog} className="coach-action-dialog" aria-labelledby={title} data-testid="coach-action-confirm" onCancel={e=>{e.preventDefault();close();}}>
  <h2 id={title}>{action.kind==='hire'?'确认签约教练':'确认解雇教练'}</h2>
  <p>{action.kind==='hire'?<>签约 <strong>{action.name}</strong>，花费 <strong>{money(action.fee)}</strong> 游戏币。{action.oldName?'将替换 '+action.oldName+'，原签约费不退。':'将填补主教练席位。'}</>:<>解雇 <strong>{action.name}</strong>？原签约费用不退；席位空缺期间教练托管暂停。</>}</p>
  <div className="coach-office-actions"><button type="button" className="circuit-link min-h-11 px-4" data-dialog-start onClick={close}>取消</button><button type="button" className="circuit-cta min-h-11 px-4" data-testid="coach-action-accept" onClick={()=>{if(!busy.current){busy.current=true;confirm();}}}>{action.kind==='hire'?'确认签约':'确认解雇'}</button></div>
 </dialog>,document.body);
}

export function HeadCoachOffice({contractFocus}:{contractFocus?:boolean}){
 const state=useCareerStore();
 const [receipt,say]=useState<CoachReceipt>();
 const [pending,setPending]=useState<CoachAction>();
 const [market,showMarket]=useState(false);
 useEffect(()=>{if(!receipt)return;const timer=window.setTimeout(()=>say(undefined),6000);return ()=>window.clearTimeout(timer);},[receipt]);
 const team=state.userTeamId?state.teams[state.userTeamId]:undefined;
 if(!team||!state.activeSlotId)return null;
 const coach=coachFor(team), blocked=staffBlockReason(state,team);
 const office=state.coachOffice;
 const roster=availableCoaches(state);
 const ask=(kind:CoachAction['kind'],candidate:NonNullable<typeof coach>)=>{
  const issue=kind==='hire'?coachHireBlock(state,team,candidate):blocked;
  if(issue){say({ok:false,message:issue});return;}
  setPending({kind,id:candidate.id,name:candidate.name,fee:kind==='hire'?candidate.fee:0,slot:state.activeSlotId!,teamId:team.id,oldId:coach?.id??null,oldName:coach?.name});
 };
 const confirm=()=>{
  if(!pending)return;
  setPending(undefined);
  say(confirmCoachAction(useCareerStore.getState(),pending));
 };
 return <main className="coach-office" aria-label="主教练办公室">
  <section className="coach-office-header circuit-panel" data-testid="head-coach-office">
   <div>
    <p className="circuit-eyebrow">HEAD COACH · {team.shortName}</p><h1 className="vct-display">主教练办公室</h1>
    <p>你决定方向，教练负责执行。每项职权可以单独收回。</p>
   </div>
   <div className="coach-office-status">
    <strong><UserCog size={18} aria-hidden="true"/>{coach?.name??'主教练席位空缺'}</strong>
    {coach&&<><small>{coach.style}型 · {coach.source==='retired'?'退役转型':coach.source==='default'?'模拟教练':coach.source==='verified'?(coach.snapshotYear?'初始档案基准：'+coach.snapshotYear+' 赛季':'真实教练 · 游戏聘任'):'教练市场签约'}</small>
      {coach.nationality&&<p>{COUNTRY_REGION_LABEL}：{countryRegionLabel(coach.nationality)}{coach.profileId&&<>
        {' · '}<a className="text-info underline" href={'https://www.vlr.gg/player/'+coach.profileId} target="_blank" rel="noreferrer">公开档案</a></>}</p>}<Ratings skills={coach.skills}/></>}
    {!!team.assistantCoaches2027?.length&&<p className="text-xs text-copy">2027 登记教练组：{team.assistantCoaches2027.map(c=>c.name+'（'+countryRegionLabel(c.nationality)+'）').join('、')}</p>}
    <div className="coach-office-actions">
     <button type="button" className="circuit-link min-h-11" onClick={()=>showMarket(!market)}>{market?'收起教练市场':'打开教练市场'}</button>
     {coach&&<button type="button" className="circuit-link min-h-11 text-warn" onClick={()=>ask('fire',coach)}>解雇主教练</button>}
    </div>
    {blocked&&<p className="text-warn">{blocked}</p>}
    {receipt&&<p className="coach-action-receipt" data-ok={receipt.ok} role={receipt.ok?'status':'alert'} data-testid="head-coach-receipt">{receipt.message}</p>}
   </div>
  </section>
  <Suspense fallback={null}><ManagerDecisions/></Suspense>
  {market&&<section className="circuit-panel coach-office-box" aria-label="教练市场">
   <h2>教练市场</h2><p>当前可用预算 {money(state.clubFinance.balance)}。签约只扣游戏币，备战和实况期间不能换教练。真实教练的市场可用性、执教风格与能力值均为游戏设定。</p>
   <div className="coach-market-grid">
    {roster.map(candidate=><article className="coach-market-row" key={candidate.id}>
     <h3>{candidate.name} <small>{candidate.style}型 · {candidate.source==='retired'?'退役转型':candidate.source==='verified'?'真实教练 · 游戏候选':'模拟教练'}</small></h3>
     {candidate.nationality&&<p>{COUNTRY_REGION_LABEL}：{countryRegionLabel(candidate.nationality)}</p>}<Ratings skills={candidate.skills}/>
     <button type="button" className="circuit-cta min-h-11 px-3" data-testid="coach-sign" onClick={()=>ask('hire',candidate)}>签约 · {money(candidate.fee)}</button>
     {coachHireBlock(state,team,candidate)&&<p className="text-warn">{coachHireBlock(state,team,candidate)}</p>}
    </article>)}
   </div>
  </section>}
  <section className="circuit-panel coach-office-box" aria-label="教练委派" data-testid="coach-delegation">
   <div className="coach-office-subhead">
    <div><h2><ClipboardCheck size={21} aria-hidden="true"/>职责委派</h2><p>{coach?'四项托管彼此独立。手动战术、已保存 BP 和经理的续约决定仍优先。':'席位空缺。可以预设开关，签约教练后托管才会执行。'}</p></div>
    <div className="coach-office-actions">
     <button type="button" className="circuit-cta min-h-11 px-3" onClick={()=>state.setCoachDuty('all',true)}>一键开启助理教练托管</button>
     <button type="button" className="circuit-link min-h-11" onClick={()=>state.setCoachDuty('all',false)}>全部手动</button>
    </div>
   </div>
   <div className="coach-duty-grid">
    {COACH_DUTIES.map(k=><article key={k} className="coach-duty">
     <div><h3>{instructions[k][0]}</h3><p>{instructions[k][1]}</p></div>
     <button type="button" role="switch" aria-checked={office.enabled[k]} aria-label={instructions[k][0]}
      data-testid={'coach-duty-'+k} className="circuit-link min-h-11" onClick={()=>state.setCoachDuty(k,!office.enabled[k])}>
      {office.enabled[k]?'已委派':'手动'}</button>
    </article>)}
   </div>
   <div className="coach-office-actions">
    <button type="button" className="circuit-link min-h-11" onClick={()=>state.setSecretary(office.hidden?'show':'hide')}>
      {office.hidden?'恢复俱乐部秘书':'隐藏俱乐部秘书'}</button>
   </div>
   {!!office.log.length&&<details open><summary>最近执行</summary><ul>{office.log.slice(0,6).map((log,i)=><li key={i}>{log}</li>)}</ul></details>}
  </section>
  {pending&&<CoachConfirm action={pending} close={()=>setPending(undefined)} confirm={confirm}/>}
  <div id="coach-contract-desk"><Suspense fallback={null}><ContractDesk team={team} review focus={contractFocus}/></Suspense></div>
 </main>;
}

export type SecretaryTarget=AdvisorTarget|'schedule';
export function PendingDot(){
 const state=useCareerStore();
 const count=secretaryTasks(state).length;
 return count ? <i aria-label={count+' 项待办'}/> : null;
}
interface Task {id:SecretaryTarget; title:string; reason:string; urgent?:boolean}
export function secretaryTasks(state:ReturnType<typeof useCareerStore.getState>):Task[]{
 const team=state.userTeamId?state.teams[state.userTeamId]:undefined;
 if(!team||!state.activeSlotId)return [];
 const list:Task[]=[];
 const due=expiringPlayers(state,team);
 const lineup=lineupNotice(state);
 if(lineup)list.push({id:'lineup',title:'先补齐首发',reason:lineup,urgent:true});
 if(state.clubFinance.balance<=30000)list.push({id:'finance',title:state.clubFinance.balance<=0?'俱乐部财政预警':'留出续约和运营预算',reason:'当前余额 '+money(state.clubFinance.balance)+'，先核对现金流。',urgent:true});
 if(due.length)list.push({id:'contracts',title:due.length+' 份合同待处理',reason:due.map(p=>p.handle).join('、')+' · 打开合同台核对，不会自动续约。',urgent:true});
 const activePromise=state.coachOffice.locker?.active;
 const reqPromise=!state.coachOffice.locker?.auto ? pendingLockerPromise(state) : undefined;
 if(activePromise && activePromise.status==='active' && activePromise.matchesTarget-activePromise.matchesElapsed<=1){
   list.push({id:'coach',title:'出场约定临近考核 · '+activePromise.handle,reason:'仅剩最后 1 场正式赛兑现首发承诺，请权衡轮换协同或接受违约后果。',urgent:true});
 }else if(reqPromise){
   list.push({id:'coach',title:'更衣室出场约定',reason:reqPromise.headline+' · 可承诺 3 场首发、维持主力或安排二队，也可交给秘书托管。',urgent:true});
 }
 if(!state.coachOffice.decisions?.auto&&pendingDecision(state))
   list.push({id:'coach',title:'经理人抉择',reason:'安排更衣室沟通，或交给秘书全托管。'});
 const missing=(['Controller','Initiator','Sentinel','Duelist'] as const).filter(role=>!team.roster.some(p=>p.role===role));
 if(!lineup&&missing.length)list.push({id:'lineup',title:'首发体系有位置缺口',reason:'缺 '+missing.map(r=>({Controller:'控场',Initiator:'先锋',Sentinel:'哨位',Duelist:'决斗'}[r])).join('、')+'；赛前可核查配阵。'});
 if(transferWindow(state).open)list.push({id:'market',title:'转会窗口开放',reason:'可在名单锁定前完成引援与交易。'});
 if(!state.clubFinance.ledger.some(row=>row.seasonYear===state.seasonYear&&row.kind==='sponsorBase'))
   list.push({id:'sponsor',title:'核查本季赞助',reason:'赛季初可选择方案，查看分成与年度目标。'});
 if(!coachFor(team)||!Object.values(state.coachOffice.enabled).some(Boolean))
   list.push({id:'coach',title:'设置教练职责',reason:'可保留手动，也可随时单项委派。'});
 if(list.length<2&&!list.some(t=>t.id==='academy'))list.push({id:'academy',title:'查看青训名单',reason:'确认二队历练与下一份合同。'});
 if(list.length<2)list.push({id:'coach',title:'检查赛前安排',reason:'查看教练执行记录和剩余职责。'});
 return list.slice(0,4);
}
export function CareerGuide({onGo}:{onGo:(to:SecretaryTarget)=>boolean}){
 const state=useCareerStore();
 const office=state.coachOffice;
 const team=state.userTeamId&&state.teams[state.userTeamId];
 if(!team||office.hidden||office.guide===3)return null;
 const due=expiringPlayers(state,team);
 const guide=[
  ['检查阵容',team.shortName+' 首发 '+team.roster.length+' 人。先看看位置与队内指挥。','lineup'],
  ['核对预算','可用资金 '+money(state.clubFinance.balance)+'，签约前先查看收支与薪资。','finance'],
  ['查看合同',due.length?'本季待处理：'+due.map(p=>p.handle).join('、'):'目前没有到期合同，可以先了解续约条件。','contracts'],
 ] as const;
 const step=guide[office.guide];
 return <div className="mx-auto max-w-7xl px-3 text-sm">
   <section className="secretary-guide" aria-label="新手三步引导">
    <strong><GraduationCap size={17} aria-hidden="true"/> 第 {office.guide+1}/3 步 · {step[0]}</strong>
    <p>{step[1]}</p><div className="coach-office-actions">
     <button type="button" className="circuit-link min-h-11" onClick={()=>{if(onGo(step[2]) && office.guide!==2){state.setSecretary('step');}}}>前往{step[0]}</button>
     <button type="button" className="circuit-link min-h-11" onClick={()=>{if(office.guide!==2||onGo('schedule'))state.setSecretary('step')}}>{office.guide===2?'完成引导 · 定位我队首战':'下一步'}</button>
     <button type="button" className="circuit-link min-h-11" onClick={()=>state.setSecretary('skip')}>跳过引导</button>
    </div>
   </section>
 </div>;
}

export function ClubSecretary({onGo,context}:{onGo:(to:SecretaryTarget,signing?:Signing)=>boolean;context:AdvisorTopic}){
 const state=useCareerStore();
 const [open,setOpen]=useState(false);
 const [prompt,setPrompt]=useState('');
 const [asked,setAsked]=useState<AdvisorTopic>();
 const [unmatched,setUnmatched]=useState(false);
 const office=state.coachOffice;
 const sheet=useCoachDialog(open&&!office.hidden);
 const tasks=secretaryTasks(state);
 const answer=useMemo(()=>open&&!office.hidden?advisor(state,asked??context):undefined,[open,office.hidden,state,asked,context]);
 const go=(to:AdvisorTarget,signing?:Signing)=>{if(onGo(to,signing)){setAsked(undefined);setUnmatched(false);setOpen(false);}};
 const ask=(topic:AdvisorTopic)=>{setAsked(topic);setUnmatched(false);};
 const submit=(event:React.FormEvent)=>{
  event.preventDefault();
  const topic=advisorTopic(prompt.trim());
  if(topic)ask(topic);else setUnmatched(true);
 };
 if(office.hidden||!tasks.length)return null;
 return <aside className="club-secretary" data-open={open} aria-label="俱乐部秘书">
  {open&&<dialog ref={sheet} aria-label="战术与经营导师" onCancel={()=>setOpen(false)} id="club-secretary-sheet" className="club-secretary-sheet" data-testid="secretary-sheet">
   <header><div><p className="circuit-eyebrow">CLUB ADVISOR · 只读取本地存档</p><h2>战术与经营导师</h2></div>
    <button type="button" data-dialog-start className="circuit-link min-h-11" onClick={()=>setOpen(false)}>折叠</button></header>
   {answer&&<section className="secretary-advice" aria-live="polite" data-testid="advisor-answer">
     <strong>{answer.title}</strong><p>{answer.detail}</p>
     {answer.facts?.map(fact=><p className="secretary-fact" key={fact}>{fact}</p>)}
     {answer.signings?.map(q=><article className="secretary-pick" key={q.player.id}>
       <strong>{q.player.handle} <small>{q.sellerName} · {advisorRole(q.player.role)}</small></strong>
       <p>OVR {q.player.rating} · POT {q.potential} · 转会费 {credits(q.fee)} · 年薪 {credits(q.terms.salary)}</p>
       <p>{q.deferred?'免预付，薪资后续结算':'签约合计 '+credits(q.initial)} · {q.reason}</p>
       <button type="button" className="circuit-link min-h-11" aria-label={'定位 '+q.player.handle} onClick={()=>go('market',q)}>定位选手</button>
     </article>)}
     {answer.action&&<button type="button" className="circuit-link min-h-11" onClick={()=>go(answer.action!.target)}>{answer.action.label}</button>}
   </section>}
   <div className="secretary-questions" aria-label="快捷战略问题">
     {questions.map(([id,label])=><button type="button" key={id} aria-pressed={asked===id} className="circuit-link min-h-11" onClick={()=>ask(id)}>{label}</button>)}
   </div>
   <form className="secretary-question" onSubmit={submit}>
     <input aria-label="提问俱乐部秘书" placeholder="问转会、续约、战术或青训" value={prompt} maxLength={100} onChange={e=>setPrompt(e.target.value)}/>
     <button type="submit" className="circuit-link min-h-11" disabled={!prompt.trim()}>提问</button>
   </form>
   {unmatched&&<p role="status">没识别出主题，试试「谁要续约」或点一个快捷问题。</p>}
   {asked&&<button type="button" className="circuit-link min-h-11" onClick={()=>{setAsked(undefined);setUnmatched(false);}}>返回本页诊断</button>}
   {!office.inlineGuide&&<CareerGuide onGo={to=>{if(!onGo(to))return false;setOpen(false);return true;}}/>}
   <ul>{tasks.map((task,i)=><li key={task.id+':'+i} data-urgent={task.urgent===true}>
    <div><strong>{task.title}</strong><p>{task.reason}</p></div>
    <button type="button" className="circuit-link min-h-11" aria-label={'直达：'+task.title}
      onClick={()=>{if(onGo(task.id))setOpen(false);}}>直达</button>
   </li>)}</ul>
   <button type="button" className="circuit-link min-h-11" onClick={()=>state.setSecretary('hide')}>隐藏秘书</button>
  </dialog>}
  <button type="button" className="secretary-trigger" aria-expanded={open} aria-controls={open?'club-secretary-sheet':undefined}
    aria-label="俱乐部秘书" data-testid="secretary-trigger" onClick={()=>setOpen(!open)}><Bell size={18} aria-hidden="true"/><span className="secretary-trigger-label">俱乐部秘书</span><span className="secretary-trigger-count">{tasks.length}</span></button>
 </aside>;
}
