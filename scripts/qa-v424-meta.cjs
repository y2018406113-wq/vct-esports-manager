const assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const edge=()=>chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_EXECUTABLE||undefined});
const url='http://127.0.0.1:43841';
const t=(p,id)=>p.getByTestId(id), btn=(p,name)=>p.getByRole('button',{name,exact:true});
(async()=>{
 const {createServer}=await import(require('node:url').pathToFileURL(require.resolve('vite',{paths:[process.cwd()]})).href);
 // Mount the production BP component with the authentic 2026 SEN roster and
 // an explicit Abyss-enabled pool. The Kickoff fixture's real pool differs.
 const fs=require('node:fs'),html='qa-v424-meta-fixture.html',js='qa-v424-meta-fixture.mjs';
 fs.writeFileSync(html,'<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><div id="root"></div><script type="module" src="/'+js+'"></script>',{flag:'wx'});
 let server,browser,wroteModule=false;
 try {
 fs.writeFileSync(js,`
 import React from 'react';
 import {createRoot} from 'react-dom/client';
 import {PreMatchBPStage} from '/src/components/bp/PreMatchBPStage.tsx';
 import {useCareerStore} from '/src/store/useCareerStore.ts';
 import '/src/index.css';
 const get=useCareerStore.getState;
 get().startNewCareer('hist-2026:sen','hist-2026:sen:career:v424-qa');
 const a=get().teams['hist-2026:sen'], b=get().teams['hist-2026:g2'];
 createRoot(document.querySelector('#root')).render(React.createElement(PreMatchBPStage,{
   isCareerMatch:true,matchId:'qa-v424-abyss',userSide:'A',bestOf:3,
   teamA:{...a,mapMastery:{...a.mapMastery,abyss:0}},teamB:b,
   mapPool:['abyss','ascent','bind','split','lotus','haven','icebox'],onComplete:()=>{}
 }));
 `,{flag:'wx'});
 wroteModule=true;
 server=await createServer({root:process.cwd(),server:{host:'127.0.0.1',port:43841,strictPort:true}});
 await server.listen();
  browser=await edge();
  for(const width of [1280,390]){
   const ctx=await browser.newContext({viewport:{width,height:width===390?844:800},hasTouch:width===390,isMobile:width===390,deviceScaleFactor:width===390?3:1});
   await ctx.route('**/*',r=>new URL(r.request().url()).origin===url?r.continue():r.fulfill({contentType:'application/javascript',body:''}));
   const p=await ctx.newPage(),errors=[];
   p.setDefaultTimeout(12000);
   p.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
   p.on('pageerror',e=>errors.push(e.message));
   await p.goto(url+'/'+html);
   await t(p,'pre-match-bp-stage').waitFor();
   let picked=false;
   for(let i=0;i<16;i++){
    const state=await p.waitForFunction(m=>{
     const q=id=>document.querySelector('[data-testid="'+id+'"]');
     if(q('draft-map-tab-0'))return 'ready';
     if(m&&q('auto-to-draft'))return 'auto-to-draft';
     if(q('goto-agent-draft-btn'))return 'goto-agent-draft-btn';
     if(q('bp-side-attack'))return 'bp-side-attack';
     const target=q('bp-map-action-abyss');
     if(target&&!target.disabled&&target.getAttribute('aria-label')?.startsWith('选出'))return 'bp-map-action-abyss';
     const alt=document.querySelector('[data-testid^=bp-map-action-]:enabled:not([data-testid=bp-map-action-abyss])');
     return alt?.dataset.testid??'';
    },picked);
    const step=await state.jsonValue();
    if(step==='ready')break;
    console.log('BP',step);
    if(step==='goto-agent-draft-btn'){await t(p,'draft-map-tab-0').waitFor();break;}
    await t(p,step).click();
    if(step==='bp-map-action-abyss')picked=true;
   }
   const tabs=p.locator('[data-testid^=draft-map-tab-]');
   await tabs.filter({hasText:'幽邃地窟'}).click();
   const fit=t(p,'vct-meta-draft'), advisor=t(p,'advisor-match-map');
   const read=()=>p.locator('[data-testid^=draft-player-slot-]').evaluateAll(els=>els.map(e=>e.dataset.agentId));
   const before=await fit.innerText();
   const expected=(await t(p,'advisor-map-agents').getAttribute('data-agent-ids')).split(' ').sort();
   assert.deepEqual(expected,['astra','cypher','omen','sova','yoru']);
   assert.match(before,/当前阵容契合度 90\/100/);
   assert.match(before,/建议体系「双烟控窄口」满配 100\/100/);
   await btn(advisor,'一键采纳本图建议').click();
   const matches=async()=>{
    assert.deepEqual((await read()).sort(),expected);
    assert.match(await fit.innerText(),/当前阵容契合度 100\/100/);
    assert.match(await t(p,'pre-match-bp-stage').innerText(),/磨合惩罚 -6%/);
   };
   await matches();
   await btn(p,'按本图 VCT 体系一键推荐').click();
   await matches();
   assert.deepEqual(errors,[]);
   console.log(JSON.stringify({width,before,after:await fit.innerText(),agents:await read(),errors}));
   await ctx.close();
  }
 }finally{if(browser)await browser.close();if(server)await server.close();if(wroteModule)fs.unlinkSync(js);fs.unlinkSync(html);}
})().catch(e=>{console.error(e);process.exitCode=1;});
