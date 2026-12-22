import { useEffect, useRef, type RefObject } from 'react';

/**
 * Escape closes a popover before the dialog it is drawn in
 * (docs/agents/accessibility.md): a column's icon or colour picker, in the
 * new retrospective's custom template and in Settings' template builder.
 *
 * `ModalDialog` listens for Escape on the document, as the key comes back up.
 * Stopping it on an element would miss the picker's own button, where a click
 * on it leaves the focus, and any field beside it: so the key is taken on its
 * way down, before anything else sees it, while the popover is open, and goes
 * no further. The dialog closes on the next Escape. Without this, one Escape
 * closed the whole dialog, and the new retrospective's, mounted afresh on each
 * opening, threw away the custom template being built.
 *
 * Nothing is taken without an `onClose`: a picker that cannot close leaves
 * Escape to the dialog. Nor, given a `within`, from outside that element: the
 * panel of a column's field stays open while the reader is elsewhere, in a
 * dialog over it too, whose Escape is not the panel's.
 */
export const usePopoverEscape = (onClose: (() => void) | undefined, within?: RefObject<HTMLElement | null>): void => {
  // Read through a ref: call sites pass inline arrows, and the listener is
  // registered once for the popover's life.
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const closable = onClose !== undefined;

  useEffect(() => {
    if (!closable) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (within && !within.current?.contains(event.target as Node)) return;
      event.preventDefault();
      event.stopPropagation();
      onCloseRef.current?.();
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, [closable, within]);
};
