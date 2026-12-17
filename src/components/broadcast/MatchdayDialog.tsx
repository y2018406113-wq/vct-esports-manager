import { showModalCompat } from '../../utils/showModalCompat';
import { useLayoutEffect, useRef, type ReactNode } from 'react';
import './MatchdayDialog.css';

// Native top-layer dialogs keep browser focus and pointer events off the still-mounted arena.
// When a replay closes the browser returns focus to its own trigger in the results sheet.
export function MatchdayDialog({ label, replay = false, testId, onDismiss, children }: {
  label: string;
  testId?: string;
  replay?: boolean;
  onDismiss?: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    const close = showModalCompat(dialog);
    dialog.querySelector<HTMLElement>('[data-initial-focus]')?.focus({ preventScroll: true });
    return close;
  }, []);

  return (
    <dialog ref={ref} className="mdm-modal" aria-modal="true" aria-label={label}
      data-testid={testId ?? (replay ? 'highlight-replay-modal' : 'match-results-dialog')} data-replay={replay}
      onCancel={event => {
        // Closing the layer must never confirm or discard an uncommitted result.
        event.preventDefault();
        onDismiss?.();
      }}
      onKeyDown={event => {
        if (event.key !== 'Tab') return;
        const items = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(
          'button:enabled, input:enabled, select:enabled, textarea:enabled, a[href], summary, [tabindex="0"]',
        )).filter(item => item.getClientRects().length && !item.closest('[inert], [hidden]'));
        const start = items.at(0);
        const end = items.at(-1);
        if (start && end && event.target === (event.shiftKey ? start : end)) {
          event.preventDefault();
          (event.shiftKey ? end : start).focus();
        }
      }}>
      {children}
    </dialog>
  );
}
