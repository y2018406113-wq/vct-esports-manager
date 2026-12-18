const assert = require('node:assert/strict');
const {createServer} = require('vite');
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
(async()=>{
 const origin='http://127.0.0.1:43854';
 const server=await createServer({server:{host:'127.0.0.1',port:43854,strictPort:true}});
 let browser;
 try {
  await server.listen();
  browser=await chromium.launch({executablePath:process.env.BROWSER_EXECUTABLE||undefined,headless:true});
  for(const width of [1280,390]){
   const mobile=width===390;
   const ctx=await browser.newContext({viewport:{width,height:mobile?844:800},hasTouch:mobile,isMobile:mobile,deviceScaleFactor:mobile?3:1});
   await ctx.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.fulfill({status:200,contentType:'application/javascript',body:''}));
   const page=await ctx.newPage(), errors=[];
   page.on('pageerror',e=>errors.push(e.message));
   page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
   await page.goto(origin);
   await page.getByRole('button',{name:'我知道了',exact:true}).click();
   await page.getByRole('button',{name:'进入游戏',exact:true}).click();
   await page.evaluate(async()=>{
    window.game=(await import('/src/store/useCareerStore.ts')).useCareerStore;
    window.game.getState().startNewCareer('xlg','map-proof-'+innerWidth);
   });
   await page.getByRole('button',{name:'专项练图 / 约训练赛',exact:true}).click();
   const training=page.getByRole('region',{name:'每周专项练图'});
   const getMap=(name)=>training.getByRole('button',{name:new RegExp(name)});
   for(let i=0;i<2;i++){
    await getMap('隐世修所').click();
    await training.getByRole('button',{name:/^约训练赛/}).click();
   }
   const state=await page.evaluate(()=>{
    const s=game.getState(), t=s.teams[s.userTeamId];
    return {haven:t.mapMastery.haven,lotus:t.mapMastery.lotus,idle:t.mapMasteryIdle.lotus,slots:s.scrimQuota.remainingThisWeek};
   });
   assert.deepEqual(state,{haven:70,lotus:96,idle:undefined,slots:1});
   const result=await page.evaluate(async()=>{
    const {masteryAfterSeries}=await import('/src/store/scrims.ts');
    let state=game.getState(), teams=state.teams;
    for(let i=0;i<4;i++) teams=masteryAfterSeries(teams,{status:'COMPLETED',teamAId:'xlg',teamBId:'edg',
      mapResults:[{mapId:'haven',winnerId:'xlg',teamAScore:13,teamBScore:10}]},state.careerDifficulty);
    game.setState({teams});
    return [teams.xlg.mapMastery.lotus,teams.xlg.mapMasteryIdle.lotus];
   });
   assert.deepEqual(result,[94,2]);
   await getMap('莲华古城').getByText('久未演练 · 衰减中',{exact:true}).waitFor();
   assert.deepEqual(errors,[]);
   console.log(JSON.stringify({width,state,result,errors}));
   await ctx.close();
  }
 } finally {await browser?.close();await server.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
