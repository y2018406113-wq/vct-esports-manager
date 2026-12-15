import { useEffect, useRef, useState } from 'react';
import type { HoloFocus, HoloFrame } from './projection';
import { createHoloStage } from './stage.mjs';

export function HoloMap({ frame, onUnavailable }: { frame: HoloFrame; onUnavailable: () => void }) {
  const canvasHost = useRef<HTMLDivElement>(null);
  const labelHost = useRef<HTMLDivElement>(null);
  const instance = useRef<ReturnType<typeof createHoloStage> | null>(null);
  const [focus, setFocus] = useState<HoloFocus>('overview');
  const { map } = frame;

  useEffect(() => {
    if (!canvasHost.current || !labelHost.current) return;
    try {
      const stage = createHoloStage(canvasHost.current, labelHost.current, map, onUnavailable, setFocus);
      instance.current = stage;
      return () => { instance.current = null; stage.dispose(); };
    } catch {
      onUnavailable();
    }
  }, [map, onUnavailable]);

  // Publish committed snapshots instead of polling the React tree from WebGL.
  useEffect(() => { instance.current?.update(frame); });

  return <section className="holo-rig" aria-label={map.nameZh + '全息演播沙盘'}>
    <div className="holo-surface" ref={canvasHost} data-testid="holo-stage" />
    <div className="holo-labels" ref={labelHost} aria-hidden="true" />
    <header className="holo-ident">
      <span><i /> 实时沙盘</span>
      <b>{map.nameZh}</b>
      <small>{map.name.toUpperCase()} <span> / PRO</span></small>
    </header>
    <div className="holo-legend">
      <span data-side="attack">进攻</span><span data-side="defense">防守</span>
      <span data-side="smoke">烟幕</span>
    </div>
    <div className="holo-focus">
      <div role="group" aria-label="全息镜头">
        {(['overview', ...map.sites] as HoloFocus[]).map(id => (
          <button type="button" key={id} data-testid={'holo-focus-' + id} aria-pressed={focus === id} onClick={() => {
            setFocus(id);
            instance.current?.focus(id);
          }}>{id === 'overview' ? '全图' : id}</button>
        ))}
      </div>
      <p>拖动旋转 · 滚轮缩放</p>
    </div>
  </section>;
}
