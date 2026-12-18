import { PlayerSeasonAcs } from '../../clubhouse/PlayerSeasonAcs';
import { PlayerMoraleBadge } from '../../clubhouse/MoraleBadges';
import { countryRegionLabel } from '../../../data/residency';
import { useMemo, useState } from 'react';
import { Crown, X } from 'lucide-react';
import { AGENTS_BY_ID, REGIONS_BY_ID, TRAIT_DEFINITIONS } from '../../../data';
import { getIglStats, getTeamIgl } from '../../../engine/IglModifiers';
import { getPlayerTraits } from '../../../engine/TraitModifiers';
import { challengersPlayerStats, challengersStandings } from '../../../store/challengers';
import { ageStage, profile } from '../../../store/playerDevelopment';
import { playerKey } from '../../../store/playerRegions';
import type { Team } from '../../../types';
import type { ChallengersLeague } from '../../../types/challengers';
import { fixed, sourceLabel } from '../../reports/MatchReportDialog';
import { PlayerRenewal } from '../ContractDesk';
import { ClubMark } from '../ClubMark';
import { useCoachDialog } from '../useCoachDialog';
import { TIER2_ROLES } from './GrassrootsEntry';

/** Read the registered Challengers team, not the parent VCT club or a generated scout sheet. */
export function ChallengersClub({ league, team, initialId, close }: {
  league: ChallengersLeague; team: Team; initialId?: string; close: () => void;
}) {
  const ref = useCoachDialog();
  const [id, setId] = useState(initialId);
  const standings = useMemo(() => challengersStandings(league), [league]);
  const season = useMemo(() => challengersPlayerStats(league), [league]);
  const row = standings.find(r => r.teamId === team.id);
  const players = [...team.roster, ...team.reserves ?? []];
  const p = players.find(player => player.id === id) ?? players[0]!;
  const captain = getTeamIgl(team)?.id;
  const { age, simulatedAge, potential } = profile(p, league.year);
  const { calling, reading } = getIglStats(p);
  const stats = season.find(stat => stat.id === playerKey(p));
  const traits = getPlayerTraits(p);
  const skills = [
    ['枪法', p.aim], ['意识', p.gameSense], ['残局', p.clutch], ['道具', p.utility],
    ['抗压', p.composure], ['指挥', Math.round((calling + reading) / 2)],
  ] as const;
  return <dialog ref={ref} aria-labelledby="tier2-club-title" className="tier2-dialog tier2-dossier"
    onCancel={close} data-testid="tier2-club-detail">
    <header className="tier2-hero">
      <ClubMark team={team} size="md" />
      <div><p className="tier2-kicker">{league.year} · {REGIONS_BY_ID[league.region].nameZh}次级联赛</p>
        <h2 id="tier2-club-title">{team.name} · {team.shortName}</h2>
        {row && <p>常规赛第 {row.rank} 名 · {row.wins} 胜 {row.losses} 负 · {players.length} 人注册</p>}
      </div>
      <button type="button" className="circuit-link tier2-dismiss" data-dialog-start aria-label="关闭战队详情" onClick={close}>
        <X size={18} aria-hidden="true" />
      </button>
    </header>
    <div className="tier2-dossier-body">
      <div className="tier2-chips" role="group" aria-label="查看队内选手">
        {players.map((player, index) => <button key={player.id} type="button" aria-pressed={p.id===player.id}
          className="circuit-link" onClick={() => setId(player.id)}>
          {index>=team.roster.length && '替补 · '}{player.handle}
          {captain===player.id && <Crown size={12} aria-label="指挥" />}
        </button>)}
      </div>
      <section className="tier2-profile" aria-label="选手详情">
        <div className="tier2-idline" aria-live="polite">
          <div><h3>{p.handle} <small>{TIER2_ROLES[p.role]} {captain===p.id && '· IGL'}</small></h3>
            <p>{countryRegionLabel(p.nationality)} · {simulatedAge && '模拟 '}{age} 岁 · {ageStage(age)} · POT {potential}</p></div>
          <strong>{p.rating} <small>OVR</small></strong>
        </div>
        {(league.entries[team.id]?.kind==='academy' || league.entries[team.id]?.kind==='grassroots') &&
          <PlayerRenewal key={p.id} playerId={p.id}/>}
        <PlayerSeasonAcs player={p}/>
        <PlayerMoraleBadge key={p.id} playerId={p.id}/>
        <dl className="tier2-skills" aria-label="六维能力">
          {skills.map(([label,value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd>
            <div className="tier2-meter" aria-hidden="true"><span style={{ width: Math.min(100,value)+'%' }} /></div>
          </div>)}
        </dl>
        <div className="tier2-tags"><strong>特工池</strong>{p.agentPool.map(agentId =>
          <span key={agentId} style={{ borderColor:AGENTS_BY_ID[agentId]?.color }}>
            {AGENTS_BY_ID[agentId]?.nameZh ?? agentId}
          </span>)}
        </div>
        <div className="tier2-tags"><strong>特质</strong>{traits.length ? traits.map(traitId =>
          <span key={traitId} title={TRAIT_DEFINITIONS[traitId]?.description}>{TRAIT_DEFINITIONS[traitId]?.name ?? traitId}</span>)
          : <small>暂无特殊特质</small>}</div>
      </section>
      <section aria-label="本季数据">
        <h3>本季次级数据 <small>{stats ? sourceLabel(stats.sources) : '暂未出场'}</small></h3>
        <dl className="tier2-metrics">
          <div><dt>场次</dt><dd>{stats?.matches ?? 0}</dd></div>
          <div><dt>胜率</dt><dd>{stats ? fixed(stats.winRate,1)+'%' : '—'}</dd></div>
          <div><dt>ACS</dt><dd>{fixed(stats?.acs,1)}</dd></div>
          <div><dt>K/D</dt><dd>{stats?.kd===Infinity ? '∞' : fixed(stats?.kd,2)}</dd></div>
          <div><dt>ADR</dt><dd>{fixed(stats?.adr,1)}</dd></div>
          <div><dt>首杀</dt><dd>{stats?.fk ?? '—'}</dd></div>
          <div><dt>表现分</dt><dd>{fixed(stats?.performance,2)}</dd></div>
          <div><dt>MVP</dt><dd>{stats?.mvp ?? '—'}</dd></div>
        </dl>
        <p className="tier2-help">合计本赛区常规赛、季后赛与晋升赛。快算为估算，未记录的指标显示为 —。</p>
      </section>
    </div>
  </dialog>;
}
