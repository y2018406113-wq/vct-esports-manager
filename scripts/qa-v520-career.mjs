import fs from 'node:fs';
import assert from 'node:assert/strict';
import {createServer} from 'vite';
const [out,tag='current',root=process.cwd()]=process.argv.slice(2);
const srv=await createServer({root,configFile:false,server:{middlewareMode:true,watch:null,hmr:false,ws:false},optimizeDeps:{noDiscovery:true}});
try {
 let seed=20261218;const rng=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);Math.random=rng;
 const {useCareerStore:S,createSnapshotFromState:snap}=await srv.ssrLoadModule('/src/store/useCareerStore.ts');
 const {exportSaveJson,parseSaveTransfer}=await srv.ssrLoadModule('/src/store/saveTransfer.ts');
 const get=S.getState;
 const start=y=>get().startNewCareer('hist-'+y+':edg','hist-'+y+':edg:career:v520'+tag);
 async function save(y){
  const state=snap(get()),data=await exportSaveJson(state);
  fs.writeFileSync(out+'/'+tag+y+'.json',data);
  const bytes=Buffer.byteLength(data),restored=await parseSaveTransfer(data);
  assert.deepEqual(restored.matchReports,JSON.parse(JSON.stringify(state.matchReports)));
  console.log(JSON.stringify({y,bytes,reports:Object.keys(restored.matchReports).length,checked:true}));
  assert(bytes<20*1024*1024);
 }
 start(2024);get().simulateCurrentRound(rng);await save(2024);
 get().returnToLobby();start(2026);
 if(tag==='current')get().manageDecision(true);
 for(let y=2026;y<=2090;y++){
  let n=0;
  while(get().phase!=='COMPLETED'&&n++<15){
   const p=get().phase;
   if(tag==='current'){
    const d=get().coachOffice.decisions;
    assert(d.auto&&d.stage===y+'-'+p&&(d.done===1||d.done===2)&&d.summary.includes('秘书托管'),JSON.stringify([p,d]));
   }
   get().simulateCurrentStage(rng);assert.notEqual(get().phase,p);
  }
  assert.equal(get().seasonYear,y);assert.equal(get().phase,'COMPLETED');
  console.log(y,n,get().coachOffice.decisions);
  if(y===2090)await save(y);
  assert(get().openDynastyOffseason(undefined,m=>console.error(m)));assert(get().completeDynastyOffseason());
 }
 get().simulateCurrentStage(rng);assert.equal(get().seasonYear,2091);console.log('续玩',get().phase);
}finally{await srv.close()}
