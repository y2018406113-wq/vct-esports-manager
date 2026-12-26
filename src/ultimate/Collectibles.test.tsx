import { expect,it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { CaptainBadge, Opening, Player, Portrait } from './Collectibles'
import { cards,pool } from './pool'
import { initial } from './club'

it('all 60 cards use original vector identity art and no image URL',()=>{
  expect(pool).toHaveLength(60)
  for (const card of pool) {
    const markup=renderToStaticMarkup(<Player id={card.id}/>)
    expect(markup).toContain('data-original-art="true"')
    expect(markup).toContain('<svg')
    expect(markup).not.toMatch(/<img|<source|\/portraits\/|https?:\/\//)
  }
  expect(renderToStaticMarkup(<Portrait image="https://bad.invalid/unauthorized.jpg" name="Probe"/>)).not.toContain('https://')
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
