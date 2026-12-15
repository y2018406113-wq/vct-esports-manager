import { Component, lazy, Suspense, useCallback, useState, type ReactNode } from 'react';
import { LazyTacticalMap } from './LazyTacticalMap';
import type { TacticalMapProps } from './TacticalMap';
import type { HoloFrame } from './holo/projection';
import { supportsProMap } from './holo/mapProfiles';
import './holo/view.css';

type Props = TacticalMapProps & Pick<HoloFrame,'abilityHighlights' | 'spikeTimerSec'> & {
  onEnableHolo?: () => void;
  following?: boolean;
  onFollowPov?: (id: string | null) => void;
  renderKillFeed?: (hologram: boolean) => ReactNode;
};
const HoloMap = lazy(() => import('./holo/HoloMap').then(module => ({ default: module.HoloMap })));

class HoloBoundary extends Component<{ fallback: ReactNode; fail: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch() { this.props.fail(); }
  render() { return this.state.failed ? this.props.fallback : this.props.children; }
}

function ProMapToggle({ following, onFollowPov, abilityHighlights, spikeTimerSec, onEnableHolo, renderKillFeed, ...props }: Props) {
  const [preferred, setPreferred] = useState<'2d' | 'holo'>('2d');
  const [failed, setFailed] = useState(false);
  const fallback = useCallback(() => setFailed(true), []);
  const hologram = !failed && !props.pingModeEnabled && preferred === 'holo';
  const tactical = <LazyTacticalMap {...props} />;
  return <>
    {renderKillFeed?.(hologram)}
    <div className="holo-wrapper" data-testid="arena-holo-view" data-map-id={props.map.id} data-mode={hologram ? 'holo' : '2d'}>
      {hologram ? (
        <HoloBoundary fallback={tactical} fail={fallback}>
          <Suspense fallback={tactical}>
            <HoloMap frame={{ ...props, following, abilityHighlights, spikeTimerSec }} onFollowPov={onFollowPov} onUnavailable={fallback} />
          </Suspense>
        </HoloBoundary>
      ) : tactical}
      <div className="holo-switch" role="group" aria-label={props.map.nameZh + '视图'}>
        <button type="button" data-testid="arena-mode-2d" aria-pressed={!hologram} onClick={() => setPreferred('2d')}>2D</button>
        <button type="button" data-testid="arena-mode-holo" aria-pressed={hologram} disabled={failed} title="全息视图只读，标点须使用 2D"
          onClick={() => { onEnableHolo?.(); setPreferred('holo'); }}>2.5D</button>
      </div>
      {failed && <span className="holo-unavailable" role="status">全息渲染不可用，已恢复 2D</span>}
      {props.pingModeEnabled && preferred === 'holo' && !failed && <span className="holo-unavailable" role="status">标点使用 2D</span>}
    </div>
  </>;
}

export function LiveArenaMap(props: Props) {
  if (supportsProMap(props.map)) return <ProMapToggle key={props.map.id} {...props} />;
  const { following, onFollowPov, renderKillFeed, abilityHighlights, spikeTimerSec, onEnableHolo, ...tactical } = props;
  return <>{renderKillFeed?.(false)}<LazyTacticalMap {...tactical} /></>;
}
