import { useEffect, useState } from 'react'
import { key } from './club'

let leaseUntil=0
export const mayWrite=()=>!!navigator.locks || Date.now()<leaseUntil

// 整页只允许一个标签持有写权。接管后重新挂载俱乐部，不能沿用等待前的快照。
export function useWriter(){
  const [state,setState]=useState<'waiting'|'ready'|'error'>('waiting')
  useEffect(()=>{
    let closed=false
    let release:(()=>void)|undefined
    const fail=()=>{if(!closed)setState('error')}
    if(navigator.locks){
      void navigator.locks.request(key,()=>{
        if(closed)return
        setState('ready')
        return new Promise<void>(resolve=>{release=resolve})
      }).catch(fail)
    }else{
      // 旧 WebKit 用 IndexedDB 事务竞争租约，错过续约的标签必须重读存档。
      try{
        const db=indexedDB.open(key,1)
        db.onupgradeneeded=()=>db.result.createObjectStore('owner')
        db.onerror=fail
        db.onsuccess=()=>{
          const conn=db.result
          if(closed){conn.close();return}
          const token=Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-')
          let timer:number,owned=false
          function claim(){
            if(closed)return
            const tx=conn.transaction('owner','readwrite')
            const store=tx.objectStore('owner')
            const q=store.get(1)
            let until=0
            q.onsuccess=()=>{
              const now=Date.now()
              if(!q.result || q.result.token===token || q.result.until<=now){
                until=now+6000
                store.put({token,until},1)
              }
            }
            tx.onabort=fail
            tx.oncomplete=()=>{
              if(closed)return
              if(owned && (!until || Date.now()>=leaseUntil))return location.reload()
              if(until>Date.now()){
                leaseUntil=until
                owned=true
                setState('ready')
              }
              timer=window.setTimeout(claim,1500)
            }
          }
          release=()=>{window.clearTimeout(timer);conn.close()}
          claim()
        }
      }catch{fail()}
    }
    const restore=(e:PageTransitionEvent)=>{if(e.persisted)location.reload()}
    window.addEventListener('pageshow',restore)
    return ()=>{closed=true;release?.();window.removeEventListener('pageshow',restore)}
  },[])
  return state
}
