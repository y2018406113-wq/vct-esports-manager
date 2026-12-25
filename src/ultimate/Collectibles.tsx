import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { cards, packKeys, packs, roles, type Pack } from './pool'
import type { Club } from './club'
import { play, silence } from './sound'

export function crest(tier:number) {
  return <svg viewBox="0 0 200 220" aria-hidden="true" fill="currentColor">
    <g fill="none" stroke="currentColor" opacity=".52">
      <path d="M100 5 190 110 100 215 10 110Z M100 15 181 110 100 205 19 110Z"/>
      {Array.from({length:36},(_,i)=><path key={i} transform={'rotate('+i*10+' 100 110)'} d="M100 33v5"/>)}
      <circle cx="100" cy="110" r="68" strokeDasharray="80 12 2 12"/>
    </g>
    <path d={[
      'M100 64 148 120H120L100 97 80 120H52ZM79 136H121L100 159Z',
      'M100 47 125 111 100 168 75 111ZM42 78 65 94 82 154 48 115ZM158 78 135 94 118 154 152 115Z',
      'M100 38 114 101 100 137 86 101ZM39 62 74 90 90 150 55 117ZM161 62 126 90 110 150 145 117ZM100 147 111 162 100 181 89 162Z',
      'M100 35 129 85 100 67 71 85ZM32 80 92 108 100 169 70 124 53 130ZM168 80 108 108 100 169 130 124 147 130ZM100 78 117 93 100 101 83 93Z',
      'M100 18 116 81 100 112 84 81ZM24 52 77 91 95 139 52 103ZM176 52 123 91 105 139 148 103ZM33 112 79 137 95 174 54 144ZM167 112 121 137 105 174 146 144ZM100 145 111 175 100 198 89 175Z'
    ][tier]}/>
  </svg>
}
export function tierOf(pack:Pack){return Math.min(4,packKeys.indexOf(pack))}
export function Foil({pack}:{pack:Pack}){
  const tier=tierOf(pack)
  return <span className={'ut-foil tier'+tier}>
    <span className="ut-seam"/><span className="ut-brand">VCT <i>//</i> {['01','02','03','88+','S'][tier]}</span>
    {crest(tier)}
    <span className="ut-edition">{['青 训','联 赛','国 际 赛','巅 峰','传 奇'][tier]}</span>
    <span className="ut-stamp">III　·　{packs[pack].name}</span><span className="ut-seam"/>
  </span>
}
export function Portrait({image,name,lazy=false}:{image?:string,name:string,lazy?:boolean}){
  const anchor=useRef<HTMLPictureElement>(null)
  const [ready,show]=useState(()=>!lazy || 'loading' in HTMLImageElement.prototype || !window.IntersectionObserver)
  useEffect(()=>{
    if(ready || !anchor.current)return
    const observer=new IntersectionObserver(entries=>{
      if(entries.some(e=>e.isIntersecting)){observer.disconnect();show(true)}
    },{rootMargin:'480px'})
    observer.observe(anchor.current)
    return ()=>observer.disconnect()
  },[ready])
  const [format,setFormat]=useState<'auto'|'jpeg'|'missing'>('auto')
  if(!image || format==='missing')return <span className="ut-no-photo">{image?'照片不可用':'实拍待补'}</span>
  if(!ready)return <picture ref={anchor} style={{position:'absolute',top:0,left:0,width:'100%',height:'100%'}}/>
  return <picture key={format}>
    {format==='auto' && <source srcSet={image} type="image/webp"/>}
    <img src={image.replace('.webp','.jpg')} alt={name} loading={lazy?'lazy':'eager'} decoding="async" draggable={false}
      onError={e=>setFormat(format==='auto' && !e.currentTarget.currentSrc.endsWith('.jpg')?'jpeg':'missing')}/>
  </picture>
}
export function Player({id,lazy=false}:{id:string,lazy?:boolean}){
  const p=cards[id]!
  return <span className={'ut-card grade'+p.grade} data-card={id} aria-label={p.id+' '+p.ovr+' '+p.grade}
    onMouseMove={e=>{
      if(p.grade!=='S')return
      const el=e.currentTarget, rect=el.getBoundingClientRect()
      const x=(e.clientX-rect.left)/rect.width,y=(e.clientY-rect.top)/rect.height
      el.style.transform='perspective(700px) rotateY('+(x-.5)*18+'deg) rotateX('+(y-.5)*-15+'deg)'
      el.style.setProperty('--light',x*100+'%')
    }}
    onMouseLeave={e=>{e.currentTarget.style.transform='';e.currentTarget.style.removeProperty('--light')}}>
    <Portrait lazy={lazy} key={id} image={p.image} name={p.name}/>
    <span className="ut-number"><strong>{p.ovr}</strong>{p.role}<small>{p.region}</small></span>
    {p.grade==='S' && <span className="ut-sash">{p.event}</span>}
    <span className="ut-id">{p.name}<small>{p.trait}</small></span>
  </span>
}

type StageProps={pack:Pack,club:Club,tear:()=>void,finish:(next?:Pack)=>void}
export function Opening({pack,club,tear,finish}:StageProps){
  const result=club.result
  const hero=result && cards[result.ids[0]!]!
  const rare=hero && hero.ovr>=88
  const special=hero?.grade==='S'
  const [phase,setPhase]=useState(result?5:0)
  const [holding,setHolding]=useState(false)
  const timer=useRef<number|undefined>(undefined)
  const started=useRef(false)
  const skip=useRef(false)
  const mute=club.muted
  const burst=()=>{
    if(started.current)return
    started.current=true
    window.clearTimeout(timer.current)
    setHolding(false)
    tear()
  }
  useEffect(()=>{
    if(!result || !started.current)return
    const times=rare?[600,1200,1800,2400,2960]:[0,0,0,300,540]
    const timers=times.map((ms,i)=>window.setTimeout(()=>{
      if(skip.current || (!rare && i<3) || (i===2 && !special))return
      setPhase(i+1)
      if(!mute && i<4)play(i===3 && special?'drop':'hit')
    },ms))
    return ()=>timers.forEach(window.clearTimeout)
  },[result,mute,rare,special])
  useEffect(()=>()=>{silence();window.clearTimeout(timer.current)},[])
  const clue=phase===1 ? hero?.region : phase===2 && hero ? <>
    {crest(Object.keys(roles).indexOf(hero.role))}{hero.role}<small>{roles[hero.role]}</small></> : hero?.event
  const next=club.stock[pack]?pack:packKeys.find(k=>club.stock[k])
  return <div className={'ut-stage tier'+tierOf(pack)+(result?(special?' blazing':rare?' gilded':' quick'):'')} role="dialog" aria-modal="true" aria-label="开包舞台">
    <div className="ut-halo"/>
    {!result ? <>
      <button className="ut-skip" onClick={()=>finish()}>返回仓库</button>
      <button className={'ut-tear'+(holding?' held':'')} onContextMenu={e=>e.preventDefault()}
        onPointerDown={e=>{
          if(e.button!==0 || timer.current!==undefined)return
          e.currentTarget.setPointerCapture(e.pointerId)
          setHolding(true)
          if(!mute)play('tear')
          timer.current=window.setTimeout(burst,650)
        }}
        onPointerCancel={()=>{window.clearTimeout(timer.current);timer.current=undefined;setHolding(false);silence()}}
        onPointerUp={e=>{if(e.button===0)burst()}}
        onClick={e=>{if(!e.detail){if(!mute)play('tear');burst()}}}>
        <Foil pack={pack}/><strong>点按或长按撕封</strong><span className="ut-charge"/>
      </button>
    </> : <>
      {phase===0 && <div className="ut-rip"><Foil pack={pack}/><Foil pack={pack}/></div>}
      {rare && <div className="ut-sparks">{Array.from({length:42},(_,i)=><i key={i} style={{'--a':i*137+'deg','--r':20+i%9*5+'vmax',animationDelay:(i%11)*.095+'s'} as CSSProperties}/>)}</div>}
      {phase<4 && <button className="ut-skip" onClick={()=>{skip.current=true;silence();setPhase(5)}}>跳过 »</button>}
      {phase>0 && phase<4 && <div key={phase} className={'ut-clue clue'+phase}>{clue}</div>}
      {phase>=4 && <div className="ut-result">
        {result.ids.map((id,i)=><div className={'ut-prize prize'+i} key={i}>
          {(i===0 || phase===5) && <><Player id={id}/><small>{result.duplicates[i]?'重复 · 可用于 SBC':cards[id]!.grade+'　·　已收藏'}</small></>}
        </div>)}
        {phase===5 && <div className="ut-actions"><button onClick={()=>finish()}>返回仓库</button>
          {next && <button className="ut-main" onClick={()=>finish(next)}>再拆一包 · {packs[next].name}</button>}</div>}
      </div>}
    </>}
  </div>
}
