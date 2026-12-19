const fs=require('node:fs'),path=require('node:path'),z=require('node:zlib'),assert=require('node:assert/strict'),http=require('node:http');
const [dir,mode='ui',dist='dist']=process.argv.slice(2), q=path.resolve(dir),root=path.resolve(dist);
const {chromium}=require(path.join(q,'node_modules/playwright-core')),{PNG}=require(path.join(q,'node_modules/pngjs'));
const file=url=>path.resolve(root,url.replace(/^\/vct-esports-manager\//,'').split('?')[0]||'index.html');
const server=http.createServer((req,res)=>{
 const f=file(req.url);
 if(!f.startsWith(root+path.sep)||!fs.existsSync(f)||!fs.statSync(f).isFile()){res.writeHead(404);res.end();return}
 const type={js:'application/javascript',css:'text/css',html:'text/html',png:'image/png',svg:'image/svg+xml',woff2:'font/woff2',webp:'image/webp',json:'application/json'}[f.split('.').at(-1)]||'application/octet-stream';
 res.writeHead(200,{'Content-Type':type,'Content-Encoding':'gzip','Cache-Control':'no-store'});res.end(z.gzipSync(fs.readFileSync(f)));
});
const b=(p,name)=>p.getByRole('button',{name,exact:typeof name==='string'}),t=(p,id)=>p.getByTestId(id);
let browser,p,errors,loads;
const out=(...x)=>console.log(JSON.stringify(x));
async function first(width){
 const ctx=await browser.newContext({viewport:{width,height:width===390?844:800},hasTouch:width===390,isMobile:width===390,deviceScaleFactor:width===390?2:1,acceptDownloads:true});
 p=await ctx.newPage();errors=[];loads=new Set();
 p.setDefaultTimeout(20000);
 p.on('pageerror',e=>errors.push(e.message));p.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
 p.on('response',r=>{if(r.status()>=400)errors.push([r.status(),r.url()]);const u=new URL(r.url());if(u.hostname==='127.0.0.1'&&u.pathname.endsWith('.js'))loads.add(file(u.pathname))});
 await ctx.route('https://**',r=>r.fulfill({status:200,contentType:'application/javascript',body:''}));
 await p.addInitScript(()=>{window.lt=[];new PerformanceObserver(l=>window.lt.push(...l.getEntries().map(e=>[Math.round(e.startTime),e.duration]))).observe({entryTypes:['longtask']})});
 await p.goto('http://127.0.0.1:'+server.address().port+'/vct-esports-manager/');
 await p.locator('.career-start').waitFor();await p.waitForTimeout(600);
 const gzip=[...loads].map(f=>[path.basename(f),z.gzipSync(fs.readFileSync(f)).length]);
 const sum=gzip.reduce((s,r)=>s+r[1],0);out('first',width,gzip,sum,await p.evaluate(()=>lt));assert(sum<=600000);
 const click=await p.evaluate(()=>performance.now());
 for(let i=0;i<3;i++){
  const entry=p.locator('dialog[open]').getByRole('button',{name:/^(进入游戏|我知道了)$/}).last();
  if(await entry.isVisible()){await entry.click();await p.waitForTimeout(150)}
 }
 await b(p,'2024').click();await p.waitForTimeout(300);
 out('interaction',await p.evaluate(n=>lt.filter(e=>e[0]>=n),click));
 assert.equal(await p.locator('.read-save').count(),0);
 return ctx;
}
async function geo(label,selector){
 if(selector)await selector.scrollIntoViewIfNeeded();
 await p.waitForTimeout(230);
 const g=await p.evaluate(()=>{
  const rect=e=>e.getBoundingClientRect();
  const nav=[...document.querySelectorAll('.circuit-links > *')].map(rect).filter(r=>r.width).map(r=>r.y+r.height/2);
  const d=document.querySelector('dialog[open]'),s=document.querySelector('.secretary-trigger')?.getBoundingClientRect();
  const overlaps=s?[...document.querySelectorAll('button:not(.secretary-trigger),select,input,.circuit-links')].filter(e=>{
   if(d&&!d.contains(e))return false;
   const r=rect(e),clip=e.closest('.circuit-links')?.getBoundingClientRect();
   const l=Math.max(s.left,r.left,clip?.left??0),h=Math.min(s.right,r.right,clip?.right??innerWidth);
   return h>l&&Math.min(s.bottom,r.bottom)>Math.max(s.top,r.top)
  }).map(e=>e.innerText||e.tagName):[];
  return {width:innerWidth,overflow:document.documentElement.scrollWidth-innerWidth,dialog:d?d.scrollWidth-d.clientWidth:0,nav:nav.length?Math.max(...nav)-Math.min(...nav):null,overlaps};
 });
 out(label,g,errors);assert(g.overflow===0&&g.dialog===0&&g.nav<=1&&!g.overlaps.length);assert.deepEqual(errors,[]);
}
async function restore(name){
 await b(p,'导入存档').click();await p.locator('input[type=file][accept*="json"]').setInputFiles(path.join(q,name+'.json'));
 await b(p,'校验存档').click();await b(p,'确认导入并读取').click({timeout:90000});
 await t(p,'nav-coach-office').waitFor({timeout:90000});
}
async function pixels(id,locator){
 await locator.waitFor();await locator.scrollIntoViewIfNeeded();await p.waitForTimeout(1300);
 const shot=await locator.screenshot({animations:'disabled'});fs.writeFileSync(path.join(q,id+'.png'),shot);
 const {data,width,height}=PNG.sync.read(shot);let sum=0,sq=0,n=0;const counts=new Map();
 for(let i=0;i<data.length;i+=16){
  const v=data[i]*.3+data[i+1]*.59+data[i+2]*.11;sum+=v;sq+=v*v;n++;
  const k=data.readUInt32BE(i);counts.set(k,(counts.get(k)||0)+1);
 }
 const variance=sq/n-(sum/n)**2,ratio=1-Math.max(...Array.from(counts.values()).sort((a,b)=>b-a).slice(0,1))/n;
 out(id,width,height,variance,ratio);assert(variance>50&&ratio>.20);
}
async function ui(w){
 const ctx=await first(w);await restore('legacy2024');
 await geo('大厅',t(p,'nav-coach-office'));
 await b(p,'我队阵容').first().click();
 const meter=t(p,'lineup-cohesion').filter({visible:true}).first();
 await geo('我队阵容',meter);out('首发默契',await meter.innerText());
 assert((await meter.innerText()).includes('更衣室默契'));
 await p.keyboard.press('Escape');await t(p,'nav-coach-office').click();
 const panel=t(p,'manager-decisions');await panel.waitFor();await geo('抉择',panel);
 if(w===390){await panel.evaluate(e=>e.scrollIntoView({block:'center'}));await p.waitForTimeout(300);await p.screenshot({path:path.join(q,'decision.png'),animations:'disabled'})}
 await panel.getByText(/单谈 ·/).click();await panel.getByText(/亲自决定/).waitFor();await panel.getByRole('switch').click();
 await b(p,'战术地图').click();await b(p,'职业训练赛与战术实验中心').click();await t(p,'scrim-lab').waitFor();
 await geo('训练赛',t(p,'scrim-lab').getByTestId('lineup-cohesion'));
 await b(p,'生涯大厅').click();
 if(!await b(p,'执教下一场').first().isVisible())await b(p,'模拟当前轮').first().click();
 await b(p,'执教下一场').first().click();await t(p,'quick-auto-bp-btn').waitFor();
 await geo('赛前',meter);assert((await meter.innerText()).includes('更衣室默契'));
 await t(p,'quick-auto-bp-btn').click();
 await t(p,'request-timeout-btn').waitFor({timeout:45000});await geo('实况',t(p,'request-timeout-btn'));
 if(w===390){
  for(const [id,test] of [['2d','tactical-map-canvas'],['holo','holo-webgl'],['2d','tactical-map-canvas']]){
   await t(p,'arena-mode-'+id).click();
   await pixels(id+'-'+Date.now(),test==='holo-webgl'?t(p,test):t(p,test).locator('canvas').first());
   await geo(id,t(p,'arena-mode-'+id));
  }
 }
 for(let i=0;i<5;i++){await t(p,'skip-round-btn').click();await p.waitForTimeout(180);await t(p,'skip-progress').waitFor({state:'hidden',timeout:30000})}
 await t(p,'request-timeout-btn').click();const modal=t(p,'tactical-timeout-modal');await modal.waitFor();await geo('教练板',modal);
 out('board',await modal.innerText());assert.equal(await modal.locator('[data-testid^=timeout-buff-]').count(),3);
 if(w===1280)await p.screenshot({path:path.join(q,'timeout.png'),animations:'disabled'});
 await t(p,'timeout-cancel').click();await t(p,'request-timeout-btn').click();
 await t(p,'timeout-buff-CLUTCH_COMPOSURE').click();await p.locator('[data-testid^=timeout-buff-badge-]').first().waitFor();
 await geo('执行中',t(p,'request-timeout-btn'));await ctx.close();
}
async function review(w){
 const ctx=await first(w);
 await restore('official-live');
 await b(p,'最近战报').click();assert(![...loads].some(f=>f.includes('DeepMatchReview')));
 await b(p,'深度复盘').click();
 const card=p.getByRole('region',{name:'战术暂停复盘'});
 await card.waitFor();
 const text=await card.innerText();out('实况复盘',text);
 assert(text.includes('提速爆弹执行')&&text.includes('无样本')&&text.includes('/3'));
 await geo('复盘',card);await p.getByLabel('复盘地图').selectOption({index:1});
 assert((await card.innerText()).includes('没有可核实的暂停记录'));
 await ctx.close();
}
async function long(name){
 const ctx=await first(1280);p.setDefaultTimeout(90000);await restore(name);
 const end=p.getByText(/2090 赛季结束/).first();await end.waitFor({timeout:90000});
 await p.reload();await b(p,'读取').first().click();await end.waitFor({timeout:90000});await geo('2090重载',end);
 await b(p,'打开王朝编年史 · 宿敌与传奇').click();const book=p.getByRole('dialog',{name:'王朝编年史'});
 await b(book,'动态宿敌').click();await b(book,'查看战报').first().click();await p.locator('.report-dialog').waitFor();
 await b(p,'深度复盘').click();await t(p,'deep-match-review').waitFor();await geo('2090复盘',t(p,'deep-match-review'));
 await p.keyboard.press('Escape');await p.waitForTimeout(300);if(await book.isVisible())await b(book,'关闭王朝编年史').click();
 await b(p,'导出存档').first().click();const download=p.waitForEvent('download',{timeout:90000});
 await p.getByRole('dialog').last().getByRole('button',{name:/下载/}).first().click();
 const f=path.join(q,name+'-export.json');await (await download).saveAs(f);
 const unpack=file=>JSON.parse(z.inflateRawSync(Buffer.from(JSON.parse(fs.readFileSync(file,'utf8')).data,'base64')));
 const s=unpack(f),before=unpack(path.join(q,name+'.json'));assert.deepEqual(s.matchReports,before.matchReports);
 out('战报一致',name,Object.keys(s.matchReports).length,fs.statSync(f).size);assert(fs.statSync(f).size<20*1024*1024);
 await p.keyboard.press('Escape');await b(p,/^进入休赛期/).first().click();await p.waitForTimeout(500);
 if(await t(p,'confirm-season-advance').isVisible())await t(p,'confirm-season-advance').click();
 await b(p,'开始 2091 赛季').click();await b(p,'确认开打').click();await t(p,'nav-coach-office').waitFor();
 await b(p,'一键完成启点赛').first().click();
 await b(p,'一键完成启点赛').first().waitFor({state:'hidden',timeout:60000});
 await geo('2091续玩',t(p,'nav-coach-office'));out('2091', (await p.locator('body').innerText()).slice(0,340));await ctx.close();
}
(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 try{
  browser=await chromium.launch({channel:'msedge',headless:true,args:['--disable-sync','--no-first-run','--disable-background-networking','--enable-unsafe-swiftshader','--use-angle=swiftshader','--no-proxy-server']});
  if(mode==='perf')for(let i=0;i<5;i++){const c=await first(390);await c.close()}
  else if(mode==='review')for(const w of [1280,390])await review(w);
  else if(mode.endsWith('2090'))await long(mode);
  else for(const w of mode==='ui'?[1280,390]:[+mode])await ui(w);
 }catch(e){console.error(e,errors);if(p&&!p.isClosed()){console.error((await p.locator('body').innerText()).slice(0,1400));await p.screenshot({path:path.join(q,'failure-'+mode+'.png')})}process.exitCode=1}
 finally{await browser?.close();server.close()}
})();
