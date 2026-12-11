import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// App-only browser check with a disposable profile. Never connect to the user's Edge session.
const port = 18776, cdp = 18777;
const base = `http://127.0.0.1:${port}`;
const profile = await mkdtemp(join(tmpdir(),'dynasty-ui-'));
const vite = spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port',String(port),'--strictPort'],{stdio:'inherit',windowsHide:true});
const edge = spawn(join(process.env['ProgramFiles(x86)'],'Microsoft','Edge','Application','msedge.exe'),[
  '--headless=new','--disable-gpu','--no-first-run','--no-default-browser-check','--no-proxy-server',
  '--disable-background-networking',`--user-data-dir=${profile}`,`--remote-debugging-port=${cdp}`,'about:blank',
],{stdio:'ignore',windowsHide:true});
const delay = ms => new Promise(resolve=>setTimeout(resolve,ms));
let ws;
async function retry(fn) {
  let error;
  for(let i=0;i<120;i++){
    try { return await fn(); } catch (e) { error=e; await delay(250); }
  }
  throw error;
}
try {
  await retry(async()=>assert.ok((await fetch(base)).ok));
  const tab = await retry(async()=>{
    const list = await (await fetch(`http://127.0.0.1:${cdp}/json/list`)).json();
    const x = list.find(x=>x.type==='page');
    assert.ok(x);return x;
  });
  ws = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((resolve,reject)=>{ws.onopen=resolve;ws.onerror=reject;});
  let counter=0;
  const replies=new Map(), errors=[];
  ws.onmessage=({data})=>{
    const msg=JSON.parse(data);
    if(msg.method==='Runtime.exceptionThrown') errors.push(msg.params.exceptionDetails.exception?.description??msg.params.exceptionDetails.text);
    if(msg.id) replies.get(msg.id)?.(msg);
  };
  const run=(method,params={})=>new Promise((resolve,reject)=>{
    const id=++counter;
    replies.set(id,msg=>{replies.delete(id); if(msg.error) reject(Error(msg.error.message));else resolve(msg.result);});
    ws.send(JSON.stringify({id,method,params}));
  });
  const evalJS=async(expression)=>{
    const out=await run('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});
    if(out.exceptionDetails) throw Error(out.exceptionDetails.exception?.description ?? out.exceptionDetails.text);
    return out.result.value;
  };
  const see=text=>retry(async()=>assert.ok(await evalJS(`document.body?.innerText.includes(${JSON.stringify(text)})`),text));
  const click=text=>retry(()=>evalJS(`(()=>{const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()===${JSON.stringify(text)}&&!x.disabled);if(!b)throw Error('button missing');b.click();return true})()`));
  const select=(n,p)=>evalJS(`(()=>{const x=document.querySelectorAll('[aria-label="休赛期"] select')[${n}];const opt=[...x.options][${p}];x.value=opt.value;x.dispatchEvent(new Event('change',{bubbles:true}));return opt.textContent})()`);
  await run('Runtime.enable');
  await run('Page.navigate',{url:base});
  await see('电竞经理');
  await click('我知道了');
  // Play the real full 2024 calendar quickly through store simulation; all transitions below are UI clicks.
  await evalJS(`(async()=>{const {useCareerStore:s}=await import('/src/store/useCareerStore.ts');s.getState().startNewCareer('hist-2024:edg');for(let i=0;i<12&&s.getState().phase!=='COMPLETED';i++)s.getState().simulateCurrentStage();if(s.getState().phase!=='COMPLETED')throw Error('2024 not completed')})()`);
  const slotId = await evalJS(`(async () => {
    const { useCareerStore } = await import('/src/store/useCareerStore.ts');
    return useCareerStore.getState().activeSlotId;
  })()`);
  await click('进入休赛期 · 备战 2025');
  await see('2025 赛季前休赛期');
  await select(0,1); await select(1,1);
  const recruit=(await select(2,1)).split(' · ')[0];
  await click('确认选手交换');
  await see(`交易完成：${recruit} 加盟`);
  await click('保存休赛期');
  await see('已保存休赛期进度');
  await run('Page.reload');
  await see('休赛期 · 转会窗口');
  await click('读取');
  await see('2025 赛季前休赛期');
  await see(recruit);
  await click('开始 2025 赛季');
  await click('确认开打');
  await see('VCT 2025 赛区启点赛 · 双败');
  await see('生涯荣誉');
  await click('推进当前轮次');
  assert.ok(await evalJS(`(async () => {
    const { useCareerStore } = await import('/src/store/useCareerStore.ts');
    const state = useCareerStore.getState();
    return state.activeSlotId === ${JSON.stringify(slotId)}
      && state.phase === 'KICKOFF'
      && state.teams[state.userTeamId].roster.some(player => player.handle === ${JSON.stringify(recruit)})
      && state.getNextUserMatch()?.id.startsWith('hist-2025:');
  })()`));
  assert.deepEqual(errors,[]);
  console.log('PASS: 2024 final -> offseason -> transfer -> save -> browser reload -> same slot / 2025 schedule / new lineup');
} finally {
  ws?.close();
  edge.kill();
  vite.kill();
}
