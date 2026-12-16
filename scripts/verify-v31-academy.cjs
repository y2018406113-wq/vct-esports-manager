const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE);
const dist=path.resolve('dist'),origin='https://qa-v310-academy.invalid';
const out=fs.mkdtempSync(path.join(path.resolve(process.env.QA_OUTPUT||'../qa'),'academy-browser-'));
const mime={'.html':'text/html; charset=utf-8','.js':'application/javascript','.css':'text/css','.webp':'image/webp',
 '.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2','.mp3':'audio/mpeg','.json':'application/json'};
const payload={errors:[],cases:[]};
(async()=>{
 const edge=await chromium.launch({headless:true,executablePath:process.env.EDGE_BIN,
  args:['--disable-background-networking','--disable-sync','--disable-extensions','--disable-component-update','--disk-cache-dir='+out]});
 try {
  for(const width of [1480,390]){
   const narrow=width===390,ctx=await edge.newContext({viewport:{width,height:narrow?844:950},isMobile:narrow,hasTouch:narrow,
    locale:'zh-CN',serviceWorkers:'block',reducedMotion:'reduce'});
   const page=await ctx.newPage();page.setDefaultTimeout(16500);
   await ctx.route('**/*',r=>{
    const u=new URL(r.request().url());
    if(u.href==='https://events.vercount.one/js')return r.fulfill({contentType:'application/javascript',body:''});
    if(u.origin!==origin||r.request().method()!=='GET')return r.abort();
    const p=path.resolve(dist,decodeURIComponent(u.pathname.slice(1))||'index.html');
    if(!p.startsWith(dist+path.sep)||!fs.existsSync(p)||!fs.statSync(p).isFile())return r.abort();
    return r.fulfill({body:fs.readFileSync(p),contentType:mime[path.extname(p)]||'application/octet-stream'});
   });
   page.on('pageerror',e=>payload.errors.push(e.message));page.on('console',e=>{if(e.type()==='error')payload.errors.push(e.text());});
   const by=(r,n)=>page.getByRole(r,{name:n,exact:typeof n==='string'}),btn=n=>by('button',n);
   const hit=l=>narrow?l.tap():l.click();
   const save=async()=>{await hit(btn('保存存档'));await page.getByText('已保存存档',{exact:true}).waitFor();};
   async function read(){
    return page.evaluate(async()=>{
     const db=await new Promise((ok,no)=>{const r=indexedDB.open('vct_esports_manager_db');r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error);});
     try{return await new Promise((ok,no)=>{const x=db.transaction('career_saves','readonly').objectStore('career_saves').getAll();
      x.onsuccess=()=>ok(x.result[0]);x.onerror=()=>no(x.error);});}finally{db.close();}
    });
   }
   try{
    await page.goto(origin);assert.equal(await page.title(),'电竞经理');
    await hit(btn('我知道了'));await hit(btn('进入游戏'));
    await by('textbox','搜索战队或选手').fill('VIT');
    await hit(page.locator('[data-team-id="vit"]').getByRole('button',{name:'选队开档'}));
    await btn('保存存档').waitFor();await save();
    const raised=await read(),cap=raised.teams.vit.roster.find(p=>p.handle==='Sayonara');
    assert.equal(cap.rating,84);assert.equal(cap.development.potential,94);assert.equal(cap.iglCalling,75);assert.equal(cap.iglReading,76);
    const roster=raised.teams.vit.roster.map(p=>p.id);
    const open=async()=>{await hit(page.getByTestId('nav-market'));await hit(by('tab','青训营'));};
    await open();
    await hit(btn(/^派出球探/));
    const active=page.getByTestId(/^secondary-player-/).first();
    await hit(active.getByRole('button',{name:'一键派往二队历练',exact:true}));
    await active.getByText('已派往二队历练',{exact:true}).waitFor();
    await hit(active.getByRole('button',{name:/^专项特训/}));
    await active.getByText('专项已付：意识／残局',{exact:true}).waitFor();
    const board=page.getByRole('region',{name:'二队与次级联赛',exact:true});
    assert(await board.evaluate(x=>x.getBoundingClientRect().right<=innerWidth+1));
    await board.screenshot({path:path.join(out,'academy-'+width+'.png'),animations:'disabled'});
    await hit(btn('生涯大厅'));await save();
    const job=await read(), plan=Object.values(job.youthAcademy.secondTeam)[0];
    assert.equal(plan.focus,'reads');assert.equal(plan.fixtures.length,0);
    assert.equal(job.clubFinance.ledger.at(-1).amount,-9000);
    assert.deepEqual(job.teams.vit.roster.map(p=>p.id),roster);
    const getFixtures=s=>Object.values(s.matchReports??{}).filter(r=>[r.teamA.id,r.teamB.id].includes(s.userTeamId));
    const sim=btn('模拟我队下场'), advance=btn(/模拟当前轮|推进当前轮次/).first();
    let after=job, rounds=0;
    while(getFixtures(after).length===getFixtures(job).length && rounds++<8){
     if(await sim.first().isVisible())await hit(sim.first());
     else await hit(advance);
     await save();after=await read();
    }
    assert.equal(getFixtures(after).length,getFixtures(job).length+1,'UI completes exactly one real owner series: '+JSON.stringify({rounds,phase:after.phase,club:after.userTeamId,reports:Object.keys(after.matchReports??{}).length}));
    const current=Object.values(after.youthAcademy.secondTeam)[0];
    assert.equal(current.fixtures.length,1,'one real club fixture drives one secondary result');
    assert(current.rounds>0 && current.points>0);
    assert.deepEqual(after.teams.vit.roster.map(p=>p.id),roster);
    const key=Object.keys(after.youthAcademy.secondTeam)[0];
    assert(Object.values(after.matchReports).every(r=>r.players.every(p=>!p[0].endsWith(key))));
    await page.reload();await hit(btn('读取'));await btn('我队阵容').waitFor();
    await open();await page.getByTestId('secondary-player-'+key).getByText(/二队 1 场/).waitFor();
    assert.deepEqual((await read()).youthAcademy.secondTeam,after.youthAcademy.secondTeam);
    payload.cases.push({width,viewport:narrow?'touch':'desktop',sayonara:[cap.rating,cap.development.potential,cap.iglCalling,cap.iglReading],
     secondTeam:{matches:current.fixtures.length,rounds:current.rounds,points:current.points},newSpend:-9000,teamUnaffected:true,readback:true});
   }catch(e){await page.screenshot({path:path.join(out,'fail-'+width+'.png')}).catch(()=>{});throw e;}
   finally{await ctx.close();}
  }
  assert.deepEqual(payload.errors,[]);payload.ok=true;
 } finally {
  fs.writeFileSync(path.join(out,'result.json'),JSON.stringify(payload,null,2),{flag:'wx'});
  console.log('Evidence',out,JSON.stringify(payload));await edge.close();
 }
})().catch(e=>{console.error(e);process.exitCode=1;});
