import { Component, StrictMode, useEffect, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './index.css';

declare global {
  interface Window {
    vctStartup?: { ready: () => void; fail: (problem: unknown) => void };
  }
}

class StartupBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() { return { failed: true }; }

  componentDidCatch(error: Error) { window.vctStartup?.fail(error); }

  render() { return this.state.failed ? null : this.props.children; }
}

function StartupComplete() {
  useEffect(() => window.vctStartup?.ready(), []);
  return null;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <StartupBoundary>
      <App />
      <StartupComplete />
    </StartupBoundary>
  </StrictMode>,
);
