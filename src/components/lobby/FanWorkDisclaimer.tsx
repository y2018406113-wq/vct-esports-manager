import { useEffect, useId, useState, type ReactNode } from 'react';
import { useCoachDialog } from './useCoachDialog';
import { SiteComplianceFooter } from './SiteCompliance';

const noticeKey = 'esports-manager:fan-notice-acknowledged';

function FullDisclaimer() {
  return (
    <div className="space-y-1 text-left text-sm leading-relaxed text-copy">
      <p>《电竞经理》为玩家个人独立制作的免费粉丝同人项目，与 Riot Games、腾讯游戏、VCT 赛事官方无任何关联，未获得任何官方授权。</p>
      <p>本项目不代表 Riot、VCT 官方的观点；无畏契约、VALORANT、VCT 相关名称、商标、赛事内容知识产权归 Riot Games 所有；选手姓名、战队名称、队徽等相关权益归对应选手、战队所有。</p>
      <p>本项目纯社区爱好，无充值、无内购、无广告、不用于任何商业盈利。</p>
      <p>若权利人提出下架要求，制作者将立即停止分发、关闭测试链接、删除相关宣传内容。</p>
      <p lang="en" className="mt-3">《电竞经理》 was created under Riot Games' "Legal Jibber Jabber" policy using assets owned by Riot Games. Riot Games does not endorse or sponsor this project.</p>
    </div>
  );
}

function NoticeDialog({ title, button, onDismiss, children, hideTitle = false }: {
  title: string;
  button: string;
  onDismiss: () => void;
  children: ReactNode;
  hideTitle?: boolean;
}) {
  const dialogRef = useCoachDialog();
  const titleId = useId();
  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onCancel={(event) => { event.preventDefault(); onDismiss(); }}
      className="coach-notice fixed inset-0 m-auto w-[min(36rem,calc(100%-2rem))] max-w-none rounded-board border border-rule bg-panel p-0 text-left text-ink shadow-2xl backdrop:bg-black/75"
    >
      <div className="flex max-h-[85dvh] flex-col">
        <h2 id={titleId} className={hideTitle ? 'sr-only' : 'shrink-0 px-5 pt-5 text-lg font-semibold'}>{title}</h2>
        <div className="min-h-0 overflow-y-auto px-5 py-4">{children}</div>
        <div className="flex shrink-0 justify-end border-t border-line bg-void/40 px-5 py-3">
          <button type="button" onClick={onDismiss} className="min-h-11 circuit-cta px-5">
            {button}
          </button>
        </div>
      </div>
    </dialog>
  );
}

export function FooterFanDisclaimer() {
  const [showAbout, setShowAbout] = useState(false);
  return (
    <section aria-label="粉丝作品声明" className="mx-auto w-full max-w-6xl border-t border-line px-4 py-5">
      <button type="button" aria-haspopup="dialog" onClick={() => setShowAbout(true)} className="mb-3 min-h-11 text-sm font-semibold text-good underline underline-offset-4 hover:text-ink">
        关于与声明
      </button>
      <FullDisclaimer />
      <SiteComplianceFooter />
      {showAbout && (
        <NoticeDialog title="关于与声明" button="关闭" onDismiss={() => setShowAbout(false)}>
          <FullDisclaimer />
        </NoticeDialog>
      )}
    </section>
  );
}

export function FirstVisitFanNotice({ onReady }: { onReady?: () => void }) {
  const [visible, setVisible] = useState(() => {
    try { return window.localStorage.getItem(noticeKey) !== '1'; }
    catch { return true; }
  });

  useEffect(() => { if (!visible) onReady?.(); }, [onReady, visible]);
  if (!visible) return null;
  function dismiss() {
    try { window.localStorage.setItem(noticeKey, '1'); }
    catch { /* Storage may be blocked. Dismiss for this visit regardless. */ }
    setVisible(false);
  }

  return (
    <NoticeDialog title="电竞经理 · 玩家自制作品" button="我知道了" onDismiss={dismiss}>
      <p className="text-sm leading-relaxed text-copy">温馨提示：本项目为粉丝自制同人作品，不属于官方产品，未获得 Riot Games、VCT 赛事授权，仅供免费娱乐，不做商用。所有相关商标、赛事、选手、战队权益归原权利人。如收到下架通知将立刻停服。</p>
    </NoticeDialog>
  );
}
