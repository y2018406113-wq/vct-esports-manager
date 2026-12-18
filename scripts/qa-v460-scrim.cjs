const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const q=path.resolve(process.argv[2]),dist=path.join(q,'dist-reviewed'),prev=path.resolve(q,'../v380-qa');
const native=require(path.join(prev,'arena.cjs'));
const btn=(p,n)=>p.getByRole('button',{name:n,exact:typeof n==='string'});
async function open(b,width){
 const proxy={newContext:o=>b.newContext({...o,hasTouch:width===390,isMobile:width===390,acceptDownloads:true})};
 return native.open(proxy,{width,height:width===390?844:800,scale:width===390?2:1,localDist:dist});
}
async function load(p,file){
 await btn(p,'导入存档').click();
 await p.locator('input[type=file][accept*="json"]').setInputFiles(file);
 await btn(p,'校验存档').click();
 await btn(p,'确认导入并读取').click({timeout:90000});
}
async function bp(p,map){
 const t=id=>p.getByTestId(id);
 await btn(p,'进入我队下场直播').click();
 await t('pre-match-bp-stage').waitFor({timeout:35000});
 for(let n=0;n<15;n++){
  if(await t('draft-map-tab-0').isVisible())break;
  if(await t('goto-agent-draft-btn').isVisible()){await t('goto-agent-draft-btn').click();break;}
  const el=await p.waitForFunction(m=>{
    const find=id=>document.querySelector('[data-testid="'+id+'"]');
    const enter=find('goto-agent-draft-btn'),draft=find('draft-map-tab-0'),side=find('bp-side-attack');
    if(enter&&enter.getClientRects().length)return 'goto-agent-draft-btn';
    if(draft&&draft.getClientRects().length)return 'done';
    if(side&&side.getClientRects().length&&!side.disabled)return 'bp-side-attack';
    const available=[...document.querySelectorAll('[data-testid^=bp-map-action-]:enabled')].filter(x=>x.getClientRects().length);
    const target=available.find(x=>x.dataset.testid==='bp-map-action-'+m);
    if(target?.getAttribute('aria-label')?.startsWith('选'))return target.dataset.testid;
    return available.find(x=>x!==target)?.dataset.testid??available[0]?.dataset.testid??null;
  },map);
  const act=await el.jsonValue();if(act==='done')break;
  await t(act).click();
 }
 const entry=p.locator('[data-testid^=draft-map-tab-]');
 await entry.first().waitFor();
 const tabs=await entry.allTextContents();
 const tab=entry.filter({hasText:native.maps[map]}).first();
 if(!await tab.count())throw Error('Required experimental map not drafted: '+JSON.stringify(tabs));
 await tab.click();
 const intel=t('lab-bp-intel');await intel.waitFor();
 const a=intel.getByRole('button',{name:/采纳训练方案 A/}), b=intel.getByRole('button',{name:/采纳训练方案 B/});
 assert.equal(await a.isEnabled(),true);
 assert.equal(await b.isEnabled(),false,'Unregistered academy player cannot be moved into an official five');
 const seat=t('draft-player-slot-0');
 await seat.click();
 await t('agent-pick-phoenix').click();
 assert.equal(await seat.getAttribute('data-agent-id'),'phoenix');
 await a.click();
 assert.equal(await seat.getAttribute('data-agent-id'),'jett');
 await p.getByText('备战已保存 · 回到本场可继续').waitFor();
 return {tested:true,academyBlocked:true,replaced:'phoenix→jett',tabs};
}
async function experiment(b,width){
 const {ctx,p,errors}=await open(b,width);
 try{
  const lazy=[];p.on('request',r=>{if(/\/ScrimLab-[^.]+\.js$/.test(r.url()))lazy.push(r.url());});
  await load(p,path.join(q,'career-original.json'));
  const nav=p.locator('.circuit-links').getByRole('button',{name:'战术地图',exact:true});await nav.click();
  assert.equal(lazy.length,0);
  await btn(p,'职业训练赛与战术实验中心').click();
  const lab=p.getByTestId('scrim-lab');await lab.waitFor();
  assert.equal(lazy.length,1);
  await lab.getByLabel('实验模式').selectOption('ab');
  const trial=lab.getByLabel('试训新人');
  const picked=await trial.locator('option').filter({hasText:'青训'}).first().getAttribute('value');
  assert(picked);await trial.selectOption(picked);
  const map=await lab.getByLabel('实验地图').inputValue();
  await lab.getByRole('button',{name:/开跑 A\/B 对照/}).click();
  const result=lab.getByTestId('scrim-lab-result');
  await result.waitFor({timeout:120000});
  assert((await result.innerText()).includes('ADR'));
  assert((await lab.innerText()).includes('剩余 1 点'));
  const s=await result.locator('section header b').allTextContents();
  const geo=await p.evaluate(()=>{
    const panel=document.querySelector('[data-testid=scrim-lab]'),nav=document.querySelector('.circuit-links');
    const secret=document.querySelector('.secretary-trigger')?.getBoundingClientRect(), n=nav.getBoundingClientRect();
    const ys=[...nav.children].map(e=>{const b=e.getBoundingClientRect();return b.y+b.height/2;});
    const overlap=secret?Math.max(0,Math.min(secret.right,n.right)-Math.max(secret.left,n.left))*Math.max(0,Math.min(secret.bottom,n.bottom)-Math.max(secret.top,n.top)):0;
    return {viewport:document.documentElement.scrollWidth-innerWidth,panel:panel.scrollWidth-panel.clientWidth,nav:Math.max(...ys)-Math.min(...ys),overlap};
  });
  assert(geo.viewport<=1&&geo.panel<=1&&geo.nav<=3&&geo.overlap===0,JSON.stringify(geo));
  if(width===1280){
    await result.evaluate(e=>e.scrollIntoView({block:'center'}));
    await p.screenshot({path:path.join(q,'scrim-compare.png'),animations:'disabled'});
  }
  await btn(p,'生涯大厅').click();
  await p.getByTestId('secretary-trigger').waitFor();
  const careerOverlap=await p.evaluate(()=>{
    const r=document.querySelector('.secretary-trigger').getBoundingClientRect(),n=document.querySelector('.circuit-links').getBoundingClientRect();
    return Math.max(0,Math.min(r.right,n.right)-Math.max(r.left,n.left))*Math.max(0,Math.min(r.bottom,n.bottom)-Math.max(r.top,n.top));
  });
  assert.equal(careerOverlap,0);
  const applied=await bp(p,map);
  assert.deepEqual(errors,[]);
  return {width,geo,careerOverlap,score:s,lazy:lazy.length,map,applied,errors};
 }finally{await ctx.close();}
}
async function old(b){
 const {ctx,p,errors}=await open(b,390);
 try{
  await load(p,path.join(prev,'final-44b23be','legacy-2024-edg-pre-rotation.json'));
  await p.getByTestId('career-checkpoint').waitFor();
  assert.match(await p.getByTestId('career-checkpoint').innerText(),/第 2 回合/);
  await p.getByTestId('nav-resume-watch-btn').click();
  await p.getByTestId('skip-round-btn').evaluate(x=>x.click());
  await p.waitForFunction(()=>document.querySelector('[data-testid=round-badge]')?.textContent.includes('ROUND 3'));
  assert.deepEqual(errors,[]);
  return {old:'2024 EDG R2→R3',errors};
 }finally{await ctx.close();}
}
async function archive(b){
 const {ctx,p,errors}=await open(b,1280);p.setDefaultTimeout(60000);
 try {
  const file='C:/Users/y2018/AppData/Local/Temp/v500-9245513/final-ui2090.json';
  await load(p,file);await p.getByText(/2090 赛季结束/).first().waitFor();
  await btn(p,'导出存档').first().click();
  const download=p.waitForEvent('download',{timeout:90000});
  await p.getByRole('dialog').last().getByRole('button',{name:/下载/}).first().click();
  const out=path.join(q,'roundtrip-2090.json');await (await download).saveAs(out);
  const unwrap=f=>JSON.parse(require('node:zlib').inflateRawSync(Buffer.from(JSON.parse(fs.readFileSync(f,'utf8')).data,'base64')));
  const a=unwrap(file),z=unwrap(out);
  assert.deepEqual(a.teams,z.teams);assert.deepEqual(a.matchReports,z.matchReports);
  const input=fs.statSync(file).size,output=fs.statSync(out).size;
  assert(Math.abs(input-output)<input*.001);assert.deepEqual(errors,[]);
  return {reports:Object.keys(z.matchReports).length,input,output,errors};
 }finally{await ctx.close();}
}
(async()=>{const b=await native.edge(),mode=process.argv[3]??'desktop';try{
 const r=mode==='old'?await old(b):mode==='archive'?await archive(b):await experiment(b,mode==='mobile'?390:1280);
 fs.writeFileSync(path.join(q,mode+'.json'),JSON.stringify(r,null,2));console.log(JSON.stringify(r));
}finally{await b.close()}})().catch(e=>{console.error(e);process.exitCode=1});
