import { useEffect, useRef, useState } from 'react';
import type { HoloFocus, HoloFrame } from './projection';
import { followSeat } from './pov';
import { createHoloStage } from './stage.mjs';

interface Props {
  frame: HoloFrame;
  onUnavailable: () => void;
  onFollowPov?: (id: string | null) => void;
  povRestrictedSide?:'A'|'B';
}

export function HoloMap({ frame, onUnavailable, onFollowPov, povRestrictedSide }: Props) {
  const canvasHost = useRef<HTMLDivElement>(null);
  const labelHost = useRef<HTMLDivElement>(null);
  const instance = useRef<ReturnType<typeof createHoloStage> | null>(null);
  const [focus, setFocus] = useState<HoloFocus>('overview');
  const { map, players, following } = frame;
  const seat = followSeat(players, frame.povPlayerId);

  useEffect(() => {
    if (!canvasHost.current || !labelHost.current) return;
    try {
      const stage = createHoloStage(canvasHost.current, labelHost.current, map, onUnavailable, id => {
        setFocus(id);
        onFollowPov?.(null);
      });
      instance.current = stage;
      return () => {
        instance.current = null;
        stage.dispose();
        onFollowPov?.(null); // map change, replay overlay, 2D or context loss
      };
    } catch {
      onUnavailable();
    }
  }, [map, onUnavailable, onFollowPov]);

  // Publish committed snapshots instead of polling the React tree from WebGL.
  useEffect(() => { instance.current?.update(frame); });

  return <section className="holo-rig" aria-label={map.nameZh + '全息演播沙盘'} data-following={following || undefined}>
    <div className="holo-surface" ref={canvasHost} data-testid="holo-stage" />
    <div className="holo-labels" ref={labelHost} data-routes={frame.showTelestrator ? frame.telestratorRoutes?.length : 0} aria-hidden="true" />
    {following && seat ? (
      <label className="holo-ident holo-follow" data-side={seat.teamSide === frame.attackingSide ? 'attack' : 'defense'}>
        <span><i /> {seat.alive ? 'POV · ' + map.nameZh : '本队已淘汰 · 等待复活'}</span>
        <select data-testid="holo-pov-picker" aria-label="切换跟随选手" value={seat.playerId} onChange={e => onFollowPov?.(e.target.value)}>
          {players.map(p => <option key={p.playerId} value={p.playerId} disabled={!p.alive||!!povRestrictedSide&&p.teamSide!==povRestrictedSide}>
            {p.teamSide === frame.attackingSide ? '攻' : '守'} · {p.handle}{!p.alive ? ' (阵亡)' : ''}
          </option>)}
        </select>
      </label>
    ) : (
      <header className="holo-ident">
        <span><i /> 实时沙盘</span>
        <b>{map.nameZh}</b>
        <small>{map.name.toUpperCase()} <span> / PRO</span></small>
      </header>
    )}
    <div className="holo-legend">
      <span data-side="attack">进攻</span><span data-side="defense">防守</span>
      <span data-side="smoke">烟幕</span>
    </div>
    <div className="holo-focus">
      <div role="group" aria-label="全息镜头">
        {(['overview', ...map.sites] as HoloFocus[]).map(id => (
          <button type="button" key={id} data-testid={'holo-focus-' + id} aria-pressed={!following && focus === id}
            onClick={() => instance.current?.focus(id)}>{id === 'overview' ? '全图' : id}</button>
        ))}
        {onFollowPov && <button type="button" data-testid="holo-focus-pov" disabled={!seat}
          aria-label="选手视角（POV）" aria-pressed={!!following}
          onClick={() => onFollowPov(following ? null : seat?.playerId ?? null)}>选手视角</button>}
      </div>
      <p>{frame.openingSetup?'拖拽任意己方棋子 · 非法点位自动吸附':following ? '点击选手切换 · 阵亡自动跟随队友' : '拖动旋转 · 滚轮缩放'}</p>
    </div>
  </section>;
}
