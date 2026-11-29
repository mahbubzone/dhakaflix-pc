/**
 * Focus management for modal dialogs.
 *
 * Focus moves into the dialog on open, Tab stays inside it, and focus returns
 * to the trigger on close. Nested dialogs stack: only the topmost one traps,
 * and each one restores its own trigger when it closes.
 */

import { useEffect, type RefObject } from 'react';

const FOCUSABLE = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

const stack: symbol[] = [];

export function useFocusTrap<T extends HTMLElement>(
  ref: RefObject<T>,
  active = true
): void {
  useEffect(() => {
    if (!active) return;

    const token = Symbol('focus-trap');
    stack.push(token);
    const candidate = document.activeElement as HTMLElement | null;
    // A remount must not treat the dialog's own button as the trigger.
    const trigger = candidate && !ref.current?.contains(candidate) ? candidate : null;

    const items = () => Array.from(ref.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])
      .filter((element) => element.getClientRects().length > 0);
    items()[0]?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Tab' || stack[stack.length - 1] !== token) return;
      const focusable = items();
      if (focusable.length === 0) {
        event.preventDefault();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const current = document.activeElement;
      const outside = !ref.current?.contains(current);

      if (event.shiftKey && (current === first || outside)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (current === last || outside)) {
        event.preventDefault();
        first.focus();
      }
    };

    // An iframe (the trailer player) can take focus without a Tab event in the
    // parent document. Pull it back into the active dialog.
    const onFocusIn = (event: FocusEvent) => {
      if (stack[stack.length - 1] !== token) return;
      if (!ref.current?.contains(event.target as Node)) items()[0]?.focus();
    };

    document.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('focusin', onFocusIn, true);
    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('focusin', onFocusIn, true);
      const index = stack.indexOf(token);
      if (index >= 0) stack.splice(index, 1);
      if (trigger?.isConnected) trigger.focus();
    };
  }, [ref, active]);
}
