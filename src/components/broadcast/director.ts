import type { KillFeedEvent } from '../../types';
import type { HighlightClip } from '../../engine/HighlightRecorder';
import type { SimAudioCue } from '../../engine/SimulationLoop';

// The feed is newest first. Re-reading a paused frame is idempotent.
export function directorFeed(match:string, map:number, round:number, feed:readonly KillFeedEvent[]) {
  const seen = new Set<string>();
  const rows = feed.filter(e=>{
    const key = [match,map,round,e.id].join('/');
    if (e.roundNumber!==round || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const groups = new Map<string,KillFeedEvent[]>();
  for (const event of rows) {
    const id=event.killerSide+event.killerId;
    const kills=groups.get(id)??[];
    kills.push(event);
    groups.set(id,kills);
  }
  return [...groups.values()].map(kills=>{
    const event=kills[0]!;
    const revenge=event.isRefrag && rows.slice(rows.indexOf(event)+1).find(old=>
      old.killerId===event.victimId && old.victimSide===event.killerSide);
    return {event, kills, revenge:revenge||undefined};
  });
}

export const streak=(count:number)=>count>=5?'ACE':count+'K';

export function turningClip(round:HighlightClip|null, highlights:HighlightClip[]) {
  if(!round) return;
  const clutch=highlights.find(h=>h.matchId===round.matchId && h.mapIndex===round.mapIndex &&
    h.roundNumber===round.roundNumber && (h.type==='CLUTCH'||h.type==='ACE_CLUTCH'));
  const groups=directorFeed(round.matchId,round.mapIndex,round.roundNumber,round.allKills.map(k=>k.event).reverse());
  const best=groups.sort((a,b)=>b.kills.length-a.kills.length)[0];
  if(!clutch && (!best || best.kills.length<2))return;
  const moment=clutch ? round.durationSec : round.allKills.find(k=>k.event.id===best!.event.id)!.replayTimeSec;
  const frames=round.frames.filter(f=>f.roundElapsedSec>=moment-4 && f.roundElapsedSec<=moment+3);
  if(frames.length<2)return;
  const durationSec=frames[frames.length-1]!.roundElapsedSec;
  const allKills=round.allKills.filter(k=>k.replayTimeSec>=frames[0]!.roundElapsedSec && k.replayTimeSec<=durationSec);
  const label=clutch ? clutch.heroHandle+(clutch.type==='ACE_CLUTCH'?' ACE':'')+' 残局'
    : best!.event.killerHandle+' '+streak(best!.kills.length);
  return {label,clip:{...round,id:round.id+'-turn',frames,durationSec,allKills,heroKills:allKills}};
}

// Only gate newly dispatched crowd/shot cues, never change master gain or the simulation clock.
export class BroadcastMix {
  private duckUntil=0;
  private shotAt=-Infinity;
  filter(cues:readonly SimAudioCue[],speed:number,now:number) {
    if (cues.some(c=>c.type==='SPIKE_PLANTED'||c.type==='FAKE_DEFUSE')) this.duckUntil=now+780;
    return cues.flatMap((cue):SimAudioCue[]=>{
      if(cue.type==='CROWD_CHEER' && now<this.duckUntil)
        return cue.intensity==='huge'?[{...cue,intensity:'normal'}]:[];
      if(cue.type==='SHOT' && speed>=4) {
        if(now-this.shotAt<90)return [];
        this.shotAt=now;
      }
      return [cue];
    });
  }
}
