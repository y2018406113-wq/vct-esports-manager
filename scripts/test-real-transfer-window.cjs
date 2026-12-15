// Real offline production-build acceptance. No user/browser profile; only new isolated IndexedDB slots.
const {chromium}=require(process.env.PLAYWRIGHT_PATH||'playwright');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const base='http://127.0.0.1:57290', dist=path.resolve('dist'), evidence=process.env.TRADE_EVIDENCE;
const sha=x=>crypto.createHash('sha256').update(JSON.stringify(x)).digest('hex');
const key=p=>p.id.split(':p:').at(-1);
const report={};
(async()=>{
  const browser=await chromium.launch({headless:true,executablePath:process.env.EDGE_BIN,
    args:['--disable-extensions','--disable-sync','--disable-background-networking','--disable-component-update','--renderer-process-limit=2']});
  async function run(mode){
    const old=mode==='old020',phone=mode==='390px', errors=[],proof={errors};
    let assets=old?path.resolve(process.env.OLD_DIST):dist;
    const context=await browser.newContext({viewport:phone?{width:390,height:844}:{width:1480,height:990},
      isMobile:phone,hasTouch:phone,deviceScaleFactor:1,reducedMotion:'reduce',locale:'zh-CN',serviceWorkers:'block'});
    const page=await context.newPage();page.setDefaultTimeout(13500);
    page.on('pageerror',e=>errors.push(e.message));page.on('console',e=>{if(e.type()==='error')errors.push(e.text());});
    await context.route('**/*',r=>{
      const u=new URL(r.request().url());
      if(u.origin!==base||r.request().method()!=='GET')return r.fulfill({status:200,contentType:'application/javascript',body:''});
      const f=path.resolve(assets,'.'+(u.pathname==='/'?'/index.html':decodeURIComponent(u.pathname)));
      if(!f.startsWith(assets+path.sep)||!fs.existsSync(f)||!fs.statSync(f).isFile())return r.fulfill({status:404,body:''});
      return r.fulfill({path:f});
    });
    const btn=(name,view=page)=>view.getByRole('button',{name,exact:typeof name==='string'});
    const windowStatus=()=>page.getByRole('region',{name:'转会窗状态'});
    const room=()=>page.getByRole('dialog',{name:'转会谈判室'});
    const market=async()=>{await page.getByTestId('nav-market').first().click(); await windowStatus().waitFor();};
    const shot=async name=>{if(evidence){await page.evaluate(()=>document.fonts.ready);await page.screenshot({path:path.join(evidence,mode+'-'+name+'.png'),animations:'disabled'});}};
    const save=async(wait=()=>true)=>{
      let last;
      for(let i=0;i<90;i++){
        last=await page.evaluate(name=>new Promise((resolve,reject)=>{
          const req=indexedDB.open(name);
          req.onerror=()=>reject(req.error);req.onsuccess=()=>{
            const db=req.result;
            if(!db.objectStoreNames.contains('career_saves')){db.close();return resolve(undefined);}
            const read=db.transaction('career_saves').objectStore('career_saves').getAll();
            read.onerror=()=>reject(read.error);read.onsuccess=()=>{resolve(read.result[0]);db.close();};
          };
        }),old?'vct_esports_manager_db_history_v4':'vct_esports_manager_db');
        if(last&&wait(last))return last;
        await page.waitForTimeout(110);
      }
      throw Error('autosave condition not met '+String(wait)+'; last '+JSON.stringify({phase:last?.phase,home:last?.userTeamId,sale:last?.transferMarket?.news?.[0],talk:last?.transferMarket?.talk}));
    };
    const choose=async name=>{
      await page.getByRole('textbox',{name:'搜索战队或选手'}).fill(name.toUpperCase());
      await page.locator('[data-team-id="'+name+'"],[data-team-id$=":'+name+'"]').getByRole('button',{name:'选队开档'}).click();
      await btn('保存存档').waitFor();
    };
    const safeWidth=async()=>{if(phone)assert(await page.evaluate(()=>document.documentElement.scrollWidth<=391),'390px horizontal overflow');};
    const home=s=>s.teams[s.userTeamId];
    const league=s=>Object.values(s.teams).flatMap(t=>[...t.roster,...t.reserves||[]]).concat(s.freeAgents);
    let step='boot';
    try {
      await page.goto(base);
      await btn('我知道了').click();
      await btn('进入游戏').click();
      if(old){
        step='020 old slot and genuine match';
        await btn('2024').click();await choose('edg');
        assert.equal((await save()).seasonYear,2024);
        const f=page.getByTestId('circuit-next-match');
        for(let i=0;i<8&&!(await f.isVisible());i++)await btn('模拟当前轮').click();
        await f.waitFor();
        await page.getByTestId('nav-live-match-tab').click();
        await page.getByTestId('quick-auto-bp-btn').click();
        await page.getByTestId('tactical-map-canvas').waitFor();
        await page.getByTestId('skip-round-btn').click();
        const before=await save(s=>s.activeLiveMatch?.roundNumber===2);
        assert.equal(home(before).roster.find(p=>p.handle==='ZmjjKK').rating,94);
        assert.equal(before.transferMarket.closedWindow,undefined);
        const digest=sha(before);
        assets=dist;await page.reload();await btn('读取').click();await btn('保存存档').waitFor();
        assert.equal(sha(await save()),digest,'opening the old slot wrote to it');
        await market();assert.equal(await windowStatus().getAttribute('data-state'),'locked');
        await page.getByTestId('nav-resume-watch-btn').click();
        await page.waitForFunction(()=>document.body.innerText.includes('ROUND 2'));
        await page.getByTestId('skip-round-btn').click();
        const after=await save(s=>s.activeLiveMatch?.roundNumber===3);
        assert.equal(before.activeLiveMatch.matchId,after.activeLiveMatch.matchId);
        proof.old={year:2024,rating:94,rounds:[2,3],untouchedOnLoad:true,firstSha:digest};
        await shot('resume');assert.deepEqual(errors,[]);report[mode]=proof;return;
      }
      await choose('xlg');await market();const initial=await save();
      assert.equal(await windowStatus().getAttribute('data-state'),'open');
      await btn('推销我队选手').click();
      await page.getByLabel('买方赛区').selectOption('EMEA');
      await page.getByLabel('目标战队').selectOption('fnc');
      const person=page.getByLabel('推销选手'),outgoing=home(initial).roster[0];
      await person.selectOption(outgoing.id);
      const cash=Number(await page.getByLabel('转会要价').inputValue());
      step='pure sale';
      await btn('提交推销报价').click();await safeWidth();await shot('cash-sale');
      await btn('确认转出').click();
      const sold=await save(s=>home(s).roster.length===4);
      assert.equal(sold.clubFinance.balance-initial.clubFinance.balance,cash);
      assert.deepEqual(sold.freeAgents,initial.freeAgents);
      assert.deepEqual(sold.teams.fnc.roster,initial.teams.fnc.roster);
      assert(sold.teams.fnc.reserves.some(p=>key(p)===key(outgoing)));
      assert.deepEqual(league(sold).map(key).sort(),league(initial).map(key).sort());
      proof.sale={player:outgoing.handle,cash,received:sold.clubFinance.balance-initial.clubFinance.balance,starters:4};
      step='close and real-match blocks + reload';
      await btn('结束转会窗').click();
      assert.equal(await windowStatus().getAttribute('data-state'),'open');
      await page.getByRole('status').filter({hasText:'首发仅 4/5 人'}).first().waitFor();
      await btn('生涯大厅').click();
      await btn('一键完成启点赛').click();
      await page.getByRole('status',{name:'开赛阵容检查'}).waitFor();
      assert.equal((await save()).transferMarket.closedWindow,undefined);
      await shot('needs-five');
      await page.reload();
      await btn('读取').click();await btn('保存存档').waitFor();
      assert.equal(home(await save()).roster.length,4);
      await market();
      proof.partialReload=true;
      const swap=async(seller,members,wanted,kind)=>{
        const before=await save();
        step=kind+' '+seller+' '+members+'-for-'+wanted;
        await btn('全联盟名单').click();
        await btn('CN').click();
        await page.getByLabel('选择战队').selectOption(seller);
        await page.locator('button.mx-row').first().click();
        await btn('进入谈判室').click();
        await room().getByLabel('转会形式').selectOption(kind);
        if(kind==='swap'){
          let outgoing=room().getByRole('checkbox',{name:/^送出 /});
          for(let i=0;i<await outgoing.count();i++) await outgoing.nth(i).setChecked(i<members);
          const incoming=room().getByRole('checkbox',{name:/^引进 /});
          for(let i=1;i<wanted;i++) await incoming.nth(i).check();
        }
        await btn('开始谈判',room()).click();
        await btn(/按要价/,room()).click();await btn('提交报价',room()).click();
        const agreed=(await save(s=>s.transferMarket.talk?.stage==='personal'&&s.transferMarket.talk.sellerId===seller)).transferMarket.talk;
        assert.equal(agreed.targetIds.length,wanted);assert.equal(agreed.outgoingIds.length,members);
        await safeWidth();if(kind==='swap')await shot('exchange-'+members+'-for-'+wanted);
        await btn('确认签约',room()).click();await btn('返回转会市场',room()).click();
        const after=await save(s=>!s.transferMarket.talk&&home(s).roster.length===home(before).roster.length+wanted-members);
        assert.deepEqual(league(after).map(key).sort(),league(before).map(key).sort());
        const terms=agreed.targetIds.map(id=>after.transferMarket.contracts[id.split(':p:').at(-1)]);
        const payroll=terms.reduce((n,t)=>n+t.years*t.salary,0);
        assert.equal(after.clubFinance.balance-before.clubFinance.balance,-agreed.cash-payroll);
        return {seller,members,wanted,fee:agreed.cash,payroll,starters:home(after).roster.length};
      };
      proof.trades=[await swap('edg',2,1,'swap'),await swap('blg',1,2,'swap'),await swap('fpx',0,1,'cash')];
      step='AI-fill, lock and actual game';
      const preClose=await save();
      assert.equal(home(preClose).roster.length,5);
      assert(Object.values(preClose.teams).some(t=>t.id!==preClose.userTeamId&&t.roster.length===4));
      await btn('结束转会窗').click();
      const closed=await save(s=>s.transferMarket.closedWindow==='2026:KICKOFF');
      assert.equal(closed.clubFinance.balance,preClose.clubFinance.balance);
      assert(Object.values(closed.teams).every(t=>t.roster.length===5&&t.budget>=0&&
        [...t.roster,...t.reserves||[]].filter(p=>p.originRegion&&p.originRegion!==t.region).length<=2));
      proof.aiFilled=Object.values(preClose.teams).filter(t=>t.roster.length<5).length;
      await btn('全联盟名单').click();
      await page.getByLabel('选择战队').selectOption('edg');
      assert.equal(await btn('进入谈判室').isDisabled(),true);
      await btn('全部').click();
      await page.getByLabel('选择战队').selectOption('FREE');
      assert.equal(await btn('进入谈判室').isEnabled(),true);
      await safeWidth();await shot('locked');
      await btn('生涯大厅').click();await btn('推进当前轮次').first().click();
      await save(s=>Object.values(s.kickoffBrackets).flat().some(f=>f.status==='COMPLETED'&&f.teamAId&&f.teamBId));
      proof.actualRound=true;
      assert.deepEqual(errors,[]);report[mode]=proof;
    } catch(e){
      console.error(mode,step,e.message,errors,(await page.locator('body').innerText()).slice(-1300));
      await shot('failure');throw e;
    } finally {await context.close();}
  }
  try{
    for(const mode of ['desktop','390px',...(process.env.OLD_DIST?['old020']:[])])await run(mode);
    if(evidence)fs.writeFileSync(path.join(evidence,'browser-proof.json'),JSON.stringify(report,null,2));
    console.log(JSON.stringify(report));
  }finally{await browser.close();}
})().catch(()=>{process.exitCode=1;});
