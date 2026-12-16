import { useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ClipboardCopy, Download, FileUp, X } from 'lucide-react';
import { useCareerStore } from '../../store';
import { createSnapshotFromState } from '../../store/useCareerStore';
import { readRestoreTarget, RestoreConflict } from '../../store/storage';
import { applyCareerImport, exportSaveJson, MAX_TRANSFER_BYTES, previewCareerImport, SaveTransferError,
  saveJsonToCode, withCheckpoint } from '../../store/saveTransfer';
import type { CareerSaveSnapshot } from '../../types';
import { useCoachDialog } from './useCoachDialog';
import './save-transfer.css';

type Mode = 'import' | 'export';
function caption(save:CareerSaveSnapshot) {
  const team = save.teams[save.userTeamId ?? '']?.shortName ?? '未知战队';
  return [save.seasonYear,team,'第 '+save.currentWeek+' 周',new Date(save.updatedAt).toLocaleString('zh-CN')].join(' · ');
}

function SaveTransferDialog({mode,slotId,onClose}:{mode:Mode;slotId?:string;onClose:()=>void}) {
  const dialog = useCoachDialog();
  const task = useRef(false);
  const paste = useRef<HTMLTextAreaElement>(null);
  const [busy,setBusy] = useState(false);
  const [status,tell] = useState('');
  const [error,warn] = useState('');
  const [copyCode,setCopyCode] = useState('');
  const [preview,showPreview] = useState<Awaited<ReturnType<typeof previewCareerImport>> | null>(null);
  const [consent,confirm] = useState(false);
  const [file,setFile] = useState<File|null>(null);
  const [pasted,setPasted] = useState(false);

  async function run(action:()=>Promise<void>) {
    if (task.current) return;
    task.current = true; setBusy(true); tell(''); warn('');
    try { await action(); }
    catch (e) {
      warn(e instanceof SaveTransferError || e instanceof RestoreConflict ? e.message : '操作失败，请检查浏览器的存储或文件权限后重试。');
    } finally { task.current = false; setBusy(false); }
  }
  async function backup() {
    const snapshot = slotId
      ? withCheckpoint(await readRestoreTarget(slotId))
      : createSnapshotFromState(useCareerStore.getState());
    if (!snapshot) throw new SaveTransferError('找不到这个存档，请重新选择。');
    return { year:snapshot.seasonYear, json:await exportSaveJson(snapshot) };
  }
  async function send(kind:'download'|'copy') {
    await run(async()=>{
      if (kind === 'download') {
        const { year,json } = await backup();
        const url = URL.createObjectURL(new Blob([json],{ type:'application/json;charset=utf-8' }));
        const link = document.createElement('a');
        link.href=url; link.download='电竞经理-'+year+'-存档.json';
        document.body.append(link);
        link.click(); link.remove();
        setTimeout(()=>URL.revokeObjectURL(url),30_000);
        tell('已准备 .json 备份。');
      } else {
        const code = backup().then(({json})=>saveJsonToCode(json));
        try {
          // Safari requires the write to start in the tap event, not after
          // IndexedDB/SHA-256. ClipboardItem can consume the future payload.
          if (navigator.clipboard?.write && typeof ClipboardItem !== 'undefined') {
            const blob = code.then(text=>new Blob([text],{type:'text/plain'}));
            // Some implementations deny the write before consuming the promise.
            void blob.catch(()=>{});
            await navigator.clipboard.write([new ClipboardItem({'text/plain':blob})]);
          } else await navigator.clipboard.writeText(await code);
          setCopyCode(''); tell('存档码已复制，可粘贴到另一台设备或新域名。');
        } catch {
          setCopyCode(await code); tell('浏览器不允许自动复制，请长按或选中下方存档码手动复制。');
        }
      }
    });
  }

  async function receive() {
    await run(async()=>{
      if (file && file.size > MAX_TRANSFER_BYTES) throw new SaveTransferError('文件超过 20 MB 限制。');
      let source = paste.current?.value ?? '';
      if (file) {
        try { source = new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer()); }
        catch { throw new SaveTransferError('文件不可读取，或不是 UTF-8 的 .json 存档。'); }
      }
      showPreview(await previewCareerImport(source));
      confirm(false);
    });
  }

  function reset() {
    showPreview(null); setFile(null); setPasted(false); confirm(false); warn(''); tell('');
  }
  function restore() {
    if (!preview) return;
    void run(async()=>{
      try { await applyCareerImport(preview,consent); }
      catch (e) {
        reset();
        if (e instanceof RestoreConflict || e instanceof SaveTransferError) throw e;
        throw new SaveTransferError('无法安全写入，请检查本地空间、关闭其他游戏标签页后再试。');
      }
      const id = preview.snapshot.slotId;
      reset();
      const game = useCareerStore.getState();
      await game.refreshSaveSlots();
      if (!await game.loadCareerFromSlot(id)) throw new SaveTransferError('已写入但未能进入此生涯，请在大厅读取覆盖前备份。');
      onClose();
    });
  }

  return <dialog ref={dialog} aria-labelledby="portable-save-title" className="portable-save"
    onCancel={e=>{e.preventDefault(); if(!busy) onClose();}}>
    <div className="portable-save-head">
      <div><span>生涯 · 本机工具</span><h2 id="portable-save-title">{mode === 'import' ? '导入存档' : '导出存档'}</h2></div>
      <button type="button" className="circuit-link portable-close" data-dialog-start disabled={busy} onClick={onClose}
        aria-label="关闭存档迁移"><X size={20} aria-hidden="true"/></button>
    </div>
    <div className="portable-save-body" aria-busy={busy}>
      {mode === 'export' ? <>
        <p>{slotId ? '备份所选存档。' : '备份当前生涯进度，含有效的实况断点。'}文件和存档码只在本机生成，不会上传。</p>
        <small>换域名或设备时，在新站选队大厅点「导入存档」。建议优先下载文件，确认能读档后再清理旧站数据。</small>
        <div className="portable-actions">
          <button type="button" className="circuit-cta" disabled={busy} onClick={()=>void send('download')}><Download size={16} aria-hidden="true"/>下载 .json</button>
          <button type="button" className="circuit-link" disabled={busy} onClick={()=>void send('copy')}><ClipboardCopy size={16} aria-hidden="true"/>一键复制存档码</button>
        </div>
        {copyCode && <label>手动复制存档码<textarea readOnly value={copyCode} rows={3} spellCheck={false} onFocus={e=>e.currentTarget.select()}/></label>}
      </> : preview ? <>
        <div className="portable-card"><small>校验通过 · 待导入</small><strong>{caption(preview.snapshot)}</strong></div>
        {preview.target.previous ? <>
          <div className="portable-card portable-prior"><small>将覆盖本机同一存档</small><strong>{caption(preview.target.previous)}</strong></div>
          <p>原进度将另存为「覆盖前备份」，可随时在选队大厅读取。请先关闭其他游戏标签页，避免旧进度再次写入。</p>
          <label className="portable-consent"><input type="checkbox" disabled={busy} checked={consent}
            onChange={e=>confirm(e.currentTarget.checked)}/>我已核对，允许备份并覆盖这份存档</label>
        </> : <p>本机没有同一存档，将新增一份生涯并直接打开。</p>}
        <div className="portable-actions">
          <button type="button" className="circuit-link" disabled={busy} onClick={reset}>取消导入</button>
          <button type="button" className="circuit-cta" disabled={busy || (!!preview.target.previous && !consent)} onClick={restore}>
            {preview.target.previous ? '确认备份并覆盖' : '确认导入并读取'}</button>
        </div>
      </> : <>
        <p>选择原设备导出的文件，或粘贴存档码。仅在本机校验，核对后再恢复。</p>
        {!file && <label>选择 .json 文件<input type="file" accept=".json,application/json" disabled={busy}
          onChange={e=>{setFile(e.currentTarget.files?.[0] ?? null); warn(''); tell('');}}/></label>}
        {file ? <><small>已选择：{file.name}</small><button type="button" className="circuit-link" disabled={busy} onClick={reset}>改用粘贴存档码</button></> :
          <label>粘贴存档码<textarea ref={paste} rows={4} disabled={busy} placeholder="VCT-SAVE1.…"
            spellCheck={false} autoCapitalize="off" autoComplete="off"
            maxLength={Math.ceil(MAX_TRANSFER_BYTES / 3)*4+16}
            onChange={e=>{setPasted(Boolean(e.currentTarget.value.trim()));warn('');}}/></label>}
        <small>仅导入本人备份，最大 20 MB。别把存档码发给陌生人。</small>
        <div className="portable-actions">
          <button type="button" className="circuit-cta" disabled={busy || (!file&&!pasted)} onClick={()=>void receive()}>
            <FileUp size={16} aria-hidden="true"/>{busy ? '正在校验…' : '校验存档'}</button>
        </div>
      </>}
      {status && <p className="text-good" role="status">{status}</p>}
      {error && <p className="text-warn" role="alert">{error}</p>}
    </div>
  </dialog>;
}

export function SaveTransferButton({mode,slotId,label,children}:{
  mode:Mode;slotId?:string;label:string;children?:ReactNode;
}) {
  const [open,setOpen] = useState(false);
  return <>
    <button type="button" className="circuit-link portable-trigger" aria-label={label} onClick={()=>setOpen(true)}>
      {children ?? <>{mode === 'import'? <FileUp size={16} aria-hidden="true"/>:<Download size={16} aria-hidden="true"/>}{label}</>}
    </button>
    {open && createPortal(<SaveTransferDialog mode={mode} slotId={slotId} onClose={()=>setOpen(false)}/>,document.body)}
  </>;
}
