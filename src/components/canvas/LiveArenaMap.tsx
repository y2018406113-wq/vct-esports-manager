import { Component, lazy, Suspense, useContext, useCallback, useState, type ReactNode } from 'react';
import { MatchRecovery, needsSafeCanvas, preferSafeCanvas } from '../broadcast/MatchErrorBoundary';
import { LazyTacticalMap } from './LazyTacticalMap';
import type { TacticalMapProps } from './TacticalMap';
import type { HoloFrame } from './holo/projection';
import { supportsProMap } from './holo/mapProfiles';
import './holo/view.css';

type Props = TacticalMapProps & Pick<HoloFrame,'abilityHighlights' | 'spikeTimerSec'> & {
  privateView?: boolean;
  onEnableHolo?: () => void;
  following?: boolean;
  onFollowPov?: (id: string | null) => void;
  povRestrictedSide?: 'A'|'B';
};
const preferenceKey='vct_live_map_view';
type View='2d'|'holo';
let sessionPreference:View|undefined;
// Safe baseline even on an unidentified or software renderer: do not create
// a WebGL context just to decide. An explicit choice outranks the baseline.
export function preferredArenaView():View {
  if(sessionPreference)return sessionPreference;
  try {return globalThis.localStorage?.getItem(preferenceKey)==='holo'?'holo':'2d';}
  catch {return '2d';}
}
function rememberView(next:View){
  if(preferredArenaView()===next)return;
  sessionPreference=next;
  try {globalThis.localStorage?.setItem(preferenceKey,next);}
  catch { /* still apply for this visit */ }
}
const HoloMap = lazy(() => import('./holo/HoloMap').then(module => ({ default: module.HoloMap })));

class HoloBoundary extends Component<{ fallback: ReactNode; fail: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch() { this.props.fail(); }
  render() { return this.state.failed ? this.props.fallback : this.props.children; }
}

function ProMapToggle({ privateView, following, onFollowPov, povRestrictedSide, abilityHighlights, spikeTimerSec, onEnableHolo, ...props }: Props) {
  const {force2D}=useContext(MatchRecovery);
  const [safe]=useState(needsSafeCanvas);
  const lowMemory=(globalThis.navigator as (Navigator & {deviceMemory?:number})|undefined)?.deviceMemory;
  const [preferred, setPreferred] = useState<View>(safe || force2D ? '2d' : privateView ? 'holo' : preferredArenaView);
  const [failed, setFailed] = useState(false);
  const fallback = useCallback(() => { preferSafeCanvas(); setFailed(true); }, []);
  const [manual,setManual]=useState(false);
  const hologram = !failed && !props.pingModeEnabled && preferred === 'holo' && !force2D && (manual || !(lowMemory && lowMemory<=2));
  const safe2D=safe||failed||force2D||!!(lowMemory&&lowMemory<=2);
  const tactical = <LazyTacticalMap key={failed?'tactical-safe-2d':'tactical-2d'} {...props} forceCanvas2D={safe2D}/>;
  const loading = <LazyTacticalMap key="tactical-loading-2d" {...props} forceCanvas2D/>;
  return (
    <div className="holo-wrapper" data-testid="arena-holo-view" data-map-id={props.map.id} data-mode={hologram ? 'holo' : '2d'}>
      {hologram ? (
        <HoloBoundary key="tactical-2.5d" fallback={loading} fail={fallback}>
          <Suspense fallback={loading}>
            <HoloMap key="webgl-diorama" frame={{ ...props, following, abilityHighlights, spikeTimerSec }} onFollowPov={onFollowPov} povRestrictedSide={povRestrictedSide} onUnavailable={fallback} />
          </Suspense>
        </HoloBoundary>
      ) : tactical}
      <div className="holo-switch" role="group" aria-label={props.map.nameZh + '视图'}>
        <button type="button" data-testid="arena-mode-2d" aria-pressed={!hologram} onClick={() => { if (!privateView) rememberView('2d'); setPreferred('2d'); }}>2D</button>
        <button type="button" data-testid="arena-mode-holo" aria-pressed={hologram} disabled={failed||force2D} title="全息视图只读，标点须使用 2D"
          onClick={() => { onEnableHolo?.(); setManual(true); if (!privateView) rememberView('holo'); setPreferred('holo'); }}>2.5D</button>
      </div>
      {failed && <span className="holo-unavailable" role="status">全息渲染不可用，已恢复 2D</span>}
      {props.pingModeEnabled && preferred === 'holo' && !failed && <span className="holo-unavailable" role="status">标点使用 2D</span>}
    </div>
  );
}

export function LiveArenaMap(props: Props) {
  const {force2D}=useContext(MatchRecovery);
  if (supportsProMap(props.map)) return <ProMapToggle key={props.map.id} {...props} />;
  const { following, onFollowPov, povRestrictedSide, abilityHighlights, spikeTimerSec, onEnableHolo, ...tactical } = props;
  return <LazyTacticalMap {...tactical} forceCanvas2D={force2D||needsSafeCanvas()} />;
}
