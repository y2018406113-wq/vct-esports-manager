const assert=require('node:assert/strict');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE || 'playwright');
(async()=>{
 const {createServer}=await import('vite');
 const server=await createServer({server:{host:'127.0.0.1',port:4397,strictPort:true}});await server.listen();
 const b=await chromium.launch({headless:true,executablePath:process.env.PLAYWRIGHT_EXECUTABLE||undefined});
 try {
 for(const viewport of [{width:1280,height:800},{width:390,height:844}]){
 const mobile=viewport.width===390, p=await b.newPage({viewport,isMobile:mobile,hasTouch:mobile});
 p.setDefaultTimeout(7000); const errors=[];p.on('pageerror',e=>errors.push(e.message));p.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
 await p.route('**/*',r=>r.request().url().startsWith('http://127.0.0.1:4397')?r.continue():r.fulfill({status:200,body:''}));
 await p.addInitScript(()=>{localStorage.setItem('esports-manager:fan-notice-acknowledged','1');localStorage.setItem('lastSeenChangelogVersion','v4.2.4')});
 await p.goto('http://127.0.0.1:4397');
 await p.evaluate(async()=>{const {useCareerStore}=await import('/src/store/useCareerStore.ts');const {domesticTestRoster}=await import('/src/store/residency.fixture.ts');
 const s=useCareerStore;s.getState().startNewCareer('xlg','bench-ui');s.setState({teams:{...s.getState().teams,xlg:domesticTestRoster(s.getState().teams.xlg)}});});
 for(let i=0;i<3;i++){ const d=p.locator('dialog[open]').last(); if(await d.count()) await d.getByRole('button').last().click(); }
 await p.getByTestId('nav-market').click();
 await p.getByRole('combobox',{name:'选择战队'}).selectOption('FREE');
 await p.getByRole('searchbox',{name:'搜索选手或俱乐部'}).fill('yay');
 await p.locator('.mx-row').filter({hasText:/yay/i}).first().click();
 await p.getByRole('button',{name:'进入谈判室'}).click();
 await p.getByRole('combobox',{name:'签入位置'}).selectOption('bench');
 await p.getByRole('button',{name:'开始谈判'}).click();
 const promise=p.getByLabel('定位承诺');
 assert.equal(await promise.inputValue(),'rotation');
 assert.equal(await promise.locator('option[value=starter]').evaluate(el=>el.disabled),true);
 assert.equal(await promise.locator('option[value=core]').evaluate(el=>el.disabled),true);
 await p.getByRole('button',{name:'确认签约'}).click();
 await p.getByText('HERE WE GO',{exact:false}).waitFor();
 const result=await p.evaluate(async()=>{const {useCareerStore}=await import('/src/store/useCareerStore.ts');const {contractOf}=await import('/src/store/transferEngine.ts');
 const state=useCareerStore.getState(); const player=state.teams.xlg.reserves.find(p=>p.handle.toLowerCase()==='yay');
 return {bench:!!player,promise:player&&contractOf(state.transferMarket,player).promise};});
 assert.deepEqual(result,{bench:true,promise:'rotation'});assert.deepEqual(errors,[]);
 console.log(JSON.stringify({viewport,...result,errors}));await p.close();
 }
 }finally{await b.close();await server.close()}
})().catch(e=>{console.error(e);process.exitCode=1});

