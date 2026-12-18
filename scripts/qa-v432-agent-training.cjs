const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const dist=path.resolve(process.argv[2]||'dist'),origin='https://v432-local.invalid/';
const mime={'.html':'text/html; charset=utf-8','.js':'application/javascript','.css':'text/css','.webp':'image/webp','.png':'image/png','.svg':'image/svg+xml','.json':'application/json'};
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:process.env.EDGE_BIN,args:['--disable-background-networking','--disable-sync']});
 try {
 for(const [width,height] of [[1280,800],[390,844]]) {
  const mobile=width===390, ctx=await browser.newContext({viewport:{width,height},isMobile:mobile,hasTouch:mobile,deviceScaleFactor:mobile?3:1,serviceWorkers:'block'});
  await ctx.route('**/*',r=>{
   const u=new URL(r.request().url());if(u.href==='https://events.vercount.one/js')return r.fulfill({contentType:'application/javascript',body:''});
   if(u.origin!==new URL(origin).origin||r.request().method()!=='GET')return r.abort();
   const file=path.resolve(dist,decodeURIComponent(u.pathname.slice(1))||'index.html');
   if(!file.startsWith(dist+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile())return r.abort();
   return r.fulfill({body:fs.readFileSync(file),contentType:mime[path.extname(file)]||'application/octet-stream'});
  });
  try {
   const p=await ctx.newPage(),errors=[];p.setDefaultTimeout(20000);
   p.on('pageerror',e=>errors.push(e.message));p.on('console',e=>{if(e.type()==='error')errors.push(e.text())});
   const by=(role,name)=>p.getByRole(role,{name,exact:true}), b=name=>by('button',name), click=e=>mobile?e.tap():e.click();
   await p.goto(origin);await click(b('我知道了'));await click(b('进入游戏'));
   if(mobile){
    await click(b('自建草根战队'));const f=by('dialog','创建草根战队');
    await f.getByLabel('队名',{exact:true}).fill('松风青训');await f.getByLabel('战队简称').fill('QA');
    await f.getByLabel('加入赛区').selectOption('CN');await click(b('建队并进入次级联赛'));
   }else{
    await by('textbox','搜索战队或选手').fill('XLG');
    await click(p.locator('[data-team-id="xlg"]').getByRole('button',{name:'选队开档'}));
   }
   await click(p.getByTestId('nav-market').first());await click(by('tab','自创选手'));
   await click(b('青训养成'));await by('textbox','选手 ID').fill('Camp'+width);
   await by('spinbutton','潜力上限').fill('99');
   for(const choice of ['不死鸟','猎枭','幽影'])await click(b(choice));
   await click(b('送入本队青训营'));
   await p.getByTestId('custom-register-result').filter({hasText:'已送入本队青训营'}).waitFor();
   await click(by('tab','青训营'));const card=p.locator('article').filter({hasText:'Camp'+width});
   await card.first().waitFor();await card.first().getByRole('button',{name:/续约/}).first().waitFor();
   const geometry=await p.evaluate(()=>{
    const links=[...document.querySelectorAll('.circuit-links > .circuit-link')];
    const box=el=>el?.getBoundingClientRect();
    const secretary=box(document.querySelector('[data-testid="secretary-trigger"]'));
    const renewal=[...document.querySelectorAll('article button')].find(e=>e.closest('article')?.textContent.includes('Camp')&&e.textContent.includes('续约'));
    const target=box(renewal);
    return {width:innerWidth,scroll:document.documentElement.scrollWidth,navRows:new Set(links.map(e=>Math.round(box(e).top))).size,
      overlap:!secretary||!target?0:Math.max(0,Math.min(secretary.right,target.right)-Math.max(secretary.left,target.left))*Math.max(0,Math.min(secretary.bottom,target.bottom)-Math.max(secretary.top,target.top))};
   });
   const form=p.locator('details').filter({has:p.getByText('特工特训',{exact:true})});
   await click(form.locator('summary'));
   await form.getByLabel('特训选手').selectOption({label:'Camp'+width+' · 青训'});
   await form.getByLabel('尚未掌握的特工').selectOption('veto');
   for(const xp of [34,68,100]){
    await click(b('开始特训 · 消耗 1 点'));
    await form.getByTestId('agent-study-progress').filter({hasText:xp+'%'}).waitFor();
   }
   assert(await b('确认掌握 · 不额外扣点').isDisabled());
   await form.getByLabel('替换旧绝活（可选）').selectOption('jett');
   await click(b('确认掌握 · 不额外扣点'));
   await form.getByText('已掌握新特工，赛前不再受陌生惩罚。',{exact:true}).waitFor();
   await form.getByText(/绝活 6\/6.*禁灭/).waitFor();
   await form.screenshot({path:path.join(path.dirname(dist),'agent-training-'+width+'.png')});
   assert.equal(geometry.width,geometry.scroll);assert.equal(geometry.navRows,1);assert.equal(geometry.overlap,0);assert.deepEqual(errors,[]);
   console.log(JSON.stringify({viewport:width,club:mobile?'草根次级':'一级 VCT',name:'Camp'+width,pot:99,training:100,pool:6,replaced:true,geometry,errors}));
  } finally {await ctx.close();}
 }
 } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
