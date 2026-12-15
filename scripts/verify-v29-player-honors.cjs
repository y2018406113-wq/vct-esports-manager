// Isolated browser contexts, genuine clickable full-season simulation and IndexedDB reads.
// Run after npm run build -- --base=./; OLD_VCT_DIST optionally tests an actual 021 save.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {createHash}=require('node:crypto');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const dist=path.resolve('dist'), old=process.env.OLD_VCT_DIST;
const output=fs.mkdtempSync(path.join(path.resolve(process.env.V29_HONORS_QA||'.'),'honors-'));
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
      const origin='https://vct-awards-'+tag+'.test';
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

    for (const mobile of [false,true]){
      const role=mobile?'mobile390':'desktop';
      const a=await setup(role,mobile);
      await a.boot('PRX');
      await a.click(a.page.getByTestId('nav-market'));await a.click(a.by('tab','自创选手'));
      await a.by('textbox','选手 ID').fill('HonorPilot');
      await a.page.locator('#mx-age').fill('35');
      const club=await a.stored();
      const seat=club.teams[club.userTeamId].roster.find(p=>p.handle==='Jinggg');
      assert(seat);
      await a.by('combobox','自创替换首发').selectOption(seat.id);
      await a.click(a.btn('明星即战力'));
      for(const name of ['枪法','意识','残局','道具','抗压','指挥']) await a.by('slider',name).press('End');
      await a.click(a.btn('加入我队阵容'));
      await a.page.getByTestId('custom-register-result').filter({hasText:'HonorPilot 已加入我队阵容'}).waitFor();
      await a.click(a.btn('生涯大厅'));
      await a.complete();const initial=await a.save();
      const hero=Object.values(initial.playerHonors.players).find(p=>p.handle==='HonorPilot');
      assert(hero);
      const title=hero.awards.find(e=>e.kind==='champions');
      const fmvp=hero.awards.find(e=>e.kind==='fmvp'&&e.event==='首尔全球冠军赛');
      assert(title&&fmvp,'verified world title and world final ACS award');
      assert.equal(title.club.shortName,'PRX');assert.equal(title.year,2024);
      assert.equal(initial.championsShanghai.championTeamId,title.club.id);
      assert(hero.awards.some(e=>e.kind==='grandSlam'));
      await a.click(a.btn('我队阵容'));
      await a.click(a.btn('查看 HonorPilot 的个人荣誉柜'));
      const cabinet=a.by('dialog','HonorPilot · 个人荣誉柜');
      await cabinet.locator('[data-honor-kind="fmvp"]').filter({hasText:'首尔全球冠军赛'}).waitFor();
      await cabinet.locator('[data-honor-kind="champions"]').filter({hasText:'2024 · 首尔全球冠军赛 · PRX'}).waitFor();
      assert(await a.noOverflow());
      await a.shot('cabinet');
      await a.click(a.btn('关闭个人荣誉柜'));await a.click(a.btn('关闭阵容详情'));
      await a.page.reload();
      await a.click(a.btn('读取'));await a.btn('我队阵容').waitFor();
      const reopened=await a.stored();
      assert.equal(sha(reopened.playerHonors),sha(initial.playerHonors));
      await a.click(a.btn(/.*2024 赛季年度颁奖.*查看颁奖与名人堂/));
      const annual=a.by('region','赛区年度颁奖摘要');
      await annual.getByRole('button',{name:/赛区年度 MVP/}).first().waitFor();
      await annual.getByRole('button',{name:/赛区年度一阵/}).first().waitFor();
      await a.shot('annual');
      await a.click(a.btn('生涯大厅'));
      await a.click(a.btn(/进入休赛期 · 备战 2025/));
      const off=await a.save(true);
      assert.equal(off.seasonYear,2025);
      const retired=off.playerHonors.players[hero.id];
      assert.equal(retired.retirement.year,2024);
      assert.deepEqual(retired.awards,hero.awards);
      await a.click(a.btn('赛季数据'));await a.click(a.btn('名人堂'));
      const hall=a.by('region','联盟与俱乐部名人堂');
      await hall.getByRole('searchbox').fill('HonorPilot');
      await a.click(a.btn('查看 HonorPilot 的退役荣誉柜'));
      await cabinet.getByText('2024 退役 · PRX · 联盟名人堂',{exact:true}).waitFor();
      await a.click(a.btn('关闭个人荣誉柜'));
      await hall.getByRole('combobox').selectOption('prx');
      await a.btn('查看 HonorPilot 的退役荣誉柜').waitFor();
      assert(await a.noOverflow());
      await a.shot('club-hall');
      note(role,{club:title.club.shortName,world:'首尔全球冠军赛',won:2024,fmvpAcs:fmvp.acs,
        nextSeason:off.seasonYear,retired:retired.retirement.year,totalHonors:hero.awards.length,
        leagueAndClub:true,archiveSha:sha(retired.awards)});
      await a.context.close();
    }

    if(old){
      const a=await setup('actual-021-edg',false,path.resolve(old));
      await a.boot('EDG');await a.complete();const oldSave=await a.save();
      assert.equal(oldSave.seasonYear,2024);
      assert.equal(oldSave.playerHonors,undefined);
      assert(oldSave.championshipHistory[0]?.championTeamId);
      a.v.root=dist;
      await a.page.reload();await a.click(a.btn('读取'));await a.btn('我队阵容').waitFor();
      const read=await a.stored();
      assert.equal(sha(read),sha(oldSave),'opening old saves is read-only');
      assert.deepEqual(read.championshipHistory,oldSave.championshipHistory);
      await a.click(a.btn('我队阵容'));
      await a.click(a.btn('查看 ZmjjKK 的个人荣誉柜'));
      const legacy=a.by('dialog','ZmjjKK · 个人荣誉柜');
      await legacy.waitFor();
      const verifiedKinds=await legacy.locator('[data-honor-kind]').evaluateAll(nodes=>nodes.map(n=>n.dataset.honorKind));
      assert(verifiedKinds.every(kind=>['matches100','kills1000'].includes(kind)),
        'legacy appearance/kill evidence can backfill milestones, never individual competition awards');
      await a.shot('legacy-read');
      note('021 old 2024 EDG',{records:oldSave.championshipHistory.length,verifiedMilestones:verifiedKinds,noInventedAwards:true,unchanged:true,sha:sha(oldSave)});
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
