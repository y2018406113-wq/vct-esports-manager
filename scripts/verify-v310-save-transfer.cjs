// No live requests, no personal profile, no real clipboard, no injected saves.
// OLD_022_DIST and OLD_023_DIST point at verified, read-only release packages.
const assert=require('node:assert/strict'), fs=require('node:fs'), path=require('node:path');
const {createHash}=require('node:crypto');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const current=path.resolve('dist'), old22=path.resolve(process.env.OLD_022_DIST), old23=path.resolve(process.env.OLD_023_DIST);
const out=path.resolve(process.env.SAVE_QA || '../qa');
fs.mkdirSync(out,{recursive:true});
const output=fs.mkdtempSync(path.join(out,'migration-'));
const sha=val=>createHash('sha256').update(Buffer.isBuffer(val)?val:JSON.stringify(val)).digest('hex');
const indexHash=base=>sha(fs.readFileSync(path.join(base,'index.html')));
assert.equal(indexHash(old22),'392959ed578eed998dd897ab9e952dfd8f0ac23a8191f8f0a0548bbea7827d69');
assert.equal(indexHash(old23),'0034464c1c75e485886b8b376d07594fde088bc8cf3b1ff8fb132f5e7a96aae6');
const source='https://old-vct.test', destination='https://djmgr.cn';
const evidence={source,destination,offline:true,clipboard:'isolated virtual clipboard',steps:[],errors:[],
  hashes:{old22:indexHash(old22),old23:indexHash(old23),current:indexHash(current)}};
const note=(name,details)=>{evidence.steps.push({name,...details});console.log(name,JSON.stringify(details));};
const plain=s=>JSON.parse(JSON.stringify(s));
const mime={'.html':'text/html; charset=utf-8','.js':'application/javascript','.css':'text/css',
  '.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.woff2':'font/woff2','.mp3':'audio/mpeg','.json':'application/json'};

(async()=>{
  const browser=await chromium.launch({executablePath:process.env.EDGE_BIN,headless:true,downloadsPath:output,
    args:['--disable-background-networking','--disable-sync','--disable-extensions','--disable-component-update',
      '--host-resolver-rules=MAP * ~NOTFOUND','--disk-cache-dir='+output,'--use-gl=angle','--use-angle=swiftshader',
      '--enable-unsafe-swiftshader','--renderer-process-limit=2']});
  try {
    async function run(mobile){
      const tag=mobile?'mobile390':'desktop1480';
      const context=await browser.newContext({viewport:mobile?{width:390,height:844}:{width:1480,height:950},
        isMobile:mobile,hasTouch:mobile,locale:'zh-CN',serviceWorkers:'block',reducedMotion:'reduce',acceptDownloads:true});
      // Exercise the async ClipboardItem and fallback paths without reading/writing the user's OS clipboard.
      await context.addInitScript(isMobile=>{
        Object.defineProperty(navigator,'clipboard',{value:{
          async write([item]){
            if(isMobile)throw new Error('denied in mobile test');
            window.testClipboard=await (await item.getType('text/plain')).text();
          },
          async writeText(text){if(isMobile)throw new Error('denied');window.testClipboard=text;},
        }});
      },mobile);
      const baseline=mobile?old23:old22, hist=!mobile;
      let sourceRoot=baseline;
      await context.route('**/*',route=>{
        const req=route.request(),u=new URL(req.url());
        if(u.href==='https://events.vercount.one/js')return route.fulfill({contentType:'application/javascript',body:''});
        const dist=u.origin===source?sourceRoot:current;
        const file=path.resolve(dist,decodeURIComponent(u.pathname).replace(/^\//,'')||'index.html');
        if(![source,destination].includes(u.origin)||req.method()!=='GET'||!file.startsWith(dist+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile()){
          evidence.errors.push(tag+' unexpected asset: '+u.origin+u.pathname);return route.abort();
        }
        return route.fulfill({body:fs.readFileSync(file),contentType:mime[path.extname(file)]||'application/octet-stream'});
      });
      const page=await context.newPage();
      page.setDefaultTimeout(18000);
      page.on('pageerror',e=>evidence.errors.push(tag+' '+e.message));
      page.on('console',e=>{if(e.type()==='error')evidence.errors.push(tag+' '+e.text());});
      const by=(r,n)=>page.getByRole(r,{name:n,exact:typeof n==='string'}), btn=n=>by('button',n);
      const click=l=>mobile?l.tap():l.click();
      const act=n=>click(btn(n));
      const test=id=>page.getByTestId(id);
      async function enter(url,version){
        await page.goto(url);await act('我知道了');
        const update=by('dialog','《电竞经理》版本更新公告');
        assert.equal((await update.locator('.update-heading strong').innerText()).trim(),version);
        await act('进入游戏');await update.waitFor({state:'hidden'});
      }
      async function choose(needle,hist=false){
        if(hist)await click(btn('2024'));
        await by('textbox','搜索战队或选手').fill(needle);
        await click(page.locator('[data-team-id$="'+needle.toLowerCase()+'"]').getByRole('button',{name:'选队开档'}));
        await btn('保存存档').waitFor();
      }
      async function snapshots(hist=false){
        return page.evaluate(async historical=>{
          const db=await new Promise((ok,no)=>{
            const r=indexedDB.open('vct_esports_manager_db'+(historical?'_history_v4':''));
            r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error);
          });
          try{
            if(!db.objectStoreNames.contains('career_saves'))return [];
            return await new Promise((ok,no)=>{
              const r=db.transaction('career_saves','readonly').objectStore('career_saves').getAll();
              r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error);
            });
          }finally{db.close();}
        },hist);
      }
      async function save(hist=false){
        await click(btn('保存存档'));
        await page.getByText('已保存存档',{exact:true}).waitFor();
        return (await snapshots(hist))[0];
      }
      async function inspectViewport(){
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth),0,'viewport overflow');
      }
      async function shot(name){await page.screenshot({path:path.join(output,tag+'-'+name+'.png'),animations:'disabled'});}

      async function exportBoth(label){
        await act(label);
        const received=page.waitForEvent('download');
        await act('下载 .json');const file=await received;
        assert.ok(file.suggestedFilename().endsWith('.json'));
        const json=fs.readFileSync(await file.path(),'utf8');
        const envelope=JSON.parse(json);
        assert.equal(sha(envelope.snapshot),envelope.sha256);
        await act('一键复制存档码');
        let code;
        if(mobile){
          const manual=page.getByLabel('手动复制存档码');
          await manual.waitFor(); code=await manual.inputValue();
        } else {
          await page.getByText('存档码已复制，可粘贴到另一台设备或新域名。',{exact:true}).waitFor();
          code=await page.evaluate(()=>window.testClipboard);
        }
        const fromCode=Buffer.from(code.split('.')[1],'base64url').toString('utf8');
        const decoded=JSON.parse(fromCode);
        assert.equal(sha(decoded.snapshot),decoded.sha256);
        if(label==='导出存档'){
          // A current career snapshot is timestamped at export, not at last disk save.
          const {updatedAt:a,...fromFile}=envelope.snapshot;
          const {updatedAt:b,...fromPaste}=decoded.snapshot;
          assert.ok(Date.parse(a)<=Date.parse(b));
          assert.deepEqual(fromFile,fromPaste);
        } else assert.equal(fromCode,json);
        await inspectViewport(); await shot('backup');
        await act('关闭存档迁移');
        return {json,code,envelope};
      }
      const pane=by('dialog','导入存档');
      async function upload(data){
        await pane.getByLabel('选择 .json 文件').setInputFiles({
          name:'career.json',mimeType:'application/json',buffer:Buffer.from(data)});
      }
      async function validate(data,asCode=false) {
        await act('导入存档');
        if(asCode)await pane.getByLabel('粘贴存档码').fill(data.code);else await upload(data.json);
        await act('校验存档');
        await Promise.race([pane.getByText('校验通过 · 待导入',{exact:true}).waitFor(),
          pane.getByRole('alert').waitFor().then(async()=>{throw Error(await pane.getByRole('alert').innerText());})]);
        await inspectViewport();
      }
      const readRows=()=>snapshots(hist);
      try{
        await enter(source,hist?'v2.9.0':'v3.0.0');
        await choose(hist?'EDG':'XLG',hist);
        if(hist){
          const next=test('circuit-next-match');
          for(let i=0;i<8&&!(await next.isVisible());i++)await act('模拟当前轮');
          await next.waitFor();await click(test('nav-live-match-tab'));
          const launch=test('launch-live-match-btn');
          if(await launch.isVisible())await click(launch);
          await click(test('quick-auto-bp-btn'));await test('tactical-map-canvas').waitFor();
          await click(test('skip-round-btn'));await page.waitForFunction(()=>/ROUND 2/.test(document.body.innerText));
          await act('生涯大厅');
        }
        const before=await save(hist);
        const id=before.slotId;
        assert.equal(before.seasonYear,hist?2024:2026);
        if(hist){
          assert.equal(before.activeLiveMatch.roundNumber,2);
          assert.equal(before.teams[before.userTeamId].roster.find(p=>p.handle==='ZmjjKK').rating,94);
        }
        sourceRoot=current;
        await page.reload();await act('进入游戏');
        const donor=await exportBoth(hist?'导出 2024 EDG 存档':'导出 2026 XLG 存档');
        assert.deepEqual(donor.envelope.snapshot,plain(before));
        await enter(destination,'v3.1.0');
        assert.equal((await readRows()).length,0);
        await act('导入存档');await upload(JSON.stringify({...donor.envelope,snapshot:{...before,currentWeek:99}}));
        await act('校验存档');await pane.getByRole('alert').filter({hasText:'校验失败'}).waitFor();
        assert.equal((await readRows()).length,0);await act('关闭存档迁移');
        await validate(donor,mobile);
        await act('确认导入并读取');await btn('保存存档').waitFor();
        assert.deepEqual(plain((await readRows())[0]),plain(before));
        await page.reload();await act('读取');await btn('保存存档').waitFor();
        if(hist){
          await click(test('nav-resume-watch-btn'));await test('tactical-map-canvas').waitFor();
          await page.waitForFunction(()=>/ROUND 2/.test(document.body.innerText));
          await click(test('skip-round-btn'));await page.waitForFunction(()=>/ROUND 3/.test(document.body.innerText));
          await act('生涯大厅');
        } else {
          await act(/推进当前轮次|模拟本轮/);
        }
        const later=await save(hist);
        assert.equal(later.slotId,id);
        if(hist)assert.equal(later.activeLiveMatch.roundNumber,3);
        else assert.ok(Object.keys(later.matchReports??{}).length>0);
        const reexport=await exportBoth('导出存档');
        assert.equal(reexport.envelope.snapshot.careerId,later.careerId);
        assert.deepEqual(reexport.envelope.snapshot.clubFinance,plain(later.clubFinance));
        await act('选队大厅');
        await validate(donor,!mobile);
        const overwrite=btn('确认备份并覆盖');
        assert.equal(await overwrite.isDisabled(),true);
        await shot('confirm');
        await act('取消导入');
        assert.deepEqual(plain(await readRows()),[plain(later)]);
        await act('关闭存档迁移');
        await validate(donor,!mobile);await click(pane.getByRole('checkbox'));await click(overwrite);
        await btn('保存存档').waitFor();
        const rows=await readRows();
        assert.equal(rows.length,2);
        assert.deepEqual(plain(rows.find(s=>s.slotId===id)),plain(before));
        const backup=rows.find(s=>s.slotId!==id);
        assert.ok(backup.slotId.includes('before-import:'));
        const expected={...later,slotId:backup.slotId};
        if(hist) expected.activeLiveMatch={...later.activeLiveMatch,scope:JSON.stringify([backup.slotId,later.careerId,later.seasonYear])};
        assert.deepEqual(plain(backup),plain(expected));
        await page.reload();
        const row=page.locator('.save-row').filter({hasText:'覆盖前备份'});
        await row.waitFor(); await inspectViewport(); await shot('recovery');
        await click(row.getByRole('button',{name:'读取',exact:true}));await btn('保存存档').waitFor();
        if(hist){
          await click(test('nav-resume-watch-btn'));await test('tactical-map-canvas').waitFor();
          await page.waitForFunction(()=>/ROUND 3/.test(document.body.innerText));
          await act('生涯大厅');
        }
        const recovered=await exportBoth('导出存档');
        assert.equal(recovered.envelope.snapshot.slotId,backup.slotId);
        assert.deepEqual(recovered.envelope.snapshot.clubFinance,plain(later.clubFinance));
        await page.goto(source);await btn('读取').waitFor();
        assert.deepEqual(plain(await readRows()),[plain(before)]);
        note(tag,{release:hist?'022':'023',firstImport:mobile?'code':'json',sha256:sha(before),size:Buffer.byteLength(donor.json),
          year:before.seasonYear,protected:true,backup:true,round:hist?'2→3→2 + recovery 3':undefined,
          reports:Object.keys(later.matchReports??{}).length});
      } catch(error){
        await shot('failure').catch(()=>{});
        const messages=await page.getByRole('alert').allTextContents().catch(()=>[]);
        console.error('UI alerts:',messages);
        throw error;
      }finally{await context.close();}
    }
    for(const mobile of [false,true])await run(mobile);
    assert.deepEqual(evidence.errors,[]);evidence.ok=true;
  } finally {
    fs.writeFileSync(path.join(output,'result.json'),JSON.stringify(evidence,null,2));
    await browser.close();console.log('Evidence:',output);
  }
})().catch(e=>{console.error(e);process.exitCode=1;});
