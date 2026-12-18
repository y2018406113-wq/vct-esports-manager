import { useEffect, useState } from 'react';
import { loadPanel, ViewBoundary } from '../loadPanel';
import { FolderOpen } from 'lucide-react';
import type { CoachingEdition } from '../../data/eras/historicalSeasons';
import './player-workshop.css';

const Workshop=loadPanel(()=>import('./PlayerWorkshop').then(m=>m.default));

export function WorkshopButton({ edition }: { edition: CoachingEdition }) {
  const [open, setOpen] = useState(false);
  useEffect(()=>{
    if(!open)return;
    document.body.classList.add('workshop-is-open');
    return ()=>document.body.classList.remove('workshop-is-open');
  },[open]);
  return <>
    <button type="button" aria-label="选手数据工坊" aria-haspopup="dialog" data-testid="workshop-open"
      className="pw-nav circuit-link" onClick={() => setOpen(true)}>
      <FolderOpen className="size-4" /><span>选手<span>数据</span>工坊</span>
    </button>
    {open && <ViewBoundary exit={()=>setOpen(false)}><Workshop initialEdition={edition} onClose={() => setOpen(false)} /></ViewBoundary>}
  </>;
}
