const assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const origin='http://127.0.0.1:43851';
const btn=(p,name)=>p.getByRole('button',{name,exact:true});
const slot='hist-2026:wolves:career:v430-browser';
async function geometry(p,target) {
 return p.evaluate(target=>{
  const nav=document.querySelector('.circuit-links');
  const links=Array.from(nav.querySelectorAll(':scope > .circuit-link'));
  const targetNode=Array.from(document.querySelectorAll(target==='deal'?'button':'.coach-actions span')).find(e=>
    target==='deal'?e.textContent.trim()==='进入谈判室':/\d+ 人合同本季到期/.test(e.textContent));
  const a=document.querySelector('[data-testid="secretary-trigger"]').getBoundingClientRect();
  const b=targetNode.getBoundingClientRect();
  return {top:[...new Set(links.map(x=>Math.round(x.getBoundingClientRect().top)))],height:nav.getBoundingClientRect().height,
   overlap:Math.max(0,Math.min(a.right,b.right)-Math.max(a.left,b.left))*Math.max(0,Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)),
   width:innerWidth,scroll:document.documentElement.scrollWidth};
 },target);
}
(async()=>{
 const {createServer}=await import('vite');
 const server=await createServer({server:{host:'127.0.0.1',port:43851,strictPort:true,watch:null,hmr:false}});
 let browser;
 try{
  await server.listen();browser=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_EXECUTABLE||undefined});
  for(const [width,height] of [[1280,800],[390,844]]){
   const c=await browser.newContext({viewport:{width,height},isMobile:width===390,hasTouch:width===390,deviceScaleFactor:width===390?3:1});
   const p=await c.newPage(),errors=[];
   await c.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.fulfill({body:''}));
   p.on('pageerror',e=>errors.push(e.message));p.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
   await p.goto(origin);await btn(p,'我知道了').click();await btn(p,'进入游戏').click();
   const handle=await p.evaluate(async(slot)=>{
    const {useCareerStore}=await import('/src/store/useCareerStore.ts');window.game=useCareerStore;
    const get=useCareerStore.getState;get().startNewCareer('hist-2026:wolves',slot);
    const s=get(),home=s.teams[s.userTeamId],p=home.roster[0];
    const {playerKey}=await import('/src/store/playerRegions.ts');const {contractOf}=await import('/src/store/transferEngine.ts');
    const contracts={...s.transferMarket.contracts};
    for(const member of home.roster) contracts[playerKey(member)]={...contractOf(s.transferMarket,member),salary:50000,years:1,expiresAfter:2026};
    const club={id:home.id,name:home.name,shortName:home.shortName,region:home.region},key=playerKey(p);
    useCareerStore.setState({transferMarket:{...s.transferMarket,contracts},playerHonors:{version:1,closedYears:[],
     players:{[key]:{id:key,handle:p.handle,firstYear:2026,matches:10,kills:100,lastClub:club,awards:[
      {id:'qa-champ',kind:'champions',year:2026,event:'冠军赛',club,handle:p.handle}]}}}});
    return p.handle;
   },slot);
   if(await btn(p,'知道了').isVisible())await btn(p,'知道了').click();
   const toggle=p.getByText('生涯设置 · 标准',{exact:true});await toggle.click();
   const select=p.getByRole('combobox',{name:'生涯难度'});
   assert.equal(await select.inputValue(),'standard');
   await select.selectOption('relaxed');
   assert.match(await p.locator('#career-difficulty-rules').innerText(),/无奢侈税/);
   await select.selectOption('hardcore');
   assert.match(await p.locator('#career-difficulty-rules').innerText(),/更严|更高|更强/);
   await btn(p,'俱乐部财务').click();
   const payroll=p.getByRole('region',{name:'VCT 薪资帽'});
   assert.match(await payroll.innerText(),/250,000 \/ 180,000.*139%/);
   assert.match(await payroll.innerText(),/71,250/);
   await btn(p,'关闭财务').click();
   await p.getByTestId('nav-coach-office').click();
   await btn(p.getByRole('region',{name:'俱乐部合同管理'}),handle+' 续约谈判').click();
   const quote=p.getByRole('dialog').filter({hasText:'续约谈判'});
   assert.match(await quote.innerText(),/冠军身价溢价 \+30%/);
   await btn(p,'暂不续约').click();
   await btn(p,'生涯大厅').click();
   const lobby=await geometry(p,'contract');
   await p.locator('.market-entry').click();
   await btn(p,'进入谈判室').scrollIntoViewIfNeeded();
   const market=await geometry(p,'deal');
   for(const g of [lobby,market]){
     assert.equal(g.top.length,1);assert(g.height<=55);assert.equal(g.overlap,0);assert(g.scroll<=g.width);
   }
   await p.evaluate(async()=>{await window.game.getState().saveCurrentCareer();});
   await p.reload();await p.locator('#root').waitFor({state:'attached'});if(await btn(p,'进入游戏').isVisible())await btn(p,'进入游戏').click();
   assert.equal(await p.evaluate(async(slot)=>{
    const {useCareerStore}=await import('/src/store/useCareerStore.ts');
    return await useCareerStore.getState().loadCareerFromSlot(slot)&&useCareerStore.getState().careerDifficulty;
   },slot),'hardcore');
   const grassroots=await p.evaluate(async()=>{
    const {useCareerStore}=await import('/src/store/useCareerStore.ts');
    useCareerStore.getState().returnToLobby();
    return useCareerStore.getState().startGrassrootsCareer({region:'CN',name:'晨光青苗',shortName:'DAWN',primaryColor:'#194073',secondaryColor:'#E4A54D'});
   });
   assert.equal(grassroots.ok,true,grassroots.message);
   await p.getByText('生涯设置 · 标准',{exact:true}).click();
   await p.getByRole('combobox',{name:'生涯难度'}).selectOption('relaxed');
   await p.getByText('生涯设置 · 轻松',{exact:true}).waitFor();
   assert.deepEqual(errors,[]);
   console.log(JSON.stringify({width,height,handle,mode:'hardcore',lobby,market,premium:30,errors}));
   await c.close();
  }
 }finally{await browser?.close();await server.close()}
})().catch(e=>{console.error(e.stack);process.exitCode=1});
