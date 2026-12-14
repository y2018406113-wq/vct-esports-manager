import { APP_VERSION } from '../../data/changelog';

export const CHANGELOG_SEEN_KEY = 'lastSeenChangelogVersion';
export type ChangelogMode = 'auto' | 'manual' | null;

// Read/write only this preference, never a career save. A private browser may
// reject localStorage even if the tab still allows sessionStorage.
function storage(kind: 'localStorage' | 'sessionStorage') {
  try { return typeof window === 'undefined' ? undefined : window[kind]; }
  catch { return undefined; }
}

function seenIn(kind: 'localStorage' | 'sessionStorage', version: string) {
  try { return storage(kind)?.getItem(CHANGELOG_SEEN_KEY) === version; }
  catch { return false; }
}

export function initialChangelogMode(version = APP_VERSION): ChangelogMode {
  return seenIn('localStorage', version) || seenIn('sessionStorage', version) ? null : 'auto';
}

export function nextChangelogMode(
  mode: ChangelogMode, action: 'open' | 'dismiss', version = APP_VERSION,
): ChangelogMode {
  if (action === 'open') return 'manual';
  if (mode === 'auto') {
    for (const kind of ['localStorage', 'sessionStorage'] as const) {
      try {
        const target = storage(kind);
        if (target) { target.setItem(CHANGELOG_SEEN_KEY, version); break; }
      } catch { /* If neither is available, still close for this page visit. */ }
    }
  }
  return null;
}
