// node scripts/phase2-observe.mjs > observation.json
// Offline only. Inspect the simulator's internal movement plans without replacing any methods.
import { createServer } from 'vite';
const vite=await createServer({configFile:false,server:{middlewareMode:true,hmr:false,watch:null},optimizeDeps:{noDiscovery:true}});
try {
  const {MatchSimulator}=await vite.ssrLoadModule('/src/engine/SimulationLoop.ts');
  const {hasLineOfSight}=await vite.ssrLoadModule('/src/engine/Navigation.ts');
  const {ACTIVE_MAP_IDS,TEAMS_BY_ID}=await vite.ssrLoadModule('/src/data/index.ts');
  const rows=[];
  const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
  for(const mapId of ACTIVE_MAP_IDS) for(const attack of ['A','B']){
    const seed='phase2:'+mapId+':'+attack;
    const sim=new MatchSimulator({seed,matchId:seed,teamA:TEAMS_BY_ID.xlg,teamB:TEAMS_BY_ID.edg,
      bestOf:1,mapOrder:[mapId],mapDrafts:[{mapId,startingAttackSide:attack}],buyPhaseDurationSec:.1,roundEndDurationSec:.1});
    const ai=sim.tacticalAI;
    let last=0, state, utilities, pending, fake;
    const row={seed,mapId,attack,tiers:{},ticks:0,reversals:[],stalls:[],routes:0,bursts:[],switches:0,exposed:0,
      smoke:[],flash:[],landed:{smoke:0,flash:0},fakes:[]};
    for(let tick=0;sim.phase!=='MATCH_END';tick++){
      if(tick>350000)throw Error(seed+' exceeded tick limit');
      sim.stepFixedTick(1/60);
      if(sim.phase!=='LIVE_ROUND'&&sim.phase!=='POST_PLANT')continue;
      const r=sim.roundNumber;
      if(last!==r){
        state=new Map();utilities=new Set();pending=[];fake=false;last=r;
        const snap=sim.getSnapshot();
        for(const e of [snap.round.teamAEconomy,snap.round.teamBEconomy]){
          if(!e)throw Error('Missing buy tier');
          row.tiers[e.buyTier]=(row.tiers[e.buyTier]??0)+1;
        }
      }
      const active=sim.utilitySystem.activeUtilities;
      for(const u of active){
        if((u.utilityType!=='smoke'&&u.utilityType!=='flash')||utilities.has(u.id)||u.windupSec>0)continue;
        utilities.add(u.id);
        const owner=sim.players.find(p=>p.playerId===u.ownerPlayerId);
        if(owner){row.landed[u.utilityType]++;pending.push({tick,u,side:owner.teamSide});}
      }
      const def=ai.getSnapshotState(sim.spikePlanted,sim.spikeSite,sim.spikePosition);
      if(!fake&&def.isFakeDefuse&&sim.activeClutch?.active)row.fakes.push([r,+sim.spikeTimerSec.toFixed(2)]);
      fake=def.isFakeDefuse;
      for(const p of sim.players){
        if(!p.alive)continue;
        const id=p.playerId,pos=p.position,move=ai.movements.get(id);
        if(!state.has(id))state.set(id,{weapon:p.weaponId,path:move?.waypoints,changes:[],at:{...pos},still:0});
        const s=state.get(id);
        const key=()=>[r,id,+(sim.roundElapsedSec).toFixed(2)];
        if(s.weapon!==p.weaponId){
          row.switches++;s.weapon=p.weaponId;
          s.exposure=tick+30;
        }
        if(tick<s.exposure&&sim.players.some(o=>o.alive&&o.teamSide!==p.teamSide&&
          hasLineOfSight(sim.currentMap,o.position,pos,active.filter(u=>u.utilityType==='smoke'))))row.exposed++;
        if(move?.waypoints!==s.path){
          s.path=move?.waypoints;
          if(s.path?.length>1){
            row.routes++;s.changes=s.changes.filter(t=>tick-t<60);s.changes.push(tick);
            if(s.changes.length>=6&&tick-(s.warn??-60)>=60){row.bursts.push(key());s.warn=tick;}
          }
        }
        if(!move?.isMoving||p.holdingAngle||p.blindTimer>0||p.disarmedSec>0||p.duelAgainst||
           ai.whiteboardPlayers.has(id)||/等|同步|集结|架枪|停留/.test(p.intentLabel??'')||
           ['PLANTING','DEFUSING','FAKE_DEFUSE','RETAKE_STAGING'].includes(p.aiState)){
          s.still=0;s.at={...pos};s.prev=s.delta=undefined;s.flip=0;continue;
        }
        row.ticks++;
        if(distance(pos,s.at)>2){s.at={...pos};s.still=0;}
        else if(++s.still===90){s.stall=[...key(),90];row.stalls.push(s.stall);}
        else if(s.still>90)s.stall[3]++;
        if(tick%6===0){
          if(s.prev){
            const dx=pos.x-s.prev.x,dy=pos.y-s.prev.y,len=Math.hypot(dx,dy),d=s.delta;
            const flip=d&&len>1&&d.len>1&&dx*d.dx+dy*d.dy<-.85*len*d.len&&Math.hypot(dx+d.dx,dy+d.dy)<5;
            s.flip=flip?s.flip+1:0;
            if(s.flip===2)row.reversals.push(key());
            s.delta={dx,dy,len};
          }
          s.prev={...pos};
        }
      }
      for(const [shooterId,shot] of sim.combatResolver.recentGunfire){
        if(!shot.position||Math.abs(shot.at-sim.roundElapsedSec)>1e-6)continue;
        pending=pending.filter(({u,side,tick:start})=>{
          if(tick-start>300)return false;
          if(distance(shot.position,u.position)>230)return true;
          const shooter=sim.players.find(p=>p.playerId===shooterId);
          if(!shooter||shooter.teamSide!==side||shooter.playerId===u.ownerPlayerId)return true;
          row[u.utilityType].push((tick-start)/60);return false;
        });
      }
    }
    rows.push({...row,rounds:last,score:[sim.teamARounds,sim.teamBRounds]});
    console.error(seed,last);
  }
  console.log(JSON.stringify(rows));
}finally{await vite.close()}
