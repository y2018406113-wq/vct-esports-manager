import { expect,it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { CaptainBadge, Opening, PhotoMode, Player, Portrait } from './Collectibles'
import { cards,pool } from './pool'
import { initial } from './club'
import portraits from './portraits.json'

it('disabled photos keep all 96 vector emblems without image requests',()=>{
  expect(pool).toHaveLength(96)
  for (const card of pool) {
    const markup=renderToStaticMarkup(<Player id={card.id}/>)
    expect(markup).toContain('data-original-art="true"')
    expect(markup).toContain('<svg')
    expect(markup).not.toMatch(/<img|<source|\/portraits\/|https?:\/\//)
  }
  expect(renderToStaticMarkup(<Portrait image="https://bad.invalid/unauthorized.jpg" name="Probe"/>)).not.toContain('https://')
})
it('maps the 60 legacy editions to lazy local WebP/JPEG pairs and keeps all 36 new cards pure geometric',()=>{
  const events:Record<string,string>={'24首尔':'2024-seoul','23东京':'2023-tokyo','23洛杉矶':'2023-losangeles','22伊斯坦布尔':'2022-istanbul','25曼谷':'2025-bangkok','24马德里':'2024-madrid','22雷克雅未克':'2022-reykjavik','24上海':'2024-shanghai'}
  let photoCount=0, geomCount=0
  for(const card of pool){
    const html=renderToStaticMarkup(<PhotoMode.Provider value><Player id={card.id}/></PhotoMode.Provider>)
    expect(html).toContain('data-original-art="true"')
    if(Object.prototype.hasOwnProperty.call(portraits,card.id)){
      photoCount++
      const stem='/portraits/gacha/b/'+(card.event?events[card.event]:'base')+'-'+card.name.toLowerCase()
      expect(html).toContain('<source type="image/webp" srcSet="'+stem+'.webp"')
      expect(html).toContain('loading="lazy"')
      expect(html).toContain('src="'+stem+'.jpg"')
      expect(html).not.toMatch(/https?:|preload/)
    }else{
      geomCount++
      expect(html).not.toMatch(/<img|<source|\/portraits\/|https?:\/\//)
    }
  }
  expect(photoCount).toBe(60)
  expect(geomCount).toBe(36)
  const bad=renderToStaticMarkup(<PhotoMode.Provider value><Portrait name="Life" image="art:heybay"/></PhotoMode.Provider>)
  expect(bad).not.toContain('<img')
})

it('elite IGL is visible on the card and on the completed pull result',()=>{
  const captain=pool.find(c=>c.name==='Boaster')!
  expect(captain.iglCalling).toBeGreaterThanOrEqual(90)
  const badge=renderToStaticMarkup(<CaptainBadge calling={captain.iglCalling}/>)
  expect(badge).toContain(String(captain.iglCalling))
  expect(renderToStaticMarkup(<CaptainBadge calling={89}/>)).toBe('')
  expect(renderToStaticMarkup(<Player id={captain.id}/>)).toContain('ut-captain')
  const result={pack:'basic' as const,ids:[captain.id,pool[0]!.id,pool[1]!.id],duplicates:[false,false,false]}
  const html=renderToStaticMarkup(<Opening pack="basic" club={{...initial(),result}} tear={()=>{}} finish={()=>{}}/>)
  expect(html).toContain('ut-captain')
  expect(html).toContain(String(cards[captain.id]!.iglCalling))
  expect(html).not.toContain('<img')
})
