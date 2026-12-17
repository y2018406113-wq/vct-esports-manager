import { useState } from 'react';
import { CalendarDays, ChevronRight, Radio } from 'lucide-react';
import { legacyChallengersBracket } from '../../../store/challengers';
import { reportCombatAwards, reportSources } from '../../../store/matchReports';
import type { ChallengersFixture, ChallengersLeague, ChallengersStage } from '../../../types/challengers';
import { sourceLabel, useOpenReport } from '../../reports/MatchReportDialog';

export const STAGE_LABELS = { regular:'常规赛', playoffs:'季后赛', ascension:'晋升赛' } satisfies Record<ChallengersStage, string>;
export const clubName = (league: ChallengersLeague, id?: string | null) => id ? league.entries[id]?.team.shortName ?? '未登记' : '待定';
type Slot = NonNullable<ChallengersFixture['tierSlot']>;
type ScheduleProps = {
  league: ChallengersLeague; managedId?: string; selectedId?: string; onClub: (id:string) => void;
  liveId?: string; watch?: (id:string) => void;
};
const draw: Record<Slot, [string,string,string]> = {
  U1: ['胜组首轮 ①','1 号种子','4 号种子'],
  U2: ['胜组首轮 ②','2 号种子','3 号种子'],
  UF: ['胜者组决赛','① 胜者','② 胜者'],
  L1: ['败者组首轮','① 负者','② 负者'],
  LF: ['败者组决赛','胜决负者','败一胜者'],
  GF: ['总决赛','胜决胜者','败决胜者'],
  SF1: ['半决赛 ①','1 号种子','4 号种子'],
  SF2: ['半决赛 ②','2 号种子','3 号种子'],
};
const doubleSlots: Slot[] = ['U1','U2','UF','L1','LF','GF'];
const singleSlots: Slot[] = ['SF1','SF2','GF'];

function FixtureCard({ fixture:f, slot, single, upperWinner, league, managedId, onClub, liveId, watch }:
  ScheduleProps & { fixture?: ChallengersFixture; slot?: Slot; single?: boolean; upperWinner?:string|null }) {
  const open = useOpenReport();
  const report = f && league.reports[f.id];
  const own = managedId && (f?.teamAId===managedId || f?.teamBId===managedId);
  const awards = report && reportCombatAwards(report);
  const label = slot ? draw[slot][0] : '第 '+f?.round+' 轮';
  const bo = f?.bestOf ?? (slot==='GF'||slot==='LF' ? 5 : 3);
  const side = (id:string|null|undefined, pos:1|2) => {
    if (id) return <button type="button" data-win={f?.winnerId===id} onClick={() => onClub(id)}
      aria-label={'查看 '+clubName(league,id)+' 战队详情'}>{clubName(league,id)}</button>;
    if (slot==='GF' && single) return <span>{pos===1 ? '① 胜者' : '② 胜者'}</span>;
    return <span>{slot && draw[slot][pos]}</span>;
  };
  return <li className="tier2-fixture" data-slot={slot} data-own={!!own} data-pending={!f}>
    <div className="tier2-fixture-meta">
      <small>{label} · BO{bo}</small>
      <span>{report ? sourceLabel(reportSources(report)) : f ? '待开赛' : '待出线'}</span>
    </div>
    <div className="tier2-result">
      {side(f?.teamAId ?? (slot==='GF' ? upperWinner : undefined),1)}
      <b>{report ? report.score.join(' : ') : 'VS'}</b>
      {side(f?.teamBId,2)}
    </div>
    {awards && report && <div className="tier2-best">
      <span><b>MVP</b> {report.players.find(p=>p[0]===awards.mvpPlayerId)?.[1]}</span>
      <span><b>SVP</b> {report.players.find(p=>p[0]===awards.svpPlayerId)?.[1]}</span>
    </div>}
    {report && open && <button type="button" className="circuit-link" onClick={() => open(report)}
      aria-label={'查看 '+report.teamA.shortName+' 对 '+report.teamB.shortName+' 战报'}>
      查看战报 <ChevronRight size={15} aria-hidden="true" /></button>}
    {f && !report && watch && liveId===f.id && <button type="button" className="circuit-link"
      onClick={() => watch(f.id)} data-testid="tier2-enter-live">
      <Radio size={15} aria-hidden="true" /> 进入实况
    </button>}
  </li>;
}

export function ChallengersSchedule(props: ScheduleProps) {
  const { league, selectedId, onClub } = props;
  const [picked, pick] = useState<ChallengersStage>();
  const [onlyTeam, setOnlyTeam] = useState(false);
  const [selectedRound, setRound] = useState<number>();
  const stage = picked ?? (league.phase === 'complete' ? 'ascension' : league.phase);
  const regular = stage==='regular';
  const fixtures = league.fixtures.filter(f => f.tierStage===stage);
  const rounds = [...new Set(fixtures.map(f=>f.round))];
  const pending = fixtures.find(f=>f.status==='PENDING');
  const current = selectedRound ?? pending?.round ?? rounds.at(-1);
  const visible = fixtures.filter(f=>onlyTeam ? f.teamAId===selectedId || f.teamBId===selectedId : f.round===current);
  const qualifiers = stage==='ascension' ? league.ascensionQualifierIds : undefined;
  const single = legacyChallengersBracket(league) || (qualifiers!==undefined && qualifiers.length<4);
  const slots = !single ? doubleSlots : singleSlots.slice(Math.max(0,4-(qualifiers?.length ?? 4)));
  const total = regular ? fixtures.length : slots.length;
  const completed = fixtures.filter(f=>f.status==='COMPLETED').length;
  return <section className="circuit-panel tier2-panel" aria-labelledby="tier2-fixtures-heading">
    <header className="tier2-panel-head"><h2 id="tier2-fixtures-heading"><CalendarDays size={17} aria-hidden="true" />赛程与签表</h2>
      <span>已完赛 {completed} / {total} 场</span></header>
    <div role="group" aria-label="查看次级赛程阶段" className="tier2-chips">
      {(['regular','playoffs','ascension'] as const).map(phase => <button key={phase} type="button"
        className="circuit-link" aria-pressed={stage===phase} onClick={() => {pick(phase);setRound(undefined);}}>
        {STAGE_LABELS[phase]}</button>)}
      {regular && selectedId && <button type="button" className="circuit-link" aria-pressed={onlyTeam}
        onClick={() => setOnlyTeam(v=>!v)}>仅 {clubName(league,selectedId)}</button>}
    </div>
    <p className="tier2-route">常规赛前四 → 季后赛 → 4 个晋升赛名额 → 1 个 VCT 临时席位</p>
    {regular ? <>
      {!onlyTeam && <nav className="tier2-days" aria-label="常规赛轮次">
        {rounds.map(round=><button type="button" key={round} aria-pressed={round===current}
          onClick={()=>setRound(round)}>第 {round} 轮</button>)}
      </nav>}
      <div className="tier2-fixture-rounds">
        <ol className="tier2-fixtures">{visible.map(f=><FixtureCard {...props} key={f.id} fixture={f} />)}</ol>
      </div>
    </> : <>
      <p className="tier2-footnote">{single ? '沿用本季单淘汰签表。' : '双败制，首轮两场胜者进胜决，负者进败组；胜决负者落入败决。败决、总决赛为 BO5，决赛不重置。'}
        季后赛名次决定晋升赛种子，二队可夺次级冠军但不占晋升名额，空位依常规赛排名递补。</p>
      {qualifiers && <div className="tier2-chips" aria-label="晋升赛种子">
        {qualifiers.map((id,i)=><button type="button" className="circuit-link" key={id} onClick={()=>onClub(id)}>
          #{i+1} {clubName(league,id)}</button>)}
      </div>}
      <ol className="tier2-fixtures tier2-draw" aria-label={STAGE_LABELS[stage]+'对阵图'} data-single={single}>
        {slots.map(slot=><FixtureCard key={slot} {...props} fixture={fixtures.find(f=>f.tierSlot===slot)}
          slot={slot} single={single} upperWinner={fixtures.find(f=>f.tierSlot==='UF')?.winnerId} />)}
      </ol>
    </>}
  </section>;
}
