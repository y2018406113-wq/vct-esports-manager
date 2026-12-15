// Run after npm run build -- --base=./. Tests the production UI with real clicks,
// no store injection, no external requests and a fresh browser profile per run.
// Pass "mobile" for the 390x844 touch path. PLAYWRIGHT_MODULE / EDGE_BIN optional.
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const mobile = process.argv.includes('mobile');
const dist = path.resolve('dist');
const root = path.resolve(process.env.V232_SHOTS || 'v232-shots');
fs.mkdirSync(root, {recursive:true});
const output = fs.mkdtempSync(path.join(root, mobile ? 'mobile-' : 'desktop-'));
const url = new URL('https://vct-ux.test/check/');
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
    const room=by('dialog','转会谈判室'), search=by('searchbox','搜索选手或俱乐部');
    const click=locator=>mobile ? locator.tap() : locator.click();
    const checkClose=async name=>{
      await room.waitFor({state:'detached'});
      const view=await page.evaluate(()=>({
        modal:document.querySelectorAll('dialog[open],:modal,[inert]').length,
        focus:document.activeElement?.textContent.trim().slice(0,20),
        visible:document.activeElement.getBoundingClientRect().top>=0 &&
          document.activeElement.getBoundingClientRect().bottom<=innerHeight,
        overflow:document.documentElement.scrollWidth-innerWidth,
      }));
      note(name,view);
      assert.equal(view.modal,0);
      assert.equal(view.overflow,0);
      assert.match(view.focus,/继续谈判/);
      assert(view.visible);
    };
    try {
      await page.goto(url.href);
      await click(btn('我知道了')); await click(btn('进入游戏'));
      await by('textbox','搜索战队或选手').fill('XLG');
      await click(page.locator('[data-team-id="xlg"]').getByRole('button',{name:'选队开档'}));
      await btn('保存存档').waitFor();
      await click(page.getByTestId('nav-market'));
      await search.fill('stew');
      await click(page.locator('button.mx-row').filter({hasText:'stew'}));
      await click(btn('进入谈判室'));
      await room.getByLabel('交换选手').selectOption({index:0});
      await click(btn('开始谈判')); await click(btn('按要价')); await click(btn('提交报价'));
      const salary=room.getByLabel('年薪');
      await salary.fill('65000');
      await shot('01-personal');
      await click(btn('关闭谈判室'));
      await checkClose('02 ×');
      await shot('02-after-close');
      await click(tab('青训营'));
      assert.equal(await tab('青训营').getAttribute('aria-selected'),'true');
      await page.locator('#mgr-pane').getByText(/在训/).first().waitFor();
      await click(tab('转会市场')); await search.fill('EDG');
      const another=page.locator('button.mx-row').filter({hasNotText:'stew'}).last();
      const handle=await another.locator('.mx-name').evaluate(el=>el.firstChild.textContent.trim());
      await click(another);
      await page.locator('aside .mx-identity').filter({hasText:handle}).waitFor();
      await click(btn('处理暂存谈判'));
      await shot('03-other');
      await click(btn('继续谈判'));
      await btn('确认签约').waitFor();
      assert.equal(await salary.inputValue(),'65000');
      note('青训 → 其他选手 → 续谈',{handle,salary:await salary.inputValue()});
      await shot('04-resume');
      await page.keyboard.press('Escape'); await checkClose('Esc');
      await click(btn('继续谈判'));
      await click(btn('暂存谈判')); await checkClose('暂存');
      await click(btn('继续谈判'));
      assert.equal(await salary.inputValue(),'65000');
      await click(btn('确认签约')); await by('heading','HERE WE GO · 官宣加盟').waitFor();
      await click(btn('返回转会市场'));
      await btn('继续谈判').waitFor({state:'detached'});
      await click(tab('自创选手'));
      const id=by('textbox','选手 ID'), nation=by('textbox','国籍'), age=by('spinbutton','年龄');
      const join=btn('加入我队阵容'), list=btn('投入自由市场'), seat=by('combobox','自创替换首发');
      assert.equal(await id.getAttribute('aria-invalid'),'true');
      assert(await join.isDisabled() && await list.isDisabled());
      await page.locator('.mx-bio').getByText('必填').waitFor();
      await btn('请先填写选手 ID。').scrollIntoViewIfNeeded();
      await shot('05-missing');
      await click(btn('请先填写选手 ID。'));
      assert(await id.evaluate(el=>el===document.activeElement));
      await shot('05-id-focus');
      await id.fill('ＳＴＥＷ');
      assert(await list.isDisabled());
      await btn(/该 ID 已在联盟/).waitFor();
      await id.fill('HotfixDraft');
      await nation.fill(''); await age.fill('15');
      assert.equal(await nation.getAttribute('aria-invalid'),'true');
      assert.equal(await age.getAttribute('aria-invalid'),'true');
      assert(await list.isDisabled());
      await nation.fill('CN'); await age.fill('18');
      await page.getByText(/请选择要替换的首发/).waitFor();
      assert(await join.isDisabled() && await list.isEnabled());
      assert.equal(await seat.getAttribute('aria-invalid'),'true');
      await seat.selectOption({index:1}); assert(await join.isEnabled());
      await seat.selectOption({index:0}); await list.scrollIntoViewIfNeeded();
      const gap=await page.locator('.mx-export .mx-line').evaluate(el=>
        el.getBoundingClientRect().top-el.previousElementSibling.getBoundingClientRect().bottom);
      assert(gap>=10);
      await shot('06-market-only');
      await click(list);
      await page.getByTestId('custom-register-result').filter({hasText:'已投入自由市场'}).waitFor();
      note('缺项定位、重名、年龄、国籍、入队独立校验、免选首发入市',{gap});
      // A real roster change used to leave an enabled but inert Resume button,
      // disabling every new negotiation with no way to discard the obsolete talk.
      await click(tab('转会市场')); await search.fill('HotfixDraft');
      await click(page.locator('button.mx-row').filter({hasText:'HotfixDraft'}));
      await click(btn('进入谈判室')); await click(btn('开始谈判'));
      const consent=room.getByRole('checkbox');
      await click(consent); assert(await consent.isChecked());
      await click(btn('关闭谈判室')); await checkClose('自由人 ×');
      await click(btn('继续谈判')); assert(!(await consent.isChecked()));
      await click(btn('暂存谈判'));
      await click(tab('自创选手'));
      await seat.selectOption({index:2});
      await by('combobox','可直接注册的自由人').selectOption({index:1});
      await click(btn('注册该自由选手'));
      await page.getByTestId('custom-register-result').filter({hasText:'已加入我队阵容'}).waitFor();
      await click(tab('转会市场'));
      await page.getByText(/原谈判已失效/).waitFor();
      assert.equal(await btn('继续谈判').count(),0);
      await shot('07-expired');
      await click(btn('放弃谈判'));
      await search.fill('EDG'); await click(btn('进入谈判室'));
      await btn('开始谈判').waitFor();
      note('失效谈判可释放，新谈判可进入；不会自动确认解约',true);
      assert.deepEqual(result.errors,[]);
    } catch (e) {
      result.failure=e.stack;
      await shot('fail').catch(()=>{});
      throw e;
    } finally {
      fs.writeFileSync(path.join(output,'report.json'),JSON.stringify(result,null,2));
      await context.tracing.stop({path:path.join(output,'trace.zip')});
    }
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
