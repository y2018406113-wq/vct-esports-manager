import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { cards, packKeys, packs, roles, type Card, type Pack } from './pool'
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
function Silhouette({role}:{role:Card['role']}){
  return <svg className="ut-shadow" viewBox="0 0 200 280" aria-hidden="true">
    <g fill="none" stroke="currentColor" opacity=".6">
      <circle cx="110" cy="115" r="65" strokeDasharray="80 10 6 5"/>
      <path d="M110 36V212M29 115H194M18 154 77 50M36 164 95 60"/>
    </g>
    <g stroke="currentColor" strokeWidth="1.3" fill="#0b131f">
      <path d="M4 279 10 196 24 175 75 155 84 141 77 126 71 118 69 95 76 91 72 76 87 53 122 47 146 61 151 82 146 96 150 105 144 126 138 127 131 145 141 157 186 178 201 220 201 279Z"/>
      <path d="M77 138 110 165 139 143 161 157 148 193 67 188 54 153Z"/>
      <path d="M20 191 66 167 86 204 51 221ZM187 189 153 171 128 206 170 221Z"/>
      {role==='决斗' && <path d="M72 92 81 71 113 54 141 61 129 45 92 40 75 57 61 63Z M76 130 106 142 136 123 129 150 109 159Z"/>}
      {role==='哨卫' && <path d="M65 95 69 63 87 43 129 40 156 61 159 86 140 80 120 89 84 85 81 123 66 116Z M83 66 147 56M77 72 142 65M137 98H155L150 117H133Z M74 128 108 117 133 134 124 155H93Z"/>}
      {role==='先锋' && <path d="M74 96 65 84 76 55 110 40 136 51 163 76 175 88 138 84 92 88Z M62 109 48 54 68 97H80V123H62Z M72 129 100 139 134 121 121 153 97 153Z M148 144 180 110 167 152Z"/>}
      {role==='控场' && <path d="M36 176 55 133 56 89 73 49 111 27 147 50 166 101 158 139 183 176 143 153 137 100 104 79 71 106 81 142 103 169Z M62 139 99 172 145 150 169 163 119 191 77 184Z"/>}
    </g>
    <path fill="currentColor" opacity=".18" d="M27 183 55 174 37 210H18ZM118 169 149 149 122 189H96Z M78 91 110 77 140 91 108 88 84 136Z"/>
    <path fill="currentColor" opacity=".7" d={({决斗:'M85 119 140 95 117 119 124 104Z',先锋:'M77 96H144L132 108H88Z',控场:'M72 92 92 109 81 118ZM141 96 134 113 116 110Z',哨卫:'M128 88 131 103 145 105 131 108 129 124 126 109 110 107 126 103Z'})[role]}/>
  </svg>
}
export function Player({id}:{id:string}){
  const p=cards[id]!
  const [failed,setFailed]=useState('')
  return <span className={'ut-card grade'+p.grade} aria-label={p.id+' '+p.ovr+' '+p.grade}
    onMouseMove={e=>{
      if(p.grade!=='S')return
      const el=e.currentTarget, rect=el.getBoundingClientRect()
      const x=(e.clientX-rect.left)/rect.width,y=(e.clientY-rect.top)/rect.height
      el.style.transform='perspective(700px) rotateY('+(x-.5)*18+'deg) rotateX('+(y-.5)*-15+'deg)'
      el.style.setProperty('--light',x*100+'%')
    }}
    onMouseLeave={e=>{e.currentTarget.style.transform='';e.currentTarget.style.removeProperty('--light')}}>
    {p.image && failed!==id ? <picture>
      <source srcSet={p.image} type="image/webp"/>
      <img src={p.image.replace('.webp','.jpg')} alt="" draggable={false} onError={()=>setFailed(id)}/>
    </picture>:<Silhouette role={p.role}/>}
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
