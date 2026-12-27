/* Run against local Vite dev server only (fixture injection via real store, not a production debug hook). */
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const dist=process.env.TEST_DIST && path.resolve(process.env.TEST_DIST);
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const origin=process.env.TEST_ORIGIN||'http://127.0.0.1:43822';
const report=process.env.TEST_REPORT||'match-entry-fuzz.json';
const legacyPath=process.env.EDG_LEGACY_SAVE;
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.EDGE_EXE,args:['--disable-background-networking',...(process.env.NO_GL?['--disable-webgl','--disable-3d-apis']:['--enable-gpu','--use-angle=d3d11'])]});
 const results=[];
 const stamp=r=>{results.push(r);fs.writeFileSync(report,JSON.stringify(results,null,2));console.log(JSON.stringify(r));};
 async function run(name,opt,task){
   if(process.env.ONLY && !new RegExp(process.env.ONLY).test(name))return;
   const ctx=await browser.newContext({viewport:{width:opt.mobile?390:1440,height:opt.mobile?844:930},hasTouch:!!opt.mobile,isMobile:!!opt.mobile,deviceScaleFactor:opt.mobile?3:1,locale:'zh-CN',reducedMotion:'reduce'});
   let errors=[],dialogs=0;
   const p=await ctx.newPage();p.setDefaultTimeout(18000);
   p.on('pageerror',e=>errors.push(e.message));
   p.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
   p.on('dialog',d=>{dialogs++;void d.accept();});
   try{
    await ctx.route('**/*',r=>{
      const url=new URL(r.request().url());
      if(url.origin!==origin)return r.fulfill({status:200,contentType:'application/javascript',body:''});
      if(!dist)return r.continue();
      const file=path.resolve(dist,decodeURIComponent(url.pathname.slice(1))||'index.html');
      if(!file.startsWith(dist+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile())return r.fulfill({status:404,body:''});
      return r.fulfill({path:file});
    });
    await p.addInitScript(({holo,failGL,old,observeCanvas})=>{
      if(observeCanvas){
        const contexts=new WeakSet(),get=HTMLCanvasElement.prototype.getContext;
        window.webglCanvases=[];window.contextLossCalls=0;
        window.matchNodes=[];
        new MutationObserver(()=>{
          for(const el of document.querySelectorAll('[data-testid="live-map-surface"],[data-testid="match-results-dialog"],[data-testid="pre-match-bp-stage"]')){
            if(!el.dataset.fuzzWatched){el.dataset.fuzzWatched='true';window.matchNodes.push(new WeakRef(el));}
          }
        }).observe(document,{childList:true,subtree:true});
        HTMLCanvasElement.prototype.getContext=function(kind,...args){
          const ctx=get.call(this,kind,...args);
          if(ctx&&kind==='webgl2'&&!contexts.has(ctx)){
            contexts.add(ctx);window.webglCanvases.push(new WeakRef(this));
            const getExt=ctx.getExtension.bind(ctx);
            ctx.getExtension=(name)=>{const ext=getExt(name);
              return name==='WEBGL_lose_context'&&ext?{loseContext(){window.contextLossCalls++;ext.loseContext();},restoreContext(){ext.restoreContext();}}:ext;
            };
          }return ctx;
        };
      }
      if(holo)localStorage.setItem('vct_live_map_view','holo');
      if(old){Element.prototype.replaceChildren=undefined;Object.hasOwn=undefined;Intl.DisplayNames=undefined;}
      if(failGL){const fn=HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext=function(kind,...args){
          if(kind==='webgl2'){window.injectedGL=(window.injectedGL||0)+1;throw new Error('Injected GPU allocation failure');}
          return fn.call(this,kind,...args);
        };
      }
    },opt);
    await p.goto(origin);
    await p.getByRole('button',{name:'我知道了',exact:true}).click();
    await p.getByRole('button',{name:'进入游戏',exact:true}).click();
    if(!dist)await p.evaluate(async()=>{const {useCareerStore}=await import('/src/store/useCareerStore.ts');window.game=useCareerStore;});
    const test=await task(p);
    assert.deepEqual(errors,[]);
    stamp({name,pass:true,errors,dialogs,...test});
   }catch(e){stamp({name,pass:false,errors,dialogs,error:String(e),body:(await p.locator('body').innerText()).slice(-1800)});}
   finally{await ctx.close();}
 }
 const t=(p,id)=>p.getByTestId(id);
 const click=(p,id)=>t(p,id).click();
 const prepared=async p=>{
   await t(p,'pre-match-bp-stage').waitFor();
   await click(p,'quick-auto-bp-btn');
   if(await t(p,'lock-draft-enter-live-btn').isVisible())await click(p,'lock-draft-enter-live-btn');
   await t(p,'skip-map-btn').waitFor();
 };
 const init=async(p,patch='')=>p.evaluate(async patch=>{
   const m=await import('/src/store/useCareerStore.ts'), store=window.game;
   const storage=await import('/src/store/storage.ts');
   if(patch==='grass') {const r=store.getState().startGrassrootsCareer({name:'Fog Harbor',shortName:'FOG',region:'CN',primaryColor:'#00ccaa',secondaryColor:'#014054'});if(!r.ok)throw Error(r.message);return;}
   store.getState().startNewCareer('xlg','fuzz-local');
   if(!store.getState().getNextUserMatch())store.getState().simulateCurrentRound();
   let s=store.getState();
   if(patch.startsWith('legacy')){
     const snapshot=m.createSnapshotFromState(s);
     const level=patch.split(':')[1];
     delete snapshot.coachOffice;
     for(const team of Object.values(snapshot.teams)){
       delete team.headCoach;
       if(level!=='4.1')delete team.mapAgentPresets;
       if(level==='3.0'||level==='3.6'){delete team.tacticScripts;delete team.reserves;}
     }
     await storage.saveCareerSnapshot(snapshot,true);
     if(!await store.getState().loadCareerFromSlot(s.activeSlotId))throw Error('legacy fixture failed to load');
   }
   s=store.getState();
   if(patch==='academy'){const r=s.academyAction({kind:'scout',region:'CN'});if(!r.ok)throw Error(r.message);
     s=store.getState();s.academyAction({kind:'secondTeam',id:s.youthAcademy.players[0].id});}
   if(patch==='all')store.setState({coachOffice:{...s.coachOffice,enabled:{bp:true,training:true,academy:true,timeout:true}}});
   if(patch==='short'||patch==='dirty'){
     const id=s.userTeamId,team=s.teams[id],p={...team.roster[0]};
     if(patch==='dirty'){delete p.agentPool;delete p.composure;delete p.traits;}
     store.setState({teams:{...s.teams,[id]:{...team,roster:patch==='short'?team.roster.slice(0,4):[p,...team.roster.slice(1)],...(patch==='dirty'?{headCoach:{id:'broken'}}:{})}}});
   }
 },patch);
 const launch=async p=>{
    const id=await p.evaluate(()=>window.game.getState().getNextUserMatch()?.id);
    if(!id)throw Error('No next official fixture');
    // The career shell's direct live nav is historical-only unless there is an actual preparation.
    const row=p.getByTestId('watch-match-btn-'+id).first();
    await row.waitFor({state:'attached'});
    await row.evaluate(x=>x.click());
    return id;
 };
 const map2D=async p=>{
   const c=t(p,'tactical-map-canvas').locator('canvas').first();
   await c.waitFor({timeout:30000});await c.scrollIntoViewIfNeeded();
   await p.waitForFunction(()=>{const c=document.querySelector('canvas[data-map-backend="canvas2d"]');return c&&c.width>64&&c.height>64;});
   return c.evaluate(c=>{
     const d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let n=0;
     for(let i=0;i<d.length;i+=4)if(d[i]+d[i+1]+d[i+2]>85&&d[i+3]>0)n++;
     return +(100*n/(d.length/4)).toFixed(2);
   });
 };
 if(!dist)for(const mobile of [true,false])await run('resume-storage-'+(mobile?390:1440),{mobile,holo:true},async p=>{
   await init(p,'legacy:4.1');
   const id=await launch(p);
   await prepared(p);
   await t(p,'exit-to-career-btn').evaluate(x=>x.click());
   await t(p,'nav-resume-watch-btn').waitFor();
   await p.evaluate(async()=>{
     const store=window.game;
     const {createSnapshotFromState}=await import('/src/store/useCareerStore.ts');
     const {saveCareerSnapshot}=await import('/src/store/storage.ts');
     const saved=structuredClone(createSnapshotFromState(store.getState()));
     for(const key of ['roundHistory','commentaryFeed','heatmapPoints','tacticalMarkers','killFeed','timeoutsLeftA'])delete saved.activeLiveMatch[key];
     for(const player of saved.activeLiveMatch.teamA.roster){delete player.traits;delete player.agentPool}
     await saveCareerSnapshot(saved,true);
     if(!await store.getState().loadCareerFromSlot(saved.slotId))throw Error('合成断点无法载入');
     if(store.getState().activeLiveMatch?.roundHistory!==undefined)throw Error('未使用旧格式断点');
     Object.defineProperty(window,'localStorage',{get(){throw new DOMException('disabled','SecurityError')}});
   });
   await t(p,'nav-resume-watch-btn').evaluate(x=>x.click());
   const pixels=await map2D(p);
   assert(pixels>0);
   if(process.env.SCREENSHOT_DIR)await p.screenshot({path:path.join(process.env.SCREENSHOT_DIR,'career-'+(mobile?390:1440)+'.png')});
   for(let i=0;i<5&&!await t(p,'confirm-match-result').isVisible();i++){
     await t(p,'skip-map-btn').evaluate(x=>x.click());
     await p.waitForFunction(()=>!!document.querySelector('[data-testid=confirm-match-result]')||
       !document.querySelector('[data-testid=skip-progress]'),null,{timeout:180000});
   }
   await click(p,'confirm-match-result');
   await t(p,'confirm-match-result').waitFor({state:'hidden'});
   assert(await p.evaluate(id=>Object.values(window.game.getState().matchReports).some(r=>r.id===id),id));
   return {id,pixels};
 });
 await run('departed-sixth-stale-draft',{},async p=>{
   await init(p);
   await p.evaluate(async()=>{
     const store=window.game,s=store.getState(),m=s.getNextUserMatch();
     const bp=await import('/src/engine/BPEngine.ts'),prep=await import('/src/store/matchPreparation.ts');
     const {liveMatchScope}=await import('/src/store/useCareerStore.ts');
     const side=m.teamAId===s.userTeamId?'A':'B';
     const initial=bp.createInitialBPVetoState({teamA:s.teams[m.teamAId],teamB:s.teams[m.teamBId],userSide:side,bestOf:m.bestOf});
     const final=bp.autoCompleteBPVeto(initial),rows=bp.buildAutoMatchDrafts(final);
     const field=side==='A'?'teamALineup':'teamBLineup';
     rows[0][field]=[...s.teams[s.userTeamId].roster.slice(0,4).map(x=>x.id),'released-sixth'];
     const saved=prep.packPreparation(liveMatchScope(s),m.id,prep.preparationKey(initial,s.phase,s.currentWeek),final,[initial],rows,{},0);
     store.setState({preparation:saved});
   });
   await launch(p);await prepared(p);return {live:true};
 });
 for(const action of ['retry','quick','exit'])await run('injected-tick-'+action,{},async p=>{
   await init(p);
   await p.evaluate(async()=>{
     const {MatchSimulator}=await import('/src/engine/SimulationLoop.ts');
     const step=MatchSimulator.prototype.step;
     MatchSimulator.prototype.step=function(...args){
       if(!window.firedFault){window.firedFault=true;throw Error('Injected simulation tick failure');}
       return step.apply(this,args);
     };
   });
   const id=await launch(p);
   await click(p,'quick-auto-bp-btn');await t(p,'match-recovery').waitFor();
   assert(await p.evaluate(id=>window.game.getState().activeLiveMatch?.matchId===id,id));
   if(action==='retry'){
     await p.getByRole('button',{name:'切 2D 重试'}).click();await t(p,'skip-map-btn').waitFor();
     assert.equal(await t(p,'arena-holo-view').getAttribute('data-mode'),'2d');
     const pixels=await map2D(p);
     assert(pixels>0);
     assert.equal(await t(p,'match-recovery').count(),0);return {resumed:true,pixels};
   }
   await p.getByRole('button',{name:action==='quick'?'改用快算完成本场':'安全返回大厅'}).click();
   await t(p,'match-recovery').waitFor({state:'hidden'});
   const persisted=await p.evaluate(id=>{const s=window.game.getState();return {
     checkpoint:s.activeLiveMatch?.matchId===id,report:Object.values(s.matchReports).some(r=>r.id===id)
   };},id);
   assert.deepEqual(persisted,{checkpoint:action==='exit',report:action==='quick'});return persisted;
 });
 for(const ver of ['3.0','3.6','4.0','4.1'])await run('legacy-shape-'+ver,{},async p=>{
   await init(p,'legacy:'+ver);await launch(p);await prepared(p);return {live:true};
 });
 await run('missing-starter',{},async p=>{await init(p,'short');await launch(p);
    await p.getByRole('status',{name:'开赛阵容检查'}).filter({hasText:'4/5'}).waitFor();return {blocked:true};});
 await run('missing-fields-staff',{},async p=>{await init(p,'dirty');await launch(p);await prepared(p);return {live:true};});
 for(const type of ['grass','academy'])await run('challengers-'+type,{},async p=>{
   await init(p,type);
   if(type==='academy')await click(p,'nav-challengers-tab');
   await click(p,'tier2-watch-match');await prepared(p);return {live:true};
 });
 await run('four-delegations-and-advisor',{},async p=>{
   await init(p,'all');
   await click(p,'secretary-trigger');await t(p,'secretary-sheet').waitFor();
   await launch(p);await prepared(p);return {live:true};
 });
 await run('mobile-holo-throw-fallback',{mobile:true,holo:true,failGL:true,old:true},async p=>{
   await init(p);await launch(p);await prepared(p);
   await p.locator('.holo-unavailable').filter({hasText:'已恢复 2D'}).waitFor();
   const pixels=await map2D(p);assert(pixels>=16);
   assert((await p.evaluate(()=>window.injectedGL))>=1);
   return {pixels};
 });
 if(legacyPath)await run('actual-2024-edg-save',{mobile:true},async p=>{
   await p.locator('button').filter({hasText:'导入存档'}).first().click();
   await p.locator('input[type=file][accept*="json"]').setInputFiles(legacyPath);
   await p.getByRole('button',{name:'校验存档',exact:true}).click();
   await p.getByRole('button',{name:'确认导入并读取',exact:true}).click();
   await t(p,'nav-resume-watch-btn').waitFor();await click(p,'nav-resume-watch-btn');
   const pixels=await map2D(p);assert(pixels>=16);
   await t(p,'skip-round-btn').evaluate(x=>x.click());
   await t(p,'round-badge').filter({hasText:'ROUND 3'}).waitFor();return {pixels,from:2,to:3};
 });
 await run('five-BO3-in-one-tab',{observeCanvas:true},async p=>{
   if(!dist)await init(p);
   const memory=[],session=await p.context().newCDPSession(p);
   for(let i=0;i<5;i++){
     if(i===0)await click(p,'nav-live-match-tab');
     await click(p,'launch-live-match-btn');
     await prepared(p);
     // Wait for canvas allocation before every fast-forward, then verify teardown.
     await click(p,'arena-mode-holo');
     await t(p,'holo-webgl').waitFor({timeout:30000});
     for(let map=0;map<10&&!await t(p,'confirm-match-result').isVisible();map++){
       if(await t(p,'skip-map-btn').isEnabled())await t(p,'skip-map-btn').evaluate(x=>x.click());
       await p.waitForFunction(()=>!!document.querySelector('[data-testid="confirm-match-result"]')||
          !document.querySelector('[data-testid="skip-progress"]'),{}, {timeout:120000});
       const resume=p.getByRole('button',{name:/恢复比赛|确认.*战术/}).first();
       if(await resume.isVisible())await resume.click();
     }
     await p.waitForFunction(()=>!!document.querySelector('[data-testid="confirm-match-result"]'));
     await p.evaluate(()=>{document.querySelector('[data-testid="confirm-match-result"]').click();});
     await p.waitForFunction(()=>document.querySelectorAll('canvas').length===0);
     // Chromium's DevTools console can pin Playwright's clicked DOM nodes.
     // The console/pageerror listeners above have already captured diagnostics.
     await session.send('Runtime.discardConsoleEntries');
     await session.send('HeapProfiler.collectGarbage');
     const heap=await session.send('Runtime.getHeapUsage'), dom=await session.send('Memory.getDOMCounters');
     console.log('BO3 '+(i+1)+'/5 completed; live canvases: '+await p.locator('canvas').count());
     const gl=await p.evaluate(()=>({created:window.webglCanvases.length,lossCalls:window.contextLossCalls,
       detached:window.webglCanvases.filter(r=>r.deref()&&!r.deref().isConnected).length,
       retainedMatchNodes:window.matchNodes.filter(r=>r.deref()&&!r.deref().isConnected).map(r=>r.deref().dataset.testid),
       attachedElements:document.querySelectorAll('*').length}));
     memory.push({heapMiB:+(heap.usedSize/1048576).toFixed(2),nodes:dom.nodes,canvas:await p.locator('canvas').count(),...gl});
     assert.equal(await p.locator('canvas').count(),0);
     assert(memory[memory.length-1].heapMiB<150);
   }
   if(process.env.TEST_HEAP){
     const stream=fs.createWriteStream(process.env.TEST_HEAP);
     session.on('HeapProfiler.addHeapSnapshotChunk',({chunk})=>stream.write(chunk));
     await session.send('HeapProfiler.takeHeapSnapshot',{reportProgress:false});
     await new Promise(resolve=>stream.end(resolve));
   }
   assert(memory.every(row=>row.lossCalls>0));
   assert(memory[4].detached<=memory[0].detached+1);
   assert(memory[4].retainedMatchNodes.length<=memory[0].retainedMatchNodes.length+2,JSON.stringify(memory));
   return {memory,productionAssets:!!dist};
 });
 await browser.close();if(results.some(r=>!r.pass))process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=1;});
