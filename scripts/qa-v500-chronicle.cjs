const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),zlib=require('node:zlib');
const q=path.resolve(process.argv[2]),dist=path.join(q,'dist-final'),prev=path.resolve(q,'../v380-qa');
const native=require(path.join(prev,'arena.cjs'));
const b=(p,n)=>p.getByRole('button',{name:n,exact:typeof n==='string'});
const backup='C:/Users/y2018/AppData/Local/Temp/v500-9245513/final-ui2090.json';
async function open(browser,width){
 const proxy={newContext:o=>browser.newContext({...o,hasTouch:width===390,isMobile:width===390,acceptDownloads:true})};
 return native.open(proxy,{width,height:width===390?844:800,scale:width===390?2:1,localDist:dist});
}
async function load(p,file){
 await b(p,'导入存档').click();
 await p.locator('input[type=file][accept*="json"]').setInputFiles(file);
 await b(p,'校验存档').click();
 await b(p,'确认导入并读取').click({timeout:90000});
}
const book=(p)=>p.getByRole('dialog',{name:'王朝编年史'});
async function enter(p){
 await b(p,'打开王朝编年史 · 宿敌与传奇').click({timeout:60000});
 const d=book(p);await d.waitFor();return d;
}
async function saveOut(p,name){
 await b(p,'导出存档').first().click();
 const dl=p.waitForEvent('download',{timeout:90000});
 await p.getByRole('dialog').last().getByRole('button',{name:/下载/}).first().click();
 await (await dl).saveAs(name);
}
const unpack=f=>JSON.parse(zlib.inflateRawSync(Buffer.from(JSON.parse(fs.readFileSync(f,'utf8')).data,'base64')));
async function geo(p){
 return p.evaluate(()=>{
  const d=document.querySelector('.chronicle-dialog'),nav=document.querySelector('.circuit-links');
  const y=[...nav.children].map(e=>{const r=e.getBoundingClientRect();return r.y+r.height/2;});
  const a=document.querySelector('.secretary-trigger')?.getBoundingClientRect(),bb=nav.getBoundingClientRect();
  const get=()=>Math.max(0,Math.min(a.right,bb.right)-Math.max(a.left,bb.left))*Math.max(0,Math.min(a.bottom,bb.bottom)-Math.max(a.top,bb.top));
  return {page:document.documentElement.scrollWidth-innerWidth,dialog:d.scrollWidth-d.clientWidth,nav:Math.max(...y)-Math.min(...y),overlap:a?get():0};
 });
}
async function scenario(browser,width){
 const {ctx,p,errors}=await open(browser,width);p.setDefaultTimeout(60000);
 const requests=[];
 ctx.on('request',r=>{if(/\/DynastyChronicle-[^.]+\.js$/.test(r.url()))requests.push(r.url());});
 try{
   await load(p,backup);
   await p.getByText(/2090 赛季结束/).first().waitFor();
   assert.equal(requests.length,0);
   const t=Date.now(), d=await enter(p), ms=Date.now()-t;
   assert.equal(requests.length,1);
   assert.match(await d.innerText(),/822/);
   assert.match(await d.innerText(),/2026—2090/);
   const year=d.getByLabel('回看赛季');
   assert.equal(await year.locator('option').count(),65);
   await year.selectOption('2026');await d.getByRole('heading',{name:/2026 年/}).waitFor();
   const layout=await geo(p);assert.deepEqual(layout,{page:0,dialog:0,nav:0,overlap:0});
   if(width===1280)await p.screenshot({path:path.join(q,'chronicle-desktop.png'),animations:'disabled'});
   await d.getByRole('button',{name:'动态宿敌',exact:true}).click();
   const select=d.getByLabel('对手档案');await select.waitFor();
   assert((await select.locator('option').count())>=8);
   const rivalry=(await d.locator('.chronicle-rival header').innerText()).replace(/\s+/g,' ');
   await d.getByRole('button',{name:'收藏高光',exact:true}).first().click();
   await d.getByRole('button',{name:'取消收藏',exact:true}).first().waitFor();
   const rivalryFit=await geo(p);assert.deepEqual(rivalryFit,{page:0,dialog:0,nav:0,overlap:0});
   if(width===390)await p.screenshot({path:path.join(q,'rival-mobile.png'),animations:'disabled'});
   await d.getByRole('button',{name:'传奇致敬',exact:true}).click();
   const a=d.getByLabel('退役选手',{exact:true});await a.waitFor();
   const immortal=(await a.locator('option').first().innerText()).split(' · ')[0];
   await d.getByLabel('纪念号码').fill('07');
   await d.getByRole('button',{name:'点亮传奇致敬'}).click();
   const jersey=d.locator('.chronicle-jersey');await jersey.getByText(immortal,{exact:true}).waitFor();
   await d.getByRole('button',{name:'关闭王朝编年史'}).click();
   const result={width,layout,rivalryFit,rivalry,immortal,ms,errors};
   if(width===1280){
     const file=path.join(q,'chronicle-2090-export.json');
     await saveOut(p,file);
     const old=unpack(backup),newest=unpack(file);
     assert.deepEqual(old.matchReports,newest.matchReports);
     assert.deepEqual(old.teams,newest.teams);
     assert.equal(newest.chronicleMarks.tributes.length,1);
     assert.equal(newest.chronicleMarks.highlights.length,1);
     const bytes=fs.statSync(file).size,delta=bytes-fs.statSync(backup).size;
     assert(bytes<20*1024*1024&&Math.abs(delta)<10000);
     result.export={reports:Object.keys(newest.matchReports).length,bytes,delta,marks:newest.chronicleMarks};
     await ctx.close();
     const clean=await open(browser,width);
     try{
       await load(clean.p,file);
       await clean.p.getByText(/2090 赛季结束/).first().waitFor({timeout:75000});
       const fresh=await enter(clean.p);
       await fresh.getByRole('button',{name:'传奇致敬',exact:true}).click();
       await fresh.locator('.chronicle-jersey').getByText(immortal,{exact:true}).waitFor();
       await fresh.getByRole('button',{name:'查看战报',exact:true}).first().click();
       await clean.p.locator('.report-dialog').waitFor();
       assert.deepEqual(clean.errors,[]);
       result.reimported=true;
     }finally{await clean.ctx.close()}
   }
   assert.deepEqual(errors,[]);
   return result;
 }finally{await ctx.close();}
}
async function legacy(browser){
 const {ctx,p,errors}=await open(browser,390);
 try{
   await load(p,path.join(prev,'final-44b23be','legacy-2024-edg-pre-rotation.json'));
   await p.getByTestId('career-checkpoint').waitFor();
   assert.match(await p.getByTestId('career-checkpoint').innerText(),/第 2 回合/);
   const d=await enter(p);
   assert.match(await d.innerText(),/未记录|未找到|尚无/);
   await d.getByRole('button',{name:'关闭王朝编年史'}).click();
   await p.getByTestId('nav-resume-watch-btn').click();
   await p.getByTestId('skip-round-btn').evaluate(x=>x.click());
   await p.waitForFunction(()=>document.querySelector('[data-testid=round-badge]')?.textContent.includes('ROUND 3'));
   assert.deepEqual(errors,[]);
   return {year:2024,continued:'R2→R3',errors};
 }finally{await ctx.close();}
}
(async()=>{const browser=await native.edge(),m=process.argv[3]??'desktop';try{
 const r=m==='legacy'?await legacy(browser):await scenario(browser,m==='mobile'?390:1280);
 fs.writeFileSync(path.join(q,m+'.json'),JSON.stringify(r,null,2));console.log(JSON.stringify(r));
}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});
