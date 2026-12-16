import { useTranslation } from 'react-i18next';
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { cn } from '@/src/components/shadcn/cn';
import { Tabs as LibraryTabs, TabsList, TabsTrigger } from '@/src/components/shadcn/tabs';
import { Icon, type IconName } from '@/src/components/blocks/Icon';
import { tabId, tabPanelId } from '@/src/lib/ui/tabIds';
import { scrollBehavior } from '@/src/lib/motion';
import { Link, NavLink, useLocation } from 'react-router';
import { Menu } from '@/src/components/shadcn/menu';
import { menuItemClass, menuPopupClass, menuPopupOrigin } from '@/src/lib/ui/menuStyles';

/** Below this width a line strip keeps the tabs that fit, the active one always, and lists the rest under More. */
const NARROW_QUERY = '(max-width: 639px)';
/** Room kept for the More button before it has been measured. */
const MORE_FALLBACK_WIDTH = 88;

function useNarrow(): boolean {
  const [narrow, setNarrow] = useState(() => typeof window !== 'undefined' && Boolean(window.matchMedia?.(NARROW_QUERY).matches));
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return undefined;
    const query = window.matchMedia(NARROW_QUERY);
    setNarrow(query.matches);
    const onChange = (event: MediaQueryListEvent) => setNarrow(event.matches);
    query.addEventListener?.('change', onChange);
    return () => query.removeEventListener?.('change', onChange);
  }, []);
  return narrow;
}

/**
 * #3591: which tabs fit beside More. The active tab always shows; the others follow in their own order
 * until the room runs out. `null` means every tab fits (or the widths are not measured yet).
 */
export function fitTabs(values: string[], active: string, widths: Map<string, number>, room: number, moreWidth: number): string[] | null {
  const total = values.reduce((sum, value) => sum + (widths.get(value) ?? 0), 0);
  if (total <= room) return null;
  const shown = new Set([active]);
  let used = widths.get(active) ?? 0;
  for (const value of values) {
    if (value === active) continue;
    const width = widths.get(value) ?? 0;
    if (used + width > room - moreWidth) break;
    shown.add(value);
    used += width;
  }
  return values.filter((value) => shown.has(value));
}

export interface TabItem<V extends string = string> {
  value: V;
  label: string;
  /** Optional accessible name when the visible label is shortened to fit the screen. */
  ariaLabel?: string;
  /** Optional leading icon rendered before the label. */
  icon?: IconName;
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
  /** Optional test id on the tab trigger. */
  testId?: string;
  /** Optional Tailwind classes applied to a `<span>` wrapper around the trigger. */
  wrapperClassName?: string;
}

export interface TabsProps<V extends string = string> {
  /** Route sections and list views share the same underline appearance. */
  kind?: 'section' | 'view';
  /** The selected view owns a matching tabpanel, not just a presentation change. */
  controlsPanel?: boolean;
  /** Record pages: the heading sits inside the bordered record header, so the first label starts on that inset instead of the page edge. */
  insetFirstTab?: boolean | 'panel';
  /** Section tabs use a line; a view switch may use a segmented pill. */
  variant?: 'line' | 'pill';
  /** `'tabs'` (default) renders a tablist; `'toggle'` renders a group of pressed toggle buttons with the same view style. */
  semantics?: 'tabs' | 'toggle';
  items: TabItem<V>[];
  value: V;
  onChange: (value: V) => void;
  ariaLabel: string;
  /** Namespace for the generated tab/panel ids so they're unique + stable per surface. */
  idBase: string;
  /** @deprecated Retained for caller compatibility; the selected tab is always revealed. */
  startAtFirst?: boolean;
  className?: string;
  /** Optional classes on the outer wrapper (e.g. `mb-0` when embedded in a toolbar). */
  wrapperClassName?: string;
  /** Option labels remain accessible while allowing icon-only compact layouts. */
  labelClassName?: string;
  /** When false (default for view badges if omitted on ViewToggle), zero counts may be hidden by the caller. */
  showZeroCounts?: boolean;
  /** Render the built-in left/right overflow scroll cues (default true). */
  showScrollCue?: boolean;
  /** The surface the strip sits on, so the scroll cues match it (default: the page canvas). */
  cueSurface?: 'canvas' | 'card';
}

const sectionTrackClass = 'flex h-11 min-w-0 snap-x snap-mandatory flex-nowrap justify-start gap-0.5 overflow-x-auto whitespace-nowrap border-b border-border [&>a]:snap-start';

/** One overflow cue for route sections and in-card views. */
export function TabScrollCue({ direction = 'right', onClick, surface = 'canvas', className, width }: {
  direction?: 'left' | 'right'; onClick: () => void; surface?: 'canvas' | 'card'; className?: string; width?: number;
}) {
  const { t } = useTranslation('common');
  const left = direction === 'left';
  return <button type="button" aria-label={left ? t('ui:tabs.scrollLeft', 'Scroll tabs left') : t('ui:tabs.scrollRight', 'Scroll tabs right')}
    onClick={onClick}
    style={width === undefined ? undefined : { width }}
    className={cn('absolute top-0 z-10 flex size-11 items-center text-muted-foreground [&_svg]:size-4',
      left ? 'left-0 justify-start bg-gradient-to-r pl-1' : 'right-0 justify-end bg-gradient-to-l pr-1',
      surface === 'card' ? 'from-card via-card/90 to-transparent' : 'from-surface-canvas via-surface-canvas/90 to-transparent', className)}>
    <span className={left ? 'rotate-180' : undefined}><Icon name="chev" /></span>
  </button>;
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
  wrapperClassName,
  labelClassName,
  insetFirstTab = false,
  variant = 'line',
  kind,
  controlsPanel,
  semantics = 'tabs',
  showZeroCounts = true,
  showScrollCue = true,
  cueSurface = 'canvas',
}: TabsProps<V>) {
  const isToggle = semantics === 'toggle';
  const segmented = variant === 'pill';
  const tabKind = kind ?? (variant === 'pill' ? 'view' : 'section');
  const listRef = useRef<HTMLDivElement>(null);
  const stripWidth = useRef<number | null>(null);
  const revealActive = useRef<() => void>(() => {});
  const [overflow, setOverflow] = useState({ left: false, right: false });
  // The cue covers the whole tab it overlaps, so no tab shows as a half-word beside an arrow.
  const [cueWidths, setCueWidths] = useState({ left: 44, right: 44, leftCut: false, rightCut: false });
  // Base UI scrolls the initial composite item while registering it. Select after
  // registration, leaving this strip's own targeted reveal to handle deep links.
  const [registered, setRegistered] = useState(false);
  useEffect(() => setRegistered(true), []);
  const { t: translate } = useTranslation('ui');
  const narrow = useNarrow();
  const fitsOverflow = narrow && !segmented && !isToggle;
  const fitRef = useRef<HTMLDivElement>(null);
  const tabWidths = useRef(new Map<string, number>());
  const moreWidth = useRef(MORE_FALLBACK_WIDTH);
  const [room, setRoom] = useState(0);
  const [shown, setShown] = useState<string[] | null>(null);

  const syncOverflow = useCallback(() => {
    const list = listRef.current;
    if (!list) return;
    const left = list.scrollLeft > 2;
    const right = list.scrollLeft + list.clientWidth < list.scrollWidth - 2;
    setOverflow((prev) => (prev.left === left && prev.right === right ? prev : { left, right }));
    // A strip that fits has no cut tab to cover, so it reads no geometry.
    const track = left || right ? list.getBoundingClientRect() : null;
    if (track && track.right > track.left) {
      const bounds = Array.from(list.querySelectorAll<HTMLElement>('[role="tab"], button')).filter((tab) => tab.getAttribute('aria-selected') !== 'true' && tab.getAttribute('aria-pressed') !== 'true').map((tab) => tab.getBoundingClientRect());
      // Only a tab the strip itself cuts off is covered; a whole tab stays readable.
      const leftPartial = bounds.find((rect) => rect.left < track.left - 1 && rect.right > track.left + 1);
      const rightPartial = bounds.find((rect) => rect.left < track.right - 1 && rect.right > track.right + 1);
      const lw = leftPartial ? Math.max(32, Math.ceil(leftPartial.right - track.left)) : 44;
      const rw = rightPartial ? Math.max(32, Math.ceil(track.right - rightPartial.left)) : 44;
      const leftCut = Boolean(leftPartial), rightCut = Boolean(rightPartial);
      setCueWidths((c) => (c.left === lw && c.right === rw && c.leftCut === leftCut && c.rightCut === rightCut ? c : { left: lw, right: rw, leftCut, rightCut }));
    }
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
  // A changed label or count changes a tab's width: measure every tab again.
  useEffect(() => { tabWidths.current.clear(); setShown(null); }, [widths]);
  useEffect(() => {
    const element = fitRef.current;
    if (!fitsOverflow || !element) return undefined;
    const measure = () => setRoom(element.clientWidth);
    measure();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(element);
    return () => observer?.disconnect();
  }, [fitsOverflow]);
  useLayoutEffect(() => {
    if (!fitsOverflow) { setShown(null); return; }
    const element = fitRef.current;
    if (!element) return;
    element.querySelectorAll<HTMLElement>('[role="tab"][data-value]').forEach((tab) => {
      if (tab.offsetWidth > 0) tabWidths.current.set(tab.dataset.value as string, tab.offsetWidth);
    });
    const more = element.querySelector<HTMLElement>('[data-tabs-more]');
    if (more && more.offsetWidth > 0) moreWidth.current = more.offsetWidth;
    const values = items.map((item) => item.value as string);
    if (values.some((v) => !tabWidths.current.has(v))) {
      // Not every tab has been on screen yet: show them all for one pass so each can be measured.
      setShown((current) => (current === null ? current : null));
      return;
    }
    const next = fitTabs(values, value, tabWidths.current, room || element.clientWidth, moreWidth.current);
    setShown((current) => (current?.join('|') === next?.join('|') ? current : next));
  }); // eslint-disable-line react-hooks/exhaustive-deps -- measures after every render; state updates are guarded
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

  if (isToggle) {
    return (
      <div className={cn('relative min-w-0', wrapperClassName ?? 'mb-3')}>
        {showScrollCue && overflow.left && <TabScrollCue direction="left" surface="card" className={cueWidths.leftCut ? 'bg-card bg-none' : undefined} width={cueWidths.left} onClick={() => nudge(-1)} />}
        <div
          ref={listRef}
          role="group"
          data-tab-kind="view"
          data-variant={segmented ? 'default' : 'line'}
          aria-label={ariaLabel}
          style={{ scrollPaddingInline: '44px' }}
          className={cn(
            segmented ? 'inline-flex h-8 w-fit gap-0.5 rounded-lg bg-muted p-0.5' : sectionTrackClass,
            'overflow-x-auto snap-x snap-mandatory',
            '[scrollbar-width:none] [&::-webkit-scrollbar]:hidden',
            className,
          )}
        >
          {items.map((t) => {
            const active = t.value === value;
            const showCount = t.count != null && (t.count > 0 || showZeroCounts);
            const btn = (
              <button
                key={t.value}
                type="button"
                data-value={t.value}
                aria-label={t.ariaLabel ?? (showCount ? [t.label, t.count, t.detail].filter((part) => part != null && part !== '').join(' ') : undefined)}
                aria-pressed={active}
                data-testid={t.testId}
                onClick={() => onChange(t.value)}
                className={cn(
                  'touch-target inline-flex h-full flex-none shrink-0 snap-start items-center justify-start gap-1.5 px-4 text-sm whitespace-nowrap transition-colors [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*="size-"])]:size-4',
                  segmented ? (active ? 'rounded-md bg-background font-medium text-foreground shadow-sm' : 'rounded-md text-muted-foreground hover:text-foreground') : active
                    ? 'border-foreground font-medium text-foreground'
                    : 'border-transparent font-normal text-muted-foreground hover:text-foreground',
                  !segmented && 'border-b-2 first:ps-0 first:pe-0',
                )}
              >
                {t.icon && <Icon name={t.icon} />}
                <span className={cn('min-w-0 truncate', labelClassName)}>{t.label}</span>
                {showCount && (
                  <span className="ml-1.5 shrink-0 tabular text-support font-normal text-muted-foreground">{t.count}</span>
                )}
                {t.detail && <span className="ml-1.5 shrink-0 tabular text-control font-normal text-muted-foreground">{t.detail}</span>}
              </button>
            );
            return t.wrapperClassName ? <span key={t.value} className={t.wrapperClassName}>{btn}</span> : btn;
          })}
        </div>
        {showScrollCue && overflow.right && <TabScrollCue surface="card" className={cueWidths.rightCut ? 'bg-card bg-none' : undefined} width={cueWidths.right} onClick={() => nudge(1)} />}
      </div>
    );
  }

  return (
    <LibraryTabs value={registered ? value : null} onValueChange={(next) => onChange(next as V)} className="contents">
    <div ref={fitRef} data-tabs-fit="" className={cn('relative min-w-0', fitsOverflow && 'flex items-stretch', wrapperClassName ?? 'mb-4')}>
    {showScrollCue && overflow.left && <TabScrollCue direction="left" surface={cueSurface} className={cueWidths.leftCut ? (cueSurface === 'card' ? 'bg-card bg-none' : 'bg-surface-canvas bg-none') : undefined} width={cueWidths.left} onClick={() => nudge(-1)} />}
    <TabsList
      variant={segmented ? 'default' : 'line'}
      data-tab-kind={tabKind}
      ref={listRef}
      aria-label={ariaLabel}
      activateOnFocus
      style={{ scrollPaddingInline: '44px' }}
      className={cn(
        // Layout: flex strip, no wrap, gap between tabs
        segmented ? 'h-8 w-fit justify-start gap-0.5 p-0.5 group-data-[orientation=horizontal]/tabs:h-8' : cn(sectionTrackClass, 'w-full p-0 group-data-[orientation=horizontal]/tabs:h-11'),
        // Horizontal scroll-snap strip when tabs exceed container width
        'overflow-x-auto snap-x snap-mandatory',
        // Scrollbar-free (aesthetic — chromeless thin scrollbar on macOS; no layout impact)
        '[scrollbar-width:none] [&::-webkit-scrollbar]:hidden',
        className,
      )}
    >
      {(shown ? items.filter((item) => shown.includes(item.value)) : items).map((t) => {
        const active = t.value === value;
        const showCount = t.count != null && (t.count > 0 || showZeroCounts);
        const trigger = (
          <TabsTrigger
            key={t.value}
            value={t.value}
            id={tabId(idBase, t.value)}
            data-value={t.value}
            data-testid={t.testId}
            aria-label={t.ariaLabel ?? (showCount
              ? [t.label, t.count, t.detail].filter((part) => part != null && part !== '').join(' ')
              : undefined)}
            aria-controls={(controlsPanel ?? tabKind === 'section') && active ? tabPanelId(idBase, t.value) : undefined}
            className={cn(
              // The library line trigger, kept in a scroll-snap strip: it never shrinks and never stretches.
              cn(
                  'touch-target h-full max-w-[calc(100%-2*var(--space-content-inset))] flex-none shrink-0 snap-start justify-start border-0 px-4 font-normal data-active:font-medium',
                  !segmented && 'rounded-none group-data-[orientation=horizontal]/tabs:after:bottom-0',
                  !segmented && (insetFirstTab === 'panel'
                    ? 'first:ps-[calc(var(--panel-inset)+1px)]'
                    : insetFirstTab
                      ? 'first:ps-[calc(var(--space-content-inset)+1px)]'
                      : 'first:ps-0 first:pe-0'),
                ),
            )}
          >
            {t.icon && <Icon name={t.icon} />}
            <span className={cn('min-w-0 truncate', labelClassName)}>{t.label}</span>
            {showCount && (
              <span className="ml-1.5 shrink-0 tabular text-support font-normal text-muted-foreground">
                {t.count}
              </span>
            )}
            {t.detail && <span className="ml-1.5 shrink-0 tabular text-control font-normal text-muted-foreground">{t.detail}</span>}
          </TabsTrigger>
        );
        return t.wrapperClassName ? <span key={t.value} className={t.wrapperClassName}>{trigger}</span> : trigger;
      })}
    </TabsList>
    {shown && (
      <Menu.Root>
        <Menu.Trigger data-tabs-more="" data-testid="tabs-more"
          className="touch-target inline-flex h-11 flex-none shrink-0 items-center gap-1 border-b border-border px-3 text-sm text-muted-foreground hover:text-foreground">
          {translate('ui:tabs.more', 'More')}
          <Icon name="chev" aria-hidden className="size-3.5 rotate-90" />
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Positioner align="end" sideOffset={4} collisionPadding={12} className="z-50">
            <Menu.Popup aria-label={translate('ui:tabs.moreSections', 'More sections')} className={cn(menuPopupClass, 'min-w-48')} style={menuPopupOrigin}>
              {items.filter((item) => !shown.includes(item.value)).map((item) => (
                <Menu.Item key={item.value} data-value={item.value} className={cn(menuItemClass, 'min-h-10')} onClick={() => onChange(item.value)}>
                  {item.label}
                  {item.count != null && (item.count > 0 || showZeroCounts) && <span className="ml-auto tabular text-support text-muted-foreground">{item.count}</span>}
                </Menu.Item>
              ))}
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      </Menu.Root>
    )}
    {showScrollCue && overflow.right && <TabScrollCue surface={cueSurface} className={cueWidths.rightCut ? (cueSurface === 'card' ? 'bg-card bg-none' : 'bg-surface-canvas bg-none') : undefined} width={cueWidths.right} onClick={() => nudge(1)} />}
    </div>
    </LibraryTabs>
  );
}

// eslint-disable-next-line react-refresh/only-export-components -- a class-name constant shared with sibling parts
export const sectionLinkClass = ({ isActive }: { isActive: boolean }) => cn(
  'touch-target inline-flex h-11 min-w-0 shrink-0 items-center whitespace-nowrap border-b-2 px-4 py-2 text-sm font-normal first:ps-0 first:pe-0',
  isActive ? 'border-foreground font-medium text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground',
);

/** Route sections stay links, including normal browser navigation and deep linking. */
export function SectionNavigation({ items, ariaLabel, children }: {
  items: Array<{ to: string; label: string; end?: boolean; active?: boolean }>;
  ariaLabel: string;
  children?: React.ReactNode;
}) {
  const { pathname } = useLocation();
  const ref = useRef<HTMLElement>(null);
  const [more, setMore] = useState(false);
  const [before, setBefore] = useState(false);
  const [hasOverflow, setHasOverflow] = useState(false);
  const [cueWidths, setCueWidths] = useState({ left: 44, right: 44 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const first = el.firstElementChild as HTMLElement | null;
      const last = el.lastElementChild as HTMLElement | null;
      const naturalWidth = first && last ? last.offsetLeft + last.offsetWidth - first.offsetLeft : 0;
      const contentWidth = naturalWidth || el.scrollWidth;
      setHasOverflow(contentWidth > el.clientWidth + 1);
      setMore(el.scrollLeft + el.clientWidth < contentWidth - 1);
      setBefore(el.scrollLeft > 2);
      const track = el.getBoundingClientRect();
      if (track.right > track.left) {
        const bounds = Array.from(el.children, (child) => child.getBoundingClientRect());
        // Scrolling rounds to a device pixel. A fractional overlap at the cue edge
        // must not turn the arrow into a mask over the entire selected link.
        const crosses = (edge: number) => bounds.find((rect) => rect.left < edge - 1 && rect.right > edge + 1);
        const leftPartial = crosses(track.left + 44);
        const rightPartial = crosses(track.right - 44);
        const left = Math.max(44, Math.ceil((leftPartial?.right ?? track.left + 44) - track.left));
        const right = Math.max(44, Math.ceil(track.right - (rightPartial?.left ?? track.right - 44)));
        setCueWidths((current) => current.left === left && current.right === right ? current : { left, right });
      }
    };
    const reveal = () => el.querySelector<HTMLElement>('[aria-current="page"]')?.scrollIntoView?.({ inline: 'start', block: 'nearest' });
    reveal();
    measure();
    el.addEventListener('scroll', measure, { passive: true });
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    const childrenObserver = typeof MutationObserver === 'undefined' ? null : new MutationObserver(() => { reveal(); measure(); });
    observer?.observe(el);
    childrenObserver?.observe(el, { childList: true });
    return () => { el.removeEventListener('scroll', measure); observer?.disconnect(); childrenObserver?.disconnect(); };
  }, [pathname, items.length]);
  // The trailing snap space lets the final active label align at a word boundary.
  useEffect(() => {
    if (hasOverflow) ref.current?.querySelector<HTMLElement>('[aria-current="page"]')?.scrollIntoView?.({ inline: 'start', block: 'nearest' });
  }, [hasOverflow]);
  return (
    <div className="relative mb-4 min-w-0">
      {before && <TabScrollCue direction="left" surface="card" className="bg-card bg-none" width={cueWidths.left} onClick={() => ref.current?.scrollBy({ left: -Math.max(200, ref.current.clientWidth * 0.7), behavior: scrollBehavior() })} />}
      <nav ref={ref} aria-label={ariaLabel} data-tab-kind="section"
        style={{ scrollPaddingInline: '44px' }}
        className={cn(sectionTrackClass, more && 'scroll-fade-x', hasOverflow && "after:w-[calc(100%-44px)] after:shrink-0 after:content-[''] sm:after:hidden")}>
        {items.map((item) => item.active === undefined
          ? <NavLink key={item.to} to={item.to} end={item.end} className={sectionLinkClass}>{item.label}</NavLink>
          : <Link key={item.to} to={item.to} aria-current={item.active ? 'page' : undefined} className={sectionLinkClass({ isActive: item.active })}>{item.label}</Link>)}
        {children}
      </nav>
      {more && <TabScrollCue surface="card" className="bg-card bg-none" width={cueWidths.right} onClick={() => ref.current?.scrollBy({ left: Math.max(200, ref.current.clientWidth * 0.7), behavior: scrollBehavior() })} />}
    </div>
  );
}
