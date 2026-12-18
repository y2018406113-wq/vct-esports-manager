const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const qa=path.resolve(process.argv[2]), support=path.resolve(process.argv[3]), mode=process.argv[4]||'core';
const arena=require(path.join(support,'arena.cjs'));
const dist=path.resolve(process.argv[5]||path.join(qa,'dist-preview'));
const old=path.join(support,'final-44b23be','legacy-2024-edg-pre-rotation.json');
const b=(p,name)=>p.getByRole('button',{name,exact:typeof name==='string'}), t=(p,id)=>p.getByTestId(id);
const show=(p,text)=>p.getByText(text,{exact:true}).first().waitFor();
async function restore(p,file){
  await b(p,'导入存档').click();await p.locator('input[type=file][accept*="json"]').setInputFiles(file);
  await b(p,'校验存档').click();await b(p,'确认导入并读取').click({timeout:90000});
  await t(p,'nav-coach-office').waitFor({timeout:60000});
}
async function geometry(p,label,errors,target){
  if(target){await target.waitFor();await target.scrollIntoViewIfNeeded();}
  const nav=await p.evaluate(()=>{
    const items=[...document.querySelectorAll('.circuit-links > *')].map(e=>e.getBoundingClientRect()).filter(r=>r.width>0);
    return Math.max(...items.map(r=>r.y+r.height/2))-Math.min(...items.map(r=>r.y+r.height/2));
  });
  const overflow=await p.evaluate(()=>document.documentElement.scrollWidth-innerWidth);
  const bubble=t(p,'secretary-trigger'),s=await bubble.isVisible()?await bubble.boundingBox():null;
  const d=target?await target.boundingBox():null;
  const area=s&&d?Math.max(0,Math.min(s.x+s.width,d.x+d.width)-Math.max(s.x,d.x))*Math.max(0,Math.min(s.y+s.height,d.y+d.height)-Math.max(s.y,d.y)):0;
  const result={label,nav,overflow,area,errors:errors.slice()};
  assert(nav<=1,JSON.stringify(result));assert(overflow<=0,JSON.stringify(result));assert.equal(area,0,JSON.stringify(result));assert.deepEqual(errors,[],label);
  return result;
}
async function core(p,errors,w){
  await b(p,'2024').click();
  await p.getByRole('textbox',{name:'搜索战队或选手'}).fill('EDG');
  await p.locator('[data-team-id="hist-2024:edg"]').getByRole('button',{name:'选队开档'}).click();
  await t(p,'nav-coach-office').waitFor();
  const rows=[],mark=(label,target)=>geometry(p,label,errors,target).then(r=>rows.push(r));
  await mark('生涯大厅',b(p,'打开王朝编年史 · 宿敌与传奇'));
  await t(p,'nav-market').click();
  await p.getByRole('heading',{name:'管理中心'}).waitFor();
  await p.locator('summary').filter({hasText:'高级筛选'}).click();
  await p.getByLabel('最高年龄').selectOption('23');
  await p.getByLabel('最低潜力').selectOption('85');
  await p.getByLabel('排序',{exact:true}).selectOption('acs');
  await p.getByLabel('最高年龄').selectOption('0');
  await p.getByLabel('最低潜力').selectOption('0');
  const add=b(p,'加入关注清单');await add.click();
  await b(p,'关注清单 · 1').click();
  assert.equal(await p.locator('button.mx-row').count(),1);
  await b(p,'取消关注').click();
  await b(p,'关注清单 · 0').click();
  await mark('管理中心／转会',b(p,/进入谈判室/).first());
  if(w===1280)await p.screenshot({path:path.join(qa,'desktop-market.png')});
  await p.getByRole('tab',{name:/青训营/}).click();
  await p.getByRole('region',{name:'青训营',exact:true}).waitFor();
  await mark('青训营');
  await t(p,'nav-coach-office').click();await p.getByRole('heading',{name:'主教练办公室'}).waitFor();
  await mark('教练组',p.getByRole('switch').first());
  await t(p,'nav-challengers-tab').click();await p.getByRole('heading',{name:'次级联赛',exact:true}).waitFor();
  await mark('次级联赛',p.getByRole('button',{name:/查看.*阵容和数据/}).first());
  await b(p,'战术地图').click();await b(p,'职业训练赛与战术实验中心').click();
  await t(p,'scrim-lab').waitFor();await mark('训练赛中心');
  await b(p,'生涯大厅').click();
  await t(p,'workshop-open').click();await p.getByRole('dialog',{name:'选手数据工坊'}).waitFor();
  await mark('选手数据工坊',b(p,'关闭工坊'));await b(p,'关闭工坊').click();
  await b(p,'打开王朝编年史 · 宿敌与传奇').click();
  const book=p.getByRole('dialog',{name:'王朝编年史'});await book.waitFor();
  await mark('百年编年史',b(book,'关闭王朝编年史'));
  await b(book,'动态宿敌').click();await mark('动态宿敌',b(book,'关闭王朝编年史'));
  await b(book,'关闭王朝编年史').click();
  return rows;
}
async function live(p,errors,w){
  await restore(p,old);
  await t(p,'nav-resume-watch-btn').click();
  const host=t(p,'arena-holo-view');await host.waitFor();
  await t(p,'arena-mode-2d').click();
  const canvas=t(p,'tactical-map-canvas').locator('canvas[data-map-backend=canvas2d]');
  const pixel=()=>canvas.evaluate(c=>{
    const {data}=c.getContext('2d').getImageData(0,0,c.width,c.height);let lit=0,n=0;
    for(let i=0;i<data.length;i+=32){n++;if(data[i+3]>190&&Math.max(data[i],data[i+1],data[i+2])>=32)lit++;}
    return lit/n;
  });
  const waitPixel=async()=>{for(let i=0;i<60;i++){const value=await pixel();if(value>=.16)return value;await p.waitForTimeout(100);}throw Error('2D did not paint');};
  const initial=await waitPixel();
  const map=await host.getAttribute('data-map-id');
  await arena.enable(p,map);
  if(await t(p,'skip-buy-btn').isVisible())await t(p,'skip-buy-btn').evaluate(el=>el.click());
  await p.waitForFunction(()=>Number(document.querySelector('[data-testid=holo-stage]')?.dataset.time)>=3);
  const fps=await t(p,'holo-webgl').evaluate(c=>new Promise(resolve=>{
    const gl=c.getContext('webgl2'),clear=gl.clear,bind=gl.bindFramebuffer;
    let drawingToCanvas=true;
    gl.bindFramebuffer=function(target,buffer){if(target!==gl.READ_FRAMEBUFFER)drawingToCanvas=!buffer;return bind.call(this,target,buffer);};
    const times=[];let dirty=false;const start=performance.now();
    gl.clear=function(mask){if(drawingToCanvas&&(mask&gl.COLOR_BUFFER_BIT))dirty=true;return clear.call(this,mask);};
    function frame(now){
      if(dirty){times.push(now);dirty=false;}
      if(now-start<2200)requestAnimationFrame(frame);
      else {gl.clear=clear;gl.bindFramebuffer=bind;resolve(times.length>1?1000*(times.length-1)/(times[times.length-1]-times[0]):0);}
    }
    requestAnimationFrame(frame);
  }));
  assert(fps>=20,'rendered frame cadence: '+fps);
  if(w===390)await p.screenshot({path:path.join(qa,'mobile-live.png')});
  await t(p,'arena-mode-2d').click();const switched=await waitPixel();
  await arena.enable(p,map);
  assert(await t(p,'holo-webgl').evaluate(c=>{const ext=c.getContext('webgl2')?.getExtension('WEBGL_lose_context');if(!ext)return false;ext.loseContext();return true;}));
  await p.getByRole('status').filter({hasText:'已恢复 2D'}).waitFor();const fallback=await waitPixel();
  await t(p,'skip-round-btn').evaluate(x=>x.click());
  await p.waitForFunction(()=>document.querySelector('[data-testid=round-badge]')?.textContent.includes('ROUND 3'));
  return {...await geometry(p,'实况直播间',errors), fps, pixels:[initial,switched,fallback],old:'2024 EDG R2→R3'};
}
async function archive(p,errors,w){
  const file=process.argv[6];assert(file,'Provide a test save');
  await restore(p,file);
  await b(p,'打开王朝编年史 · 宿敌与传奇').click();
  const book=p.getByRole('dialog',{name:'王朝编年史'});await book.waitFor();
  await b(book,'动态宿敌').click();
  await book.getByLabel('对手档案').waitFor();
  await b(book,'查看战报').first().click();
  await t(p,'deep-match-review').waitFor();
  const report=await geometry(p,'VLR 深度复盘',errors,b(p,'关闭战报'));
  if(w===390)await p.screenshot({path:path.join(qa,'mobile-review.png')});
  const follow=b(p,/^约原对手/);
  if(await follow.isVisible()){
    await follow.click();await t(p,'scrim-lab').waitFor();
    report.scrim=true;
  }
  return report;
}
(async()=>{
  const browser=await arena.edge();const rows=[];
  try{
    for(const width of [1280,390]){
      const provider={newContext:async o=>{
        const ctx=await browser.newContext({...o,hasTouch:width===390,isMobile:width===390});
        if(mode==='live')await ctx.addInitScript(()=>Object.defineProperty(navigator,'deviceMemory',{value:2}));
        return ctx;
      }};
      const {ctx,p,errors}=await arena.open(provider,{width,height:width===390?844:800,scale:width===390?2:1,localDist:dist});
      p.setDefaultTimeout(30000);
      try {rows.push({width,checks:await (mode==='live'?live:mode==='archive'?archive:core)(p,errors,width)});}
      catch(e){await p.screenshot({path:path.join(qa,mode+'-failure-'+width+'.png')}); console.error((await p.locator('body').innerText()).slice(0,850),errors);throw e;}
      finally {await ctx.close();}
    }
    fs.writeFileSync(path.join(qa,mode+'.json'),JSON.stringify(rows,null,2));
    console.log(JSON.stringify(rows));
  }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
