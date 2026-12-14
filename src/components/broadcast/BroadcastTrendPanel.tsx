import { useEffect, useRef, useState } from 'react';
import { ChartNoAxesCombined, ChevronDown } from 'lucide-react';
import type { SimulationSnapshot } from '../../engine';
import type { TeamSide } from '../../types';

export interface TrendPoint { sec: number; estimateA: number }

const SAMPLE_INTERVAL_SEC = 1;
const MAX_POINTS = 160;
const SIDE_INK = { A: '#ff7986', B: '#66e8cd' };

export function addTrendPoint(points: TrendPoint[], point: TrendPoint): TrendPoint[] {
  if (!Number.isFinite(point.sec) || !Number.isFinite(point.estimateA)) return points;
  const last = points.at(-1);
  if (last && point.sec < last.sec) return [point];
  if (last && point.sec - last.sec < SAMPLE_INTERVAL_SEC) return points;
  return [...points.slice(-(MAX_POINTS - 1)), point];
}

export function BroadcastTrendPanel({ snapshot }: { snapshot: SimulationSnapshot }) {
  const key = `${snapshot.matchId}:${snapshot.bo3.currentMapIndex}:${snapshot.round.roundNumber}`;
  const second = snapshot.presentation?.roundSec ?? snapshot.round.roundElapsedSec ?? 0;
  const estimateA = Math.max(0, Math.min(1, snapshot.round.winProbabilityTeamA));
  const capture = useRef<{ key: string; points: TrendPoint[] }>({ key, points: [] });
  const [saved, setSaved] = useState(capture.current);
  useEffect(() => {
    if (capture.current.key !== key) capture.current = { key, points: [] };
    if (snapshot.phase !== 'LIVE_ROUND' && snapshot.phase !== 'POST_PLANT' && snapshot.phase !== 'ROUND_END') return;
    const points = addTrendPoint(capture.current.points, { sec: second, estimateA });
    if (points === capture.current.points) return;
    capture.current = { key, points };
    setSaved(capture.current);
  }, [estimateA, key, second, snapshot.phase]);

  const data = saved.key === key ? saved.points : [];
  const lastSec = Math.max(1, data.at(-1)?.sec ?? 0);
  const path = (inverse: boolean) => data.map((p, i) => {
    const x = 12 + 456 * p.sec / lastSec;
    const y = 8 + 64 * (inverse ? p.estimateA : 1 - p.estimateA);
    return `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`;
  }).join(' ');
  const econ = (['A', 'B'] as const).map(side => ({
    side,
    team: side === 'A' ? snapshot.teamA.shortName : snapshot.teamB.shortName,
    cash: snapshot.players.reduce((sum, p) => p.teamSide === side ? sum + p.credits : sum, 0),
    spent: (side === 'A' ? snapshot.round.teamAEconomy : snapshot.round.teamBEconomy)?.totalSpent ?? null,
  }));
  const scale = Math.max(1, ...econ.flatMap(row => [row.cash, row.spent ?? 0]));
  const color = (side: TeamSide) => SIDE_INK[side === snapshot.round.attackingSide ? 'A' : 'B'];

  return (
    <details className="mt-2 overflow-hidden rounded-board border border-line bg-panel" data-testid="broadcast-trend-panel">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-3 text-xs font-bold text-copy">
        <ChartNoAxesCombined size={15} aria-hidden="true" className="text-good" />
        <span>实时走势与经济</span><span className="ml-auto font-mono text-[10px] text-muted">R{snapshot.round.roundNumber}</span>
        <ChevronDown size={14} aria-hidden="true" />
      </summary>
      <div className="grid gap-4 border-t border-line p-3 sm:grid-cols-2">
        <div className="min-w-0">
          <div className="flex justify-between gap-2 text-xs font-bold">
            <span style={{ color: color('A') }}>{snapshot.teamA.shortName} {Math.round(estimateA * 100)}%</span>
            <span style={{ color: color('B') }}>{snapshot.teamB.shortName} {100 - Math.round(estimateA * 100)}%</span>
          </div>
          <p className="mb-1 text-[10px] text-muted">回合态势模拟估计 · 未校准，不决定胜负</p>
          {data.length > 1 ? (
            <svg className="block h-17 w-full" viewBox="0 0 480 80" role="img" aria-label="两队本回合已记录的模拟态势走势" preserveAspectRatio="none">
              <path d="M12 40H468" stroke="#506278" strokeWidth="1" strokeDasharray="5 5" />
              <path d={path(true)} fill="none" stroke={color('B')} strokeWidth="2.5" strokeDasharray="5 3" vectorEffect="non-scaling-stroke" />
              <path d={path(false)} fill="none" stroke={color('A')} strokeWidth="2.5" vectorEffect="non-scaling-stroke" />
            </svg>
          ) : (
            <p className="my-3 text-[11px] text-copy">正在记录本回合走势。</p>
          )}
          <div className="flex justify-between text-[10px] text-muted"><span>已记录区间</span><span>{data.at(-1)?.sec.toFixed(1) ?? '0.0'} 秒</span></div>
        </div>
        <div>
          <p className="mb-2 text-[10px] font-semibold text-muted">现金余额（实线） / 本回合购买（淡线）</p>
          <div className="space-y-2">
            {econ.map(row => (
              <div key={row.side}>
                <div className="mb-1 flex justify-between gap-1 text-[11px] tabular-nums">
                  <span className="font-black" style={{ color: color(row.side) }}>{row.team}</span>
                  <span className="font-mono text-copy">${row.cash.toLocaleString('en-US')} / {row.spent === null ? '—' : '$' + row.spent.toLocaleString('en-US')}</span>
                </div>
                <div className="space-y-0.5">
                  <div className="h-1.5 bg-hover"><div className="h-full" style={{ background: color(row.side), width: `${row.cash / scale * 100}%` }} /></div>
                  <div className="h-1 bg-hover"><div className="h-full opacity-50" style={{ background: color(row.side), width: `${(row.spent ?? 0) / scale * 100}%` }} /></div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </details>
  );
}
