import { useEffect, useRef } from 'react';
import { useLocation, useNavigationType } from 'react-router';
import { MAIN_SCROLL_CLASS } from '@/src/components/shell/AppShell';

/**
 * #3591: one shell-wide rule. When a person leaves a screen through a control (a New button, a
 * row link, a menu item) and comes back from the screen it opened (Cancel, Back, a breadcrumb),
 * focus returns to that control. If it no longer exists, focus goes to the page heading instead of
 * the page top. Focus the arriving screen has already placed (an autofocused field, a list's own
 * row restore) is never moved.
 */

const CONTROL = 'a[href],button,[role="button"],[role="link"],[role="menuitem"],[role="option"],[role="tab"],[data-list-return-focus]';
/** A list renders its rows over several frames; wait this long for the control before giving up. */
const WAIT_MS = 3000;
/** A click that does not change the route within this window is not the screen's exit. */
const ACTIVATION_MS = 2000;

interface Descriptor { returnFocus?: string; testId?: string; id?: string; tag: string; name: string }
interface Opener { descriptor: Descriptor; to: string }

function accessibleName(element: HTMLElement): string {
  return (element.getAttribute('aria-label') ?? element.textContent ?? '').replace(/\s+/g, ' ').trim();
}

function describe(element: HTMLElement): Descriptor {
  return {
    returnFocus: element.closest<HTMLElement>('[data-list-return-focus]')?.dataset.listReturnFocus,
    testId: element.dataset.testid,
    id: element.id || undefined,
    tag: element.tagName,
    name: accessibleName(element),
  };
}

function visible(element: HTMLElement): boolean {
  return element.isConnected && !element.closest('[inert],[aria-hidden="true"]') && !(element as HTMLButtonElement).disabled;
}

function find(descriptor: Descriptor): HTMLElement | undefined {
  const all = [...document.querySelectorAll<HTMLElement>(CONTROL)].filter(visible);
  if (descriptor.returnFocus) {
    const hit = all.find((element) => element.dataset.listReturnFocus === descriptor.returnFocus);
    if (hit) return hit;
  }
  if (descriptor.id) {
    const hit = all.find((element) => element.id === descriptor.id);
    if (hit) return hit;
  }
  return all.find((element) =>
    element.tagName === descriptor.tag &&
    (descriptor.testId ? element.dataset.testid === descriptor.testId : true) &&
    descriptor.name !== '' && accessibleName(element) === descriptor.name);
}

/** Nothing on the arriving screen holds focus yet: the body, or the scroll area the shell resets to. */
function focusIsUnplaced(): boolean {
  const active = document.activeElement;
  return !active || active === document.body || active.tagName === 'MAIN' || active.classList.contains(MAIN_SCROLL_CLASS);
}

function focusHeading(): void {
  const heading = document.querySelector<HTMLElement>('main h1, h1');
  if (!heading) return;
  if (!heading.hasAttribute('tabindex')) heading.setAttribute('tabindex', '-1');
  heading.focus({ preventScroll: true });
}

export function useOpenerFocusReturn(): void {
  const location = useLocation();
  const pathname = location.pathname;
  const navigationType = useNavigationType();
  const previous = useRef<string | null>(null);
  const openers = useRef(new Map<string, Opener>());
  const activation = useRef<{ path: string; descriptor: Descriptor; at: number } | null>(null);
  const current = useRef(pathname);
  current.current = pathname;

  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      const target = event.target instanceof Element ? event.target.closest<HTMLElement>(CONTROL) : null;
      activation.current = target ? { path: current.current, descriptor: describe(target), at: Date.now() } : null;
    };
    document.addEventListener('click', onClick, true);
    return () => document.removeEventListener('click', onClick, true);
  }, []);

  useEffect(() => {
    const from = previous.current;
    previous.current = pathname;
    if (from === null || from === pathname) return;

    const used = activation.current;
    activation.current = null;
    if (used && used.path === from && Date.now() - used.at < ACTIVATION_MS) {
      openers.current.set(from, { descriptor: used.descriptor, to: pathname });
    } else if (navigationType === 'REPLACE') {
      // The opened screen redirected itself (a record to its first tab): follow it.
      for (const opener of openers.current.values()) if (opener.to === from) opener.to = pathname;
    }

    const opener = openers.current.get(pathname);
    openers.current.delete(pathname);
    if (!opener || opener.to !== from) return;

    const started = Date.now();
    let frame = 0;
    const attempt = () => {
      if (!focusIsUnplaced()) return;
      const control = find(opener.descriptor);
      if (control) { control.focus({ preventScroll: false }); return; }
      if (Date.now() - started >= WAIT_MS) { focusHeading(); return; }
      frame = window.setTimeout(attempt, 50);
    };
    frame = window.setTimeout(attempt, 0);
    return () => window.clearTimeout(frame);
  }, [pathname, navigationType]);
}
