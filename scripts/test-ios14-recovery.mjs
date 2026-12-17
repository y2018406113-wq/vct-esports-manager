// Exercises deployed bytes with missing iOS 14 features. A current browser
// with removed APIs is a regression test, not a claim of physical Safari 14.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import postcss from 'postcss';
const {chromium,webkit}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE||'playwright');
const old=process.env.BASELINE_DIST, fixture=process.env.OLD_SAVE;
const dist=path.resolve('dist'), origin='http://127.0.0.1:43805';
const browser=await (process.env.USE_WEBKIT ? webkit.launch() : chromium.launch({executablePath:process.env.BROWSER_PATH,
  args:['--disable-background-networking','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']}));
const phone='Mozilla/5.0 (iPhone; CPU iPhone OS 14_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/14.0 Mobile/15E148 Safari/604.1 Quark/6.0.0';
const validRoot=(p)=>p.getByRole('button',{name:'我知道了',exact:true}).waitFor();
const htmlCode=n=>n.endsWith('.html')?'text/html':n.endsWith('.js')?'text/javascript':n.endsWith('.css')?'text/css':undefined;
const proof={};

function missingApis() {
  for (const m of ['at','toSorted','toReversed','findLast','findLastIndex']) delete Array.prototype[m];
  delete String.prototype.at;
  delete Object.hasOwn;
  delete Intl.DisplayNames;
  delete window.structuredClone;
  if(window.Crypto) delete Crypto.prototype.randomUUID;
  if(window.HTMLDialogElement) {
    delete HTMLDialogElement.prototype.showModal;
    delete HTMLDialogElement.prototype.close;
  }
  delete window.CSSLayerBlockRule;
}

async function scenario(mode,run){
  const base=mode==='baseline'?path.resolve(old):dist;
  const ctx=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true,deviceScaleFactor:3,
    userAgent:phone,locale:'zh-CN',acceptDownloads:true});
  const calls={reloads:0,entry:0,chunk:0,errors:[],renderer:[]};
  try {
    await ctx.addInitScript(missingApis);
    if(mode==='save'&&fixture) {
      const data=JSON.parse(await fs.readFile(fixture,'utf8'));
      await ctx.addInitScript(row=>{
        const snapshot=row.snapshot||row;
        window.localStorage.setItem('vct_history_v4_save_'+snapshot.slotId,JSON.stringify({...snapshot,updatedAt:'2000-01-01T00:00:00.000Z'}));
        const req=window.indexedDB.open('vct_esports_manager_db_history_v4',1);
        req.onupgradeneeded=()=>req.result.createObjectStore('career_saves',{keyPath:'slotId'});
        req.onsuccess=()=>{
          const tx=req.result.transaction('career_saves','readwrite');
          tx.objectStore('career_saves').put(snapshot);
          tx.oncomplete=()=>{req.result.close();window.qaSeededSave=true;};
        };
      },data);
    }
    await ctx.route('**/*',async route=>{
      const u=new URL(route.request().url());
      if(u.hostname==='events.vercount.one')return route.fulfill({contentType:'text/javascript',body:''});
      if(u.origin!==origin)return route.abort();
      const n=decodeURIComponent(u.pathname.slice(1))||'index.html';
      const file=path.resolve(base,n);
      if(!file.startsWith(base+path.sep))return route.abort();
      if(n==='index.html'&&u.searchParams.has('__vct_recover'))calls.reloads++;
      if(/\/index-.*\.js$/.test(n)) {
        calls.entry++;
        if(mode==='404-once'&&calls.entry===1||mode==='404-always')return route.fulfill({status:404,body:'missing'});
        if(mode==='timeout')return route.fulfill({contentType:'text/javascript',body:'// Non-starting module fixture'});
        if(mode==='script'||mode==='save')return route.fulfill({contentType:'text/javascript',
          body:'throw new Error("iOS startup diagnostic");\n'+await fs.readFile(file,'utf8')});
        if(mode==='boundary') {
          const js=await fs.readFile(file,'utf8');
          const boundary=js.lastIndexOf('getDerivedStateFromError');
          assert(boundary>=0,'React boundary not found');
          const segment=js.slice(boundary,boundary+560);
          // Inject into App's React child; the entry script and guard still run.
          const app=segment.match(/children:\[\(0,[$\w]+\.jsx\)\(([$\w]+),\{\}\)/);
          assert(app,'App child not found');
          const patch=segment.replace(app[0],app[0].replace('('+app[1]+',{})','(function(){throw new Error("React diagnostic render")},{})'));
          assert.notEqual(segment,patch);
          return route.fulfill({contentType:'text/javascript',body:js.slice(0,boundary)+patch+js.slice(boundary+560)});
        }
      }
      if(/TransferHub-.*\.js$/.test(n)&&mode==='chunk') {
        calls.chunk++;
        return route.fulfill({status:404,body:'missing lazy chunk'});
      }
      if(/\b(?:HoloMap|TacticalMap|WebGLRenderer|WebGPURenderer)-.*\.js$/.test(n))calls.renderer.push(n);
      if(/\/index-[^/]+\.css$/.test(n)&&!n.includes('.ios14-')&&mode!=='baseline') {
        const css=postcss.parse(await fs.readFile(file,'utf8'));
        css.walkAtRules('layer',r=>r.remove());
        return route.fulfill({contentType:'text/css',body:css.toString()});
      }
      try {
        return await route.fulfill({path:file,contentType:htmlCode(n)});
      } catch {return route.fulfill({status:404,body:'test asset unavailable'});}
    });
    const p=await ctx.newPage();
    p.setDefaultTimeout(16500);
    p.on('pageerror',e=>calls.errors.push(e.message));
    await p.goto(origin);
    await run(p,calls);
    proof[mode]=calls;
    console.log('PASS '+mode+' '+JSON.stringify(calls));
  }finally{await ctx.close();}
}
const dismiss=async p=>{
 await validRoot(p);
 await p.getByRole('button',{name:'我知道了',exact:true}).tap();
 await p.getByRole('button',{name:'进入游戏',exact:true}).tap();
};
const card=async(p,query)=>{
 const main=p.getByRole('main',{name:'游戏暂时没有打开'});
 await main.waitFor();
 if(query)assert.match(await p.locator('#startup-error').textContent(),query);
 assert.match(await p.locator('#startup-error').textContent(),/iPhone OS 14_0/);
 assert(await main.getByRole('button',{name:'安全导出旧档'}).isVisible());
 assert(await main.getByRole('link',{name:'强制刷新恢复'}).isVisible());
 assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),390);
};
try{
 if(old)await scenario('baseline',async(p,c)=>{
   await p.waitForFunction(()=>document.getElementById('root')?.childElementCount===0);
   assert(c.errors.some(e=>/is not a function|is not a constructor|undefined/.test(e)),JSON.stringify(c));
 });
 await scenario('clean',async(p,c)=>{
  await dismiss(p);
  assert.deepEqual(c.renderer,[]);
  assert.deepEqual(c.errors,[]);
  assert.equal(await p.evaluate(()=>getComputedStyle(document.documentElement).getPropertyValue('--color-void').trim()),'#090e17');
  assert.equal(await p.evaluate(()=>document.querySelectorAll('link[href*=".ios14-"]').length),1);
 });
 await scenario('404-once',async(p,c)=>{
  await dismiss(p);
  assert.equal(c.reloads,1);
  assert.equal(c.entry,2);
 });
 await scenario('404-always',async(p,c)=>{
  await card(p,/无法加载/);
  assert.match(await p.locator('#startup-error').textContent(),/模块脚本 error/);
  await p.waitForTimeout(350);
  assert.equal(c.reloads,1);assert.equal(c.entry,2);
 });
 await scenario('script',async(p,c)=>{await card(p,/iOS startup diagnostic/);assert.equal(c.reloads,0);});
 await scenario('timeout',async(p,c)=>{
  await card(p,/启动超时/);
  assert.match(await p.locator('#startup-error').textContent(),/模块脚本 load|没有收到模块加载完成/);
  assert.equal(c.reloads,0);
 });
 await scenario('boundary',async(p,c)=>{await card(p,/React diagnostic render/);assert.equal(c.reloads,0);});
 if(fixture)await scenario('chunk',async(p,c)=>{
  await dismiss(p);
  await p.getByRole('button',{name:'导入存档',exact:true}).tap();
  await p.locator('input[type=file][accept*="json"]').setInputFiles(fixture);
  await p.getByRole('button',{name:'校验存档',exact:true}).tap();
  await p.getByRole('button',{name:'确认导入并读取',exact:true}).tap();
  await p.getByTestId('nav-market').first().tap();
  await p.waitForURL(/__vct_recover=/);
  assert.equal(c.reloads,1); assert(c.chunk>=1);
  // Repeat a Vite preload failure on the recovery navigation: show the
  // recovery UI rather than attempting a second reload on this URL.
  await p.evaluate(()=>{const e=new Event('vite:preloadError',{cancelable:true});e.payload=new Error('retry chunk missing');window.dispatchEvent(e);});
  await card(p,/retry chunk missing/);assert.equal(c.reloads,1);
 });
 if(fixture)await scenario('save',async(p,c)=>{
  await card(p,/iOS startup diagnostic/);
  await p.waitForFunction(()=>window.qaSeededSave);
  await p.getByRole('button',{name:'安全导出旧档'}).tap();
  await p.getByRole('combobox',{name:'选择要导出的存档'}).waitFor();
  assert.equal(await p.locator('#startup-slot option').count(),1);
  const pending=p.waitForEvent('download');
  await p.getByRole('button',{name:'下载存档 JSON'}).tap();
  const download=await pending, expected=JSON.parse(await fs.readFile(fixture,'utf8'));
  const actual=JSON.parse(await fs.readFile(await download.path(),'utf8'));
  assert.deepEqual(actual,expected.snapshot||expected);
  if(process.env.QA_DIR)await p.screenshot({path:path.join(process.env.QA_DIR,'v402-ios14-recovery.png')});

  if(process.env.QA_DIR)await download.saveAs(path.join(process.env.QA_DIR,'ios14-recovered-edg.json'));
 });
 if(fixture&&process.env.QA_DIR)await scenario('restore',async(p,c)=>{
  await dismiss(p);
  await p.getByRole('button',{name:'导入存档',exact:true}).tap();
  await p.locator('input[type=file][accept*="json"]').setInputFiles(path.join(process.env.QA_DIR,'ios14-recovered-edg.json'));
  await p.getByRole('button',{name:'校验存档',exact:true}).tap();
  await p.getByRole('button',{name:'确认导入并读取',exact:true}).tap();
  await p.getByTestId('nav-market').first().waitFor();
  assert.deepEqual(c.errors,[]);
 });
 console.log(JSON.stringify(proof,null,2));
}finally{await browser.close();}
