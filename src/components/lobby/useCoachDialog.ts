import { useLayoutEffect, useRef } from 'react';

/** Native modal isolation, including Tab and Escape. Explicitly return focus
 * before React removes the dialog; otherwise some browsers leave it on body. */
export function useCoachDialog(open = true) {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const element = dialog.current;
    if (!open || !element) return;
    const trigger = document.activeElement;
    element.showModal();
    element.querySelector<HTMLElement>('[data-dialog-start]')?.focus({ preventScroll: true });
    element.scrollTop = 0;
    return () => {
      element.close();
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true });
    };
  }, [open]);
  return dialog;
}
