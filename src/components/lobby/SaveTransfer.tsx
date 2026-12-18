import { useState, type ReactNode } from 'react';
import { loadPanel, ViewBoundary } from '../loadPanel';
import { createPortal } from 'react-dom';
import { Download, FileUp } from 'lucide-react';
import './save-transfer.css';

const SaveTransferDialog=loadPanel(()=>import('./SaveTransferDialog').then(m=>m.default));
type Mode='import'|'export';

export function SaveTransferButton({mode,slotId,label,children}:{
  mode:Mode;slotId?:string;label:string;children?:ReactNode;
}) {
  const [open,setOpen] = useState(false);
  return <>
    <button type="button" className="circuit-link portable-trigger" aria-label={label} onClick={()=>setOpen(true)}>
      {children ?? <>{mode === 'import'? <FileUp size={16} aria-hidden="true"/>:<Download size={16} aria-hidden="true"/>}{label}</>}
    </button>
    {open && createPortal(<ViewBoundary exit={()=>setOpen(false)}><SaveTransferDialog mode={mode} slotId={slotId} onClose={()=>setOpen(false)}/></ViewBoundary>,document.body)}
  </>;
}
