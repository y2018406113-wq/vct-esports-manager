/** Safari 14 has no native dialog top layer. Keep the app's controlled open
 * state and cancel handlers, with a viewport shade and focus restoration. */
let fallbackDepth = 0;

export function showModalCompat(dialog: HTMLDialogElement) {
  if (typeof dialog.showModal === 'function') {
    dialog.showModal();
    return () => dialog.close();
  }

  const prior = document.activeElement;
  const previousOverflow = document.documentElement.style.overflow;
  const shade = document.createElement('div');
  const layer = 2147480000 + (++fallbackDepth * 2);
  shade.className = 'vct-legacy-dialog-shade';
  shade.style.zIndex = String(layer);
  // Use the dialog's stacking context, not body: fixed/sticky app shells
  // can otherwise render the shade above the dialog regardless of z-index.
  dialog.before(shade);
  document.documentElement.style.overflow = 'hidden';
  dialog.classList.add('vct-legacy-modal');
  dialog.setAttribute('open', '');
  dialog.setAttribute('role', 'dialog');
  dialog.style.zIndex = String(layer + 1);
  const controls = () => Array.from(dialog.querySelectorAll<HTMLElement>(
    'button:enabled, input:enabled, select:enabled, textarea:enabled, a[href], summary, [tabindex]',
  )).filter(item => item.tabIndex >= 0 && item.getClientRects().length && !item.closest('[hidden]'));

  const onKey = (event: KeyboardEvent) => {
    if (layer !== 2147480000 + fallbackDepth * 2) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      dialog.dispatchEvent(new Event('cancel', { cancelable: true, bubbles: true }));
    } else if (event.key === 'Tab' && !event.defaultPrevented) {
      const items = controls();
      const first = items[0], last = items[items.length - 1];
      if (!first || !last || !dialog.contains(document.activeElement) ||
        document.activeElement === (event.shiftKey ? first : last)) {
        event.preventDefault();
        (event.shiftKey ? last : first)?.focus();
      }
    }
  };
  document.addEventListener('keydown', onKey);
  controls()[0]?.focus({ preventScroll: true });
  return () => {
    document.removeEventListener('keydown', onKey);
    fallbackDepth = Math.max(0, fallbackDepth - 1);
    document.documentElement.style.overflow = fallbackDepth ? 'hidden' : previousOverflow;
    shade.remove();
    dialog.removeAttribute('open');
    dialog.classList.remove('vct-legacy-modal');
    dialog.style.removeProperty('z-index');
    if (prior instanceof HTMLElement && prior.isConnected) prior.focus({ preventScroll: true });
  };
}
