import { Component, lazy, Suspense, type ReactNode } from 'react';
import type { TacticalMapProps } from './TacticalMap';

const TacticalMap = lazy(() =>
  import('./TacticalMap').then(({ TacticalMap }) => ({ default: TacticalMap })),
);

class CanvasLoadBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

function MapLoadStatus({ map, className, failed = false }: Pick<TacticalMapProps, 'map' | 'className'> & { failed?: boolean }) {
  return (
    <div
      className={`grid aspect-square w-full place-items-center rounded-xl border border-white/10 bg-[#080C12] ${className ?? ''}`}
      data-testid="tactical-map-canvas"
      data-map-id={map.id}
      data-asset-status={failed ? 'unavailable' : 'loading'}
    >
      <p role={failed ? 'alert' : 'status'} className="px-4 text-center text-sm text-slate-300">
        {map.nameZh} · {failed ? '战术画布暂不可用，源站恢复后刷新可重试。' : '正在载入战术画布…'}
      </p>
      {failed && <button type="button" onClick={()=>location.reload()}>刷新页面</button>}
    </div>
  );
}

export function LazyTacticalMap(props: TacticalMapProps) {
  const { map, className } = props;
  return (
    <CanvasLoadBoundary fallback={<MapLoadStatus map={map} className={className} failed />}>
      <Suspense fallback={<MapLoadStatus map={map} className={className} />}>
        <TacticalMap {...props} />
      </Suspense>
    </CanvasLoadBoundary>
  );
}
