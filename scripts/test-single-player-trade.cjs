// npm run build -- --base=./ && node scripts/test-single-player-trade.cjs
// Headless, fresh profiles and local assets only; override PLAYWRIGHT_PATH and EDGE_BIN if needed.
const assert=require('node:assert/strict'), fs=require('node:fs'), path=require('node:path');
const {chromium}=require(process.env.PLAYWRIGHT_PATH || 'playwright');
const url='http://127.0.0.1:48721/', root=path.resolve(process.argv[2]||'dist');
const key=p=>p.id.split(':p:').at(-1);
const clubKeys=t=>[...t.roster,...(t.reserves??[])].map(key).sort();
async function check(browser,width){
 const mobile=width===390;
 const ctx=await browser.newContext({viewport:{width,height:mobile?844:950},isMobile:mobile,hasTouch:mobile,deviceScaleFactor:mobile?3:1,locale:'zh-CN',reducedMotion:'reduce',serviceWorkers:'block'});
 await ctx.route('**/*',route=>{
  const u=new URL(route.request().url());
  if(u.href==='https://events.vercount.one/js')return route.fulfill({contentType:'application/javascript',body:''});
  if(u.origin!==new URL(url).origin)return route.abort();
  const f=path.resolve(root,decodeURIComponent(u.pathname.slice(1))||'index.html');
  return f.startsWith(root+path.sep)&&fs.existsSync(f)&&fs.statSync(f).isFile()?route.fulfill({path:f}):route.fulfill({status:404,body:'Missing asset'});
 });
 const p=await ctx.newPage(), errors=[];
 p.setDefaultTimeout(8000);p.on('pageerror',e=>errors.push(e.message));p.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
 const btn=(name,view=p)=>view.getByRole('button',{name,exact:typeof name==='string'}), tap=x=>mobile?x.tap():x.click();
 const save=async()=>{
   if(await p.locator('.mx-shell').count())await tap(btn('生涯大厅'));
   await tap(btn('保存存档'));await p.getByText('已保存存档',{exact:true}).waitFor();
   return p.evaluate(async()=>{
    const db=await new Promise((ok,no)=>{const r=indexedDB.open('vct_esports_manager_db');r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error);});
    try{return await new Promise((ok,no)=>{const r=db.transaction('career_saves').objectStore('career_saves').getAll();
      r.onsuccess=()=>ok(r.result[0]);r.onerror=()=>no(r.error);});}finally{db.close();}
   });
 };
 const market=()=>tap(p.getByTestId('nav-market').first());
 const fit=async dialog=>{assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth-innerWidth),0); assert(await dialog.evaluate(d=>d.scrollWidth<=d.clientWidth));assert.deepEqual(errors,[]);};
 try{
  await p.goto(url);await tap(btn('我知道了'));await tap(btn('进入游戏'));
  await p.getByRole('textbox',{name:'搜索战队或选手'}).fill('EDG');await tap(p.locator('[data-team-id="edg"]').getByRole('button',{name:'选队开档'}));
  const original=await save();await market();await p.getByLabel('选择战队').selectOption('jdg');await tap(p.locator('button.mx-row').filter({hasText:'BerLIN'}));
  await tap(btn('进入谈判室')); const room=p.getByRole('dialog',{name:'转会谈判室'}),kind=room.getByLabel('转会形式');
  await kind.selectOption('swap');const outgoing=room.getByRole('checkbox',{name:/^送出 /});
  const chosen=()=>outgoing.evaluateAll(arr=>arr.filter(x=>x.checked).map(x=>x.getAttribute('aria-label').slice(3)));
  const initial=await chosen();assert.deepEqual(initial,[]);
  console.log(JSON.stringify({width,initial,roster:original.teams.edg.roster.map(p=>p.handle),incoming:(await room.getByRole('checkbox',{name:/^引进 /}).first().getAttribute('aria-label'))}));
  const choice=original.teams.edg.roster.find(p=>p.handle==='Jieni7');
  const toggle=()=>tap(room.getByRole('checkbox',{name:'送出 '+choice.handle, exact:true}));
  await toggle();
  console.log(JSON.stringify({clickedOnly:choice.handle,actual:await chosen()}));
  await kind.selectOption('cash');await kind.selectOption('swap');
  console.log(JSON.stringify({afterSwitch:await chosen()}));
  assert.deepEqual(await chosen(),[]);
  assert(await btn('开始谈判',room).isDisabled());
  await toggle();assert.deepEqual(await chosen(),[choice.handle]);
  await tap(btn('开始谈判',room));await tap(btn('提交报价',room));await fit(room);
  const recap=await room.locator('.mx-recap').innerText();
  assert(recap.includes('我方送出名单：Jieni7'));assert(!recap.includes('Rossy'));
  assert(recap.includes('对方给出筹码：BerLIN'));
  await tap(btn('确认签约',room));await tap(btn('返回转会市场',room));
  const traded=await save();assert.deepEqual(clubKeys(original.teams.edg).filter(id=>!clubKeys(traded.teams.edg).includes(id)),[key(choice)]);
  assert(clubKeys(traded.teams.jdg).includes(key(choice)));
  await market();await tap(btn('推销我队选手'));
  const sel=p.getByLabel('推销选手'), dst=p.getByLabel('目标战队');
  assert.equal(await sel.inputValue(),'');assert(await btn('提交推销报价').isDisabled());
  const out=traded.teams.edg.roster.find(p=>p.handle==='Rossy');await sel.selectOption(out.id);await dst.selectOption('drg');
  await tap(btn('提交推销报价')); const confirm=p.getByRole('dialog',{name:'确认转出'});
  await fit(confirm);assert((await confirm.innerText()).includes(out.handle));await tap(btn('返回修改',confirm));
  const next=traded.teams.edg.roster.find(p=>p.handle==='iamgrq');await sel.selectOption(next.id);
  await tap(btn('提交推销报价'));await fit(confirm);
  assert((await confirm.innerText()).includes('对方给出筹码：DRG 现金'));assert((await confirm.innerText()).includes(next.handle));assert(!(await confirm.innerText()).includes(out.handle));
  await tap(btn('确认转出',confirm));await p.locator('.mx-sell [role="status"]').waitFor();assert.equal(await sel.inputValue(),'');
  const sold=await save();
  assert.deepEqual(clubKeys(sold.teams.edg),clubKeys(traded.teams.edg).filter(id=>id!==key(next)));assert(clubKeys(sold.teams.drg).includes(key(next)));
  await p.reload();await tap(btn('读取').first());const reload=await save();assert.deepEqual(clubKeys(reload.teams.edg),clubKeys(sold.teams.edg));assert.deepEqual(errors,[]);
  console.log(JSON.stringify({width,swapped:choice.handle,cancelledSale:out.handle,sold:next.handle,reloaded:clubKeys(reload.teams.edg),errors}));
 }catch(e){console.error((await p.locator('body').innerText()).slice(-1050),errors);throw e;}finally{await ctx.close();}
}
(async()=>{const b=await chromium.launch({headless:true,executablePath:process.env.EDGE_BIN,args:['--disable-background-networking','--disable-gpu']});
 try{for(const w of [1440,390])await check(b,w);}finally{await b.close();}})().catch(e=>{console.error(e);process.exitCode=1;});
