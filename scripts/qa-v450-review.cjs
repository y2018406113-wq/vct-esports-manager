const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const q=path.resolve(process.argv[2]);
const dist=path.join(q,'dist-reviewed');
const prev=path.resolve(q,'../v380-qa');
const native=require(path.join(prev,'arena.cjs'));
const btn=(p,name)=>p.getByRole('button',{name,exact:true});
const open=(browser,width)=>native.open(width===390?{newContext:o=>browser.newContext({...o,hasTouch:true,isMobile:true})}:browser,
  {width,height:width===390?844:800,scale:width===390?2:1,localDist:dist});
const importer=async(p,file)=>{
  await btn(p,'导入存档').click();
  await p.locator('input[type=file][accept*="json"]').setInputFiles(file);
  await btn(p,'校验存档').click();
  await btn(p,'确认导入并读取').click({timeout:90000});
};
async function review(browser,width){
 const {ctx,p,errors}=await open(browser,width);
 try {
  const loads=[];
  p.on('request',r=>{if(/DeepMatchReview.*\.js$/.test(r.url()))loads.push(r.url());});
  await importer(p,path.join(q,'official-live.json'));
  await btn(p,'最近战报').click({timeout:60000});
  assert.equal(loads.length,0);
  const dialog=p.getByRole('dialog',{name:'比赛战报'});
  let dlg=dialog;
  if(!await dlg.count())dlg=p.locator('.report-dialog');
  await btn(p,'深度复盘').click();
  const main=p.getByTestId('deep-match-review');
  await main.waitFor();
  assert.equal(loads.length,1);
  const chart=main.locator('.deep-chart'),map=main.locator('.deep-map'),radar=main.locator('.deep-radar');
  await chart.waitFor();await map.waitFor();await radar.waitFor();
  const mapBytes=await p.evaluate(async()=>{
   const href=document.querySelector('.deep-map image')?.getAttribute('href');
   if(!href)return 0;
   const r=await fetch(href);return r.ok?(await r.arrayBuffer()).byteLength:0;
  });
  assert(mapBytes>100);
  const event=main.locator('.deep-filters select').nth(0);
  await event.selectOption('death');
  await main.locator('.deep-filters select').nth(1).selectOption('A');
  await main.locator('.deep-filters select').nth(2).selectOption('all');
  assert((await map.locator('circle').count())>0);
  await main.getByLabel('雷达图选手',{exact:true}).selectOption({index:1});
  assert((await radar.getAttribute('aria-label')).includes('六维'));
  const geo=await p.evaluate(()=>{
   const d=document.querySelector('.report-dialog');
   const nav=document.querySelector('.circuit-links');
   const nodes=[...nav.children].filter(e=>e.getBoundingClientRect().width>0);
   const mid=nodes.map(e=>{const r=e.getBoundingClientRect();return r.y+r.height/2;});
   const s=document.querySelector('.secretary-trigger')?.getBoundingClientRect(), b=nav.getBoundingClientRect();
   const overlap=s?Math.max(0,Math.min(s.right,b.right)-Math.max(s.left,b.left))*Math.max(0,Math.min(s.bottom,b.bottom)-Math.max(s.top,b.top)):0;
   return {overflow:document.documentElement.scrollWidth-innerWidth,dialog:d.scrollWidth-d.clientWidth,nav:Math.max(...mid)-Math.min(...mid),overlap};
  });
  assert(geo.overflow<=1&&geo.dialog<=1&&geo.nav<=3&&geo.overlap===0,JSON.stringify(geo));
  await (width===390?main.getByRole('region',{name:'选手六维表现'}):main.locator('header')).evaluate(e=>{
    const d=e.closest('dialog');
    if(d)d.scrollTop+=e.getBoundingClientRect().top-d.getBoundingClientRect().top-14;
  });
  await p.screenshot({path:path.join(q,'review-'+width+'.png'),animations:'disabled'});
  await btn(p,'去安排训练').click();
  await p.getByRole('button',{name:'专项练图 / 约训练赛'}).waitFor();
  assert.equal(await p.getByRole('button',{name:'专项练图 / 约训练赛'}).getAttribute('aria-expanded'),'true');
  assert.deepEqual(errors,[]);
  return {width,lazy:loads.length,hasEconomy:true,hasPositions:true,radar:true,geo,errors};
 }finally{await ctx.close();}
}
async function long(browser){
 const {ctx,p,errors}=await open(browser,1280);p.setDefaultTimeout(60000);
 const input='C:/Users/y2018/AppData/Local/Temp/v500-9245513/final-ui2090.json';
 try {
   await importer(p,input);
   await p.getByText(/2090 赛季结束/).first().waitFor();
   await btn(p,'导出存档').first().click();
   const dlg=p.getByRole('dialog').last();
   const download=p.waitForEvent('download',{timeout:90000});
   await dlg.getByRole('button',{name:/下载/}).first().click();
   const saved=path.join(q,'roundtrip-2090.json');await (await download).saveAs(saved);
   const sum=f=>crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
   const unpack=f=>JSON.parse(require('node:zlib').inflateRawSync(Buffer.from(JSON.parse(fs.readFileSync(f,'utf8')).data,'base64')));
   const before=unpack(input),after=unpack(saved);
   assert.equal(after.seasonYear,before.seasonYear);
   assert.deepEqual(after.matchReports,before.matchReports);
   assert.deepEqual(after.teams,before.teams);
   const inputBytes=fs.statSync(input).size,outputBytes=fs.statSync(saved).size;
   assert(Math.abs(outputBytes-inputBytes)<inputBytes*.001);
   assert.deepEqual(errors,[]);
   return {year:2090,inputBytes:fs.statSync(input).size,outputBytes:fs.statSync(saved).size,sha256:sum(saved),reports:Object.keys(after.matchReports).length,historyIdentical:true,errors};
 }finally{await ctx.close();}
}
async function old(browser){
 const {ctx,p,errors}=await open(browser,390);
 try{
   await importer(p,path.join(prev,'final-44b23be','legacy-2024-edg-pre-rotation.json'));
   await p.getByTestId('career-checkpoint').waitFor();
   assert.match(await p.getByTestId('career-checkpoint').innerText(),/第 2 回合/);
   await p.getByTestId('nav-resume-watch-btn').click();
   await p.getByTestId('skip-round-btn').evaluate(x=>x.click());
   await p.waitForFunction(()=>document.querySelector('[data-testid=round-badge]')?.textContent.includes('ROUND 3'));
   assert.deepEqual(errors,[]);
   return {year:2024,resumed:'R2→R3',errors};
 }finally{await ctx.close();}
}
(async()=>{
 const b=await native.edge();
 try {
   const result=process.argv[3]==='long'?await long(b):process.argv[3]==='old'?await old(b):[await review(b,1280),await review(b,390)];
   fs.writeFileSync(path.join(q,'browser-'+(process.argv[3]??'deep')+'.json'),JSON.stringify(result,null,2));
   console.log(JSON.stringify(result));
 }finally{await b.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
