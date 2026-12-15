// Run after npm run build -- --base=./. Tests the production UI with real clicks,
// no store injection, no external requests and a fresh browser profile per run.
// Pass "mobile" for the 390x844 touch path. PLAYWRIGHT_MODULE / EDGE_BIN optional.
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const mobile = process.argv.includes('mobile');
const dist = path.resolve('dist');
const root = path.resolve(process.env.V27_SHOTS || 'v27-shots');
fs.mkdirSync(root, {recursive:true});
const output = fs.mkdtempSync(path.join(root, mobile ? 'mobile-' : 'desktop-'));
const url = new URL('https://vct-edit.test/check/');
const mime = {'.html':'text/html; charset=utf-8','.js':'application/javascript','.css':'text/css',
  '.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2','.webp':'image/webp'};
const result = {mobile,errors:[],checks:[]};
console.log('Evidence:',output);
function note(name,details) {
  result.checks.push({name,details});
  console.log(name,JSON.stringify(details));
}

(async () => {
  const browser = await chromium.launch({executablePath:process.env.EDGE_BIN,headless:true,
    args:['--disable-background-networking','--disable-sync','--disable-extensions','--disable-gpu']});
  try {
    const context = await browser.newContext({
      viewport:mobile ? {width:390,height:844} : {width:1480,height:940},
      hasTouch:mobile,isMobile:mobile,locale:'zh-CN',serviceWorkers:'block',
    });
    await context.route('**/*',route => {
      const req=route.request(), u=new URL(req.url());
      if (u.href==='https://events.vercount.one/js') return route.fulfill({contentType:'application/javascript',body:''});
      const rel=u.origin===url.origin && u.pathname.startsWith(url.pathname) && req.method()==='GET'
        && decodeURIComponent(u.pathname.slice(url.pathname.length) || 'index.html');
      const file=rel && path.resolve(dist,rel);
      if (!file || !file.startsWith(dist+path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
        result.errors.push('blocked '+u.href);
        return route.abort();
      }
      return route.fulfill({body:fs.readFileSync(file),contentType:mime[path.extname(file)] || 'application/octet-stream'});
    });
    await context.tracing.start({screenshots:true,snapshots:true,sources:false});
    const page=await context.newPage();
    page.setDefaultTimeout(10000);
    page.on('pageerror',e=>result.errors.push(e.stack || e.message));
    page.on('console',e=>{ if(e.type()==='error') result.errors.push(e.text()); });
    const by=(role,name)=>page.getByRole(role,{name,exact:typeof name==='string'});
    const btn=name=>by('button',name), tab=name=>by('tab',name);
    const shot=name=>page.screenshot({path:path.join(output,name+'.png'),animations:'disabled'});
    const click=locator=>mobile ? locator.tap() : locator.click();
    const test=id=>page.getByTestId(id);
    const handle=by('textbox','选手 ID'), role=by('combobox','定位');
    const registered=text=>test('custom-register-result').filter({hasText:text}).waitFor();
    const read=async()=>page.evaluate(async()=>{
      const db=await new Promise((resolve,reject)=>{
        const r=indexedDB.open('vct_esports_manager_db');
        r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);
      });
      try {
        const saves=await new Promise((resolve,reject)=>{
          const r=db.transaction('career_saves','readonly').objectStore('career_saves').getAll();
          r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);
        });
        if(saves.length!==1) throw Error('Expected one fresh slot');
        return saves[0];
      } finally { db.close(); }
    });
    try {
      await page.goto(url.href);
      await click(btn('我知道了')); await click(btn('进入游戏'));
      await by('textbox','搜索战队或选手').fill('XLG');
      await click(page.locator('[data-team-id="xlg"]').getByRole('button',{name:'选队开档'}));
      await btn('保存存档').waitFor();
      await click(test('nav-market'));await click(tab('自创选手'));
      await handle.fill('FirstIGN');
      await by('combobox','自创替换首发').selectOption({index:1});
      await click(btn('加入我队阵容'));
      await registered('FirstIGN 已加入我队阵容');
      await click(btn('编辑 FirstIGN'));
      await btn('保存修改').waitFor();
      const old=(await read()).teams.xlg.roster.find(p=>p.handle==='FirstIGN');
      assert(old?.customProfile);
      await handle.fill('CurrentIGN');await role.selectOption('Controller');
      await page.locator('#mx-nationality').fill('中国');await page.locator('#mx-age').fill('24');
      for(const name of ['幽影','捷风','雷兹','霓虹','残局大师','干拉突破']) await click(btn(name));
      await click(btn('明星即战力'));
      const sliders=page.locator('.mx-six input[type=range]');
      assert.equal(await sliders.count(),6);
      await sliders.first().press('End');
      const attack=by('slider','个人进攻');
      const defense=by('spinbutton','个人防守数值');
      assert.equal(await attack.inputValue(),'80');assert.equal(await defense.inputValue(),'80');
      const untuned=Number(await page.locator('.mx-ovr strong').textContent());
      if(mobile) {
        await attack.scrollIntoViewIfNeeded();
        const box=await attack.boundingBox();
        await attack.tap({position:{x:box.width-2,y:box.height/2}});
      } else await attack.press('End');
      const attackSkill=Number(await attack.inputValue());
      assert(attackSkill>92);
      await defense.fill('100');
      assert(await btn('保存修改').isDisabled());
      await page.locator('#mx-skill-issue').waitFor();
      await defense.fill('99');
      const ovr=Number(await page.locator('.mx-ovr strong').textContent());
      assert(ovr>untuned);
      assert.match(await page.locator('output[aria-label="即时总评"]').innerText(),new RegExp('^'+ovr));
      assert(ovr>old.rating);
      await click(btn('保存修改'));await registered('CurrentIGN 的修改已保存');
      const updated=(await read()).teams.xlg.roster.find(p=>p.id===old.id);
      assert.equal(updated.rating,ovr);assert.equal(updated.aim,99);
      assert.equal(updated.nationality,'中国');assert.equal(updated.role,'Controller');
      assert.deepEqual(updated.agentPool,['omen']);assert.deepEqual(updated.traits,['clutch_master']);
      assert.deepEqual(updated.customProfile,{birthYear:2002,attackSkill,defenseSkill:99});
      assert.equal(updated.handle,'CurrentIGN');
      note('editor',{id:updated.id,role:updated.role,pool:updated.agentPool,from:old.rating,untuned,ovr,attackSkill,defenseSkill:99});
      await page.evaluate(()=>window.scrollTo(0,0));
      await page.screenshot({path:path.join(output,'edit-saved.png'),fullPage:true,animations:'disabled'});
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth - innerWidth),0);
      await click(btn('新建选手'));await handle.fill('FreeOne');
      await click(btn('投入自由市场'));await registered('FreeOne 已投入自由市场');
      await click(btn('编辑 FreeOne'));await handle.fill('CurrentIGN');
      assert.equal(await handle.inputValue(),'CurrentIGN');
      await page.locator('#mx-handle-issue').filter({hasText:'已在联盟'}).waitFor();
      assert(await btn('保存修改').isDisabled());
      await handle.fill('FreeTwo');await role.selectOption('Sentinel');
      await click(btn('保存修改'));await registered('FreeTwo 的修改已保存');
      const afterMarket=await read();
      assert.equal(afterMarket.freeAgents.filter(p=>p.customProfile).length,1);
      assert(afterMarket.freeAgents.some(p=>p.handle==='FreeTwo'&&p.role==='Sentinel'));
      note('market',{duplicatesRejected:true,customFreeAgents:1});
      await click(btn('生涯大厅'));await click(btn('我队阵容'));
      const pin=btn('CurrentIGN 设为指挥');
      if(await pin.isVisible())await click(pin);
      await btn('CurrentIGN 已锁定指挥').waitFor();
      await click(btn('编辑自创选手 CurrentIGN'));
      await btn('保存修改').waitFor();
      assert.equal(await handle.inputValue(),'CurrentIGN');assert.equal(await role.inputValue(),'Controller');
      await handle.fill('PinnedIGN');await click(btn('保存修改'));await registered('PinnedIGN 的修改已保存');
      const saved=(await read()).teams.xlg;
      assert.equal(saved.designatedIglId,old.id);
      assert.deepEqual(saved.roster.find(p=>p.id===old.id).customProfile,updated.customProfile);
      assert.equal(saved.roster.filter(p=>p.customProfile).length,1);
      note('roster-shortcut',{id:saved.designatedIglId,handle:'PinnedIGN'});
      await page.reload();await click(btn('读取'));await btn('保存存档').waitFor();
      await click(btn('我队阵容'));await btn('PinnedIGN 已锁定指挥').waitFor();
      const card=page.locator('.player-card').filter({has:btn('PinnedIGN 已锁定指挥')});
      assert.match(await card.getByText('个人进攻',{exact:true}).locator('..').innerText(),new RegExp(String(attackSkill)));
      assert.match(await card.getByText('个人防守',{exact:true}).locator('..').innerText(),/99/);
      await click(btn('关闭阵容详情'));
      const own=btn(/^(进入我队下场直播|进入直播观赛)$/).first();
      for(let i=0;i<9 && !(await own.isVisible());i++) await click(btn(/推进当前轮次|模拟本轮/).first());
      await click(own);
      if(await test('launch-live-match-btn').isVisible()) await click(test('launch-live-match-btn'));
      await test('quick-auto-bp-btn').click({timeout:15000});
      await test('tactical-map-canvas').waitFor({timeout:20000});
      await page.locator('[data-igl="true"]').filter({hasText:'PinnedIGN'}).waitFor();
      await test('skip-round-btn').click();
      await page.waitForFunction(()=>/ROUND 2/.test(document.body.innerText),{},{timeout:20000});
      await shot('edited-live');
      await click(btn('生涯大厅'));await click(btn('保存存档'));
      await page.getByText('已保存存档',{exact:true}).waitFor();
      const match=(await read()).activeLiveMatch;
      const team=[match.teamA,match.teamB].find(t=>t.id==='xlg');
      const playing=team.roster.find(p=>p.id===old.id);
      assert.equal(team.designatedIglId,old.id);assert.equal(playing.handle,'PinnedIGN');
      assert.equal(playing.role,'Controller');assert.deepEqual(playing.agentPool,['omen']);
      assert.equal(playing.rating,ovr);
      assert.deepEqual(playing.customProfile,updated.customProfile);
      assert.deepEqual([team.attackRating,team.defenseRating],[saved.attackRating,saved.defenseRating]);
      note('loaded-and-live',{id:playing.id,role:playing.role,pool:playing.agentPool,round:match.roundNumber,
        teamAttack:saved.attackRating,teamDefense:saved.defenseRating,ovr,...playing.customProfile});
      assert.deepEqual(result.errors,[]);
      result.ok=true;
    } catch(e) {
      await shot('failure').catch(()=>{});
      console.error(result.errors);
      throw e;
    } finally {
      fs.writeFileSync(path.join(output,'result.json'),JSON.stringify(result,null,2));
      await context.tracing.stop({path:path.join(output,'trace.zip')});
    }
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
