import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';

const open: object[] = [];
/** Closes with Escape wherever the focus is: a click outside the dialog, or a very quick key, leaves it elsewhere. */
export function useEscape(onClose: () => void) {
  const close = useRef(onClose);
  useLayoutEffect(() => { close.current = onClose; });
  useLayoutEffect(() => {
    const id = {};
    open.push(id);
    const listen = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.isComposing || open.at(-1) !== id) return;
      event.preventDefault(); event.stopPropagation(); close.current();
    };
    document.addEventListener('keydown', listen, true);
    return () => { open.splice(open.indexOf(id), 1); document.removeEventListener('keydown', listen, true); };
  }, []);
}

/** Accessible modal: takes the focus, keeps Tab inside, closes with Escape and gives the focus back. */
export function Dialog({ label, className = 'dialog', onClose, children }: { label: string; className?: string; onClose: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLElement>(null);
  useEscape(onClose);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    (dialog.current?.querySelector<HTMLElement>('[data-autofocus]') ?? dialog.current)?.focus();
    return () => previous?.focus?.();
  }, []);
  return <div className="modal-backdrop"><section ref={dialog} role="dialog" aria-modal="true" aria-label={label} tabIndex={-1} className={className} onKeyDown={event => {
    if (event.key !== 'Tab') return;
    const nodes = [...dialog.current?.querySelectorAll<HTMLElement>('a[href],button:not(:disabled),input,select,textarea,[tabindex="0"]') ?? []];
    const first = nodes[0], last = nodes[nodes.length - 1];
    if (event.shiftKey && (document.activeElement === first || document.activeElement === dialog.current)) { event.preventDefault(); last?.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
  }}>{children}</section></div>;
}
