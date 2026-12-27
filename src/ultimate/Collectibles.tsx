import { createContext, useContext, useEffect, useRef, useState, type CSSProperties } from 'react'
import { cards, packKeys, packs, roles, type Pack, type Region } from './pool'
import { darkMatter, edition, trained, pinnacle, type Training } from './development'
import type { Club } from './club'
import portraits from './portraits.json'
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
      'M100 18 116 81 100 112 84 81ZM24 52 77 91 95 139 52 103ZM176 52 123 91 105 139 148 103ZM33 112 79 137 95 174 54 144ZM167 112 121 137 105 174 146 144ZM100 145 111 175 100 198 89 175Z',
      'M100 14 144 66 100 110 56 66ZM26 78 78 108 58 164 18 118ZM174 78 182 118 142 164 122 108ZM100 116 134 156 100 202 66 156Z'
    ][tier]}/>
  </svg>
}
function regionCrest(region:Region){
  const shapes:Record<Region,string>={
    CN:'M100 24 166 72 142 158 58 158 34 72ZM100 54 128 104 100 138 72 104Z',
    AMERICAS:'M100 22 174 110 100 198 26 110ZM100 54 142 110 100 164 58 110Z',
    EMEA:'M36 42H164V136L100 192 36 136ZM64 70H136V122L100 154 64 122Z',
    PACIFIC:'M100 22 168 62 168 154 100 196 32 154 32 62ZM100 60 138 82 138 134 100 156 62 134 62 82Z',
  }
  return <svg className="ut-region-svg" viewBox="0 0 200 220" aria-hidden="true">
    <path d={shapes[region]} fill="none" stroke="currentColor" strokeWidth="6" opacity=".88"/>
    <circle cx="100" cy="110" r="88" fill="none" stroke="currentColor" strokeWidth="1.5" strokeDasharray="16 10" opacity=".45"/>
  </svg>
}
const regionNames:Record<Region,string>={CN:'中国赛区 · VCT CN',AMERICAS:'美洲赛区 · VCT AMERICAS',EMEA:'欧洲赛区 · VCT EMEA',PACIFIC:'太平洋赛区 · VCT PACIFIC'}

export function tierOf(pack:Pack){
  if(pack==='darkMatter'||pack==='dm_deluxe')return 5
  if(pack==='deluxe_box'||pack==='legend'||pack==='king'||pack==='demon'||pack==='seoulWinner'||pack==='laWinner')return 4
  if(pack==='elite'||pack==='duelist_pack'||pack==='igl_pack'||pack==='la'||pack==='seoul')return 3
  if(pack==='gold'||pack==='cn_pack'||pack==='americas_pack'||pack==='emea_pack'||pack==='pacific_pack')return 2
  if(pack==='league')return 1
  return 0
}
export function Foil({pack}:{pack:Pack}){
  const tier=tierOf(pack)
  return <span className={'ut-foil tier'+tier}>
    <span className="ut-seam"/><span className="ut-brand">UT <i>//</i> {['01','02','03','88+','S','DM'][tier]}</span>
    {crest(tier)}
    <span className="ut-edition">{['青 训','联 赛','国 际 赛','巅 峰','传 奇','暗 物 质'][tier]}</span>
    <span className="ut-stamp">III　·　{packs[pack].name}</span><span className="ut-seam"/>
  </span>
}
export const PhotoMode=createContext(false)
const photos:Record<string,string>=portraits

function Photo({stem}:{stem:string}){
  const [ready,setReady]=useState(false)
  const base=import.meta.env.BASE_URL+'portraits/gacha/b/'+stem
  return <picture className={ready?'ut-photo ready':'ut-photo'}>
    <source type="image/webp" srcSet={base+'.webp'}/>
    <img loading="lazy" alt="" src={base+'.jpg'} onError={()=>setReady(false)}
      onLoad={async e=>{
        const img=e.currentTarget
        try {
          if(img.decode)await img.decode()
          setReady(img.complete && img.naturalWidth>0)
        } catch {setReady(false)}
      }}/>
  </picture>
}

export function Portrait({name,image}:{image?:string,name:string,lazy?:boolean}){
  const isDm=Boolean(image?.startsWith('dm:'))
  const id=image?.startsWith('art:')?image.slice(4):''
  const stem=!isDm && useContext(PhotoMode) && cards[id]?.name===name && photos[id]
  let hash=0
  for(let i=0;i<name.length;i++)hash=(Math.imul(hash,31)+name.charCodeAt(i))>>>0
  const initials=name.replace(/[^a-z0-9]/gi,'').slice(0,2).toUpperCase()
  if(isDm){
    return <span className="ut-original-art ut-dm-art" data-original-art="true" data-dark-matter="true" role="img" aria-label={'暗物质 '+name}>
      <svg viewBox="0 0 200 210" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
        <defs>
          <radialGradient id={'dm-neb-'+hash} cx="50%" cy="38%" r="62%">
            <stop offset="0%" stopColor="#d796ff" stopOpacity=".52"/>
            <stop offset="48%" stopColor="#5d1d96" stopOpacity=".35"/>
            <stop offset="100%" stopColor="#07050f" stopOpacity=".96"/>
          </radialGradient>
        </defs>
        <path d="M5 48 76 4H195V152L124 206H5Z" fill="#080612"/>
        <path d="M5 48 76 4H195V152L124 206H5Z" fill={'url(#dm-neb-'+hash+')'}/>
        <g stroke="#c785ff" fill="none">
          <path d="M14 44 76 11H186V150L124 198H14Z" opacity=".48" strokeWidth="1.4"/>
          <path d="M100 18 168 62 154 150 100 188 46 150 32 62Z" stroke="#ffe194" strokeWidth="2" opacity=".88"/>
          <path d="M100 32 152 68 140 142 100 172 60 142 48 68Z" stroke="#b96cff" strokeWidth="5" opacity=".32"/>
          <path d="M100 24v162M36 66l128 80M36 146l128-80" stroke="#e4b3ff" strokeWidth="1" opacity=".34"/>
        </g>
        <path d="M100 34 150 68 100 102 50 68Z" fill="#a855f7" opacity=".42"/>
        <path d="M50 70 100 104 100 176 50 140Z" fill="#3b0f66" opacity=".52"/>
        <path d="M150 70 100 104 100 176 150 140Z" fill="#5b1799" opacity=".52"/>
        <path d="M50 104 100 76 150 104 100 134Z" fill="#0d0719" stroke="#ffe194" strokeWidth="1.8"/>
        <text x="100" y="117" textAnchor="middle" fill="#fff4d6" fontSize="34" fontWeight="900" fontFamily="Arial,sans-serif" letterSpacing="-1">{initials||'DM'}</text>
        <path d="M26 181h42m64 0h42M80 192h40" stroke="#ffd87d" strokeWidth="2" opacity=".88"/>
        <text x="100" y="202" textAnchor="middle" fill="#e5b8ff" fontSize="7" fontFamily="Arial,sans-serif" letterSpacing="3.4">DARK MATTER</text>
      </svg>
    </span>
  }
  const hue=[184,213,270,36,9,152][hash%6]
  const shape=['M48 67 100 30 152 67 152 139 100 178 48 139Z','M100 21 164 62 147 148 100 184 53 148 36 62Z','M37 55 163 55 163 140 100 182 37 140Z'][hash%3]
  const color='hsl('+hue+',65%,72%)'
  return <span className="ut-original-art" data-original-art="true" role="img" aria-label={name}>
    <svg viewBox="0 0 200 210" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
      <path d="M5 50 75 5H195V150L125 205H5Z" fill="#101824"/>
      <g stroke={color} fill="none">
        <path d="M12 44 74 10H188L188 152 126 199H12Z M20 69 80 20H177V142L120 190H20Z" opacity=".28"/>
        {Array.from({length:6},(_,i)=><path key={i} d={'M20 '+(95+i*10)+' 180 '+(34+i*10)} opacity=".13"/>)}
        <path d={shape} strokeWidth="10" opacity=".17"/>
        <path d={shape} strokeWidth="2.5" opacity=".95"/>
        <path d="M100 35v145M48 67l104 72M48 139l104-72" strokeWidth="1" opacity=".25"/>
      </g>
      <path d="M100 39 149 69 100 99 51 69Z" fill={color} opacity=".63"/>
      <path d="M51 71 100 101 100 175 51 139Z" fill={color} opacity=".22"/>
      <path d="M149 71 100 101 100 175 149 139Z" fill={color} opacity=".39"/>
      <path d="M53 105 100 79 147 105 100 133Z" fill="#121c28" stroke={color} strokeWidth="1.5"/>
      <text x="100" y="118" textAnchor="middle" fill="#f8f5e9" fontSize="35" fontWeight="900" fontFamily="Arial,sans-serif" letterSpacing="-2">{initials||'UT'}</text>
      <path d="M30 180h35m70 0h35M84 192h32" stroke={color} strokeWidth="2" opacity=".8"/>
      <text x="100" y="201" textAnchor="middle" fill={color} fontSize="7" fontFamily="Arial,sans-serif" letterSpacing="4">ORIGINAL</text>
    </svg>
    {stem && <Photo key={stem} stem={stem}/>}
  </span>
}

export function CaptainBadge({calling}:{calling:number}){
  return calling>=90?<span className="ut-captain" title={'指挥能力 '+calling}>指挥 · {calling}</span>:null
}
export function Player({id,lazy=false,training,foil=false}:{id:string,lazy?:boolean,training?:Training,foil?:boolean}){
  const p=trained(id,training), peak=pinnacle(id), dm=darkMatter(id)
  return <span className={'ut-card grade'+p.grade+(dm?' ut-dark':peak?' ut-peak peak-'+p.name:'')+(foil?' ut-foil-framed':'')} data-card={id} data-dark={dm?'true':undefined} data-foil={foil?'true':undefined} aria-label={p.id+' '+p.ovr+' '+(dm?'DARK_MATTER':p.grade)}
    onMouseMove={e=>{
      if(p.grade!=='S' && !foil && !dm)return
      const el=e.currentTarget, rect=el.getBoundingClientRect()
      const x=(e.clientX-rect.left)/rect.width,y=(e.clientY-rect.top)/rect.height
      el.style.transform='perspective(700px) rotateY('+(x-.5)*18+'deg) rotateX('+(y-.5)*-15+'deg)'
      el.style.setProperty('--light',x*100+'%')
    }}
    onMouseLeave={e=>{e.currentTarget.style.transform='';e.currentTarget.style.removeProperty('--light')}}>
    <Portrait image={p.image} lazy={lazy} key={id} name={p.name}/>
    <CaptainBadge calling={p.iglCalling}/>
    {foil && <span className="ut-foil-seal" aria-label="纪念烫印">✦ 烫印</span>}
    <span className="ut-number"><strong>{p.ovr}</strong>{p.role}<small>{p.region}</small></span>
    {(p.grade==='S'||dm) && <span className="ut-sash">{dm?'暗物质':peak?'至尊巅峰':p.event}</span>}
    <span className="ut-id">{p.name}<small>{p.trait}</small></span>
  </span>
}

const walkStats=[
  ['aim','枪法'],
  ['gameSense','意识'],
  ['clutch','残局'],
  ['utility','道具'],
  ['composure','抗压'],
] as const

type StageProps={pack:Pack,club:Club,tear:()=>void,finish:(next?:Pack)=>void}
export function Opening({pack,club,tear,finish}:StageProps){
  const result=club.result
  const hero=result ? edition(result.ids[0]!) : undefined
  const isDark=Boolean(hero && darkMatter(hero.id))
  const isPeak=Boolean(hero && pinnacle(hero.id))
  const isS=Boolean(hero && hero.grade==='S' && !isPeak && !isDark)
  const isSSR=Boolean(hero && hero.grade==='SSR')
  const isSR=Boolean(hero && hero.grade==='SR')
  const qualityClass=isDark?'walk-dark blazing':isPeak?'walk-peak blazing':isS?'walk-s blazing':isSSR?'walk-ssr gilded':isSR?'walk-sr':'walk-r'
  const dramatic=isDark||isPeak||isS||isSSR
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
    const times=(isDark||isPeak)?[560,1220,1900,2640,3420]:dramatic?[520,1080,1640,2240,2920]:[280,680,1040,1360,1740]
    const timers=times.map((ms,i)=>window.setTimeout(()=>{
      if(skip.current)return
      if(!dramatic && i===2)return
      setPhase(i+1)
      if(!mute && i<4){
        if(i===3 && (isDark||isPeak))play('peak')
        else if(i===3 && isS)play('drop')
        else play('hit')
      }
    },ms))
    return ()=>timers.forEach(window.clearTimeout)
  },[result,mute,dramatic,isDark,isPeak,isS])
  useEffect(()=>()=>{silence();window.clearTimeout(timer.current)},[])

  const tierLabel=isDark?'DARK MATTER · 暗物质黑卡 '+hero!.ovr:isPeak?'SUPREME PINNACLE · 至尊巅峰 98':isS?'LEGEND S · 烈焰红金':isSSR?'MASTER SSR · 琥珀金':isSR?'ELITE SR · 紫晶':'ROOKIE R · 银蓝'
  const next=club.stock[pack]?pack:packKeys.find(k=>club.stock[k])
  const comp=result?.peakCompensation
  const darkComp=result?.darkCompensation
  const sparkCount=(isDark||isPeak)?56:isS?44:isSSR?34:18

  return <div className={'ut-stage tier'+tierOf(pack)+(result?' '+qualityClass:'')} data-testid="ut-walkout-stage" data-walkout-tier={isDark?'dark':isPeak?'peak':hero?.grade??'idle'} role="dialog" aria-modal="true" aria-label="开包舞台">
    <div className="ut-beam"/>
    <div className="ut-halo"/>
    {(isDark||isPeak) && <div className="ut-shockwave" aria-hidden="true"/>}
    {(isDark||isPeak) && <div className="ut-starfall" aria-hidden="true">{Array.from({length:28},(_,i)=><span key={i} style={{left:(i*3.6)%100+'%',animationDelay:(i%9)*0.14+'s',animationDuration:(1.1+(i%4)*0.32)+'s'}}/>)}</div>}

    {!result ? <>
      <button className="ut-skip" onClick={()=>finish()}>返回仓库</button>
      <button className={'ut-tear'+(holding?' held':'')} data-testid="ut-tear-pack" onContextMenu={e=>e.preventDefault()}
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
        <div className="ut-foil-wrap">
          <Foil pack={pack}/>
          <svg className="ut-crack" viewBox="0 0 200 300" aria-hidden="true">
            <path d="M18 48 64 72 98 54 140 82 184 56 M88 18 104 88 86 150 116 226 96 286 M36 168 92 146 166 176"/>
          </svg>
        </div>
        <strong>点按或长按蓄力撕封</strong>
        <span className="ut-charge"/>
        <small className="ut-pack-meta">{packs[pack].name} · {packs[pack].info}</small>
      </button>
    </> : <>
      {phase===0 && <div className="ut-rip"><Foil pack={pack}/><Foil pack={pack}/></div>}
      <div className="ut-sparks">{Array.from({length:sparkCount},(_,i)=><i key={i} style={{'--a':i*137+'deg','--r':(isPeak?26:18)+i%9*5+'vmax',animationDelay:(i%11)*.085+'s'} as CSSProperties}/>)}</div>
      {phase<5 && <button className="ut-skip" data-testid="ut-skip-walkout" onClick={()=>{skip.current=true;silence();setPhase(5)}}>跳过演出 »</button>}

      {phase===1 && hero && <div key="clue1" className="ut-clue clue1">
        {regionCrest(hero.region)}
        <span>{hero.region}</span>
        <small>{regionNames[hero.region]}</small>
      </div>}

      {phase===2 && hero && <div key="clue2" className="ut-clue clue2">
        {crest(Object.keys(roles).indexOf(hero.role))}
        <span>{hero.role}</span>
        <small>{roles[hero.role]}</small>
      </div>}

      {phase===3 && hero && <div key="clue3" className="ut-clue clue3">
        {isDark ? <>
          <span className="ut-peak-crest-tag">DARK MATTER · {hero.ovr}</span>
          <span>暗物质黑卡降临</span>
          <small>黑曜石星云 · 传说终极形态</small>
        </> : isPeak ? <>
          <span className="ut-peak-crest-tag">SUPREME PINNACLE · 98</span>
          <span>至尊巅峰降临</span>
          <small>黑金星瀑 · 极稀有满级形态</small>
        </> : <>
          <span>{hero.event || hero.team}</span>
          <small>{hero.team} · {hero.grade} 级核心入场</small>
        </>}
      </div>}

      {phase>=4 && hero && <div className={'ut-result'+(isDark||isPeak?' peak-result':'')}>
        <div className="ut-tier-plaque" data-testid="ut-walkout-plaque">
          <span className="ut-tier-plaque-line">{tierLabel}</span>
          {(isDark||isPeak) && <b>{hero.id} · {hero.trait}</b>}
        </div>
        {result.ids.map((id,i)=>{
          const card=edition(id)!
          const cardDark=darkMatter(id)
          const cardPeak=pinnacle(id)
          return <div className={'ut-prize prize'+i+(cardDark||cardPeak?' prize-peak':'')} key={i}>
            {(i===0 || phase===5) && <>
              <Player id={id}/>
              <small>{cardDark && result.duplicates[i]
                ? '重复暗物质 · 已折算碎片与 VC'
                : cardDark
                  ? card.ovr+' 暗物质黑卡 · 直接满级入库'
                  : cardPeak && result.duplicates[i]
                    ? '重复巅峰 · 已折算补偿'
                    : cardPeak
                      ? '98 至尊巅峰 · 直接满级入库'
                      : result.duplicates[i]
                        ? '重复 · 可交易 / SBC / 加速'
                        : card.grade+' · 已收藏'}</small>
            </>}
          </div>
        })}
        <div className="ut-walk-stats" data-testid="ut-walkout-stats">
          {walkStats.map(([key,label],idx)=><div key={key} style={{animationDelay:idx*0.07+'s'}}>
            <span>{label}</span>
            <b>{hero[key]}</b>
            <i style={{width:Math.min(100,hero[key])+'%'}}/>
          </div>)}
        </div>
        {phase===5 && result.boxSummary && result.boxAllIds && <div className="ut-box-summary" data-testid="ut-box-summary">
          <strong>五连精选礼盒 · 共开出 {result.boxSummary.totalCards} 张卡牌（S+/至尊 {result.boxSummary.sPlusCount} · SSR {result.boxSummary.ssrCount} · 新图鉴 {result.boxSummary.newCount}）</strong>
          <div className="ut-box-chips">
            {result.boxAllIds.map((bid,idx)=><span key={bid+'-'+idx} className={'ut-box-chip grade'+(darkMatter(bid)?'DM':pinnacle(bid)?'PEAK':cards[bid]?.grade??'R')}>{bid}</span>)}
          </div>
        </div>}
        {phase===5 && comp && <div className="ut-peak-comp" role="status" data-testid="ut-peak-comp">
          已持有 {comp.id} · 自动折算 <strong>+{comp.shards} 冠军碎片</strong> + <strong>{comp.elitePacks} 个 88+ 巅峰精选包</strong>
        </div>}
        {phase===5 && darkComp && <div className="ut-peak-comp ut-dark-comp" role="status" data-testid="ut-dark-comp">
          已持有 {darkComp.id} · 自动折算 <strong>+{darkComp.darkShards} 暗物质碎片</strong> + <strong>+{darkComp.coins} VC</strong>
        </div>}
        {phase===5 && <div className="ut-actions"><button onClick={()=>finish()}>返回仓库</button>
          {next && <button className="ut-main" onClick={()=>finish(next)}>再拆一包 · {packs[next].name}</button>}</div>}
      </div>}
    </>}
  </div>
}
