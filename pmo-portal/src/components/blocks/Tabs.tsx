import { useTranslation } from 'react-i18next';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { cn } from '@/src/components/shadcn/cn';
import { Tabs as LibraryTabs, TabsList, TabsTrigger } from '@/src/components/shadcn/tabs';
import { Badge } from '@/src/components/reui/badge';
import { Icon } from '@/src/components/blocks/Icon';
import { tabId, tabPanelId } from '@/src/lib/ui/tabIds';
import { scrollBehavior } from '@/src/lib/motion';
import { Link, NavLink, useLocation } from 'react-router';

export interface TabItem<V extends string = string> {
  value: V;
  label: string;
  /**
   * Optional count badge rendered after the label (e.g. "Documents 7"). The count is
   * appended to the tab's accessible name as text — never color-only (DESIGN.md §5
   * Count badge). Omit (or pass null/undefined) for tabs that carry no count.
   */
  count?: number | null;
  /** Display a project-section count as a quiet inline value instead of a badge. */
  countPresentation?: 'badge' | 'inline';
  /** Optional secondary tab detail (e.g. a money total), still exposed in the tab name. */
  detail?: string;
}

export interface TabsProps<V extends string = string> {
  /** Route sections and list views have distinct, consistent appearances. */
  kind?: 'section' | 'view';
  /** Record pages: the heading sits inside the bordered record header, so the first label starts on that inset instead of the page edge. */
  insetFirstTab?: boolean | 'panel';
  /** `line` (default): an underline under the active tab. `pill`: a segmented control, as on the record page template. */
  variant?: 'line' | 'pill';
  items: TabItem<V>[];
  value: V;
  onChange: (value: V) => void;
  ariaLabel: string;
  /** Namespace for the generated tab/panel ids so they're unique + stable per surface. */
  idBase: string;
  /** @deprecated Retained for caller compatibility; the selected tab is always revealed. */
  startAtFirst?: boolean;
  className?: string;
}

/**
 * In-page tabs (`ptabs`) on Base UI Tabs: underlined active tab; arrow/Home/End roving focus with
 * activation on focus (WAI-ARIA automatic activation) comes from the library.
 *
 * Mobile (PR-3, AC-IXD-MOBILE-W4-PR3-C2): at narrow widths the tab list becomes a
 * horizontally-scrollable scroll-snap strip — `overflow-x-auto snap-x snap-mandatory`
 * with each tab `snap-start`. The active tab is scrolled into view whenever `value`
 * changes by scrolling the strip horizontally. A right-edge fade affordance (mask-image gradient)
 * signals "scroll for more" — the same pattern as StatTiles. The strip stays
 * horizontal at desktop widths; overflow and snap are harmless when the tabs fit.
 *
 * Each tab follows the 52px shared rhythm and exceeds the WCAG 2.5.5 44px
 * touch-target floor on coarse pointers.
 *
 * The first tab has no left padding, so its label starts on the same edge as the page heading above it.
 *
 * Tokens: `primary` underline (`.ptab-active::after`), `muted-foreground` inactive
 * text, `border` bottom divider. Overflow fades use the foreground and content-inset tokens.
 */
export function Tabs<V extends string = string>({
  items,
  value,
  onChange,
  ariaLabel,
  idBase,
  className,
  insetFirstTab = false,
  variant = 'line',
  kind,
}: TabsProps<V>) {
  const pill = kind ? kind === 'view' : variant === 'pill';
  const { t } = useTranslation('common');
  const listRef = useRef<HTMLDivElement>(null);
  const stripWidth = useRef<number | null>(null);
  const revealActive = useRef<() => void>(() => {});
  const [overflow, setOverflow] = useState({ left: false, right: false });
  // Base UI scrolls the initial composite item while registering it. Select after
  // registration, leaving this strip's own targeted reveal to handle deep links.
  const [registered, setRegistered] = useState(false);
  useEffect(() => setRegistered(true), []);

  const syncOverflow = useCallback(() => {
    const list = listRef.current;
    if (!list) return;
    const left = list.scrollLeft > 2;
    const right = list.scrollLeft + list.clientWidth < list.scrollWidth - 2;
    setOverflow((prev) => (prev.left === left && prev.right === right ? prev : { left, right }));
  }, []);

  useEffect(() => {
    const list = listRef.current;
    if (!list) return undefined;
    const resize = () => {
      syncOverflow();
      const width = list.clientWidth;
      const previous = stripWidth.current;
      stripWidth.current = width;
      if (previous !== null && previous !== width) revealActive.current();
    };
    resize();
    list.addEventListener('scroll', syncOverflow, { passive: true });
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(resize);
    ro?.observe(list);
    return () => {
      list.removeEventListener('scroll', syncOverflow);
      ro?.disconnect();
    };
  }, [syncOverflow, items.length]);

  // Scroll only the tab strip: scrollIntoView also scrolls the page vertically,
  // which can move the record header out of view on arrival.
  const mounted = useRef(false);
  // Translated labels and arriving counts/details can widen tabs without resizing the strip.
  const widths = items.map((item) => `${item.label}\u0000${item.count ?? ''}\u0000${item.detail ?? ''}`).join('|');
  revealActive.current = () => {
    const list = listRef.current;
    if (!list) return;
    const active = list.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!active) return;
    const strip = list.getBoundingClientRect();
    if (strip.right <= strip.left) return;
    const tab = active.getBoundingClientRect();
    const style = getComputedStyle(active);
    const left = tab.left - (parseFloat(style.scrollMarginLeft) || 0);
    const right = tab.right + (parseFloat(style.scrollMarginRight) || 0);
    // Keep the active tab outside the edge fades as well as inside the physical track.
    const fadeInset = parseFloat(getComputedStyle(list).scrollPaddingInlineStart) || 0;
    const safeLeft = strip.left + (list.scrollLeft > 2 ? fadeInset : 0);
    const safeRight = strip.right - (list.scrollLeft + list.clientWidth < list.scrollWidth - 2 ? fadeInset : 0);
    const offset = left < safeLeft ? left - safeLeft : right > safeRight ? right - safeRight : 0;
    if (!offset) return;
    list.scrollBy({ left: offset, behavior: scrollBehavior() });
  };
  useEffect(() => {
    if (!registered) return;
    syncOverflow();
    const first = !mounted.current;
    mounted.current = true;
    if (first && value === items[0]?.value) return;
    revealActive.current();
  }, [registered, value, widths, syncOverflow]); // eslint-disable-line react-hooks/exhaustive-deps -- items only matter on first mount

  const nudge = (dir: -1 | 1) => {
    const list = listRef.current;
    if (!list) return;
    const start = list.scrollLeft;
    const trackLeft = list.getBoundingClientRect().left;
    const inset = parseFloat(getComputedStyle(list).scrollPaddingInlineStart) || 0;
    const maximum = Math.max(0, list.scrollWidth - list.clientWidth);
    const boundaries = Array.from(list.querySelectorAll<HTMLElement>('[role="tab"]'))
      .map((tab) => Math.min(maximum, Math.max(0, start + tab.getBoundingClientRect().left - trackLeft - inset)));
    const next = dir > 0
      ? boundaries.find((boundary) => boundary > start + 2) ?? maximum
      : boundaries.reverse().find((boundary) => boundary < start - 2) ?? 0;
    list.scrollBy({ left: next - start, behavior: scrollBehavior() });
  };

  const ink = 'hsl(var(--foreground))';
  const fade = 'var(--space-content-inset)';
  const edgeMask = overflow.left && overflow.right
    ? `linear-gradient(to right, transparent, ${ink} ${fade}, ${ink} calc(100% - ${fade}), transparent)`
    : overflow.left
      ? `linear-gradient(to right, transparent, ${ink} ${fade})`
      : overflow.right
        ? `linear-gradient(to right, ${ink} calc(100% - ${fade}), transparent)`
        : undefined;

  return (
    <LibraryTabs value={registered ? value : null} onValueChange={(next) => onChange(next as V)} className="contents">
    <div className="relative flex min-w-0 items-center gap-1">
    {!pill && overflow.left && (
      <button
        type="button"
        aria-label={t('ui:tabs.scrollLeft', 'Scroll tabs left')}
        disabled={!overflow.left}
        onClick={() => nudge(-1)}
        className="mb-4 flex size-11 shrink-0 disabled:invisible items-center justify-center rounded-full border border-border bg-card text-muted-foreground shadow-xs hover:bg-surface-hover hover:text-foreground [&_svg]:size-4"
      >
        <span className="rotate-180"><Icon name="chev" /></span>
      </button>
    )}
    <TabsList
      variant={pill ? 'default' : 'line'}
      data-tab-kind={pill ? 'view' : 'section'}
      ref={listRef}
      aria-label={ariaLabel}
      activateOnFocus
      style={{ maskImage: edgeMask, scrollPaddingInline: 'var(--space-content-inset)' }}
      className={cn(
        // Layout: flex strip, no wrap, gap between tabs
        pill
          ? 'mb-3 flex h-9 w-auto min-w-0 max-w-full flex-none flex-nowrap justify-start gap-0.5 whitespace-nowrap bg-secondary'
          : 'mb-4 flex h-11 w-auto min-w-0 flex-1 flex-nowrap justify-start gap-0.5 whitespace-nowrap border-b border-border p-0',
        // Horizontal scroll-snap strip when tabs exceed container width
        'overflow-x-auto snap-x snap-mandatory',
        // Scrollbar-free (aesthetic — chromeless thin scrollbar on macOS; no layout impact)
        '[scrollbar-width:none] [&::-webkit-scrollbar]:hidden',
        className,
      )}
    >
      {items.map((t) => {
        const active = t.value === value;
        return (
          <TabsTrigger
            key={t.value}
            value={t.value}
            id={tabId(idBase, t.value)}
            aria-label={t.count != null && t.countPresentation === 'inline'
              ? [t.label, t.count, t.detail].filter((part) => part != null && part !== '').join(' ')
              : undefined}
            aria-controls={active ? tabPanelId(idBase, t.value) : undefined}
            className={cn(
              // The library line trigger, kept in a scroll-snap strip: it never shrinks and never stretches.
              pill
                ? 'h-full flex-none shrink-0 snap-start px-3 data-active:font-medium'
                : cn(
                  'h-full max-w-[calc(100%-2*var(--space-content-inset))] flex-none shrink-0 snap-start justify-start rounded-none border-0 px-4 font-normal data-active:font-medium group-data-[orientation=horizontal]/tabs:after:bottom-[-1px]',
                  insetFirstTab === 'panel'
                    ? 'first:ps-[calc(var(--panel-inset)+1px)]'
                    : insetFirstTab
                      ? 'first:ps-[calc(var(--space-content-inset)+1px)]'
                      : 'first:ps-0 first:pe-0',
                ),
            )}
          >
            <span className="min-w-0 truncate">{t.label}</span>
            {t.count != null && t.countPresentation === 'inline' && (
              <span className="ml-1.5 shrink-0 tabular text-support font-normal text-muted-foreground">
                {t.count}
              </span>
            )}
            {t.count != null && t.countPresentation !== 'inline' && (
              // The number is part of the tab's accessible name (a11y: count read in label, not color-only).
              <Badge variant="secondary" radius="full" className="ml-1.5 font-normal tabular-nums">{t.count}</Badge>
            )}
            {t.detail && <span className="ml-1.5 shrink-0 tabular text-control font-normal text-muted-foreground">{t.detail}</span>}
          </TabsTrigger>
        );
      })}
    </TabsList>
    {!pill && overflow.right && (
      <button
        type="button"
        aria-label={t('ui:tabs.scrollRight', 'Scroll tabs right')}
        disabled={!overflow.right}
        onClick={() => nudge(1)}
        className="mb-4 flex size-11 shrink-0 disabled:invisible items-center justify-center rounded-full border border-border bg-card text-muted-foreground shadow-xs hover:bg-surface-hover hover:text-foreground [&_svg]:size-4"
      >
        <Icon name="chev" />
      </button>
    )}
    </div>
    </LibraryTabs>
  );
}

export const sectionLinkClass = ({ isActive }: { isActive: boolean }) => cn(
  'inline-flex min-h-11 shrink-0 items-center whitespace-nowrap border-b-2 px-4 py-2 text-sm font-normal first:ps-0 first:pe-0',
  isActive ? 'border-foreground font-medium text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground',
);

/** Route sections stay links, including normal browser navigation and deep linking. */
export function SectionNavigation({ items, ariaLabel, children }: {
  items: Array<{ to: string; label: string; end?: boolean; active?: boolean }>;
  ariaLabel: string;
  children?: React.ReactNode;
}) {
  const { pathname } = useLocation();
  const { t } = useTranslation('common');
  const ref = useRef<HTMLElement>(null);
  const [more, setMore] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setMore(el.scrollLeft + el.clientWidth < el.scrollWidth - 1);
    const reveal = () => el.querySelector<HTMLElement>('[aria-current="page"]')?.scrollIntoView?.({ inline: 'nearest', block: 'nearest' });
    reveal();
    measure();
    el.addEventListener('scroll', measure, { passive: true });
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    const childrenObserver = typeof MutationObserver === 'undefined' ? null : new MutationObserver(() => { reveal(); measure(); });
    observer?.observe(el);
    childrenObserver?.observe(el, { childList: true });
    return () => { el.removeEventListener('scroll', measure); observer?.disconnect(); childrenObserver?.disconnect(); };
  }, [pathname, items.length]);
  return (
    <div className="relative mb-4 min-w-0">
      <nav ref={ref} aria-label={ariaLabel} data-tab-kind="section"
        className={cn('flex min-w-0 flex-nowrap gap-x-0.5 overflow-x-auto border-b border-border', more && 'scroll-fade-x')}>
        {items.map((item) => item.active === undefined
          ? <NavLink key={item.to} to={item.to} end={item.end} className={sectionLinkClass}>{item.label}</NavLink>
          : <Link key={item.to} to={item.to} aria-current={item.active ? 'page' : undefined} className={sectionLinkClass({ isActive: item.active })}>{item.label}</Link>)}
        {children}
      </nav>
      {more && <button type="button" aria-label={t('ui:tabs.scrollRight', 'Scroll tabs right')}
        onClick={() => ref.current?.scrollBy({ left: Math.max(200, ref.current.clientWidth * 0.7), behavior: scrollBehavior() })}
        className="absolute right-0 top-0 flex size-11 items-center justify-end bg-gradient-to-l from-surface-canvas via-surface-canvas/90 to-transparent pr-1 text-muted-foreground [&_svg]:size-4">
        <Icon name="chev" />
      </button>}
    </div>
  );
}
