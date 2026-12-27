const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright')
const assert=require('node:assert/strict')
const base=process.env.BETA_BASE_URL,out=process.env.SCREENSHOT_DIR
assert.equal(new URL(base).hostname,'127.0.0.1')
async function cup(browser,w,bo,fault){
 const ctx=await browser.newContext({viewport:{width:w,height:w===1440?930:844},isMobile:w<500,hasTouch:w<500,serviceWorkers:'block'})
 const p=await ctx.newPage(),errors=[],tag=[w,bo,fault].join('-')
 const t=id=>p.getByTestId(id), b=name=>p.getByRole('button',{name,exact:true})
 p.setDefaultTimeout(35000)
 p.on('pageerror',e=>errors.push(e.stack))
 p.on('console',m=>{if(m.type()==='error')errors.push(m.text())})
 await ctx.route('**/*',r=>r.request().url().startsWith(base)?r.continue():r.fulfill({body:''}))
 await p.addInitScript(f=>{
  const squad=['24首尔ZmjjKK','24首尔Smoggy','24首尔nobody','24首尔CHICHOO','24首尔S1Mon']
  localStorage.setItem('esports-manager:fan-notice-acknowledged','1')
  localStorage.vct_ut_beta_v1=JSON.stringify({schemaVersion:1,poolVersion:'ut-beta-20261227-v2',economyVersion:2,trainingVersion:3,revision:0,played:42,unlocked:4,stock:{},owned:Object.fromEntries(squad.map(x=>[x,1])),training:Object.fromEntries(squad.map(x=>[x,{xp:2600}])),progress:{cycle:0,clutch:0,demon:0,king:0},locked:[],squad,earned:[],muted:f!=='throw'})
  const set=Storage.prototype.setItem
  window.bad=f==='quota'
  Storage.prototype.setItem=function(k,v){
   if(window.bad&&k==='vct_ut_beta_v1'&&(window.bad==='finish'?JSON.parse(v).cup?.results.length:JSON.parse(v).cup?.live))throw new DOMException('quota','QuotaExceededError')
   return set.call(this,k,v)
  }
  window.gl=0
  window.contexts=new Set()
  window.alerts=0
  new MutationObserver(records=>{
   for(const r of records)for(const n of r.addedNodes)
    if(n.matches?.('[data-testid=match-recovery]'))window.alerts++
  }).observe(document,{subtree:true,childList:true})
  if(f==='throw'){
   window.AudioContext=class {constructor(){throw new DOMException('denied','NotAllowedError')}}
   delete window.ResizeObserver
   Array.prototype.at=undefined
   Object.hasOwn=undefined
   window.structuredClone=undefined
  }
  if(f==='zero'){
   document.addEventListener('DOMContentLoaded',()=>{
    const style=document.createElement('style')
    style.id='zero'
    style.textContent='.holo-wrapper, .holo-wrapper * {width:0!important;height:0!important;min-height:0!important;min-width:0!important}'
    document.head.append(style)
   })
  }
  const get=HTMLCanvasElement.prototype.getContext
  HTMLCanvasElement.prototype.getContext=function(k,...args){
   if(/webgl/.test(k)){
    window.gl++
    if(f==='throw')throw Error('GPU unavailable')
    if(f==='null')return null
   }
   const result=get.call(this,k,...args)
   if(k==='webgl2'&&result)window.contexts.add(result)
   return result
  }
 },fault)
 try{
 await p.goto(base+'?legends')
 await p.locator('.ut-heading .ut-main').click()
 await p.locator('.ut-tours button').nth(bo===1?1:4).click()
 await p.locator('.ut-checkin .ut-main').click()
 await t('quick-auto-bp-btn').click()
 if(await t('lock-draft-enter-live-btn').isVisible())await t('lock-draft-enter-live-btn').click()
 if(fault==='quota'&&process.env.BEFORE){
  for(let i=0;i<2;i++){
   await t('match-recovery').waitFor()
   console.log(i,await p.locator('textarea').inputValue())
   await p.screenshot({path:out+'/before'+i+'.png'})
   if(!i){await b('切 2D 重试').click(); await t('quick-auto-bp-btn').click()}
  }
  return
 }
 await t('skip-map-btn').waitFor()
 if(fault!=='loss')await p.locator('[data-testid=arena-holo-view][data-mode="2d"]').waitFor({state:'attached'})
 if(fault==='zero'){
  await p.locator('canvas[data-map-backend=canvas2d]').waitFor({state:'attached'})
  assert.equal(await t('arena-holo-view').evaluate(el=>el.clientWidth),0)
  await p.evaluate(()=>document.querySelector('#zero').remove())
 }
 if(fault==='loss'){
  for(let i=0;i<3;i++){
   await t('holo-webgl').waitFor()
   await t('holo-webgl').scrollIntoViewIfNeeded()
   await p.waitForTimeout(350)
   if(i===2)await t('holo-webgl').evaluate(c=>c.getContext('webgl2').getExtension('WEBGL_lose_context').loseContext())
   else await t('arena-mode-2d').click()
   await p.waitForFunction(()=>[...window.contexts].every(gl=>gl.isContextLost()))
   if(i<2)await t('arena-mode-holo').click()
  }
  assert.ok(await p.evaluate(()=>window.contexts.size>=3))
 }
 const canvas=p.locator('canvas[data-map-backend=canvas2d]').first()
 await canvas.waitFor()
 await canvas.evaluate(c=>c.scrollIntoView({block:'center'}))
 await p.waitForFunction(()=>{
  const c=document.querySelector('canvas[data-map-backend=canvas2d]')
  return c&&c.width>64&&c.height>64&&c.getContext('2d').getImageData(0,0,c.width,c.height).data.some((x,i)=>i%4!==3&&x>100)
 })
 assert.equal(await t('arena-holo-view').getAttribute('data-mode'),'2d')
 if(fault==='quota'){
  await b('重试保存').first().waitFor()
  assert.ok(await p.evaluate(()=>!JSON.parse(localStorage.vct_ut_beta_v1).cup.live))
  await p.evaluate(()=>window.bad=false)
  await b('重试保存').first().click()
  await p.waitForFunction(()=>JSON.parse(localStorage.vct_ut_beta_v1).cup.live)
  await p.evaluate(()=>window.bad='finish')
 }
 await p.screenshot({path:out+'/'+tag+'.png'})
 const probes=await p.evaluate(()=>gl)
 console.log(tag,'2D',probes,await canvas.evaluate(c=>[c.width,c.height]))
 for(let i=0;i<bo&&!await b('返回杯赛').count();i++){
  await t('skip-map-btn').click()
  await p.waitForFunction(()=>document.querySelector('.ut-drops')||!document.querySelector('[data-testid=skip-progress]'),null,{timeout:180000})
 }
 await b('返回杯赛').waitFor({timeout:30000})
 if(fault==='quota'){
  assert.equal(await p.evaluate(()=>JSON.parse(localStorage.vct_ut_beta_v1).cup.results.length),0)
  await p.evaluate(()=>window.bad=false)
  await p.locator('.ut-drops').getByText('重试保存').click()
 }
 const results=await p.evaluate(()=>JSON.parse(localStorage.vct_ut_beta_v1).cup.results.map(r=>r.score))
 assert.equal(results.length,1)
 assert.equal(await p.evaluate(()=>window.alerts),0)
 assert.equal(await p.evaluate(()=>gl),probes)
 await b('返回杯赛').click()
 console.log(tag,results,errors)
 assert.deepEqual(errors,[])
 }catch(e){console.log(tag,errors,(await p.locator('body').innerText()).slice(-650));throw e}finally{await ctx.close()}
}
;(async()=>{
 const cases=[[390,1,'quota'],[390,3,'throw'],[1440,1,'null'],[1440,3,'disabled'],[320,1,'zero'],[390,1,'loss']]
 for(const [w,bo,fault] of cases){
  if(process.env.ONLY&&!new RegExp(process.env.ONLY).test(fault))continue
  const args=fault==='loss'?['--use-angle=swiftshader','--enable-unsafe-swiftshader']:['--disable-webgl','--disable-3d-apis']
  const browser=await chromium.launch({executablePath:process.env.EDGE_EXE,args:[...args,'--no-proxy-server']})
  try{await cup(browser,w,bo,fault)}finally{await browser.close()}
 }
})().catch(e=>{console.error(e);process.exitCode=1})
