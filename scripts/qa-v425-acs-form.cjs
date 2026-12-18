const assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const base='http://127.0.0.1:43845';
const btn=(p,name)=>p.getByRole('button',{name,exact:true});
const num=s=>s.match(/\d+\.\d/)?.[0];
async function noOverflow(p,el){
  const gaps=await el.evaluate(e=>[e.scrollWidth-e.clientWidth,document.documentElement.scrollWidth-innerWidth]);
  assert(gaps.every(x=>x<=1),JSON.stringify(gaps));
}
async function showRoster(p,handle){
  await btn(p,'我队阵容').click();
  const card=p.locator('.player-card').filter({has:p.getByRole('heading',{name:handle,exact:true})}).first();
  await card.waitFor();
  return card;
}
async function showStat(p,handle){
  await btn(p,'赛季数据').click();
  await p.getByRole('searchbox',{name:'搜索选手或战队'}).fill(handle);
  const row=p.getByRole('row').filter({hasText:handle}).first();
  await row.waitFor();
  const acs=await row.evaluate(tr=>{
    const table=tr.closest('table');
    const th=Array.from(table.querySelectorAll('th')).findIndex(e=>e.querySelector('[aria-label="按 ACS 排序"]'));
    return tr.cells[th]?.textContent||null;
  });
  return num(acs||'');
}
(async()=>{
 const {createServer}=await import('vite');
 const server=await createServer({server:{host:'127.0.0.1',port:43845,strictPort:true}});
 let browser;
 try{
  await server.listen();browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_EXECUTABLE||undefined});
  for(const [width,height] of [[1280,800],[390,844]]){
   const context=await browser.newContext({viewport:{width,height},hasTouch:width===390,isMobile:width===390,
     deviceScaleFactor:width===390?3:1});
   const p=await context.newPage(),errors=[];
   await p.route('**/*',r=>new URL(r.request().url()).origin===base?r.continue():r.fulfill({body:''}));
   p.on('pageerror',e=>errors.push(e.message));p.on('console',e=>{if(e.type()==='error')errors.push(e.text())});
   await p.goto(base);
   await btn(p,'我知道了').click(); await btn(p,'进入游戏').click();
   const handle=await p.evaluate(async()=>{
     window.game=(await import('/src/store/useCareerStore.ts')).useCareerStore;
     const get=window.game.getState;
     get().startNewCareer('hist-2026:wolves','hist-2026:wolves:career:v425-browser');
     const {contractOf}=await import('/src/store/transferEngine.ts');
     const {playerKey}=await import('/src/store/playerRegions.ts');
     const state=get(),club=state.teams[state.userTeamId], book=state.transferMarket;
     const contracts={...book.contracts};
     for(const p of club.roster)contracts[playerKey(p)]={...contractOf(book,p),years:3,expiresAfter:2028};
     const selected=club.roster[0].id;
     const sample=state.clubhouse.players[selected];
     window.game.setState({transferMarket:{...book,contracts},
       clubhouse:{...state.clubhouse,players:{...state.clubhouse.players,[selected]:{...sample,form:-5}}}});
     return club.roster[0].handle;
   });
   let card=await showRoster(p,handle);
   let badge=card.getByTestId('player-season-acs');
   assert.match(await badge.innerText(),/本季 ACS —（未出场）/);
   await noOverflow(p,card);
   const toggle=card.getByTestId('player-form-toggle');
   assert.match(await toggle.innerText(),/-5/);
   assert.match((await toggle.getAttribute('title'))||'',/手感偏低.*暂时.*枪法/);
   await toggle.click();
   assert((await card.getByTestId('player-form-explanation').innerText()).length>10);
   await noOverflow(p,card);
   await btn(p,'关闭阵容详情').click();
   const matchId=await p.evaluate(()=>{
     const get=window.game.getState;
     for(let n=0;n<5&&!get().getNextUserMatch();n++)get().simulateCurrentRound(()=>.42);
     return get().simulateNextUserMatch(()=>.42)?.id;
   });
   assert(matchId,'could not complete real quick match');
   card=await showRoster(p,handle);
   const cardAcs=num(await card.getByTestId('player-season-acs').innerText());
   assert(cardAcs);
   await noOverflow(p,card);
   await btn(card,'查看 '+handle+' 的个人荣誉柜').click();
   const dossier=p.getByRole('dialog',{name:new RegExp(handle+' · 个人荣誉柜')});
   assert.equal(num(await dossier.getByTestId('player-season-acs').innerText()),cardAcs);
   await btn(p,'关闭个人荣誉柜').click();
   await btn(p,'关闭阵容详情').click();
   const statsAcs=await showStat(p,handle);
   assert.equal(statsAcs,cardAcs);
   await p.getByTestId('nav-market').click();
   const row=p.locator('button.mx-row').first();
   await row.click();
   const marketAcs=await row.getByTestId('player-season-acs').innerText();
   assert.match(marketAcs,/本季 ACS (?:\d+\.\d|—)/);
   await noOverflow(p,row);
   const scout=p.getByRole('complementary',{name:'球探报告'});
   assert.equal(await scout.getByTestId('player-season-acs').innerText(),marketAcs);
   await noOverflow(p,scout);
   await btn(p,'生涯大厅').click();
   await p.evaluate(()=>{
     const get=window.game.getState;
     for(let n=0;n<12&&get().phase!=='COMPLETED';n++)get().simulateCurrentStage(()=>.42);
     if(get().phase!=='COMPLETED')throw Error(get().phase);
     return get().phase;
   });
   await p.getByTestId('season-renewal-gate').filter({hasText:'备战 2027'}).click();
   const review=p.getByTestId('confirm-season-advance');
   if(await review.isVisible())await review.click();
   await btn(p,'开始 2027 赛季').click();
   await btn(p,'确认开打').click();
   const next=await p.evaluate(()=>{
     const s=window.game.getState();
     return {year:s.seasonYear,reports:Object.keys(s.matchReports).length,handle:s.teams[s.userTeamId].roster[0].handle};
   });
   assert.equal(next.year,2027);assert(next.reports>0);
   card=await showRoster(p,handle);
   assert.match(await card.getByTestId('player-season-acs').innerText(),/本季 ACS —（未出场）/);
   await btn(p,'关闭阵容详情').click();
   assert.deepEqual(errors,[]);
   console.log(JSON.stringify({width,height,handle,cardAcs,statsAcs,marketAcs,next,errors}));
   await context.close();
  }
 }finally{await browser?.close();await server.close()}
})().catch(e=>{console.error(e.stack);process.exitCode=1});

