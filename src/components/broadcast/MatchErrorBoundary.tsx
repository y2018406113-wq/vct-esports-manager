import { Component, createContext, useState, type ErrorInfo, type ReactNode } from 'react';
import { APP_VERSION } from '../../data/changelog';

export const MatchRecovery = createContext<{force2D:boolean;fail:(error:unknown)=>void}>({
  force2D:false,
  fail:(error:unknown)=>{throw error;},
});

type Props = { children:ReactNode; mode:string; onExit:()=>void; onQuick?:()=>boolean };

function RecoveryCard({details,onRetry,onExit,onQuick}: {details:string;onRetry:()=>void} & Pick<Props,'onExit'|'onQuick'>) {
  const [notice,setNotice]=useState('');
  return <section data-testid="match-recovery" className="circuit-panel mx-auto max-w-3xl space-y-4 p-5" role="alert">
    <h2 className="vct-display text-xl">比赛暂时无法继续</h2>
    <p>比赛已暂停，未覆盖上一次可用存档。你可以用 2D 重试，或返回大厅。</p>
    <div className="flex flex-wrap gap-2">
      <button type="button" className="circuit-cta min-h-11 px-3" onClick={onRetry}>切 2D 重试</button>
      {onQuick && <button type="button" className="circuit-link min-h-11 px-3" onClick={()=>{
        if (!window.confirm('改用快算会替代本场尚未结算的实况进度。继续吗？')) return;
        try {if(onQuick())return;} catch { /* Keep the checkpoint and recovery controls. */ }
        setNotice('未能快算结算；原存档与检查点未清除。');
      }}>改用快算完成本场</button>}
      <button type="button" className="circuit-link min-h-11 px-3" onClick={onExit}>安全返回大厅</button>
    </div>
    <details><summary>查看错误详情</summary>
      <textarea readOnly rows={7} className="w-full text-xs" aria-label="比赛错误详情" value={details}/>
      <button type="button" className="circuit-link min-h-11" onClick={async()=>{
        try {await navigator.clipboard.writeText(details);setNotice('错误详情已复制。');}
        catch {setNotice('无法自动复制，请选中文字手动复制。');}
      }}>复制错误详情</button>
    </details>
    {notice && <p role="status">{notice}</p>}
  </section>;
}

export class MatchErrorBoundary extends Component<Props,{error?:Error; stack?:string; attempt:number; view?:string}> {
  state:{error?:Error;stack?:string;attempt:number;view?:string}={attempt:0};
  static getDerivedStateFromError(reason:unknown) {
    return {error:reason instanceof Error ? reason : new Error(String(reason))};
  }
  componentDidCatch(_error:Error,info:ErrorInfo){this.setState({stack:info.componentStack??undefined});}
  private readonly fail = (reason:unknown) => this.setState({...MatchErrorBoundary.getDerivedStateFromError(reason),
    view:document.querySelector('[data-testid="arena-holo-view"]')?.getAttribute('data-mode')??'未创建画布'});
  render(){
    const {error,stack,attempt,view}=this.state;
    if(error) return <RecoveryCard details={`${APP_VERSION} | 模式: ${this.props.mode} | 视角: ${view??(attempt?'2D':'未确认')}${'\n'}${error.stack??error.message}${stack??''}`}
      onExit={this.props.onExit} onQuick={this.props.onQuick} onRetry={()=>this.setState({error:undefined,stack:undefined,view:undefined,attempt:attempt+1})}/>;
    return <MatchRecovery.Provider key={attempt} value={{force2D:attempt>0,fail:this.fail}}>{this.props.children}</MatchRecovery.Provider>;
  }
}
