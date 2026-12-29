import { createContext, useContext, useEffect, useRef, useState, type CSSProperties } from 'react'
import { cards, packKeys, packs, roles, type Pack, type Region } from './pool'
import { darkMatter, edition, trained, pinnacle, prismatic, type Training } from './development'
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

const totems={
  CN:'M12 119 43 88 25 70 59 36H141L175 70 157 88 188 119 151 156H49ZM49 55H151M52 165H148',
  AMERICAS:'M5 54 100 126 195 54M5 76 100 148 195 76M5 98 100 170 195 98',
  EMEA:'M16 106 100 22 184 106 100 190ZM42 48H158V164H42Z',
  PACIFIC:'M6 112Q48 48 100 99T194 86M6 130Q48 66 100 117T194 104M6 148Q48 84 100 135T194 122',
}
const bands={CN:'#ff7756',AMERICAS:'#69f6ce',EMEA:'#80baff',PACIFIC:'#f59dff'}

function Emblem({role}:{role:keyof typeof roles}){
  switch(role){
    case '决斗':return <>
      <path d="M100 141 83 80 100 40 117 80ZM12 44 75 82 94 142 46 105ZM188 44 125 82 106 142 154 105Z"/>
      <path d="M22 98 84 143 94 166 45 132ZM178 98 116 143 106 166 155 132Z"/>
      <path d="M33 66 69 91 82 118ZM167 66 131 91 118 118ZM100 55 107 83 100 103Z" fill="#fff"/>
    </>
    case '先锋':return <>
      <path fillRule="evenodd" d="M9 105Q100 5 191 105Q100 205 9 105ZM34 105Q100 41 166 105Q100 169 34 105Z"/>
      <circle cx="100" cy="105" r="31"/><circle cx="100" cy="105" r="15" fill="#0a1325"/>
      <path stroke="currentColor" strokeWidth="5" fill="none" d="M52 58 72 48H128L148 58M52 152 72 162H128L148 152M100 34V65M100 145V176"/>
      <path stroke="#fff" strokeWidth="4" fill="none" d="M18 105H71L86 89 100 120 114 99 125 105H182"/>
    </>
    case '控场':return <>
      <circle cx="100" cy="105" r="46"/>
      <circle cx="114" cy="92" r="38" fill="#141326"/>
      <g fill="none" stroke="currentColor" transform="rotate(-28 100 105)">
        <ellipse cx="100" cy="105" rx="88" ry="22" strokeWidth="9"/>
        <ellipse cx="100" cy="105" rx="96" ry="32" strokeWidth="2"/>
      </g>
      <path fill="#fff" d="M115 37 121 62 140 68 121 74 115 98 109 74 90 68 109 62ZM65 49l4 10 10 4-10 4-4 10-4-10-10-4 10-4Z"/>
    </>
    case '哨卫':return <>
      <path d="M100 37 135 60 127 134 100 174 73 134 65 60ZM24 61 55 75 64 144 31 121ZM176 61 145 75 136 144 169 121Z"/>
      <path d="M100 49 123 66 100 83 77 66Z" fill="#fff"/>
      <path d="M100 83 123 66 116 129 100 155ZM33 77 47 85 53 124ZM167 77 153 85 147 124Z" fill="#17182c"/>
    </>
  }
}

export function Portrait({name,image,peak=false}:{image?:string,name:string,lazy?:boolean,peak?:boolean}){
  const photosOn=useContext(PhotoMode)
  const isPr=Boolean(image?.startsWith('pr:'))
  const isDm=Boolean(image?.startsWith('dm:'))
  const id=isPr||isDm?image!.slice(3):image?.startsWith('art:')?image.slice(4):''
  const p=edition(id)
  const stem=!isDm && !isPr && photosOn && cards[id]?.name===name && photos[id]
  const region=p?.region??'CN', role=p?.role??'决斗'
  const initials=name.replace(/[^a-z0-9]/gi,'').slice(0,2).toUpperCase()
  const gradId='utprg-'+(initials||'UT')
  return <span className={'ut-original-art'+(isPr?' ut-prism-art':isDm?' ut-dm-art':'')} data-original-art="true"
    data-region={region} data-role={role} data-dark-matter={isDm||undefined} data-prismatic={isPr||undefined} role="img" aria-label={(isPr?'幻彩永恒 ':isDm?'暗物质 ':'')+name}>
    <svg viewBox="0 0 200 210" fill="currentColor" aria-hidden="true">
      {isPr && <defs>
        <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#68fff4"/>
          <stop offset="35%" stopColor="#ff73d0"/>
          <stop offset="68%" stopColor="#ffe883"/>
          <stop offset="100%" stopColor="#9c7aff"/>
        </linearGradient>
      </defs>}
      <path d={totems[region]} fill="none" stroke={isPr?'url(#'+gradId+')':bands[region]} strokeWidth={isPr?'6':'5'} opacity={isPr?'.72':'.46'}/>
      <path d={totems[region]} transform="translate(0 7)" fill="none" stroke={isPr?'#fff5d6':bands[region]} opacity=".84"/>
      {isPr && <g fill="none" stroke={'url(#'+gradId+')'}>
        <ellipse cx="100" cy="105" rx="89" ry="26" strokeWidth="3.2" transform="rotate(-24 100 105)" opacity=".88"/>
        <ellipse cx="100" cy="105" rx="89" ry="26" strokeWidth="2.4" strokeDasharray="24 8 6 8" transform="rotate(24 100 105)" opacity=".82"/>
        <circle cx="100" cy="105" r="78" strokeWidth="1.2" strokeDasharray="8 6" opacity=".55"/>
        <path d="M100 3 104 15 115 9 109 20 121 24 109 28 115 39 104 33 100 45 96 33 85 39 91 28 79 24 91 20 85 9 96 15Z" fill="#fff"/>
        <path d="M100 3 108 21 128 14 114 29 124 38 100 31 76 38 86 29 72 14 92 21Z" fill={'url(#'+gradId+')'} stroke="#fff" strokeWidth="1.2"/>
        <path d="M4 12 46 44 24 54Z M196 12 154 44 176 54Z M6 184 42 152 30 194Z M194 184 158 152 170 194Z" fill={'url(#'+gradId+')'} stroke="none" opacity=".78"/>
      </g>}
      {isDm && <path d="M3 13 50 60 43 37 92 90 66 80 27 40ZM199 172 158 132 160 154 107 111 150 136 139 112ZM163 2 124 64 130 33Z" fill="#ce87ff"/>}
      {peak && <g fill="#ffdb7c">
        {Array.from({length:18},(_,i)=><path key={i} transform={'rotate('+i*20+' 100 105)'} d="M97 20 100 5 103 20 100 92Z" opacity=".5"/>)}
        <path d="M68 10 88 21 100 3 112 21 132 10 124 34H76Z"/>
      </g>}
      <Emblem role={role}/>
      <path d="M68 167H132L124 195H76Z" fill={isPr?'#100a24':'#090d1b'} stroke={isPr?'url(#'+gradId+')':'currentColor'} strokeWidth={isPr?'2.5':'1'}/>
      <text x="100" y="189" textAnchor="middle" fill="#fff" fontSize="23" fontWeight="900" fontFamily="Arial,sans-serif">{initials||'UT'}</text>
    </svg>
    {(import.meta.env.UT_PHOTOS || import.meta.env.MODE==='test') && stem && <Photo key={stem} stem={stem}/>}
  </span>
}

export function CaptainBadge({calling}:{calling:number}){
  return calling>=90?<span className="ut-captain" title={'指挥能力 '+calling}>指挥 · {calling}</span>:null
}
export function Player({id,lazy=false,training,foil=false}:{id:string,lazy?:boolean,training?:Training,foil?:boolean}){
  const p=trained(id,training), peak=pinnacle(id), dm=darkMatter(id), pr=prismatic(id)
  return <span className={'ut-card grade'+p.grade+(training?.[id]?.evo?.stage===3?' ut-evo':'')+(pr?' ut-prismatic':dm?' ut-dark':peak?' ut-peak peak-'+p.name:'')+(foil?' ut-foil-framed':'')} data-card={id} data-prismatic={pr?'true':undefined} data-dark={dm?'true':undefined} data-foil={foil?'true':undefined} aria-label={p.id+' '+p.ovr+' '+(pr?'PRISMATIC':dm?'DARK_MATTER':p.grade)}
    onMouseMove={e=>{
      if((p.grade!=='S' && !foil && !dm && !pr)||window.matchMedia('(prefers-reduced-motion: reduce)').matches)return
      const el=e.currentTarget, rect=el.getBoundingClientRect()
      const x=(e.clientX-rect.left)/rect.width,y=(e.clientY-rect.top)/rect.height
      el.style.transform='perspective(700px) rotateY('+(x-.5)*18+'deg) rotateX('+(y-.5)*-15+'deg)'
      el.style.setProperty('--light',x*100+'%')
      if(pr)el.style.setProperty('--light2',(1-x)*100+'%')
    }}
    onMouseLeave={e=>{e.currentTarget.style.transform='';e.currentTarget.style.removeProperty('--light');e.currentTarget.style.removeProperty('--light2')}}>
    <Portrait peak={!!peak} image={p.image} lazy={lazy} key={id} name={p.name}/>
    {pr && <span className="ut-prism-rim" aria-hidden="true"/>}
    {(pr||dm||peak||p.grade==='S') && <span className="ut-glint" aria-hidden="true"/>}
    <CaptainBadge calling={p.iglCalling}/>
    {training?.[id]?.evo?.stage===3&&<span className="ut-prism">EVO</span>}
    {foil && <span className="ut-foil-seal" aria-label="纪念烫印">✦ 烫印</span>}
    <span className="ut-number"><strong>{p.ovr}</strong>{p.role}<small>{p.region}</small></span>
    {(p.event||peak||dm||pr) && <span className="ut-sash">{pr?'幻彩永恒':dm?'暗物质':peak?'至尊巅峰':p.event}</span>}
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

const prismColors=['#68fff4','#ff6ec7','#ffe883','#9c7aff','#6ee7ff','#ffa36c']
type StageProps={pack:Pack,club:Club,tear:()=>void,finish:(next?:Pack)=>void,autoPlay?:boolean}
export function Opening({pack,club,tear,finish,autoPlay=false}:StageProps){
  const result=club.result
  const hero=result ? edition(result.ids[0]!) : undefined
  const isPrism=Boolean(hero && prismatic(hero.id))
  const isDark=Boolean(hero && darkMatter(hero.id))
  const isPeak=Boolean(hero && pinnacle(hero.id))
  const isS=Boolean(hero && hero.grade==='S' && !isPeak && !isDark && !isPrism)
  const isSSR=Boolean(hero && hero.grade==='SSR')
  const isSR=Boolean(hero && hero.grade==='SR')
  const qualityClass=isPrism?'walk-prism blazing':isDark?'walk-dark blazing':isPeak?'walk-peak blazing':isS?'walk-s blazing':isSSR?'walk-ssr gilded':isSR?'walk-sr':'walk-r'
  const dramatic=isPrism||isDark||isPeak||isS||isSSR
  const [phase,setPhase]=useState(result && !autoPlay ? 5 : 0)
  const [holding,setHolding]=useState(false)
  const timer=useRef<number|undefined>(undefined)
  const started=useRef(autoPlay && !!result)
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
    if(isPrism && window.matchMedia('(prefers-reduced-motion: reduce)').matches){setPhase(5);return}
    const times=isPrism?[620,1380,2180,3050,3950]:(isDark||isPeak)?[560,1220,1900,2640,3420]:dramatic?[520,1080,1640,2240,2920]:[280,680,1040,1360,1740]
    const timers=times.map((ms,i)=>window.setTimeout(()=>{
      if(skip.current)return
      if(!dramatic && i===2)return
      setPhase(i+1)
      if(!mute && i<4){
        if(i===3 && isPrism)play('prism')
        else if(i===3 && (isDark||isPeak))play('peak')
        else if(i===3 && isS)play('drop')
        else play('hit')
      }
    },ms))
    return ()=>timers.forEach(window.clearTimeout)
  },[result,mute,dramatic,isPrism,isDark,isPeak,isS])
  useEffect(()=>()=>{silence();window.clearTimeout(timer.current)},[])

  const tierLabel=isPrism?'PRISMATIC ETERNAL · 幻彩永恒 '+hero!.ovr:isDark?'DARK MATTER · 暗物质黑卡 '+hero!.ovr:isPeak?'SUPREME PINNACLE · 至尊巅峰 98':isS?'LEGEND S · 烈焰红金':isSSR?'MASTER SSR · 琥珀金':isSR?'ELITE SR · 紫晶':'ROOKIE R · 银蓝'
  const next=club.stock[pack]?pack:packKeys.find(k=>club.stock[k])
  const comp=result?.peakCompensation
  const darkComp=result?.darkCompensation
  const prismComp=result?.prismaticCompensation
  const sparkCount=isPrism?64:(isDark||isPeak)?56:isS?44:isSSR?34:18
  const starCount=isPrism?64:28

  return <div className={'ut-stage tier'+tierOf(pack)+(result?' '+qualityClass:'')} data-testid="ut-walkout-stage" data-walkout-tier={isPrism?'prism':isDark?'dark':isPeak?'peak':hero?.grade??'idle'} role="dialog" aria-modal="true" aria-label="开包舞台">
    <div className="ut-beam"/>
    {isPrism && <div className="ut-beam ut-beam-l" aria-hidden="true"/>}
    {isPrism && <div className="ut-beam ut-beam-r" aria-hidden="true"/>}
    <div className="ut-halo"/>
    {(isPrism||isDark||isPeak) && <div className="ut-shockwave" aria-hidden="true"/>}
    {isPrism && <div className="ut-shockwave ut-shockwave-2" aria-hidden="true"/>}
    {(isPrism||isDark||isPeak) && <div className="ut-starfall" aria-hidden="true">{Array.from({length:starCount},(_,i)=><span key={i} style={{left:(i*(100/starCount))%100+'%',animationDelay:(i%11)*0.11+'s',animationDuration:(0.95+(i%5)*0.26)+'s',...(isPrism?{background:'linear-gradient(transparent,'+prismColors[i%prismColors.length]+',#fff)'}:{})}}/>)}</div>}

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
        <svg viewBox="0 0 200 210" fill="currentColor" aria-hidden="true"><Emblem role={hero.role}/></svg>
        <span>{hero.role}</span>
        <small>{roles[hero.role]}</small>
      </div>}

      {phase===3 && hero && <div key="clue3" className="ut-clue clue3">
        {isPrism ? <>
          <span className="ut-peak-crest-tag ut-prism-crest-tag">PRISMATIC ETERNAL · {hero.ovr}</span>
          <span>幻彩永恒降临</span>
          <small>全息星轨棱镜 · VCT 殿堂真神</small>
        </> : isDark ? <>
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

      {phase>=4 && hero && <div className={'ut-result'+(isPrism?' prism-result peak-result':isDark||isPeak?' peak-result':'')}>
        <div className="ut-tier-plaque" data-testid="ut-walkout-plaque">
          <span className="ut-tier-plaque-line">{tierLabel}</span>
          {(isPrism||isDark||isPeak) && <b>{hero.id} · {hero.trait}</b>}
        </div>
        {result.ids.map((id,i)=>{
          const card=edition(id)!
          const cardPrism=prismatic(id)
          const cardDark=darkMatter(id)
          const cardPeak=pinnacle(id)
          return <div className={'ut-prize prize'+i+(cardPrism?' prize-prism prize-peak':cardDark||cardPeak?' prize-peak':'')} key={i}>
            {(i===0 || phase===5) && <>
              <Player id={id} training={club.training?.[id]?.evo?club.training:undefined}/>
              <small>{cardPrism && result.duplicates[i]
                ? '重复幻彩 · 已折算星辉与 VC'
                : cardPrism
                  ? card.ovr+' 幻彩永恒 · 真神直接满级入库'
                  : cardDark && result.duplicates[i]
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
            {result.boxAllIds.map((bid,idx)=><span key={bid+'-'+idx} className={'ut-box-chip grade'+(prismatic(bid)?'PRISM':darkMatter(bid)?'DM':pinnacle(bid)?'PEAK':cards[bid]?.grade??'R')}>{bid}</span>)}
          </div>
        </div>}
        {phase===5 && comp && <div className="ut-peak-comp" role="status" data-testid="ut-peak-comp">
          已持有 {comp.id} · 自动折算 <strong>+{comp.shards} 冠军碎片</strong> + <strong>{comp.elitePacks} 个 88+ 巅峰精选包</strong>
        </div>}
        {phase===5 && darkComp && <div className="ut-peak-comp ut-dark-comp" role="status" data-testid="ut-dark-comp">
          已持有 {darkComp.id} · 自动折算 <strong>+{darkComp.darkShards} 暗物质碎片</strong> + <strong>+{darkComp.coins} VC</strong>
        </div>}
        {phase===5 && prismComp && <div className="ut-peak-comp ut-prism-comp" role="status" data-testid="ut-prism-comp">
          已持有 {prismComp.id} · 自动折算 <strong>+{prismComp.starlight} 永恒星辉</strong> + <strong>+{prismComp.coins} VC</strong>
        </div>}
        {phase===5 && <div className="ut-actions"><button onClick={()=>finish()}>返回仓库</button>
          {next && <button className="ut-main" onClick={()=>finish(next)}>再拆一包 · {packs[next].name}</button>}</div>}
      </div>}
    </>}
  </div>
}
