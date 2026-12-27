import { Component, createContext, useState, type ErrorInfo, type ReactNode } from 'react';
import { APP_VERSION } from '../../data/changelog';

// All live views share the tab's GPU health, but keep their own normal preferences.
let canvasOnly=false;
export function preferSafeCanvas(){
  canvasOnly=true;
  try { sessionStorage.setItem('vct:live-safe-canvas','1'); } catch { /* memory only */ }
}
export function needsSafeCanvas(){
  if(!canvasOnly)try { canvasOnly=sessionStorage.getItem('vct:live-safe-canvas')==='1'; } catch { /* optional */ }
  return canvasOnly;
}
export function isChunkFailure(message:string){
  return /ChunkLoadError|Loading (?:CSS )?chunk|dynamically imported module|Importing a module script failed|Failed to fetch module|Unable to preload CSS/i.test(message);
}

export const MatchRecovery = createContext<{force2D:boolean;fail:(error:unknown)=>void}>({
  force2D:false,
  fail:(error:unknown)=>{throw error;},
});

type Props = { children:ReactNode; mode:string; onExit:()=>void; onQuick?:()=>boolean };

function RecoveryCard({details,chunk,onRetry,onExit,onQuick}: {details:string;chunk:boolean;onRetry:()=>void} & Pick<Props,'onExit'|'onQuick'>) {
  const [notice,setNotice]=useState('');
  return <section data-testid="match-recovery" className="circuit-panel mx-auto max-w-3xl space-y-4 p-5" role="alert">
    <h2 className="vct-display text-xl">{chunk?'比赛资源加载失败':'比赛暂时无法继续'}</h2>
    <p>{chunk?'网络中断或版本已更新，请检查网络后刷新页面。':'比赛已暂停，未覆盖上一次可用存档。你可以用 2D 重试，或返回大厅。'}</p>
    <div className="flex flex-wrap gap-2">
      <button type="button" className="circuit-cta min-h-11 px-3" onClick={chunk?()=>location.reload():onRetry}>{chunk?'刷新页面':'切 2D 重试'}</button>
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
      }}>复制报错信息</button>
    </details>
    {notice && <p role="status">{notice}</p>}
  </section>;
}

export class MatchErrorBoundary extends Component<Props,{error?:Error; stack?:string; attempt:number; view?:string}> {
  state:{error?:Error;stack?:string;attempt:number;view?:string}={attempt:0};
  static getDerivedStateFromError(reason:unknown) {
    const mode=typeof document==='undefined'?null:document.querySelector('[data-testid="arena-holo-view"]')?.getAttribute('data-mode');
    return {view:mode==='holo'?'2.5D':mode==='2d'?'2D':undefined,error:reason instanceof Error ? reason : new Error(String(reason))};
  }
  componentDidCatch(_error:Error,info:ErrorInfo){this.setState({stack:info.componentStack??undefined});}
  private readonly fail = (reason:unknown) => this.setState(MatchErrorBoundary.getDerivedStateFromError(reason));
  render(){
    const {error,stack,attempt,view}=this.state;
    if(error) return <RecoveryCard chunk={isChunkFailure(error.name+' '+error.message)}
      details={[APP_VERSION+' | 模式: '+this.props.mode+' | 视角: '+(view??(attempt?'2D':'画布未创建')),
        error.name+': '+error.message,error.stack,stack && '组件栈:'+stack].filter(Boolean).join('\n')}
      onExit={this.props.onExit} onQuick={this.props.onQuick} onRetry={()=>{
        preferSafeCanvas();
        this.setState({error:undefined,stack:undefined,view:undefined,attempt:attempt+1});
      }}/>;
    return <MatchRecovery.Provider key={attempt} value={{force2D:attempt>0,fail:this.fail}}>{this.props.children}</MatchRecovery.Provider>;
  }
}
