const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const { pathToFileURL } = require('node:url');
const origin = 'http://127.0.0.1:43834';
const button = (p,name) => p.getByRole('button',{name,exact:true});

async function geometry(p, target) {
  const stats = await p.evaluate(target => {
    const nav=document.querySelector('.circuit-links');
    const nodes=Array.from(nav.querySelectorAll(':scope > .circuit-link'));
    const other=Array.from(document.querySelectorAll(target==='deal'?'button':'.coach-actions span'))
      .find(e=>target==='deal'?e.textContent.trim()==='进入谈判室':/\d+ 人合同本季到期/.test(e.textContent));
    const a=document.querySelector('[data-testid="secretary-trigger"]').getBoundingClientRect();
    const b=other.getBoundingClientRect();
    const overlap = Math.max(0, Math.min(a.right,b.right)-Math.max(a.left,b.left))*
      Math.max(0, Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top));
    return {offsets:new Set(nodes.map(x=>Math.round(x.getBoundingClientRect().top))).size,
      nodes:nodes.length, height:Math.round(nav.getBoundingClientRect().height), overlap,
      navClient:nav.clientWidth, navScroll:nav.scrollWidth,
      wraps:nodes.filter(x=>getComputedStyle(x).whiteSpace!=='nowrap').length,
      page:document.documentElement.scrollWidth, viewport:innerWidth};
  }, target);
  assert(stats.nodes>5);
  assert.equal(stats.offsets,1);
  assert.equal(stats.wraps,0);
  assert.equal(stats.overlap,0);
  assert(stats.height<=55);
  assert(stats.page<=stats.viewport);
  if(stats.viewport===1280)assert(stats.navScroll<=stats.navClient+1,JSON.stringify(stats));
  if(stats.viewport===390)assert(stats.navScroll>stats.navClient,'mobile nav cannot scroll');
  return stats;
}
(async()=>{
 const {createServer}=await import(pathToFileURL(require.resolve('vite')).href);
 const server=await createServer({server:{host:'127.0.0.1',port:43834,strictPort:true}});
 let browser;
 try{
  await server.listen();
  browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_EXECUTABLE||undefined});
  for(const [width,height] of [[1280,800],[390,844]]){
   const context=await browser.newContext({viewport:{width,height},hasTouch:width===390,
     isMobile:width===390,deviceScaleFactor:width===390?3:1});
   await context.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.fulfill({body:''}));
   const p=await context.newPage(), errors=[];
   p.on('pageerror',e=>errors.push(e.message));
   p.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
   await p.goto(origin);
   await button(p,'我知道了').click();
   await button(p,'进入游戏').click();
   await p.evaluate(async()=>{
      window.game=(await import('/src/store/useCareerStore.ts')).useCareerStore;
      window.game.getState().startNewCareer('hist-2026:wolves','hist-2026:wolves:career:qa-layout');
   });
   if(await button(p,'知道了').isVisible())await button(p,'知道了').click();
   const deadline=p.getByText(/\d+ 人合同本季到期/).first();
   await deadline.waitFor();
   await deadline.scrollIntoViewIfNeeded();
   const lobby=await geometry(p,'contract');
   await p.locator('.market-entry').click();
   const negotiate=button(p,'进入谈判室');
   await negotiate.waitFor();
   await negotiate.scrollIntoViewIfNeeded();
   const market=await geometry(p,'deal');
   await p.getByTestId('secretary-trigger').click();
   await p.getByTestId('secretary-sheet').waitFor();
   await p.getByTestId('secretary-trigger').click();
   assert.equal(await p.getByTestId('secretary-sheet').count(),0);
   await p.getByTestId('nav-coach-office').click();
   const coach=p.getByTestId('head-coach-office');
   await coach.getByText(/初始档案基准：2026 赛季/).waitFor();
   const coachLabel=await coach.getByText(/初始档案基准：2026 赛季/).textContent();
   assert.deepEqual(errors,[]);
   console.log(JSON.stringify({width,height,lobby,market,coachLabel,errors}));
   await context.close();
  }
  if(process.env.QA_LEGACY_EDG){
   const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
   await context.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.fulfill({body:''}));
   const p=await context.newPage(),errors=[];
   p.on('pageerror',e=>errors.push(e.message));
   p.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
   await p.goto(origin);
   await button(p,'我知道了').click();
   await button(p,'进入游戏').click();
   await button(p,'导入存档').click();
   await p.locator('input[type=file][accept*="json"]').setInputFiles(process.env.QA_LEGACY_EDG);
   await button(p,'校验存档').click();
   await button(p,'确认导入并读取').click();
   assert.match(await p.getByTestId('career-checkpoint').textContent(),/第 2 回合/);
   await p.getByTestId('nav-resume-watch-btn').click();
   await p.getByTestId('tactical-map-canvas').locator('canvas').first().waitFor();
   assert.deepEqual(errors,[]);
   console.log(JSON.stringify({legacy:'2024 EDG',resumedRound:2,errors}));
   await context.close();
  }
 }finally{await browser?.close();await server.close()}
})().catch(e=>{console.error(e.stack);process.exitCode=1});

