const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const dist=path.resolve(process.env.TEST_DIST||'dist'),origin='http://127.0.0.1:43805';
const report=process.env.TEST_REPORT||'sharpness-results.json';
const results=[];
const save=()=>fs.writeFileSync(report,JSON.stringify(results,null,2));
async function run(browser,w,scale){
 const mobile=w===390,h=mobile?844:800;
 const ctx=await browser.newContext({viewport:{width:w,height:h},deviceScaleFactor:scale,locale:'zh-CN',isMobile:mobile,hasTouch:mobile,reducedMotion:'reduce',serviceWorkers:'block'});
 const p=await ctx.newPage(),errors=[],rows=[];
 const t=id=>p.getByTestId(id),click=id=>t(id).click({timeout:30000});
 p.setDefaultTimeout(30000);
 p.on('pageerror',e=>errors.push(e.message));p.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
 p.on('dialog',d=>d.accept());
 await ctx.route('**/*',r=>{const u=new URL(r.request().url());if(u.origin!==origin)return r.fulfill({status:200,contentType:'application/javascript',body:''});const f=path.resolve(dist,decodeURIComponent(u.pathname.slice(1))||'index.html');return f.startsWith(dist+path.sep)&&fs.existsSync(f)&&fs.statSync(f).isFile()?r.fulfill({path:f}):r.fulfill({status:404,body:''});});
 async function probe(mode,label){
   const loc=mode==='2d'?t('tactical-map-canvas').locator('canvas'):t('holo-webgl');
   await loc.waitFor({timeout:35000});await loc.scrollIntoViewIfNeeded();
   if(mode==='holo')await p.waitForSelector('[data-testid=holo-stage][data-view=ready]',{timeout:35000});
   await p.waitForTimeout(180);
   const info=await loc.evaluate(c=>{const r=c.getBoundingClientRect(),s=getComputedStyle(c);
      const ancestors=[];for(let a=c;a;a=a.parentElement){const style=getComputedStyle(a);if(style.filter!=='none'||(style.transform!=='none'&&!style.transform.startsWith('matrix(1, 0, 0, 1,')))ancestors.push([a.tagName,style.filter,style.transform]);}
      return {native:devicePixelRatio,w:c.width,h:c.height,cw:c.clientWidth,ch:c.clientHeight,cssW:r.width,cssH:r.height,ratio:c.width/c.clientWidth,backend:c.dataset.mapBackend||'holo',renderDpr:c.parentElement.dataset.renderDpr,shadow:c.parentElement.dataset.shadowSize,ancestors,filter:s.filter,openDialogs:document.querySelectorAll('dialog[open]').length};
   });
   const cap=mode==='2d'?Math.min(scale,2048/Math.max(info.cw,info.ch),Math.sqrt(2400000/(info.cw*info.ch))):Math.min(scale,mobile?1:1.5,2048/Math.max(info.cw,info.ch));
   assert(info.w>64&&info.h>64);assert(Math.abs(info.w-Math.round(info.cw*(mode==='2d'?cap:Number(info.renderDpr))))<=2,JSON.stringify(info));
   assert(Math.abs(info.h-Math.round(info.ch*(mode==='2d'?cap:Number(info.renderDpr))))<=2,JSON.stringify(info));
   if(mode==='holo')assert(info.ratio>=1-1/info.cw && info.ratio<=cap+1/info.cw,JSON.stringify(info));
   assert.deepEqual(info.ancestors,[]);assert.equal(info.openDialogs,0);
   const shot=await loc.screenshot({animations:'disabled'});
   const pixel=await p.evaluate(async b64=>{const im=new Image();im.src='data:image/png;base64,'+b64;await im.decode();const c=document.createElement('canvas');c.width=96;c.height=96;const x=c.getContext('2d');x.drawImage(im,0,0,96,96);const d=x.getImageData(0,0,96,96).data;let n=0,sum=0,sq=0;for(let i=0;i<d.length;i+=4){const v=(d[i]+d[i+1]+d[i+2])/3;if(v>28)n++;sum+=v;sq+=v*v;}return {bright:n/(96*96),variance:sq/(96*96)-(sum/(96*96))**2};},shot.toString('base64'));
   assert(pixel.bright>.05&&pixel.variance>25,JSON.stringify(pixel));
   const row={label,mode,cap,...info,pixel};rows.push(row);console.log(JSON.stringify(row));return row;
 }
 try{
  await p.goto(origin);
  await p.getByRole('button',{name:'\u6211\u77e5\u9053\u4e86',exact:true}).click();
  await p.getByRole('button',{name:'\u8fdb\u5165\u6e38\u620f',exact:true}).click();
  await click('nav-live-match-tab');
  for(let i=1;i<=3;i++){
   await click('launch-live-match-btn');await t('pre-match-bp-stage').waitFor();await click('quick-auto-bp-btn');
   if(await t('lock-draft-enter-live-btn').isVisible())await click('lock-draft-enter-live-btn');
   await t('skip-map-btn').waitFor();
   await click('arena-mode-2d');const first=await probe('2d','match'+i+'-round1');
   if(i===1){
    const original=await t('tactical-map-canvas').locator('canvas').elementHandle();
    await p.setViewportSize({width:mobile?360:900,height:h});await probe('2d','match1-2d-resize');
    assert(await original.evaluate(c=>c.isConnected),'2D resize must retain the live canvas');
    await p.setViewportSize({width:w,height:h});await probe('2d','match1-2d-restored');
   }
   if(i===1||i===3){
    // Open the actual timeout modal during buy phase, close it, and check that no composited ancestor remains.
    const request=t('request-timeout-btn');
    if(await request.isEnabled()){await request.click();await t('tactical-timeout-modal').waitFor();await click('timeout-cancel');await t('tactical-timeout-modal').waitFor({state:'hidden'});await probe('2d','match'+i+'-timeout-closed');}
    await click('arena-mode-holo');await probe('holo','match'+i+'-holo');
    await p.setViewportSize({width:mobile?360:900,height:h});await probe('holo','match'+i+'-holo-resize');
    await p.setViewportSize({width:w,height:h});await click('arena-mode-2d');await probe('2d','match'+i+'-back2d');
   }
   await click('skip-round-btn');await t('round-badge').filter({hasText:'ROUND 2'}).waitFor({timeout:90000});
   await probe('2d','match'+i+'-round2');
   for(let m=0;m<10&&!await t('confirm-match-result').isVisible();m++){
    if(await t('skip-map-btn').isEnabled())await t('skip-map-btn').evaluate(e=>e.click());
    await p.waitForFunction(()=>!!document.querySelector('[data-testid="confirm-match-result"]')||!document.querySelector('[data-testid="skip-progress"]'),{},{timeout:120000});
    if(await t('timeout-cancel').isVisible())await click('timeout-cancel');
   }
   await t('confirm-match-result').waitFor({timeout:90000});await t('confirm-match-result').evaluate(e=>e.click());await p.waitForFunction(()=>document.querySelectorAll('canvas').length===0);
   console.log('BO3 '+i+'/3 completed');
  }
  assert.deepEqual(errors,[]);assert(rows.some(r=>r.label.includes('timeout-closed')));
  const first=rows.find(r=>r.label==='match1-round1'),third=rows.find(r=>r.label==='match3-round1');assert(Math.abs(first.ratio-third.ratio)<.01);
  const firstHolo=rows.find(r=>r.label==='match1-holo'),thirdHolo=rows.find(r=>r.label==='match3-holo');assert(Math.abs(firstHolo.ratio-thirdHolo.ratio)<.01);
  results.push({w,scale,pass:true,rows,errors});save();
 }catch(e){results.push({w,scale,pass:false,error:String(e),rows,errors});save();await p.screenshot({path:report+'.failure-'+w+'.png',fullPage:true}).catch(()=>{});throw e;}
 finally{await ctx.close();}
}
(async()=>{const browser=await chromium.launch({headless:true,executablePath:process.env.EDGE_EXE,args:['--disable-background-networking','--enable-gpu','--use-gl=angle','--use-angle=d3d11','--force-high-performance-gpu']});try{for(const [w,scale] of [[1280,1.5],[390,3]])await run(browser,w,scale);}finally{await browser.close();}})().catch(e=>{console.error(e);process.exitCode=1});
