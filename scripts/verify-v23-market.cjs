/* Local production-package QA. A fresh Edge context runs the real application and reads
 * its genuine IndexedDB writes; this script never inserts or edits save data. */
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE ||
  'C:/Users/y2018/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
const project = path.resolve(__dirname, '..'), dist = path.join(project,'dist');
const mode = process.argv[2] || 'integrated', oldMode = mode === 'old';
assert(['integrated','old'].includes(mode));
const base = 'https://v23-integration-offline.test/';
const output = path.resolve(process.env.V23_QA_OUTPUT || path.join(project,'..','evidence'));
fs.mkdirSync(output,{recursive:true});
const evidence = fs.mkdtempSync(path.join(output,mode+'-'));
const head = execFileSync('git',['rev-parse','HEAD'],{cwd:project,encoding:'utf8'}).trim();
let bodyRoot = oldMode ? process.env.V23_014_DIST : dist;
assert.ok(bodyRoot && fs.existsSync(path.join(bodyRoot,'index.html')));
const assetTypes = {'.html':'text/html; charset=utf-8','.js':'application/javascript','.css':'text/css',
  '.png':'image/png','.webp':'image/webp','.svg':'image/svg+xml','.woff2':'font/woff2','.mp3':'audio/mpeg','.json':'application/json'};
const sha = data => createHash('sha256').update(data).digest('hex');
const stableKey = p => p.id.split(':p:').at(-1);
const ro = (s,id) => s.teams[id].roster;
let step = 'open';
const record = {head,mode,evidence,steps:[],errors:[],blocked:[],realCounter:0,
  distSha:sha(fs.readFileSync(path.join(dist,'index.html')))};
const done = (name, more={}) => { step = name; record.steps.push({name,...more}); console.log('PASS',name,JSON.stringify(more)); };
const write = (name,obj) => fs.writeFileSync(path.join(evidence,name),JSON.stringify(obj,null,2),{flag:'wx'});

(async () => {
  const browser = await chromium.launch({headless:true,executablePath:process.env.EDGE_BIN ||
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',args:['--disable-background-networking','--disable-extensions',
    '--disable-sync','--disable-gpu','--disable-component-update','--disable-breakpad','--renderer-process-limit=2']});
  const ctx = await browser.newContext({viewport:{width:1480,height:1000},locale:'zh-CN',reducedMotion:'reduce',serviceWorkers:'block'});
  const page = await ctx.newPage(); page.setDefaultTimeout(10000);
  page.on('pageerror',e=>record.errors.push(e.message));
  page.on('console',e=>{if(e.type()==='error')record.errors.push(e.text());});
  await ctx.route('**/*', route => {
    const req=route.request(), u=new URL(req.url());
    if (u.href==='https://events.vercount.one/js') return route.fulfill({contentType:'application/javascript',body:'/* blocked in isolated V2.3 QA */'});
    const file=path.resolve(bodyRoot,'.'+(u.pathname==='/'?'/index.html':decodeURIComponent(u.pathname)));
    if (u.origin!==new URL(base).origin || req.method()!=='GET' || !file.startsWith(path.resolve(bodyRoot)+path.sep)
      || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      record.blocked.push(req.method()+' '+u.origin+u.pathname); return route.abort();
    }
    return route.fulfill({body:fs.readFileSync(file),contentType:assetTypes[path.extname(file)]||'application/octet-stream'});
  });
  const by=(role,name)=>page.getByRole(role,{name,exact:typeof name==='string'});
  const btn=name=>by('button',name);
  const tab=name=>by('tab',name);
  const test=id=>page.getByTestId(id);
  const nav=test('nav-market'), career=()=>btn('生涯大厅').click();
  let slot;
  async function snapshots(historical=false) {
    return page.evaluate(async x => {
      const db=await new Promise((yes,no)=>{
        const request=indexedDB.open('vct_esports_manager_db' + (x ? '_history_v4' : ''),1);
        request.onsuccess=()=>yes(request.result);request.onerror=()=>no(request.error);
      });
      try {
        if(!db.objectStoreNames.contains('career_saves'))return [];
        return await new Promise((yes,no)=>{
          const r=db.transaction('career_saves','readonly').objectStore('career_saves').getAll();
          r.onsuccess=()=>yes(r.result);r.onerror=()=>no(r.error);
        });
      }finally{db.close();}
    },historical);
  }
  const read=async (hist=false)=>(await snapshots(hist)).find(s=>slot===s.slotId);
  async function save(hist=false) {
    await btn('保存存档').click();
    await page.getByText('已保存存档',{exact:true}).waitFor();
    const rows=await snapshots(hist);
    if (!slot) { assert.equal(rows.length,1);slot=rows[0].slotId; }
    const s=rows.find(t=>t.slotId===slot);assert.ok(s,'genuine saved slot missing');return s;
  }
  async function readAgain(hist=false) {
    await page.reload();
    await btn('读取').click();
    await btn('保存存档').waitFor();
    return read(hist);
  }
  async function choose(club,hist=false) {
    if(hist)await btn('2024').click();
    await by('textbox','搜索战队或选手').fill(club);
    const id=club.toLowerCase();
    const card=page.locator('[data-team-id="'+id+'"],[data-team-id$=":'+id+'"]');
    await card.getByRole('button',{name:'选队开档'}).click();
    await btn('保存存档').waitFor();
  }
  async function manage(section) {
    if(await nav.getAttribute('aria-current')!=='page')await nav.click();
    await by('heading','管理中心').waitFor();
    if(section)await tab(section).click();
  }
  async function shot(name) {
    await page.evaluate(()=>document.fonts.ready);
    await page.mouse.move(1,1);
    await page.screenshot({path:path.join(evidence,name+'.png'),animations:'disabled'});
  }
  async function managed(s) {
    const before=s.transferMarket.round;
    for(let i=0;i<12;i++){
      const sim=btn('模拟我队下场').first(), advance=btn(/推进当前轮次|模拟本轮/).first();
      if(await sim.isVisible())await sim.click();
      else if(await advance.isVisible())await advance.click();
      else throw Error('No true scheduler control after '+i+' rounds');
      s=await save();
      if(s.transferMarket.round>before)return s;
    }
    throw Error('No managed series settled');
  }
  async function startLive(hist=false) {
    const own=btn(/^(进入我队下场直播|进入直播观赛)$/);
    if (hist) await test('nav-live-match-tab').click();
    else await own.first().click();
    const launch=test('launch-live-match-btn');
    if(await launch.isVisible())await launch.click();
    const auto=test('quick-auto-bp-btn');
    await auto.click({timeout:15000});
    await test('tactical-map-canvas').waitFor({timeout:20000});
  }
  async function resume() {
    await test('nav-resume-watch-btn').click();
    await test('tactical-map-canvas').waitFor();
  }
  const academyPane=()=>by('region','青训营');
  const scouts=()=>btn(/派出球探/);
  const findByName=(s,name)=>Object.values(s.teams).flatMap(t=>t.roster).find(p=>p.handle===name);
  try {
    await page.goto(base);
    assert.equal(await page.title(),'电竞经理');
    await btn('我知道了').click();
    if(oldMode) {
      step='make old slot through 014 UI';
      assert.equal(sha(fs.readFileSync(path.join(bodyRoot,'index.html'))),'842a1b6d55c60f6bb7af0757ab08072c999328baed86c2b0a16a70e9f96eeeda');
      await choose('EDG',true);
      let old=await save(true);
      assert.equal(old.seasonYear,2024);
      const priorRate=ro(old,old.userTeamId).find(p=>p.handle==='ZmjjKK').rating;
      assert.equal(priorRate,94);
      assert.equal(old.transferMarket,undefined);assert.equal(old.youthAcademy,undefined);
      step='genuine ongoing 014 match';
      await startLive(true);
      await test('skip-round-btn').click();
      await page.waitForFunction(()=>/ROUND 2/.test(document.body.innerText),{},{timeout:20000});
      await career();
      old=await save(true);
      assert.ok(old.activeLiveMatch?.isCareerMatch);
      assert([old.activeLiveMatch.teamA.id,old.activeLiveMatch.teamB.id].includes(old.userTeamId));
      assert.equal(old.activeLiveMatch.roundNumber,2);
      const oldDigest=sha(JSON.stringify(old));
      write('source-exact-014-summary.json',{release:'9e435d4',sha:oldDigest,slot,year:old.seasonYear,
        checkpoint:old.activeLiveMatch.matchId,round:old.activeLiveMatch.roundNumber});
      bodyRoot=dist;
      const afterRead=await readAgain(true);
      assert.equal(sha(JSON.stringify(afterRead)),oldDigest,'opening old slot should not overwrite it');
      await resume();
      await page.waitForFunction(()=>/ROUND 2/.test(document.body.innerText));
      await shot('014-historical-resume-v23');
      const frozen=(await read(true)).activeLiveMatch;
      assert.deepEqual([frozen.teamARounds,frozen.teamBRounds],[old.activeLiveMatch.teamARounds,old.activeLiveMatch.teamBRounds]);
      done('014 historical old file, read-only first load and real round resume',{year:2024,rating:priorRate,round:frozen.roundNumber,sha:oldDigest});
    } else {
      await manage('转会市场');
      assert.equal(await nav.count(),1);assert.equal(await test('career-market').count(),0);
      assert.equal(await page.getByRole('tab').count(),4);
      assert(await btn('进入谈判室').isDisabled());
      await btn('选队开档').click();
      await choose('XLG');
      let s=await save();
      assert.equal(s.userTeamId,'xlg');
      assert.equal(s.transferMarket.round,0);
      const original=ro(s,'xlg');
      await manage('自创选手');
      assert.equal(await page.getByRole('link',{name:/下载选手草案/}).count(),0);
      const nameBox=by('textbox','选手 ID'), outgoing=by('combobox','自创替换首发');
      const create=btn('加入我队阵容'), queue=btn('投入自由市场');
      const keep=original.find(p=>p.id===s.teams.xlg.designatedIglId);
      const replaceable=original.filter(p=>p.id!==keep?.id && (p.originRegion ?? s.teams.xlg.region)==='CN');
      const existingImports=original.filter(p=>p.originRegion && p.originRegion!=='CN').length;
      const room=Math.max(0,2-existingImports);
      assert(replaceable.length>room,'need a local non-captain replacement');
      const importSelect=by('combobox','所属赛区');
      for(const [i,handle] of ['LintOne','LintTwo'].slice(0,room).entries()){
        await nameBox.fill(handle);await importSelect.selectOption('Pacific');await outgoing.selectOption(replaceable[i].id);
        await create.click();await test('custom-register-result').getByText(handle+' 已加入我队阵容。').waitFor();
      }
      await nameBox.fill('CapThird');await importSelect.selectOption('EMEA');await outgoing.selectOption(replaceable[room].id);
      assert.equal(await create.isDisabled(),true);await page.getByText(/最多 2 名/).waitFor();
      await importSelect.selectOption('CN');await nameBox.fill('ClubDraft');await create.click();
      await test('custom-register-result').getByText('ClubDraft 已加入我队阵容。').waitFor();
      await shot('custom-roster-wired');
      await nameBox.fill('TrueFreeAgent');await btn('明星即战力').click();await by('combobox','定位').selectOption('Flex');await queue.click();
      await test('custom-register-result').getByText('TrueFreeAgent 已投入自由市场。').waitFor();
      await career();s=await save();
      const starter=ro(s,'xlg').find(p=>p.handle==='ClubDraft'), fresh=s.freeAgents.find(p=>p.handle==='TrueFreeAgent');
      assert.ok(starter&&fresh);assert.equal(ro(s,'xlg').length,5);
      assert(!findByName(s,'CapThird'));assert(s.freeAgents.some(p=>p.id===replaceable[room].id));
      done('custom direct, two import cap and genuine free-market insert',{starter:starter.handle,market:fresh.handle,displaced:replaceable[room].handle,imports:2});
      await manage('青训营');await scouts().click();
      await academyPane().getByRole('heading',{level:4}).first().waitFor();
      const prospectName=await academyPane().getByRole('heading',{level:4}).first().innerText();
      const selection=by('combobox',prospectName+' 替换首发');
      const target=ro(s,'xlg').find(p=>p.id!==keep?.id && p.handle!=='ClubDraft');
      assert.ok(target);await selection.selectOption(target.id);
      await btn('一键提拔至一队').click();
      await academyPane().getByRole('heading',{name:'一队 · 青训出品'}).waitFor();
      await career();s=await save();
      const youth=ro(s,'xlg').find(p=>p.handle===prospectName);
      assert.ok(youth?.youth);assert(s.youthAcademy.reserves.some(p=>p.player.id===target.id));
      const game=s.transferMarket.round;s=await managed(s);
      assert.equal(s.transferMarket.round,game+1);
      const natural=s.transferMarket.inbox[0];
      assert.ok(natural && natural.acs>0 && natural.estimated===true,'a true AI bid must come from this played fixture');
      assert(ro(s,'xlg').find(p=>p.id===youth.id)?.youth?.xp>0);
      assert(findByName(s,'TrueFreeAgent')?.teamId!=='xlg' && findByName(s,'TrueFreeAgent')?.teamId!==undefined);
      done('first genuine scheduled series, academy growth, AI signing and rated AI bid',{round:s.transferMarket.round,prospect:prospectName,from:natural.buyerId,offer:natural.cash,acs:natural.acs});
      await manage(/收到报价/);
      const card=page.locator('.mx-bid').first();
      const cash=card.getByLabel('现金还价'), swap=card.getByLabel('要求互换');
      await cash.fill(String(natural.cash+100));await card.getByRole('button',{name:'提交还价'}).click();
      await page.getByText(/对方同意还价/).waitFor();
      await career();const afterCash=await save();
      const revisedCash=afterCash.transferMarket.inbox[0];
      assert.equal(revisedCash.cash,natural.cash+100);assert.notEqual(revisedCash.id,natural.id);
      assert.equal(afterCash.clubFinance.balance,s.clubFinance.balance);
      await manage(/收到报价/);
      let choice='';
      for(const option of await swap.locator('option:not([value=""])').evaluateAll(a=>a.map(x=>x.value))){
        await cash.fill('100');await swap.selectOption(option);
        await card.getByRole('button',{name:'提交还价'}).click();
        const success=page.getByText(/对方同意还价/);
        if(await success.count() && await success.isVisible()){choice=option;break;}
      }
      assert.ok(choice,'no legal swap counter on the actual AI offer');
      await shot('ai-counter-agreed');
      await career();s=await save();
      const agreed=s.transferMarket.inbox[0];assert.equal(agreed.swapId,choice);assert.equal(agreed.cash,100);
      assert.notEqual(agreed.id,revisedCash.id);
      done('real counter numeric and swap updates stored',{initial:natural.cash,raised:revisedCash.cash,cash:agreed.cash,swap:agreed.swapId,expires:agreed.expires});
      await manage('青训营');await scouts().click();
      const second=academyPane().locator('article').filter({has:btn('挂牌出售')});
      const sellName=await second.getByRole('heading',{level:4}).innerText();
      await second.getByRole('button',{name:'挂牌出售'}).click();
      await career();const saleBefore=await save();await manage('青训营');
      await academyPane().getByRole('button',{name:/确认出售给/}).click();
      await academyPane().getByText(/外售追踪/).waitFor();
      await career();const sold=await save();
      const sale=sold.youthAcademy.players.find(p=>p.handle===sellName);
      assert.ok(sale && sale.teamId!=='xlg');
      const income=sold.clubFinance.balance-saleBefore.clubFinance.balance;
      assert(income>0);assert.equal(saleBefore.teams[sale.teamId].budget-sold.teams[sale.teamId].budget,income);
      assert(sold.clubFinance.ledger.some(e=>e.note.includes(sellName)&&e.amount===income));
      s=await managed(sold);
      await readAgain();
      s=await save();
      assert.equal(s.transferMarket.inbox.find(b=>b.id===agreed.id)?.swapId,choice);
      assert.equal(s.transferMarket.inbox.find(b=>b.id===agreed.id)?.cash,100);
      assert(s.youthAcademy.players.some(p=>p.id===sale.id&&p.teamId===sale.teamId));
      assert(ro(s,'xlg').some(p=>p.id===youth.id&&p.youth?.xp>=40));
      assert(ro(s,'xlg').some(p=>p.id===starter.id));assert.equal(findByName(s,'TrueFreeAgent')?.teamId!=='xlg',true);
      done('academy promotion and real sale survived next match and full reload',{sold:sellName,buyer:sale.teamId,income,ownedId:youth.id,round:s.transferMarket.round});
      await manage('青训营');await academyPane().getByText(/外售追踪/).click();await shot('academy-wired');
      await manage(/收到报价/);
      const completedCard=page.locator('.mx-bid').filter({hasText:s.teams[agreed.buyerId].shortName}).first();
      await completedCard.getByRole('button',{name:'接受报价'}).click();
      await completedCard.getByRole('button',{name:'确认接受'}).click();
      await career();const accepted=await save();
      assert.equal(accepted.clubFinance.balance-s.clubFinance.balance,100);
      assert(!accepted.transferMarket.inbox.some(b=>b.id===agreed.id));
      assert(ro(accepted,'xlg').some(p=>stableKey(p)===stableKey(ro(s,agreed.buyerId).find(p=>p.id===choice))));
      assert(ro(accepted,agreed.buyerId).some(p=>stableKey(p)===stableKey(ro(s,'xlg').find(p=>p.id===agreed.playerId))));
      await readAgain();s=await save();
      assert.deepEqual(s.clubFinance.ledger,accepted.clubFinance.ledger);
      assert.deepEqual(ro(s,'xlg'),ro(accepted,'xlg'));
      done('accepted AI counter charges both real rosters exactly once',{cash:100,player:agreed.playerId,swap:choice});
      const next=ro(s,'xlg').find(p=>p.id!==s.teams.xlg.designatedIglId);
      await btn('我队阵容').click();await btn(next.handle+' 设为指挥').click();
      await btn(next.handle+' 已锁定指挥').waitFor();await btn('关闭阵容详情').click();
      s=await save();assert.equal(s.teams.xlg.designatedIglId,next.id);
      await readAgain();
      for(let i=0;i<9 && !(await btn(/^(进入我队下场直播|进入直播观赛)$/).first().isVisible());i++) await btn(/推进当前轮次|模拟本轮/).first().click();
      await startLive();
      const badge=page.locator('[data-igl="true"]').filter({hasText:next.handle});await badge.waitFor();
      const call=await test('igl-call').innerText();assert(call.includes(next.handle),call);
      await test('skip-round-btn').click();
      await page.waitForFunction(()=>/ROUND 2/.test(document.body.innerText),{},{timeout:20000});
      await career();const playing=await save();
      assert(playing.activeLiveMatch?.isCareerMatch);
      assert.equal(playing.activeLiveMatch.roundNumber,2);
      const frozen=[playing.activeLiveMatch.teamA,playing.activeLiveMatch.teamB].find(t=>t.id==='xlg');
      assert.equal(frozen.designatedIglId,next.id);
      await btn('我队阵容').click();
      const change=page.getByRole('button',{name:/ 设为指挥$/}).first();assert.equal(await change.isDisabled(),true);
      await btn('关闭阵容详情').click();
      await readAgain();await resume();
      await badge.waitFor();await page.waitForFunction(()=>/ROUND 2/.test(document.body.innerText));
      const restored=await read();assert.equal(restored.activeLiveMatch.roundNumber,2);
      await shot('igl-real-live-after-restore');
      done('fixed IGL real live call, in-match lock and real resume',{pinned:next.handle,call,round:2,match:playing.activeLiveMatch.matchId});
    }
    assert.deepEqual(record.errors,[]);
    assert.deepEqual(record.blocked,[]);
    record.ok=true;write('result.json',record);console.log('EVIDENCE',evidence);
  }catch(e){
    console.error('Failed at:',step,e.message,JSON.stringify(record.errors));
    record.error=String(e.stack||e);await shot('failure').catch(()=>{});write('result.json',record);
    throw e;
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
