import { MessageCircle, X } from 'lucide-react';
import { useId, useState } from 'react';
import { useCoachDialog } from './useCoachDialog';

export function CommunityGroup() {
  const [open,setOpen] = useState(false);
  const dialog = useCoachDialog(open);
  const title = useId();
  const close = () => setOpen(false);
  return <section className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-board border border-line bg-panel px-4 py-2.5"
    aria-label="玩家交流">
    <span className="text-xs text-copy">和其他教练交流，反馈建议与获取最新更新。</span>
    <button type="button" className="circuit-link min-h-11" aria-haspopup="dialog" onClick={() => setOpen(true)}>
      <MessageCircle size={17} aria-hidden="true"/>加入玩家交流群
    </button>
    {open && <dialog ref={dialog} aria-labelledby={title}
      className="fixed inset-0 m-auto max-h-[calc(100dvh-2rem)] w-[min(27rem,calc(100%-2rem))] max-w-none overflow-y-auto rounded-board border border-rule bg-panel p-4 text-ink shadow-2xl backdrop:bg-black/75 sm:p-5"
      onCancel={event => { event.preventDefault(); close(); }}>
      <header className="flex items-center justify-between gap-2">
        <h2 id={title} className="text-lg font-bold">加入玩家交流群</h2>
        <button type="button" data-dialog-start className="circuit-link min-h-11" aria-label="关闭" onClick={close}><X size={20}/></button>
      </header>
      <p className="my-3 text-sm text-copy">扫码加入玩家交流群 · 反馈建议与获取最新更新</p>
      <img width={339} height={512} className="mx-auto block h-auto max-w-full rounded-md bg-white"
        src={import.meta.env.BASE_URL + 'wechat-group-qr.png?v=20261225'} alt="《电竞经理》微信玩家交流群二维码"/>
      <p className="mt-3 text-xs text-muted">打开微信扫一扫。手机也可以长按二维码识别。</p>
    </dialog>}
  </section>;
}
