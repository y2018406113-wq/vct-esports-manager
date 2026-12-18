const assert=require('node:assert/strict'),path=require('node:path');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const origin='http://127.0.0.1:43859';
(async()=>{
 const {createServer}=await import('vite');
 const server=await createServer({server:{host:'127.0.0.1',port:43859,strictPort:true,watch:null,hmr:false}});
 let browser;
 try{
  await server.listen();browser=await chromium.launch({headless:true,executablePath:process.env.EDGE_BIN});
  for(const [width,height] of [[1280,800],[390,844]]){
   const mobile=width===390,c=await browser.newContext({viewport:{width,height},isMobile:mobile,hasTouch:mobile,deviceScaleFactor:mobile?3:1,reducedMotion:'reduce'});
   const p=await c.newPage(),errors=[];p.setDefaultTimeout(18000);
   await c.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.fulfill({contentType:'application/javascript',body:''}));
   p.on('pageerror',e=>errors.push(e.message));p.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
   const b=n=>p.getByRole('button',{name:n,exact:typeof n==='string'}),tab=n=>p.getByRole('tab',{name:n,exact:true});
   const hit=e=>mobile?e.tap():e.click(), market=()=>hit(p.getByTestId('nav-market').first());
   try{
    await p.goto(origin);await hit(b('我知道了'));await hit(b('进入游戏'));
    const old=await p.evaluate(async(width)=>{
      const {useCareerStore}=await import('/src/store/useCareerStore.ts');window.game=useCareerStore;
      const get=useCareerStore.getState;get().startNewCareer('xlg','xlg:career:v433-browser-'+width);
      const s=get(),t=s.teams.xlg,roster=t.roster.slice(0,4);
      useCareerStore.setState({teams:{...s.teams,xlg:{...t,roster}}});
      return roster.map(q=>q.id);
    },width);
    await market(); await hit(tab('自创选手'));
    const seat=p.getByLabel('自创替换首发');
    assert.equal(await seat.inputValue(),'');
    assert((await seat.locator('option:checked').textContent()).includes('不替换现有队员'));
    await p.getByRole('textbox',{name:'选手 ID',exact:true}).fill('Fill'+width);
    await hit(b('直接补入空缺首发'));
    await p.getByTestId('custom-register-result').filter({hasText:'已加入我队阵容'}).waitFor();
    const roster=await p.evaluate(()=>window.game.getState().teams.xlg.roster.map(x=>[x.id,x.handle]));
    assert.deepEqual(roster.slice(0,4).map(x=>x[0]),old);assert.equal(roster[4][1],'Fill'+width);
    await hit(tab('青训营'));const camp=p.getByRole('region',{name:'青训营',exact:true});
    const target=camp.getByLabel('寻访方向');
    async function scout(role,label){
      await target.selectOption(role);await hit(camp.getByRole('button',{name:/^派出球探/}));
      await camp.getByRole('status').filter({hasText:'定向寻访：'+label}).waitFor();
      const pupils=await p.evaluate(()=>window.game.getState().youthAcademy.players.map(x=>({handle:x.handle,role:x.role})));
      assert.equal(pupils.at(-1).role,role);
      return pupils.at(-1).handle;
    }
    const smokes=await scout('Controller','控场');
    await hit(b('生涯大厅'));
    const care=p.locator('details').filter({has:p.getByText('重点图池自动托管',{exact:true})});
    await hit(care.locator('summary'));
    const pins=care.getByRole('button',{name:/设为核心图/});
    for(let i=0;i<5;i++)await hit(pins.nth(i));
    await hit(care.getByRole('checkbox',{name:'自动维持强图'}));
    await p.evaluate(async()=>{
      const {createSeededRng}=await import('/src/engine/SeededRng.ts');
      for(let n=0;n<10;n++){
        const state=window.game.getState();
        if(state.scrimQuota.coreCare?.last&&!state.youthAcademy.scouted)break;
        state.simulateCurrentRound(createSeededRng('browser-v433-'+n));
      }
    });
    const receipt=await care.getByTestId('core-care-receipt').innerText();
    assert(receipt.includes('消耗 1 点'));
    await market();await hit(tab('青训营'));const init=await scout('Initiator','先锋');
    const geo=await p.evaluate(()=>{
      const box=e=>e?.getBoundingClientRect();
      const a=box(document.querySelector('[data-testid=secretary-trigger]'));
      const b=box(document.querySelector('select[aria-label=寻访方向]'));
      const nav=[...document.querySelectorAll('.circuit-links > .circuit-link')];
      return {width:innerWidth,scroll:document.documentElement.scrollWidth,rows:new Set(nav.map(e=>Math.round(box(e).top))).size,
        overlap:!a||!b?0:Math.max(0,Math.min(a.right,b.right)-Math.max(a.left,b.left))*Math.max(0,Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top))};
    });
    assert.equal(geo.width,geo.scroll);assert.equal(geo.rows,1);assert.equal(geo.overlap,0);assert.deepEqual(errors,[]);
    if(process.argv[2])await p.screenshot({path:path.resolve(process.argv[2],'v433-scout-'+width+'.png')});
    console.log(JSON.stringify({width,originalFourUnchanged:true,rosterSize:5,smokes,init,receipt,geo,errors}));
   }finally{await c.close();}
  }
 }finally{if(browser)await browser.close();await server.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
