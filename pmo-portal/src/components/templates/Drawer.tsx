import React, { useEffect, useId, useRef } from 'react';
import { Drawer as BaseDrawer } from '@base-ui/react/drawer';
import { useTranslation } from 'react-i18next';
import { cn } from '@/src/lib/ui/cn';
import { Icon } from '@/src/components/blocks/Icon';
import { useIsNarrow } from '@/src/hooks/useIsNarrow';
import { Button } from '@/src/components/blocks/ActionButton';
import { RecordHeader } from './RecordHeader';
import { overlayBackdropClassName, overlayBackdropStyle } from '@/src/components/blocks/OverlaySurface';

// ---------------------------------------------------------------------------
// Drawer: the app's one right-side sheet (quick views, record previews, file viewer).
//
// Behaviour comes from Base UI's Drawer: focus trap and restore, Escape, outside
// press, swipe-to-dismiss on touch, enter/exit transition, scroll lock and the
// inert background. This file only supplies the look (DESIGN.md tokens) and the
// two rules the library cannot know:
//   - `loading` / `nestedOpen` veto a dismissal (mutation in flight; a nested
//     ConfirmDialog owns Escape and focus).
//   - stacking: drawers opened from separate React trees (the file viewer over a
//     record drawer) are not Base UI siblings, so a module-level stack lets only
//     the topmost one react to Escape or an outside press.
//
// One band below the modals (scrim z-[780], panel z-[790] vs their 800/810): a ConfirmDialog or
// form modal opened from a drawer sits above it, stays clickable and is not an "outside press".
// ---------------------------------------------------------------------------

/** Open drawers, oldest first. Only the last entry may be dismissed by Escape, outside press or swipe. */
const openStack: object[] = [];

export interface DrawerProps {
  open: boolean;
  /** Record name — the drawer's accessible name (aria-labelledby → the h2). */
  title: React.ReactNode;
  /** Optional subtitle (e.g. the type/status pill) → aria-describedby. */
  subtitle?: React.ReactNode;
  onClose: () => void;
  /** Set while the content holds unsaved work: called in place of `onClose`, and the drawer stays open (it asks to discard). */
  onHeldClose?: () => void;
  /** Mutation in flight: Esc/scrim lockout + close button disabled. */
  loading?: boolean;
  /**
   * A nested ConfirmDialog/EntityFormModal is open and owns focus + AT. While
   * true the drawer panel is made `inert` + aria-hidden and its own focus-trap
   * is suspended (so it doesn't fight the nested dialog's trap). Mirrors
   * EntityFormModal's discard-dialog pattern.
   */
  nestedOpen?: boolean;
  /** Desktop width preset: 'sm' = --drawer-width (default) | 'lg' = min(560px, 92vw) |
   *  'wide' = min(840px, 92vw), for a table of five columns | 'xl' = min(1200px, 96vw),
   *  for a table of many columns. Drawers fill phones. */
  width?: 'sm' | 'lg' | 'wide' | 'xl';
  /** Optional border-top footer slot for secondary entry points. */
  footer?: React.ReactNode;
  /** Where focus lands when the drawer opens (default: the first tabbable). A caller returning from a flow that
   *  closed the drawer uses it to land back on the control that started that flow. */
  initialFocus?: React.ComponentProps<typeof BaseDrawer.Popup>['initialFocus'];
  /** Where focus lands when the drawer closes (default: the control that had it before). A drawer that a return from
   *  another page opened has no such control. */
  finalFocus?: React.ComponentProps<typeof BaseDrawer.Popup>['finalFocus'];
  /**
   * CW-3a: record-header anatomy. When `icon` or `status` is provided, the drawer
   * header renders the shared `RecordHeader` (name + status pill + a top-right
   * action zone) instead of the plain title/subtitle row — so a drawer record opens
   * with the SAME header anatomy as a full record page. `headerActions` holds the
   * record actions (Edit/Archive/Delete by permission), surfaced in the HEADER (not
   * the footer). `status` doubles as the drawer's aria-describedby content. The icon
   * itself is not drawn: a coloured tile in every drawer header is decoration.
   */
  icon?: React.ReactNode;
  /** Status pill node — surfaced beside the name in the RecordHeader anatomy. */
  status?: React.ReactNode;
  /** Top-right record action zone (Edit/Archive/Delete by permission). */
  headerActions?: React.ReactNode;
  /** Full shared record header for shells that need the page header to match in the panel. */
  headerContent?: React.ReactNode;
  /** Override the icon-only close control for a route-backed panel (e.g. Back). */
  closeLabel?: string;
  closeIcon?: React.ReactNode;
  /**
   * Opt in: on a phone (under 640px) the drawer is a bottom sheet instead of a full-height side panel: a handle on top,
   * its height follows its content up to about 90% of the screen, the body scrolls, and the footer clears the home bar.
   * From 640px up, and for every drawer that does not opt in, nothing changes.
   */
  sheetOnPhone?: boolean;
  children: React.ReactNode;
}

export const Drawer: React.FC<DrawerProps> = ({
  open,
  title,
  subtitle,
  onClose,
  onHeldClose,
  loading = false,
  nestedOpen = false,
  width = 'sm',
  footer,
  initialFocus,
  finalFocus,
  icon,
  status,
  headerActions,
  headerContent,
  closeLabel,
  closeIcon,
  sheetOnPhone = false,
  children,
}) => {
  const { t } = useTranslation();
  const sheet = useIsNarrow() && sheetOnPhone;
  const titleId = useId();
  const subId = useId();
  const stackToken = useRef({});

  useEffect(() => {
    if (!open) return;
    const token = stackToken.current;
    openStack.push(token);
    return () => {
      const index = openStack.indexOf(token);
      if (index >= 0) openStack.splice(index, 1);
    };
  }, [open]);

  const handleOpenChange = (next: boolean, details: BaseDrawer.Root.ChangeEventDetails) => {
    if (next) return;
    if (loading) {
      details.cancel();
      return;
    }
    const close = () => {
      if (!onHeldClose) return onClose();
      details.cancel();
      onHeldClose();
    };
    if (details.reason === 'close-press') {
      close();
      return;
    }
    // Escape, outside press, focus-out, swipe: a nested dialog or a drawer above owns them.
    // A press inside a modal opened from this drawer (not a drawer itself) is not "outside".
    const target = details.event?.target;
    const inNestedModal = target instanceof Element
      && Boolean(target.closest('[aria-modal="true"]:not([data-drawer-panel])'));
    if (nestedOpen || inNestedModal || openStack[openStack.length - 1] !== stackToken.current) {
      details.cancel();
      return;
    }
    close();
  };

  // CW-3a: when record-header props are supplied the drawer header renders the shared
  // RecordHeader anatomy (icon + name + status + top-right action zone) instead of the
  // plain title/subtitle row. The dialog's accessible name/description stay wired via
  // visually-hidden id anchors (RecordHeader's own h1/status carry no stable ids).
  const useRecordHeader = icon != null || status != null || headerActions != null;
  const useCustomHeader = headerContent != null;

  return (
    <BaseDrawer.Root open={open} onOpenChange={handleOpenChange} swipeDirection={sheet ? 'down' : 'right'}>
      <BaseDrawer.Portal>
        <BaseDrawer.Backdrop
          data-testid="drawer-scrim"
          className={cn('fixed inset-0 z-[780]', overlayBackdropClassName)}
          style={overlayBackdropStyle}
        />
        <BaseDrawer.Viewport className={cn('fixed inset-0 z-[790] flex justify-end', sheet ? 'items-end' : 'items-stretch')}>
          <BaseDrawer.Popup
            // Shared-toast placement seam (issue 1816): marks this overlay as an
            // edge-anchored drawer so ToastProvider tucks toasts below the header
            // band instead of on top of it (the generic dialog remedy lands exactly
            // there). Every drawer built on this component inherits the rule.
            data-drawer-panel
            initialFocus={initialFocus}
            finalFocus={finalFocus}
            aria-modal="true"
            aria-labelledby={titleId}
            aria-describedby={subtitle ? subId : undefined}
            // While a nested ConfirmDialog/Modal is open it owns focus + AT; make
            // the panel inert so the background can't be tabbed into or read.
            inert={nestedOpen || undefined}
            aria-hidden={nestedOpen || undefined}
            className={cn(
              // Edge-anchored: full-height right panel, square against the viewport
              // edge (inner cards keep their own radius); the left border is the only seam.
              sheet
                ? 'drawer-sheet-bottom flex max-h-[90dvh] w-full flex-col rounded-t-overlay border-t border-border bg-popover pb-[env(safe-area-inset-bottom)] outline-none'
                : cn(
                  'drawer-sheet flex h-full flex-col border-l border-border bg-popover outline-none',
                  'max-md:w-full',
                  { sm: 'md:w-[min(420px,92vw)]', lg: 'md:w-[min(560px,92vw)]', wide: 'md:w-[min(840px,92vw)]', xl: 'md:w-[min(1200px,96vw)]' }[width],
                ),
            )}
          >
            {sheet && <div aria-hidden data-drawer-handle className="mx-auto mt-2 h-1 w-9 shrink-0 rounded-full bg-border" />}
            {/* Header */}
            <div data-drawer-header className={cn('flex gap-2 border-b border-border px-[var(--space-content-inset)] py-3', sheet && !useCustomHeader && !useRecordHeader && !subtitle ? 'items-center' : 'items-start')}>
              {useCustomHeader ? (
                <div className="flex min-w-0 flex-1 items-start gap-2">
                  <span id={titleId} className="sr-only">{title}</span>
                  {subtitle && <span id={subId} className="sr-only">{subtitle}</span>}
                  {headerContent}
                </div>
              ) : useRecordHeader ? (
                <div className="min-w-0 flex-1">
                  {/* Visually-hidden a11y anchor: RecordHeader's own h1 carries no stable
                      id, so the dialog's accessible name (aria-labelledby) points here. */}
                  <span id={titleId} className="sr-only">
                    {title}
                  </span>
                  <RecordHeader
                    variant="drawer"
                    icon={null}
                    name={title}
                    status={status}
                    meta={subtitle}
                    metaId={subtitle ? subId : undefined}
                    actions={headerActions}
                  />
                </div>
              ) : (
                <div className="min-w-0 flex-1">
                  <h2
                    id={titleId}
                    className="break-words text-section font-semibold text-popover-foreground"
                  >
                    {title}
                  </h2>
                  {subtitle && (
                    <div id={subId} className="mt-1 break-words text-control text-muted-foreground">
                      {subtitle}
                    </div>
                  )}
                </div>
              )}
              <BaseDrawer.Close
                disabled={loading}
                render={<Button variant="ghost" size={closeLabel ? 'sm' : undefined} iconOnly={!closeLabel} aria-label={closeLabel ?? t('entityForm.close', 'Close')} />}
              >
                {closeIcon ?? <Icon name="x" />}
                {closeLabel && <span>{closeLabel}</span>}
              </BaseDrawer.Close>
            </div>

            {/* Body (scrollable). Content lets a mouse select text without starting a swipe. */}
            <BaseDrawer.Content className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-[var(--space-content-inset)] py-[var(--space-content-inset)]">
              {children}
            </BaseDrawer.Content>

            {/* Optional footer action row */}
            {footer && (
              <div className={cn('flex flex-wrap items-center justify-end gap-2 border-t border-border bg-secondary/50 px-[var(--space-content-inset)] py-3', sheet && 'bg-transparent [&>*]:flex-1')}>
                {footer}
              </div>
            )}
          </BaseDrawer.Popup>
        </BaseDrawer.Viewport>
      </BaseDrawer.Portal>
    </BaseDrawer.Root>
  );
};

Drawer.displayName = 'Drawer';

// ---------------------------------------------------------------------------
// Body parts (reference: the order-details sheet). A drawer body is a run of quiet titled groups divided by
// a line, not a stack of bordered cards, and money sits in a right-aligned totals block.
// ---------------------------------------------------------------------------

/** A titled group in a drawer body. Groups are divided by a line; the first has none above it. */
export const DrawerSection: React.FC<{ title?: React.ReactNode; children: React.ReactNode; className?: string }> = ({ title, children, className }) => (
  <section className={cn('border-t border-border py-4 first:border-t-0 first:pt-0 last:pb-0', className)}>
    {title && <h3 className="mb-3 text-control font-semibold text-foreground">{title}</h3>}
    {children}
  </section>
);

export interface DrawerTotalRow {
  label: React.ReactNode;
  value: React.ReactNode;
  /** The closing row (a total): bold, with a line above it. */
  strong?: boolean;
}

/** A totals block: labels on the left, equal-width figures on the right. */
export const DrawerTotals: React.FC<{ rows: DrawerTotalRow[]; className?: string }> = ({ rows, className }) => (
  <dl className={cn('grid gap-2 text-control', className)}>
    {rows.map((row, i) => (
      <div key={i} className={cn('flex min-w-0 items-baseline justify-between gap-4', row.strong && 'border-t border-border pt-2 font-semibold')}>
        <dt className={cn('min-w-0', !row.strong && 'text-muted-foreground')}>{row.label}</dt>
        <dd className="shrink-0 text-right tabular-nums">{row.value}</dd>
      </div>
    ))}
  </dl>
);
