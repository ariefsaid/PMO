import React, { useEffect, useRef, useState } from 'react';
import { Collapsible } from '@base-ui/react/collapsible';
import { Button } from '@/src/components/shadcn/button';
import { cn } from '@/src/components/shadcn/cn';
import { Icon, type IconName } from '@/src/components/blocks/Icon';

/**
 * A compact inline disclosure for a mobile list toolbar (FR-PRJUX-003), on Base UI Collapsible
 * (trigger `aria-expanded`/`aria-controls`, panel mount and height animation come from the library).
 *
 * Accepted exception (#2044): Collapsible has no dismissal API, so Escape, outside-pointer close,
 * first-focus and focus restore stay hand-rolled below; it is a disclosure, not a popup.
 *
 * Unlike a popover, this is a real labelled `region` in normal document flow —
 * no portal, no absolute positioning, no focus trap. It opens beneath its trigger
 * and pushes the page content down (it never overlaps anything, so it can't clip
 * a 390px viewport).
 *
 * Behaviour:
 * - trigger carries `aria-expanded` (+ `aria-controls` while open) and toggles the panel;
 * - on open, focus moves to the FIRST ENABLED interactive descendant (or to the
 *   panel itself when every descendant is disabled) so keyboard users land inside;
 * - Escape and an outside pointer-down close it AND restore focus to the trigger;
 * - normal Tab traversal is preserved (no focus trap) and the region is labelled
 *   by the trigger's label via `aria-labelledby`/aria-label.
 *
 * Supports both controlled (`open`/`onOpenChange`) and uncontrolled (`defaultOpen`)
 * usage so a consumer can close it after a selection or an action click.
 */
export interface MobileToolbarDisclosureProps {
  /** Accessible + visible label for the trigger and the panel region. */
  label: string;
  /** Optional leading icon on the trigger button (#3270 icon + visible label pattern). */
  icon?: IconName;
  /** The disclosure panel body (e.g. filter fields or bulk-action buttons). */
  children: React.ReactNode;
  /** Optional count badge on the trigger (e.g. active secondary-filter count). */
  count?: number;
  /** Draw the trigger without its arrow (a trigger that opens a filter list, not a menu). */
  hideChevron?: boolean;
  /** Classes for the outer wrapper (trigger + panel). */
  className?: string;
  /** Classes for the panel region. */
  panelClassName?: string;
  /** Controlled open state. */
  open?: boolean;
  /** Fired on every open/close change (controlled + uncontrolled). */
  onOpenChange?: (open: boolean) => void;
  /** Close after a native select changes and return focus to the trigger. */
  closeOnSelectChange?: boolean;
  keepMounted?: boolean;
}

// First selectors win; `:not([disabled])` handles disabled native controls so a
// disabled first child is skipped. `[tabindex]:not([tabindex="-1"])` catches any
// other explicitly-focusable element.
const FOCUSABLE =
  'button:not([disabled]), select:not([disabled]), input:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';

function hasActiveDialog(): boolean {
  return Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"]')).some((dialog) => {
    // The Assistant panel stays mounted as an inert, display:none dialog while
    // closed. A selector for role=dialog alone would block every disclosure.
    for (let node: HTMLElement | null = dialog; node; node = node.parentElement) {
      if (node.hasAttribute('inert') || node.hasAttribute('hidden') || node.getAttribute('aria-hidden') === 'true') return false;
      const style = window.getComputedStyle(node);
      if (style.display === 'none' || style.visibility === 'hidden') return false;
    }
    return true;
  });
}

export const MobileToolbarDisclosure: React.FC<MobileToolbarDisclosureProps> = ({
  label,
  icon,
  hideChevron = false,
  children,
  count,
  className,
  panelClassName,
  open: openProp,
  onOpenChange,
  closeOnSelectChange = false,
  keepMounted = false,
}) => {
  const [internalOpen, setInternalOpen] = useState<boolean>(false);
  const isControlled = openProp !== undefined;
  const isOpen = isControlled ? openProp : internalOpen;

  const wrapperRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const wasOpenRef = useRef(isOpen);

  const setOpen = (next: boolean) => {
    if (!isControlled) setInternalOpen(next);
    onOpenChange?.(next);
  };

  // On open, move focus to the first enabled interactive descendant — or to the
  // panel when none exists — so keyboard users land inside the disclosure.
  useEffect(() => {
    if (!isOpen || !panelRef.current) return;
    const panel = panelRef.current;
    const first = panel.querySelector<HTMLElement>(FOCUSABLE);
    if (first) {
      first.focus();
    } else {
      panel.focus();
    }
  }, [isOpen]);

  // A parent may close this controlled disclosure after an action such as Export or Import.
  // Its focused action then unmounts and focus falls to <body>. Return focus to the
  // surviving trigger (without scrolling, and without stealing from a dialog that just opened),
  // leaving focus alone when another disclosure or dialog has taken it.
  useEffect(() => {
    if (wasOpenRef.current && !isOpen && !hasActiveDialog() && (document.activeElement === document.body || panelRef.current?.contains(document.activeElement))) {
      triggerRef.current?.focus({ preventScroll: true });
    }
    wasOpenRef.current = isOpen;
  }, [isOpen]);

  // Escape + outside pointer-down close and restore focus to the trigger. Listeners
  // are only attached while open, and cleaned up when it closes/unmounts.
  useEffect(() => {
    if (!isOpen) return;
    const closeAndRestoreFocus = (preventScroll = false) => {
      setOpen(false);
      triggerRef.current?.focus(preventScroll ? { preventScroll: true } : undefined);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // A child portal dialog (e.g. the Import wizard) owns its own Escape handling.
      // Never let this disclosure close (unmounting the wizard mid-lifecycle) while one
      // is open on top — the wizard must stay mounted for its full lifecycle (DD-BIMP-3).
      if (hasActiveDialog()) return;
      e.preventDefault();
      closeAndRestoreFocus(false);
    };
    const onPointerDown = (e: Event) => {
      // A pointer-down anywhere outside the wrapper (incl. the trigger) closes — unless
      // it lands inside a child portal dialog, whose scrim must not unmount its wizard.
      const target = e.target as Node;
      // A portalled dialog and its scrim own pointer events until their close callback
      // completes. Unmounting the disclosure first would unmount the dialog too.
      if (hasActiveDialog()) return;
      // Menus and popovers opened by controls in this panel render in portals.
      // Keep the panel mounted until the portalled action has handled the click.
      if (target instanceof Element && target.closest('[data-slot=dropdown-menu-content], [data-slot=popover-content], [data-slot=select-content]')
        && panelRef.current?.querySelector('[aria-expanded="true"]')) return;
      // A sibling disclosure owns this click. Closing here would move its trigger
      // before click fires, so the pointer could miss the intended control.
      if (target instanceof Element && target.closest('[data-mobile-toolbar-disclosure-trigger]')) return;
      if (wrapperRef.current && !wrapperRef.current.contains(target)) {
        // Never scroll the viewport back to an off-screen trigger on pointerdown (1201):
        // scrolling here shifts the page under the pointer before mouseup/click, so a click
        // on a row below misses its button and lands on a common ancestor <div>.
        closeAndRestoreFocus(true);
        // Browser mousedown runs after pointerdown and can move focus back to
        // <body> when the outside target is non-interactive (for example a page
        // heading). Restore it after that default action, without stealing focus
        // from a real control the user clicked.
        window.setTimeout(() => {
          const active = document.activeElement;
          if ((active === document.body || active?.tagName === 'MAIN') && !hasActiveDialog()) {
            triggerRef.current?.focus({ preventScroll: true });
          }
        }, 0);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the listeners exist only while open, and setOpen is read from the render that opened it
  }, [isOpen]);

  return (
    <Collapsible.Root ref={wrapperRef} open={isOpen} onOpenChange={setOpen} className={cn('min-w-0', className)}>
      <Collapsible.Trigger
        data-mobile-toolbar-disclosure-trigger
        render={<Button ref={triggerRef} type="button" variant="outline" className="touch-target" />}
      >
        <span className="flex items-center gap-1.5">
          {icon && <Icon name={icon} />}
          {label}
          {typeof count === 'number' && count > 0 && (
            <span
              data-testid="mobile-toolbar-count"
              className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-secondary px-1 text-support font-semibold tabular text-muted-foreground"
            >
              {count}
            </span>
          )}
          {!hideChevron && <Icon name="chev" className={`size-3.5 transition-transform ${isOpen ? '-rotate-90' : 'rotate-90'}`} />}
        </span>
      </Collapsible.Trigger>
      <Collapsible.Panel
        keepMounted={keepMounted}
        ref={panelRef}
        role="region"
        aria-label={label}
        tabIndex={-1}
        onChangeCapture={(event: React.ChangeEvent<HTMLElement>) => {
          if (!closeOnSelectChange || !(event.target instanceof HTMLSelectElement)) return;
          setOpen(false);
          triggerRef.current?.focus();
        }}
        className="h-[var(--collapsible-panel-height)] overflow-hidden transition-[height] data-[starting-style]:h-0 data-[ending-style]:h-0 motion-reduce:transition-none"
      >
        <div
          className={cn(
            'mt-2 w-full min-w-0 max-w-full rounded-card border border-border bg-card p-3 text-foreground',
            panelClassName,
          )}
        >
          {children}
        </div>
      </Collapsible.Panel>
    </Collapsible.Root>
  );
};
