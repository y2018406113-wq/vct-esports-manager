import type { Bo3ProgressState, KillFeedEvent } from '../../types';

export function matchStakes(a:number,b:number,series:Pick<Bo3ProgressState,'bestOf'|'teamAMapsWon'|'teamBMapsWon'>){
  const target=Math.ceil(series.bestOf/2);
  const point=a>=12&&a>b?'A':b>=12&&b>a?'B':undefined;
  const matchPoint=point==='A'?series.teamAMapsWon===target-1:point==='B'&&series.teamBMapsWon===target-1;
  return {overtime:a+b>=24&&Math.min(a,b)>=12,point,matchPoint,decider:series.teamAMapsWon===target-1&&series.teamBMapsWon===target-1};
}

export function recentMulti(events:readonly KillFeedEvent[],round:number,elapsed:number){
  const recent=events.find(e=>e.roundNumber===round&&e.killerSide!==e.victimSide&&elapsed-e.timestampSec>=0&&elapsed-e.timestampSec<=4);
  if(!recent)return;
  const victims=new Set<string>();
  for(const e of events)if(e.roundNumber===round&&e.killerId===recent.killerId&&e.killerSide!==e.victimSide)victims.add(e.victimId);
  const count=victims.size;
  if(count>=2)return recent.killerHandle+' · '+(count===5?'五杀 ACE':count+' 连杀');
}
