import { Component, Suspense, type ReactNode, useEffect, useState, type ComponentType } from 'react';

// A season switch often reuses a module that's already on screen. Render it
// immediately once ready instead of committing another Suspense fallback.
export function loadPanel<P extends object>(load:()=>Promise<ComponentType<P>>){
  let cached:ComponentType<P>|undefined;
  return function Panel(props:P){
    const [View,setView]=useState(()=>cached);
    const [error,setError]=useState<Error>();
    useEffect(()=>{
      if(View)return;
      let mounted=true;
      load().then(component=>{
        cached=component;
        if(mounted)setView(()=>component);
      },reason=>{if(mounted)setError(new Error(String(reason)));});
      return ()=>{mounted=false;};
    },[View]);
    if(error)throw error;
    return View?<View {...props}/>:<p role="status" className="p-4">正在加载…</p>;
  };
}

export class ViewBoundary extends Component<{children:ReactNode;exit:()=>void},{failed:boolean}> {
  state={failed:false};
  static getDerivedStateFromError(){return {failed:true};}
  render(){
    if(this.state.failed)return <section role="alert" className="circuit-panel p-4">
      <p>页面暂时无法载入，请检查网络或本地游戏文件。存档仍保留。</p>
      <button type="button" className="circuit-link" onClick={()=>{this.setState({failed:false});this.props.exit();}}>返回大厅</button>
      <button type="button" className="circuit-link" onClick={()=>window.location.reload()}>重新加载</button>
    </section>;
    return <Suspense fallback={<p role="status" className="p-6">正在加载…</p>}>{this.props.children}</Suspense>;
  }
}
