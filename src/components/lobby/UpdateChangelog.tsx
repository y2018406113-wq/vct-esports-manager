import { createPortal } from 'react-dom';
import { BookOpen, ChevronDown } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { APP_VERSION, LATEST_CHANGELOG, ARCHIVE_COUNT, loadChangelogArchive, type ChangelogRelease } from '../../data/changelog';
import { initialChangelogMode, nextChangelogMode } from './changelogState';
import { useCoachDialog } from './useCoachDialog';
import './update-changelog.css';

function ReleaseEntries({ entries }: Pick<ChangelogRelease, 'entries'>) {
  return <ul className="update-entries">
    {entries.map(({ title, description }) => <li key={title}>
      <div><h4>{title}</h4><p>{description}</p></div>
    </li>)}
  </ul>;
}

export function HistoryEntries({ history }: { history: readonly ChangelogRelease[] }) {
  return <>{history.map(item => <section key={item.version} aria-label={item.version + ' ' + item.title}>
    <h3><strong>{item.version}</strong> {item.title}</h3>
    <ReleaseEntries entries={item.entries}/>
  </section>)}</>;
}

export function ChangelogDialog({ manual, onDismiss }: { manual: boolean; onDismiss: () => void }) {
  const dialogRef = useCoachDialog();
  const titleId = useId();
  const release = LATEST_CHANGELOG;
  const [history,setHistory] = useState<readonly ChangelogRelease[] | null>(null);
  const [failed,setFailed] = useState(false);
  const [attempt,setAttempt] = useState(0);
  const [expanded,setExpanded]=useState(manual);
  useEffect(() => {
    if (!expanded || history) return;
    let active = true;
    setFailed(false);
    loadChangelogArchive().then(items => { if (active) setHistory(items); }, () => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [expanded, history, attempt]);
  return <dialog ref={dialogRef} aria-labelledby={titleId}
    className="update-dialog" onCancel={event => { event.preventDefault(); onDismiss(); }}>
    <header className="update-header">
      <div className="update-kicker"><BookOpen size={15} aria-hidden="true"/> 版本更新</div>
      <h2 id={titleId}>《电竞经理》版本更新公告</h2>
      <div className="update-heading"><strong>{release!.version}</strong><span>{release!.title}</span></div>
    </header>
    <div className="update-content">
      <section aria-label="本版改动">
        <h3 className="sr-only">本版改动</h3>
        {release!.note && <p className="update-preview">{release!.note}</p>}
        <ReleaseEntries entries={release!.entries}/>
      </section>
      <details className="update-history" open={expanded} onToggle={e=>setExpanded(e.currentTarget.open)}>
        <summary><ChevronDown size={17} aria-hidden="true"/>历史版本<span>{ARCHIVE_COUNT} 个版本</span></summary>
        {expanded && (history ? <HistoryEntries history={history}/> : failed ?
          <div role="status" className="p-3 text-copy">历史公告加载失败，请重试或刷新后回看。 <button type="button" className="circuit-link" onClick={()=>setAttempt(n=>n+1)}>重试</button></div> :
          <p role="status" className="p-3 text-copy">正在加载历史公告…</p>)}
      </details>
    </div>
    <footer className="update-footer">
      <span>可从顶部「更新日志」随时回看</span>
      <button type="button" data-dialog-start className="circuit-cta update-dismiss"
        onClick={onDismiss}>{manual ? '关闭' : '进入游戏'}</button>
    </footer>
  </dialog>;
}

export function UpdateChangelog({ ready, summary=true }: { ready: boolean; summary?:boolean }) {
  const [mode, setMode] = useState(initialChangelogMode);
  const open = ready && mode !== null;
  const anchor=typeof document==='undefined'?null:document.getElementById('release-anchor');
  const brief=summary && open && mode==='auto' && <div className="release-brief">
      <details><summary>{APP_VERSION} · {LATEST_CHANGELOG.title}</summary>
        <h3>《电竞经理》版本更新公告</h3><ReleaseEntries entries={LATEST_CHANGELOG.entries}/>
      </details>
      <button type="button" onClick={()=>setMode(nextChangelogMode(mode,'dismiss'))}>进入游戏</button>
    </div>;
  return <>
    <button type="button" className="circuit-link changelog-entry" aria-haspopup="dialog"
      onClick={() => setMode(nextChangelogMode(mode, 'open'))}>
      <span>{APP_VERSION} 更新日志</span>
    </button>
    {anchor ? createPortal(brief,anchor) : brief}
    {open && mode === 'manual' && <ChangelogDialog manual onDismiss={() => setMode(nextChangelogMode(mode, 'dismiss'))}/>}
  </>;
}
