import { useState } from 'react';
import { ArrowDownWideNarrow, Ban, Check, ChevronRight } from 'lucide-react';
import { RETIRED_MAP_IDS, MAPS_BY_ID, MAP_IDS, MAP_SIDE_BIAS, getMapMasteryTier } from '../../data';
import type { BPVetoSessionState } from '../../engine/BPEngine';
import type { MapId, ScheduleMatch, Team } from '../../types';
import { BpScrimHint } from './BpScrimHint';
import { bpRating, previousRecord, scoutVeto, simulationMastery } from './scouting';

type SortOrder = 'pool' | 'advantage' | 'risk';

// Presentation only. Never sort the engine's veto pool or use annual data for a current fixture.
export function mapComparisons(veto: BPVetoSessionState, mapPool: readonly MapId[] | undefined, order: SortOrder) {
  const ours = veto.userSide === 'A' ? veto.teamA : veto.teamB;
  const theirs = veto.userSide === 'A' ? veto.teamB : veto.teamA;
  const rows = (mapPool ?? [...MAP_IDS, ...RETIRED_MAP_IDS]).map(id => {
    const a = simulationMastery(ours, id);
    const b = simulationMastery(theirs, id);
    const retired = !(mapPool ?? (MAP_IDS as readonly MapId[])).includes(id);
    return { id, retired, a, b, gap: a === undefined || b === undefined || retired ? undefined : bpRating(a - b) };
  });
  if (order !== 'pool') rows.sort((a, b) => {
    if (a.retired !== b.retired) return a.retired ? 1 : -1;
    if (a.gap === undefined || b.gap === undefined) return Number(a.gap === undefined) - Number(b.gap === undefined);
    return order === 'advantage' ? b.gap - a.gap : a.gap - b.gap;
  });
  return rows;
}

function Blueprint({ id, inactive }: { id: MapId; inactive: boolean }) {
  const map = MAPS_BY_ID[id];
  if (map.scoreOnly) return (
    <div className="mdm-score-only">
      <b>仅比分模拟</b>
      <span>无 2D 画面</span>
      <span>阵容不生效</span>
    </div>
  );
  return map.assetPath ? (
    <img
      src={map.assetPath.startsWith('/') ? `${import.meta.env.BASE_URL}${map.assetPath.slice(1)}` : map.assetPath}
      alt={map.nameZh}
      className={`h-full w-full object-contain p-1 motion-safe:transition motion-safe:duration-300 ${
        inactive
          ? 'grayscale'
          : 'motion-safe:group-hover:scale-105'
      }`}
    />
  ) : (
    <svg
      viewBox="0 0 1000 1000"
      aria-label={`${map.nameZh} 战术蓝图`}
      className={`h-full w-full p-2 motion-safe:transition motion-safe:duration-300 ${
        inactive
          ? 'grayscale'
          : 'motion-safe:group-hover:scale-105'
      }`}
    >
      <rect x="20" y="20" width="960" height="960" rx="18" fill="#0B131F" stroke="#1E293B" strokeWidth="6" />
      {map.siteZones.map((sz) => {
        const xs = sz.boundsPolygon.map((pt) => pt.x);
        const ys = sz.boundsPolygon.map((pt) => pt.y);
        const minX = Math.min(...xs);
        const minY = Math.min(...ys);
        return (
          <g key={sz.site}>
            <rect
              x={minX}
              y={minY}
              width={Math.max(...xs) - minX}
              height={Math.max(...ys) - minY}
              fill="rgba(255, 70, 85, 0.14)"
              stroke="rgba(255, 70, 85, 0.55)"
              strokeWidth="6"
              strokeDasharray="16 10"
            />
            <text
              x={sz.center.x}
              y={sz.center.y + 18}
              textAnchor="middle"
              fill="#FF8A94"
              fontSize="64"
              fontWeight="900"
              fontFamily="monospace"
            >
              {sz.site}
            </text>
          </g>
        );
      })}
      {map.collisionPolygons.map((poly) => (
        <polygon
          key={poly.id}
          points={poly.points.map((pt) => `${pt.x},${pt.y}`).join(' ')}
          fill={poly.kind === 'box' ? '#1E293B' : '#2D3C53'}
          stroke="#475569"
          strokeWidth="3"
        />
      ))}
      <circle cx={map.attackerSpawn.x} cy={map.attackerSpawn.y} r="22" fill="#FF4655" opacity="0.85" />
      <circle cx={map.defenderSpawn.x} cy={map.defenderSpawn.y} r="22" fill="#00E5CC" opacity="0.85" />
    </svg>
  );
}

function Mastery({ team, value, ours }: { team: Team; value?: number; ours: boolean }) {
  const tier = value === undefined ? undefined : getMapMasteryTier(value);
  return (
    <div className="mdm-mastery" data-ours={ours}>
      <span>{team.shortName}</span>
      {tier === 'STRONG' || tier === 'WEAK' ? <small>{tier === 'STRONG' ? '强图' : '弱图'}</small> : <span />}
      <i aria-hidden="true"><i style={{ width: `${Math.min(100, Math.max(0, value ?? 0))}%` }} /></i>
      <b>{value ?? '暂无数值'}</b>
    </div>
  );
}

interface VetoBoardProps {
  veto: BPVetoSessionState;
  mapPool?: readonly MapId[];
  matchId: string;
  fixture?: ScheduleMatch;
  games: ScheduleMatch[];
  isCareerMatch: boolean;
  onChoose: (id: MapId) => void;
}

export function VetoBoard({ veto, mapPool, matchId, games, fixture, isCareerMatch, onChoose }: VetoBoardProps) {
  const [order, setOrder] = useState<SortOrder>('pool');
  const current = veto.steps[veto.currentStepIndex];
  const isDecider = current?.kind === 'DECIDER_BAN' || current?.kind === 'DECIDER_PICK';
  const banning = current?.kind === 'BAN' || current?.kind === 'DECIDER_BAN';
  const candidates = isDecider ? veto.deciderPool : veto.availableMaps;
  const us = veto.userSide === 'A' ? veto.teamA : veto.teamB;
  const them = veto.userSide === 'A' ? veto.teamB : veto.teamA;
  const turn = current?.actor === veto.userSide;
  const advice = scoutVeto(veto)?.best.id;
  return (
    <section aria-label="地图对比">
      <div className="mdm-map-tools">
        <div>
          <h3>地图对比</h3>
          <span>模拟熟练度差（我方 − 对手）</span>
        </div>
        <label className="mdm-sort">
          <ArrowDownWideNarrow size={16} aria-hidden="true" />
          <select data-testid="bp-compare-sort" aria-label="地图对比顺序" value={order}
            onChange={event => setOrder(event.currentTarget.value as SortOrder)}>
            <option value="pool">图池顺序</option>
            <option value="advantage">我方优势优先</option>
            <option value="risk">我方劣势优先</option>
          </select>
        </label>
      </div>
      <div className="mdm-map-grid">
        {mapComparisons(veto, mapPool, order).map(({ id, retired, a, b, gap }) => {
          const map = MAPS_BY_ID[id];
          const banned = !retired && (isDecider ? veto.deciderBannedMaps : veto.bannedMaps).includes(id);
          const picked = retired || isDecider ? -1 : veto.pickedMaps.findIndex(p => p.mapId === id);
          const selectable = !retired && !veto.completed && turn && current.kind !== 'SIDE' && candidates.includes(id);
          const status = retired ? '已下架' : banned ? '已禁用' : picked !== -1
            ? `已选入 Map ${picked + 1}${veto.pickedMaps[picked]?.pickedBy === 'DECIDER' ? ' · 决胜图' : ''}`
            : veto.completed ? '选图已完成' : current?.kind === 'SIDE' ? '当前为选边阶段' : '等待对方决策';
          const action = banning ? '禁用' : '选出';
          return (
            <article key={id} data-testid={`bp-map-card-${id}`} data-recommended={advice === id}
              data-inactive={retired || banned} className="mdm-map group">
              <div className="mdm-map-body">
                <div className="mdm-blueprint">
                  <Blueprint id={id} inactive={retired || banned} />
                  {!map.scoreOnly && <span className="mdm-site">{map.sites.length} 包点</span>}
                </div>
                <div className="mdm-map-stats">
                  <div className="mdm-map-title">
                    <h4>{map.nameZh}</h4>
                    {gap !== undefined && <strong data-edge={gap === 0 ? 'even' : gap > 0 ? 'up' : 'down'}
                      aria-label={gap === 0 ? '熟练度持平' : `熟练度${gap > 0 ? '领先' : '落后'} ${Math.abs(gap)}`}>
                      {gap === 0 ? '±0' : gap > 0 ? `+${gap}` : `−${Math.abs(gap)}`}
                    </strong>}
                  </div>
                  <div className="mdm-map-meta">
                    <span>{map.name}</span>
                    {!map.scoreOnly && <span>{retired ? '已下架' : map.sideBiasLabel ?? MAP_SIDE_BIAS[id].label}</span>}
                  </div>
                  <Mastery team={us} value={a} ours />
                  <Mastery team={them} value={b} ours={false} />
                </div>
              </div>
              {fixture && !retired && (
                <div className="mdm-map-record">
                  <span>{us.shortName} {previousRecord(games, fixture, us.id, id)}</span>
                  <span>{them.shortName} {previousRecord(games, fixture, them.id, id)}</span>
                </div>
              )}
              {isCareerMatch && !retired && <BpScrimHint matchId={matchId} team={us} mapId={id} opponentId={them.id} />}
              <button type="button" disabled={!selectable} onClick={() => onChoose(id)}
                data-testid={`bp-map-action-${id}`} className="mdm-map-choose"
                aria-label={selectable ? `${action}${map.nameZh}${map.scoreOnly ? '（仅比分）' : ''}` : `${map.nameZh} · ${status}`}>
                {selectable ? <>
                  {advice === id && <span className="mdm-flag">教练组建议</span>}
                  {banning ? '禁用此图' : '选出此图'}<ChevronRight size={15} />
                </> : <>
                  {(banned || retired) && <Ban size={14} />}
                  {picked !== -1 && <Check size={15} />}
                  {status}
                </>}
              </button>
            </article>
          );
        })}
      </div>
    </section>
  );
}
