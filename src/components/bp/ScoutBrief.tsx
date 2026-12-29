import { ChevronDown, ChevronRight, Compass, ScanSearch, Undo2 } from 'lucide-react';
import { AGENTS_BY_ID, MAPS_BY_ID } from '../../data';
import { getTeamIgl } from '../../engine/IglModifiers';
import type { BPVetoSessionState } from '../../engine/BPEngine';
import type { MapId, Team, TeamTacticCommand } from '../../types';
import { commandName } from '../coach/matchday';
import { priorMaps, projectRoutes, scoutVeto } from './scouting';
import { liveMatchScope, useCareerStore } from '../../store/useCareerStore';
import { regulationSides, seasonPractice } from '../lobby/scrimBriefing';
import type { ScheduleMatch } from '../../types';

export function ScoutBrief({ veto, onChoose, onUndo, onAuto, games=[], fixture }: {
  games?: ScheduleMatch[];
  fixture?: ScheduleMatch;
  veto: BPVetoSessionState;
  onChoose: (id: MapId) => void;
  onUndo?: () => void;
  onAuto: () => void;
}) {
  const report = scoutVeto(veto);
  const step = veto.steps[veto.currentStepIndex];
  const us = veto.userSide === 'A' ? veto.teamA : veto.teamB;
  const them = veto.userSide === 'A' ? veto.teamB : veto.teamA;
  const first = report?.best;
  const other = report?.alternative;
  const action = report?.banning ? '禁用' : '选出';
  const best = first && MAPS_BY_ID[first.id];
  const routes=projectRoutes(veto);
  const history=priorMaps(games,fixture,them.id);
  const career=useCareerStore.getState();
  const scrims=fixture && career.userTeamId===us.id ? seasonPractice(career).filter(r=>
    r.report.phase===career.phase && r.week<=career.currentWeek &&
    (r.report.fixtureId===fixture.id || games.some(g=>g.id===r.report.fixtureId&&g.status==='COMPLETED'&&g.round<fixture.round))
    && r.report.lineup?.length===us.roster.length && us.roster.every((p,i)=>r.report.lineup[i]===p.id)
  ) : [];
  const last=scrims[0];
  const sides=last&&regulationSides(last);
  let rivalryTilt=false;
  try { rivalryTilt=localStorage.getItem('bp-rivalry-tilt:'+liveMatchScope(career))===them.id; } catch { rivalryTilt=false; }
  return (
    <section data-testid="scout-brief" className="mdm-scout" aria-label="对手报告">
      <div className="mdm-scout-copy">
        <div className="mdm-scout-line">
          <span className="inline-flex items-center gap-1.5 font-bold text-good"><Compass size={16} />对手报告</span>
          {first && best && report ? (
            <>
              <strong className="mdm-recommend">建议{action} · {best.nameZh}</strong>
              <span className="mdm-balance">{us.shortName} <b>{first.ours}</b> / {them.shortName} <b>{first.theirs}</b></span>
              <strong className={first.gap < 0 ? 'text-attack' : 'text-good'}>
                {first.gap === 0 ? '持平' : `我方${first.gap > 0 ? '领先' : '落后'} ${Math.abs(first.gap)}`}
              </strong>
            </>
          ) : step?.actor !== veto.userSide ? '对方正在决策…' :
              step.kind === 'SIDE' ? <strong className="text-ink">起始攻守 · 只决定上半场</strong> :
              '剩余地图缺少双方模拟值，暂不推荐。'}
        </div>
        {report && first && !routes && (
          <p>
            {report.count === 1 ? '仅这张有双方数值。' : `可比较的 ${report.count} 张图里，我方${first.gap === 0 ? (report.banning ? '至少持平' : '至多持平') :
              first.gap > 0 ? (report.banning ? '优势最小' : '优势最大') : (report.banning ? '落后最多' : '落后最少')}。`}
            {other && (report.banning
              ? `禁掉后，${them.shortName} 仍可争取${MAPS_BY_ID[other.id].nameZh}（${other.theirs}）。`
              : `对方将选边。备选：${MAPS_BY_ID[other.id].nameZh}（我方 ${other.ours}，对方 ${other.theirs}）。`)}
          </p>
        )}
        {step?.kind === 'SIDE' && step.actor === veto.userSide && (
          <p>我方进攻 <b>{us.attackRating.toFixed(1)}</b> 对防守 {them.defenseRating.toFixed(1)}　·　我方防守 <b>{us.defenseRating.toFixed(1)}</b> 对进攻 {them.attackRating.toFixed(1)}</p>
        )}
      </div>
      <div className="mdm-scout-actions">
        {onUndo && <button type="button" data-testid="undo-veto" onClick={onUndo} className="mdm-low"><Undo2 size={15} />撤销上步</button>}
        <button type="button" data-testid="auto-to-draft" onClick={onAuto} className="mdm-secondary">自动选完 · 去配阵</button>
        {best && !routes && (
          <button type="button" data-testid="take-scout-advice" onClick={() => onChoose(best.id)} className="circuit-cta">
            {action}{best.nameZh}{best.scoreOnly ? '（仅比分）' : ''}<ChevronRight size={16} />
          </button>
        )}
      </div>
      {routes && <div className="scout-routes" data-testid="bp-routes">
        <p>对手前轮 {history.length} 图 · 本队训练 {scrims.length} 场
          {!history.length&&!last?' · 无样本，仅按模拟熟练度推演':''}
          {last&&<> · {MAPS_BY_ID[last.mapId].nameZh} 对 {career.teams[last.opponentTeamId]?.shortName}
            {sides&&<> 攻 {sides.attack.teamA}–{sides.attack.teamB} / 防 {sides.defense.teamA}–{sides.defense.teamB}</>}</>}
          {rivalryTilt && <b className="text-warn"> · 宿敌备战倾向：优先评估路线 B 主动换图</b>}
          {' '}· 后续按自动 BP 预演，仅执行当前一步</p>
        {[routes.safe,routes.exchange].map(({choice,pickedMaps,offered},i)=>
          <article key={choice.id}>
            <strong>{i?'B · 主动换图':'A · 稳健封锁'}</strong>
            <span>我 {choice.ours} / 敌 {choice.theirs} · 对手该图 {history.filter(m=>m.mapId===choice.id).length} 场</span>
            <p>{!i ? report?.banning?'保护相对短板，防止对方抢图。':'优先拿相对优势图，选边留给对方。'
              : report?.banning ? '放出'+best?.nameZh+(offered?.sidePickedBy===veto.userSide?'，若对手抢下，我方选边。':'，有被抢走的风险。')
              :'改抢另一张熟图，可能让出'+best?.nameZh+'。'}</p>
            <ol>{pickedMaps.map(m=><li key={m.mapId}>
              {m.pickedBy==='DECIDER'?'决胜':m.pickedBy===veto.userSide?'我选':'敌选'} · {MAPS_BY_ID[m.mapId].nameZh}
              {MAPS_BY_ID[m.mapId].scoreOnly?'（仅比分）':''}
              <span>{m.sidePickedBy===veto.userSide?'我选边':'敌选边'} · 我{m.startingAttackSide===veto.userSide?'先攻':'先守'}</span>
            </li>)}</ol>
            <button type="button" className={i?'mdm-secondary':'circuit-cta'} onClick={()=>onChoose(choice.id)}
              data-testid={i?'take-exchange':'take-scout-advice'}>{action}{MAPS_BY_ID[choice.id].nameZh} →</button>
          </article>)}
      </div>}
    </section>
  );
}

// Only the current roster and the two sides’ own in-game ratings. No future fixtures.
export function OpponentFile({ us, them, historical, hasFixture }: {
  us: Team;
  them: Team;
  historical: boolean;
  hasFixture: boolean;
}) {
  return (
    <details className="mdm-opponent" data-testid="bp-opponent-file">
      <summary>
        <span><ScanSearch size={15} />{them.shortName} 对手档案</span>
        <span>进攻 <b>{them.attackRating.toFixed(1)}</b>　防守 <b>{them.defenseRating.toFixed(1)}</b></span>
        <ChevronDown size={16} />
      </summary>
      <div className="mdm-opponent-body">
        <div className="mdm-rating-grid">
          <div><b>{us.shortName}</b><span>进攻 {us.attackRating.toFixed(1)}</span><span>防守 {us.defenseRating.toFixed(1)}</span></div>
          <div><b>{them.shortName}</b><span>进攻 {them.attackRating.toFixed(1)}</span><span>防守 {them.defenseRating.toFixed(1)}</span></div>
        </div>
        <ul>
          {them.roster.map(player => (
            <li key={player.id}>
              <div><strong>{player.handle}</strong>{getTeamIgl(them)?.id === player.id && <b>指挥</b>}</div>
              <span>{player.agentPool.slice(0, 3).map(id => AGENTS_BY_ID[id]?.nameZh ?? id).join(' / ') || '暂无特工记录'}</span>
            </li>
          ))}
        </ul>
      </div>
      <p>队员下方为擅长特工，不代表本场锁阵。攻防与熟练度均为游戏模拟值，缺值不参与对比。
        {historical && '大厅的历史实战数据是全年汇总，不用于本场建议。'}
        {hasFixture && '战绩仅统计本档同阶段已完赛的前轮。'}
      </p>
    </details>
  );
}

export function OpeningPlan({ mapId, attacking, selected, onSelect }: {
  mapId: MapId;
  attacking: boolean;
  selected?: TeamTacticCommand;
  onSelect: (command: TeamTacticCommand | undefined) => void;
}) {
  const map = MAPS_BY_ID[mapId];
  const choices: TeamTacticCommand[] = ['EXECUTE_A', 'EXECUTE_B'];
  if (map.sites.includes('C')) choices.push('EXECUTE_C');
  choices.push('AGGRO_INFO');
  return (
    <section data-testid="opening-plan" aria-label="首回合部署" className="mdm-opening circuit-panel flex flex-wrap items-center justify-between gap-3 px-4 py-3">
      <div className="min-w-0 flex-1 basis-80">
        <div className="flex items-center gap-2 text-sm font-bold text-ink">
          <span className="text-good">首回合部署</span>{map.nameZh} · {attacking ? '先攻' : '先守'}
        </div>
        <p className="mt-1 text-xs leading-relaxed text-copy">
          {selected === 'AGGRO_INFO' ? '提前争夺信息，先接触的队员可能等不到支援。' :
            selected ? (attacking ? '集中资源冲击单点，遇到重防时转点余地较小。' : '多数队员集中守一个点，其他区域需要更快回防。')
              : '默认由队内安排。也可集中打一个点，或前压抢信息。'}
          只影响本图首回合，教练台可改。
        </p>
      </div>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="首回合战术">
        {[undefined, ...choices].map(command => (
          <button key={command ?? 'none'} type="button" data-testid={`opening-${command ?? 'none'}`}
            aria-pressed={selected === command} onClick={() => onSelect(command)}
            className="min-h-11 rounded-control border border-line bg-raised px-3 text-xs font-bold text-copy hover:border-good aria-pressed:border-good aria-pressed:bg-good/10 aria-pressed:text-good">
            {command ? commandName(command, attacking) : '不预设'}
          </button>
        ))}
      </div>
    </section>
  );
}
