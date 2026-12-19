import {createServer} from 'vite';
import assert from 'node:assert/strict';
const server=await createServer({configFile:false,server:{middlewareMode:true,watch:null,hmr:false,ws:false},optimizeDeps:{noDiscovery:true}});
try {
 const {MatchSimulator}=await server.ssrLoadModule('/src/engine/SimulationLoop.ts');
 const {TEAMS_BY_ID,ALL_MAP_IDS}=await server.ssrLoadModule('/src/data/index.ts');
 const ids=ALL_MAP_IDS??(await server.ssrLoadModule('/src/data/maps/index.ts')).ALL_MAP_IDS;
 assert.equal(ids.length,13);
 const stats=[];
 for(const [i,id] of ids.entries()){
  if(process.argv[3]&&!process.argv[3].split(',').includes(id))continue;
  let a=0,n=0,k=0;
  while(n<Number(process.argv[2]||820)){
   const [teamA,teamB]=(k%2?['xlg','edg']:['edg','xlg']).map(t=>({...TEAMS_BY_ID[t],lineupCohesion:100}));
   const seed=520000+i*1000+k++;
   const sim=new MatchSimulator({matchId:'v520-'+seed,seed,teamA,teamB,bestOf:3,mapOrder:[id,...ids.filter(x=>x!==id).slice(0,2)],buyPhaseDurationSec:0,roundEndDurationSec:0});
   sim.fastForwardMap();
   const m=sim.getSeriesMapResults()[0];
   assert.equal(m.mapId,id);assert.equal(m.attackerRoundsWon+m.defenderRoundsWon,m.teamAScore+m.teamBScore);
   a+=m.attackerRoundsWon;n+=m.teamAScore+m.teamBScore;
  }
  stats.push({id,k,a,n,rate:a/n});console.log(JSON.stringify(stats.at(-1)));
 }
 assert.equal(stats.length,process.argv[3]?.split(',').length??13);
 assert(stats.every(x=>x.rate>=.35&&x.rate<=.65));
}finally{await server.close()}
