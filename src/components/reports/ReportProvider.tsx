import { createContext, useContext, useState, useCallback, type ReactNode } from 'react';
import type { MapId, MatchReport } from '../../types';
import { loadPanel } from '../loadPanel';

const ReportDialog = loadPanel(() => import('./MatchReportDialog').then(m => m.ReportDialog));
export type ReviewDestination = 'tactics' | 'training' | 'scrim';
export type ReviewScrim = { opponentId:string; map:MapId };

const ReportOpener = createContext<((report: MatchReport, deep?:boolean) => void) | undefined>(undefined);
export const useOpenReport = () => useContext(ReportOpener);
export function MatchReportProvider({ children, scope, onReviewGo }: { children: ReactNode; scope: string; onReviewGo: (to:ReviewDestination, seed?:ReviewScrim)=>boolean }) {
  const [active, set] = useState<{ scope: string; report: MatchReport; deep?:boolean }>();
  const open = useCallback((report: MatchReport, deep?:boolean) => set({ scope, report, deep }), [scope]);
  return <ReportOpener.Provider value={open}>
    {children}
    {active?.scope === scope && <ReportDialog key={active.report.year+':'+active.report.id} report={active.report} startDeep={active.deep} close={() => set(undefined)} onGo={(to,seed)=>{if(onReviewGo(to,seed))set(undefined);}} />}
  </ReportOpener.Provider>;
}
