// Isolated browser contexts, genuine season and final simulation via player-facing buttons.
// Run after npm run build -- --base=./; OLD_VCT_021_DIST and OLD_VCT_022_DIST optionally exercise old production saves.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {createHash}=require('node:crypto');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const dist=path.resolve('dist');
const old=[['021',process.env.OLD_VCT_021_DIST],['022',process.env.OLD_VCT_022_DIST]].filter(([,root])=>root);
const output=fs.mkdtempSync(path.join(path.resolve(process.env.V30_FINANCE_QA||'.'),'finance-'));
const result={checks:[],errors:[]};
const sha=s=>createHash('sha256').update(JSON.stringify(s)).digest('hex');
const types={'.html':'text/html; charset=utf-8','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml',
  '.png':'image/png','.woff2':'font/woff2','.webp':'image/webp','.mp3':'audio/mpeg','.json':'application/json'};
function note(name,data){result.checks.push({name,...data});console.log(name,JSON.stringify(data));}

(async()=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.EDGE_BIN,
    args:['--disable-extensions','--disable-sync','--disable-background-networking','--disable-component-update','--disable-gpu',
      '--disk-cache-dir='+output]});
  const pages=[];
  try {
    async function setup(tag,mobile=false,assetRoot=dist) {
      const context=await browser.newContext({viewport:mobile?{width:390,height:844}:{width:1480,height:950},
        isMobile:mobile,hasTouch:mobile,locale:'zh-CN',serviceWorkers:'block',reducedMotion:'reduce'});
      const origin='https://vct-finance-'+tag+'.test';
      const v={root:assetRoot};
      await context.route('**/*',route=>{
        const req=route.request(), u=new URL(req.url());
        if(u.href==='https://events.vercount.one/js')return route.fulfill({contentType:'application/javascript',body:''});
        const file=path.resolve(v.root,decodeURIComponent(u.pathname).replace(/^\//,'')||'index.html');
        if(u.origin!==origin||req.method()!=='GET'||!file.startsWith(v.root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile()){
          result.errors.push(tag+' blocked asset');return route.abort();
        }
        return route.fulfill({body:fs.readFileSync(file),contentType:types[path.extname(file)]||'application/octet-stream'});
      });
      const page=await context.newPage();pages.push({page,tag});page.setDefaultTimeout(15000);
      page.on('pageerror',e=>result.errors.push(tag+' '+e.message));
      page.on('console',e=>{if(e.type()==='error')result.errors.push(tag+' '+e.text());});
      const by=(r,n)=>page.getByRole(r,{name:n,exact:typeof n==='string'}),btn=n=>by('button',n);
      const click=locator=>mobile?locator.tap():locator.click();
      const saveBtn=()=>btn('保存存档');
      async function boot(club){
        await page.goto(origin);
        await click(btn('我知道了'));await click(btn('进入游戏'));await click(btn('2024'));
        await by('textbox','搜索战队或选手').fill(club);
        await click(page.locator('[data-team-id="hist-2024:'+club.toLowerCase()+'"]').getByRole('button',{name:'选队开档'}));
        await saveBtn().waitFor();
      }
      async function stored(){
        return page.evaluate(async()=>{
          const db=await new Promise((ok,no)=>{
            const r=indexedDB.open('vct_esports_manager_db_history_v4');r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error);
          });
          try{return await new Promise((ok,no)=>{
            const r=db.transaction('career_saves','readonly').objectStore('career_saves').getAll();
            r.onsuccess=()=>ok(r.result[0]);r.onerror=()=>no(r.error);
          });}finally{db.close();}
        });
      }
      async function save(offseason=false) {
        await click(offseason?btn('保存休赛期'):saveBtn());
        await page.getByText(offseason?'已保存休赛期进度。':'已保存存档',{exact:true}).waitFor();
        return stored();
      }
      async function complete(){
        const rollover=btn(/进入休赛期 · 备战 2025/);
        const run=btn(/模拟完成本赛段|一键完成(启点赛|大师赛|常规赛|全球冠军赛)|^进入.{1,12}(大师赛|全球冠军赛)$/).first();
        const back=btn(/只读回看 · 点击返回当前赛程/);
        for(let i=0;i<24 && !(await rollover.isVisible());i++){
          if(await back.isVisible())await click(back);
          else await click(run);
        }
        await rollover.waitFor();
        return rollover;
      }
      const shot=name=>page.screenshot({path:path.join(output,tag+'-'+name+'.png'),animations:'disabled'});
      const noOverflow=()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth);
      return {page,context,v,btn,by,click,boot,stored,save,complete,shot,noOverflow};
    }

    async function dismissAnnouncement(a,expected=false){
      const dlg=a.page.locator('.update-dialog[open]');
      if(expected) await dlg.waitFor();
      if(await dlg.isVisible()) await a.click(dlg.getByRole('button',{name:'进入游戏',exact:true}));
    }
    const euro=x=>Number(x.replace(/[^\d]/g,''));
    for(const mobile of [false,true]){
      const tag=mobile?'mobile390':'desktop', a=await setup(tag,mobile);
      await a.boot('PRX');
      await a.click(a.page.getByTestId('nav-market')); await a.click(a.by('tab','自创选手'));
      await a.by('textbox','选手 ID').fill('FinancePilot');
      const club=await a.stored();
      const seat=club.teams[club.userTeamId].roster.find(p=>p.handle==='Jinggg'); assert(seat);
      await a.by('combobox','自创替换首发').selectOption(seat.id);
      await a.click(a.btn('明星即战力'));
      for(const name of ['枪法','意识','残局','道具','抗压','指挥']) await a.by('slider',name).press('End');
      await a.click(a.btn('加入我队阵容'));
      await a.page.getByTestId('custom-register-result').filter({hasText:'FinancePilot 已加入我队阵容'}).waitFor();
      await a.click(a.by('tab','青训营')); await a.click(a.btn('Pacific'));
      await a.click(a.btn(/^派出球探/));
      await a.page.getByRole('button',{name:'挂牌出售'}).first().waitFor();
      await a.click(a.btn('生涯大厅'));

      const worlds=a.btn('一键完成全球冠军赛');
      const advance=a.btn(/模拟完成本赛段|一键完成(启点赛|大师赛|常规赛)|^进入.{1,10}(大师赛|全球冠军赛)$/).first();
      const back=a.btn(/只读回看 · 点击返回当前赛程/);
      for(let i=0;i<25 && !(await worlds.isVisible());i++){
        if(await back.isVisible()) await a.click(back); else await a.click(advance);
      }
      await worlds.waitFor();
      const gfId='hist-2024:ch-po-gf', watch=a.page.getByTestId('watch-match-btn-'+gfId).first();
      for(let i=0;i<14 && !(await watch.isVisible());i++) await a.click(a.btn('推进当前轮次'));
      await watch.waitFor();
      const before=await a.save(), game=before.championsShanghai.playoffMatches.find(m=>m.id===gfId);
      assert(game?.status==='PENDING' && [game.teamAId,game.teamBId].includes(before.userTeamId));
      const base=before.clubFinance, year=before.seasonYear;
      assert.equal(base.ledger.filter(r=>r.kind==='leagueShare').length,3);
      assert(base.ledger.some(r=>r.kind==='regularWin') && base.ledger.some(r=>r.kind==='mastersTitle') &&
        base.ledger.some(r=>r.kind==='regionalTitle'));

      await a.click(a.btn('模拟我队下场'));
      const pop=a.by('status','奖金到账提示');
      await pop.getByText('赛事奖金到账',{exact:true}).waitFor();
      assert.match(await pop.innerText(),/首尔全球冠军赛.*220,000/);
      await a.shot('receipt');
      await a.click(a.btn('关闭到账提示'));
      const after=await a.save();
      assert.equal(after.championsShanghai.championTeamId,after.userTeamId);
      const f=after.clubFinance, additions=f.ledger.slice(base.ledger.length);
      const champs=additions.filter(r=>r.kind==='championsTitle');
      assert.equal(champs.length,1);
      assert.equal(champs[0].amount,220000); assert.equal(champs[0].matchId,gfId); assert.equal(champs[0].seasonYear,year);
      const salary=additions.find(r=>r.kind==='salary');
      assert(salary?.amount<0,'managed youth wages actually debited separately');
      assert(additions.find(r=>r.kind==='leagueShare')?.amount===32000);
      assert(additions.find(r=>r.kind==='sponsorShare')?.amount>16000);
      const net=additions.reduce((n,e)=>n+e.amount,0);
      assert.equal(f.balance-base.balance,net);
      assert.equal(f.prizeMoneyEarned-base.prizeMoneyEarned,220000);
      assert.equal(new Set(f.ledger.map(r=>r.id)).size,f.ledger.length);

      await a.click(a.btn('最近战报')); const report=a.by('dialog','完赛战报');
      await report.locator('[data-finance-kind="championsTitle"][data-finance-amount="220000"]').waitFor();
      await a.shot('match-report');
      await a.click(a.btn('关闭战报'));
      await a.click(a.btn('俱乐部财务'));
      const funds=a.by('dialog','俱乐部财务');
      assert.equal(euro(await funds.getByTestId('finance-balance').innerText()),f.balance);
      await funds.locator('[data-finance-kind="championsTitle"][data-finance-amount="220000"]').waitFor();
      await a.click(funds.getByRole('button',{name:'支出',exact:true}));
      await funds.locator('[data-finance-kind="salary"]').first().waitFor();
      await a.click(funds.getByRole('button',{name:'收入',exact:true}));
      await funds.locator('[data-finance-kind="championsTitle"]').waitFor();
      await a.shot('ledger');
      await a.click(funds.getByText('赚钱途径与奖金标准',{exact:true}));
      await funds.getByRole('table',{name:'季后赛奖金标准'}).waitFor();
      assert(await a.noOverflow());
      await a.click(a.btn('关闭财务'));

      await a.page.reload(); await dismissAnnouncement(a); await a.click(a.btn('读取')); await a.btn('我队阵容').waitFor();
      const re=await a.stored(); assert.deepEqual(re.clubFinance,f);
      await a.click(a.btn('俱乐部财务'));
      assert.equal(euro(await funds.getByTestId('finance-balance').innerText()),f.balance);
      await funds.locator('[data-finance-kind="championsTitle"][data-finance-amount="220000"]').waitFor();
      assert.equal(await pop.count(),0,'reload does not pop or repay the same receipt');
      await a.click(a.btn('关闭财务'));
      await a.click(a.page.getByTestId('nav-market'));
      await a.click(a.btn('俱乐部财务'));
      assert.equal(euro(await funds.getByTestId('finance-balance').innerText()),f.balance);
      await a.click(a.btn('关闭财务'));
      await a.click(a.btn('生涯大厅'));
      await a.click(a.btn(/进入休赛期 · 备战 2025/));
      const off=await a.save(true);
      assert.deepEqual(off.clubFinance,f);
      note(tag,{year,champion:'PRX',final:gfId,before:base.balance,after:f.balance,
        championPrize:champs[0].amount,net,perItem:additions.map(e=>[e.kind,e.amount]),reload:true,noDuplicateOnRollover:true});
      await a.context.close();
    }
    for(const [previous,root] of old){
      const a=await setup('old-'+previous+'-edg',false,path.resolve(root));
      await a.boot('EDG'); await a.complete();
      const original=await a.save();
      assert.equal(original.seasonYear,2024);
      assert(original.championshipHistory[0]?.championTeamId);
      assert(!original.clubFinance.ledger.some(settlement=>settlement.kind==='championsTitle'));
      a.v.root=dist;
      await a.page.reload(); await a.btn('读取').waitFor();
      await dismissAnnouncement(a,previous==='021');
      await a.click(a.btn('读取')); await a.btn('我队阵容').waitFor();
      const opened=await a.stored(); assert.equal(sha(opened),sha(original));
      await a.click(a.btn('俱乐部财务'));
      const funds=a.by('dialog','俱乐部财务');
      assert.equal(euro(await funds.getByTestId('finance-balance').innerText()),original.clubFinance.balance);
      assert.equal(await funds.locator('[data-finance-kind="championsTitle"]').count(),0);
      await a.shot('unchanged-wallet');
      await a.click(a.btn('关闭财务'));
      const saved=await a.save();
      assert.deepEqual(saved.clubFinance,original.clubFinance);
      assert.deepEqual(saved.championshipHistory,original.championshipHistory);
      if(original.playerHonors) assert.deepEqual(saved.playerHonors,original.playerHonors);
      note('old '+previous+' 2024 EDG',{balance:original.clubFinance.balance,history:original.championshipHistory.length,
        oldArchiveSha:sha(original),honorsPreserved:!!original.playerHonors,unchangedWallet:true,noRetroactivePrize:true});
      await a.context.close();
    }
    assert.deepEqual(result.errors,[]);
    result.ok=true;
  } catch(error) {
    await Promise.allSettled(pages.filter(x=>!x.page.isClosed()).map(x=>x.page.screenshot({
      path:path.join(output,x.tag+'-failure.png'),animations:'disabled',
    })));
    throw error;
  } finally {
    fs.writeFileSync(path.join(output,'result.json'),JSON.stringify(result,null,2));
    console.log('Evidence:',output);
    await browser.close();
  }
})().catch(err=>{console.error(err);process.exitCode=1;});
