import { showModalCompat } from '../../utils/showModalCompat';
import { useLayoutEffect, useRef } from 'react';

/** Keep both ends inside the native top layer; browsers otherwise tab into
 * their own toolbar. Read the live order so expanding details or adding a map
 * also includes the new controls. */
function cycleFocus(this: HTMLDialogElement, event: KeyboardEvent) {
  if (event.key !== 'Tab' || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
  const order = Array.from(this.querySelectorAll<HTMLElement>(
    'button, input, select, textarea, a[href], summary, [tabindex]',
  )).filter(item => item.tabIndex >= 0 && !item.matches(':disabled') &&
    !item.closest('[inert], [hidden]') && item.getClientRects().length &&
    getComputedStyle(item).visibility === 'visible');

  const first = order[0];
  const last = order.at(-1);
  if (!first || !last) {
    event.preventDefault(); // e.g. while a confirmed deletion is pending
  } else if (event.target === this || event.target === (event.shiftKey ? first : last)) {
    event.preventDefault();
    (event.shiftKey ? last : first).focus();
  }
}

export function useCoachDialog(open = true) {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const element = dialog.current;
    if (!open || !element) return;
    const trigger = document.activeElement;
    const close = showModalCompat(element);
    element.addEventListener('keydown', cycleFocus);
    element.querySelector<HTMLElement>('[data-dialog-start]')?.focus({ preventScroll: true });
    element.scrollTop = 0;
    return () => {
      element.removeEventListener('keydown', cycleFocus);
      close();
      if (trigger instanceof HTMLElement && trigger !== document.body && trigger.isConnected) {
        trigger.focus({ preventScroll: true });
        // Resizing an open sheet can move its trigger behind the sticky bar or off screen.
        // Respect the document's scroll-padding and don't steal a newer focus target.
        requestAnimationFrame(() => {
          if (document.activeElement !== trigger) return;
          const below = trigger.getBoundingClientRect().bottom > window.innerHeight;
          trigger.scrollIntoView({ block: below ? 'center' : 'nearest', inline: 'nearest' });
        });
      }
    };
  }, [open]);
  return dialog;
}
