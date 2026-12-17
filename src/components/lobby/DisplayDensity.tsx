import { useLayoutEffect, useState } from 'react';
import { Rows3 } from 'lucide-react';
import './display-density.css';

const preferences = ['standard', 'compact', 'minimal'] as const;
const labels = { standard: '标准', compact: '紧凑', minimal: '极简' };
const storageKey = 'vct:display-density';

function initialDensity() {
  try {
    const saved = localStorage.getItem(storageKey);
    return preferences.find(value => value === saved) ?? 'standard';
  } catch {
    return 'standard';
  }
}

export function DisplayDensity() {
  const [current, select] = useState(initialDensity);
  const next = preferences[(preferences.indexOf(current) + 1) % preferences.length]!;
  useLayoutEffect(() => {
    document.documentElement.dataset.density = current;
    return () => { delete document.documentElement.dataset.density; };
  }, [current]);
  function cycle() {
    select(next);
    try { localStorage.setItem(storageKey, next); } catch { /* Storage may be disabled. Still switch for this visit. */ }
  }
  const label = '显示密度：' + labels[current] + '，点击切换为' + labels[next];
  return <button className="circuit-link density-toggle" type="button" aria-label={label} title={label} onClick={cycle}>
    <Rows3 size={15} aria-hidden="true"/><span>密度 · {labels[current]}</span>
  </button>;
}
