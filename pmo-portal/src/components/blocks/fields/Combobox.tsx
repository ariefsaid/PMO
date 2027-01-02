import { StatusBadge } from '@/src/components/blocks/StatusBadge';
import { Avatar } from '@/src/components/blocks/Avatar';
import React, {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Combobox as BaseCombobox } from '@base-ui/react/combobox';
import { useTranslation } from 'react-i18next';
import { cn } from '@/src/lib/ui/cn';
import { useIsNarrow } from '@/src/hooks/useIsNarrow';
import { Icon } from '@/src/components/blocks/Icon';
import { formControlInvalid } from '@/src/components/blocks/form/FieldShell';
import { FieldError } from '@/src/components/blocks/form';
import { formControlShell } from '@/src/components/shadcn/input';
import { searchWords } from '@/src/lib/searchWords';
import { trackSearchResultSelected, trackSearchRetried } from '@/src/lib/analytics';
import { searchOutcomeOf, useSearchOutcomeOnce } from '@/src/lib/analytics/searchProducers';

// ---------------------------------------------------------------------------
// Combobox — the async FK picker (crud-components §4). A searchable
// single-select for long, data-driven reference lists (client company, vendor,
// PM, project, assignee). Behaviour (open/close, positioning + flip, focus,
// type-ahead highlight, Arrow/Enter/Escape, aria-activedescendant, focus return)
// comes from Base UI's Combobox with the search input inside the popup; this
// file owns only the PMO facade: the trigger shell, the lazy/server option
// sources, and the load / empty / error states.
//
// Token-pure: trigger = the `input` shell, popover = `popover` bg + 1px
// `border` + `rounded-md` + the verbatim *Overlay* shadow; option highlight =
// `accent`, selected = `primary/7%`.
// ---------------------------------------------------------------------------

export interface ComboboxOption {
  value: string;
  label: string;
  /** Optional secondary line (e.g. "Client" / "Vendor"). */
  sub?: string;
  /** With `wrapLabel`: a drawn second line in the open list only (a state with its colour). It describes the option and is not searched. */
  detail?: React.ReactNode;
  /** Additional terms accepted by the local search but not rendered in the option. */
  searchTerms?: string[];
  /** Render a full, wrapping label with `sub` on its own line for server results that need distinguishing details. */
  wrapLabel?: boolean;
  /** Optional non-truncating labels shown as separate badges in the option row. */
  badges?: string[];
  /** Use the neutral status badge for state labels. */
  neutralBadges?: boolean;
  /** In the closed field only: the name, then ` · sub` in grey on the same line, cut at the end (the name stays). */
  inlineSub?: boolean;
  /** Optional 2-letter avatar for the chip/row. */
  initials?: string;
  /** The option is listed but cannot be chosen (for example a bill that is not payable yet). */
  disabled?: boolean;
}

/** Server-search mode: the caller owns the options (searched and paged on the server); Combobox keeps the keyboard, focus and ARIA model and skips its own load and filter. */
export interface ComboboxServerSearch {
  options: ComboboxOption[];
  status: 'loading' | 'ready' | 'error';
  /** Called with the typed text on every change (and '' on close); debounce in the caller. */
  onQueryChange: (query: string) => void;
  onOpenChange?: (open: boolean) => void;
  onRetry: () => void;
  hasMore?: boolean;
  /** Next page; also fired by ArrowDown on the last option. */
  onLoadMore?: () => void;
  /** Label of the Show more button (translated by the caller's namespace). */
  moreLabel?: string;
  /** Polite live-region text for the current results ("3 projects found"), translated by the caller. Shown to assistive tech only. */
  announcement?: string;
}

export interface ComboboxProps {
  label: React.ReactNode;
  /** Selected option value, or null. */
  value: string | null;
  /** Pass the currently-selected option so the chip renders without a load. */
  selectedOption?: ComboboxOption | null;
  onChange: (value: string, option: ComboboxOption) => void;
  /** Async option loader (the DAL FK source). Re-invoked on retry. */
  loadOptions?: () => Promise<ComboboxOption[]>;
  serverSearch?: ComboboxServerSearch;
  /** Override the local option load state when the options depend on an external query. */
  statusOverride?: 'loading' | 'error';
  /** Retry the external query when `statusOverride` is `error`. */
  onRetry?: () => void;
  /** Called when the list opens or closes, for a caller that reads something only while it is open. */
  onOpenChange?: (open: boolean) => void;
  /** Shown above a usable list when something about the options could not be read. */
  listWarning?: { text: React.ReactNode; retrying: boolean; onRetry: () => void };
  /** A small tag after the chosen name in the closed field ("Your crew"). */
  valueTag?: React.ReactNode;
  placeholder?: string;
  required?: boolean;
  error?: React.ReactNode;
  /** The error message is drawn elsewhere under `{id}-err`; the field keeps `aria-invalid` and `aria-describedby`. */
  errorElsewhere?: boolean;
  /** The id of the error message when it is drawn elsewhere (with `errorElsewhere`). */
  errorId?: string;
  /** Context for a disabled or empty picker, announced by the trigger. */
  helper?: React.ReactNode;
  /** Search input placeholder. */
  searchPlaceholder?: string;
  /** Noun for the empty/error copy, e.g. "company". */
  noun?: string;
  /** Plural of `noun` for the search/empty/list copy — pass it when the English plural is
   *  irregular ("company" → "companies"); defaults to the regular "s". Indonesian copy never
   *  pluralizes (it uses the bare `noun`), so only English callers with an irregular noun need it. */
  nounPlural?: string;
  /** Override the empty state. Return undefined from a callback to keep the standard copy. */
  emptyMessage?: React.ReactNode | ((query: string) => React.ReactNode | undefined);
  /** One quiet line at the foot of the open list, for example what the list leaves out. */
  listNote?: React.ReactNode;
  /** Show a clear (x) affordance on a selected value; `onClear` resets to null. */
  clearable?: boolean;
  onClear?: () => void;
  disabled?: boolean;
  /** Keep the clear (x) affordance usable while `disabled`, so a saved value stays removable
   *  when only BROWSING is locked (e.g. the ERPNext org settings: no active binding, choice
   *  remains clearable — AC-S11-002/AC-S11-004). Default false: a disabled picker is fully inert
   *  (no open, no select, no clear). */
  clearWhileDisabled?: boolean;
  /**
   * Opt-in search analytics: a declared finite surface/module pair (see analytics `identifiers.ts`).
   * Omit both to send nothing. Only outcome, selection and retry are sent, never the query or option.
   */
  searchSurface?: string;
  module?: string;
  /** Stable DOM id for form error-summary focus links. */
  id?: string;
  className?: string;
  /** Use the compact 30px control when this picker sits beside other compact controls. */
  compact?: boolean;
  /** Keep the label as the accessible name only, for a picker whose caption sits beside it (a filter bar). */
  hideLabel?: boolean;
  /**
   * On a phone the open list opens in the page flow under the field and pushes the next fields down, instead of floating
   * over them: a dependent field below (a work order under its project) stays in view and reachable. Wider screens float as usual.
   */
  inlineOnPhone?: boolean;
}

type LoadState = 'idle' | 'loading' | 'ready' | 'error';

// #2044 perf acceptance: "1,000 options → ≤~100 in the DOM". A long FK list must not
// mount a row per record — but the cap may never truncate the SEARCH, so the page is
// capped by the library, not by slicing the source: Base UI's `limit` scans the FULL
// filtered set and stops once it has this many matches, so option #1000 is still
// reachable by typing. Server-search mode owns its own page size, so it is not capped.
const MAX_RENDERED_OPTIONS = 100;

/** The list floats in a portal on <body>, or, on a phone for a picker that asks to open in the page flow, inside the in-flow host. */
const PopupHost: React.FC<{ host: HTMLElement | null; children: React.ReactNode }> = ({ host, children }) => (
  <BaseCombobox.Portal container={host ?? undefined}>{children}</BaseCombobox.Portal>
);

export const Combobox: React.FC<ComboboxProps> = ({
  label,
  value,
  selectedOption,
  onChange,
  loadOptions,
  serverSearch,
  statusOverride,
  onRetry,
  onOpenChange,
  listWarning,
  valueTag,
  placeholder: placeholderProp,
  required,
  error,
  errorElsewhere,
  errorId,
  helper,
  searchPlaceholder,
  noun: nounProp = 'option',
  nounPlural,
  emptyMessage,
  listNote,
  clearable,
  onClear,
  disabled,
  clearWhileDisabled,
  id,
  className,
  compact,
  hideLabel,
  searchSurface,
  module,
  inlineOnPhone,
}) => {
  const { t } = useTranslation();
  const narrow = useIsNarrow();
  const inline = Boolean(inlineOnPhone) && narrow;
  const [inlineHost, setInlineHost] = useState<HTMLElement | null>(null);
  // Callers pass the English noun; the picker's own copy reads it in the reader's language.
  const NOUNS: Record<string, string> = {
    option: t('combobox.noun.option', 'option'),
    project: t('combobox.noun.project', 'project'),
    supplier: t('combobox.noun.supplier', 'supplier'),
    vendor: t('combobox.noun.vendor', 'vendor'),
    customer: t('combobox.noun.customer', 'customer'),
    person: t('combobox.noun.person', 'person'),
    task: t('combobox.noun.task', 'task'),
    invoice: t('combobox.noun.invoice', 'invoice'),
    'ERP item': t('combobox.noun.erpItem', 'ERP item'),
    account: t('ui:pickerNoun.account', 'account'),
    area: t('ui:pickerNoun.area', 'area'),
    company: t('ui:pickerNoun.company', 'company'),
    contact: t('ui:pickerNoun.contact', 'contact'),
    crew: t('ui:pickerNoun.crew', 'crew'),
    document: t('ui:pickerNoun.document', 'document'),
    group: t('ui:pickerNoun.group', 'group'),
    item: t('ui:pickerNoun.item', 'item'),
    journal: t('ui:pickerNoun.journal', 'journal'),
    line: t('ui:pickerNoun.line', 'line'),
    'purchase order': t('ui:pickerNoun.purchaseOrder', 'purchase order'),
    type: t('ui:pickerNoun.type', 'type'),
    'work item': t('ui:pickerNoun.workItem', 'work item'),
    'work order': t('ui:pickerNoun.workOrder', 'work order'),
  };
  const noun = NOUNS[nounProp] ?? nounProp;
  const placeholder = placeholderProp ?? t('combobox.select', 'Select…');
  const baseId = useId();
  const labelId = `${baseId}-lbl`;
  const errId = errorId ?? `${baseId}-err`;
  const helpId = `${baseId}-help`;
  // Both forms go into every copy string; each locale's catalogue picks the one it pluralizes with
  // (en "Search {{nounPlural}}", id "Cari {{noun}}" — Indonesian does not inflect for number).
  const nounPluralLabel = nounPlural ?? `${noun}s`;

  const [open, setOpen] = useState(false);
  // #2122: a keyboard-activated open appears instantly (no 120ms menuPopIn). Base UI's Menu derives
  // this itself; its Combobox does not, so read it off the open event: a keyboard / AT activation
  // arrives as a click with `detail === 0` (or a keyboard event), a pointer click has `detail >= 1`.
  const [instant, setInstant] = useState(false);
  const [query, setQuery] = useState('');
  const [localState, setState] = useState<LoadState>('idle');
  const [localOptions, setOptions] = useState<ComboboxOption[]>([]);
  const ss = serverSearch;
  const ssRef = useRef(ss);
  ssRef.current = ss;
  const state: LoadState = ss ? ss.status : statusOverride ?? localState;
  const options = ss ? ss.options : localOptions;
  const highlightedRef = useRef<ComboboxOption | undefined>(undefined);

  const searchRef = useRef<HTMLInputElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  // Monotonic load token: a resolution is only honored if it is still the
  // latest in-flight load (drops a stale resolve after close / a re-load).
  const loadIdRef = useRef(0);
  const disabledRef = useRef(disabled);
  disabledRef.current = disabled;

  useLayoutEffect(() => {
    if (disabled) {
      loadIdRef.current++;
      setOpen(false);
      setQuery('');
    }
  }, [disabled]);

  const selected = useMemo(
    () => selectedOption ?? options.find((o) => o.value === value) ?? null,
    [selectedOption, options, value],
  );

  // Underscore/space are the SAME word break to a searcher (an IANA zone's city segment is
  // underscore-joined, "America/New_York", but nobody types the underscore) — normalize both
  // sides so "new york" matches it (#684).
  const normalizeForSearch = (s: string) => s.toLowerCase().replace(/_/g, ' ');

  // #3581: every typed word must appear somewhere in the name, its line or its extra terms, in any order
  // ("spk-118 basement", "cement 50 kg"). One word behaves as before. Same word rule as the server searches.
  const filter = useCallback((o: ComboboxOption, query: string) => {
    const words = searchWords(normalizeForSearch(query));
    if (!words.length) return true;
    const haystack = [o.label, o.sub ?? '', ...(o.searchTerms ?? [])].map(normalizeForSearch);
    return words.every((word) => haystack.some((text) => text.includes(word)));
  }, []);

  // How many options match the query in TOTAL (not just the rendered page), so the
  // capped list can say "N more". Same predicate the library filters with, so the
  // note can never disagree with what typing actually narrows to.
  const matchCount = useMemo(() => {
    if (ss) return options.length;
    const q = query.trim();
    if (!q) return options.length;
    return options.reduce((n, o) => n + (filter(o, q) ? 1 : 0), 0);
  }, [ss, options, query, filter]);
  const hiddenCount = ss ? 0 : Math.max(0, matchCount - MAX_RENDERED_OPTIONS);
  const hasOptions = state === 'ready' && matchCount > 0;
  // Search analytics: a failed read, or a typed query that has been idle for 500ms on a ready list.
  const [idleQuery, setIdleQuery] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setIdleQuery(query.trim()), 500);
    return () => clearTimeout(timer);
  }, [query]);
  const searched = open && state === 'ready' && idleQuery !== '' && idleQuery === query.trim();
  useSearchOutcomeOnce(
    searchSurface,
    module,
    open && state === 'error' ? 'error' : searched ? `ready|${idleQuery}` : null,
    // A paged server list has more rows than it shows, so its count is unknown, not the page size.
    searchOutcomeOf(ss?.hasMore ? undefined : matchCount, state === 'error'),
  );
  // The list may grow wider than the field to read names; once grown it keeps that width while open, so typing
  // a query (fewer, shorter rows) does not make the right edge jump back and forth.
  const popupRef = useRef<HTMLDivElement>(null);
  const [grownWidth, setGrownWidth] = useState(0);
  useLayoutEffect(() => {
    if (!open) { setGrownWidth(0); return; }
    const width = popupRef.current?.offsetWidth ?? 0;
    if (hasOptions && width > grownWidth) setGrownWidth(width);
  }, [open, hasOptions, grownWidth, options]);

  const load = useCallback(() => {
    if (!loadOptions) return;
    const id = ++loadIdRef.current;
    setState('loading');
    loadOptions()
      .then((opts) => {
        // Drop a stale resolution: a newer load started or the picker closed.
        if (id !== loadIdRef.current || disabledRef.current) return;
        setOptions(opts);
        setState('ready');
      })
      .catch(() => {
        if (id !== loadIdRef.current || disabledRef.current) return;
        setState('error');
      });
  }, [loadOptions]);

  // Load once per open (lazy — never fetches until the picker is opened).
  useEffect(() => {
    if (open && localState === 'idle') load();
  }, [open, localState, load]);

  // Re-load when the option SOURCE changes while the picker is open (the async FK
  // source — e.g. useClientCompanies — may resolve to [] on the very first open
  // then populate; without this the picker would cache the empty result and never
  // show options). `load` identity changes iff `loadOptions` does, so this fires
  // exactly when the underlying data source changed, not on unrelated re-renders.
  const loadRef = useRef(load);
  useEffect(() => {
    if (loadRef.current !== load) {
      if (open && localState !== 'idle') load();
      // Closed: drop the cached list so the next open reads the new source (AC-DSF-015).
      else if (!open) setState((s) => (s === 'ready' || s === 'error' ? 'idle' : s));
    }
    loadRef.current = load;
  }, [open, localState, load]);

  useEffect(() => { ssRef.current?.onOpenChange?.(open); }, [open]);
  useEffect(() => { ssRef.current?.onQueryChange(query); }, [query]);

  // On close, invalidate any in-flight load so its late resolution is ignored,
  // including choices read from an external query still loading or in error.
  // The next open reads its fresh choices without making a request while closed.
  useEffect(() => {
    if (!open) {
      loadIdRef.current++;
      setState((s) => (s === 'loading' || statusOverride ? 'idle' : s));
    }
  }, [open, statusOverride]);

  return (
    <div data-slot="field" className={cn('flex flex-col', compact ? 'gap-1.5' : 'gap-2', className)}>
      <span id={labelId} className={cn('font-semibold text-foreground', 'text-control', hideLabel && 'sr-only')}>
        {label}
        {required && (
          <span aria-hidden className="ml-0.5 text-destructive">
            *
          </span>
        )}
      </span>

      <BaseCombobox.Root<ComboboxOption>
        items={options}
        filter={ss ? null : filter}
        limit={ss ? undefined : MAX_RENDERED_OPTIONS}
        value={selected}
        isItemEqualToValue={(a, b) => a.value === b.value}
        itemToStringLabel={(o) => o.label}
        open={open && !disabled}
        onOpenChange={(next, details) => {
          if (disabledRef.current) return;
          if (next) {
            const event = details.event;
            setInstant(event instanceof KeyboardEvent || (event instanceof MouseEvent && event.detail === 0));
          }
          setOpen(next);
          onOpenChange?.(next);
          if (!next) setQuery('');
        }}
        inputValue={query}
        onInputValueChange={(next, details) => {
          // Base UI echoes the picked label into the input; this input is a pure search box.
          if (details.reason === 'item-press') return;
          setQuery(next);
        }}
        onValueChange={(opt) => {
          if (!opt || disabledRef.current) return;
          if (searchSurface && module) trackSearchResultSelected(searchSurface, module);
          onChange(opt.value, opt);
        }}
        onItemHighlighted={(opt) => { highlightedRef.current = opt; }}
        autoHighlight
        disabled={disabled}
      >
        <div className="relative">
          <BaseCombobox.Trigger
            ref={triggerRef}
            id={id}
            aria-labelledby={labelId}
            title={selected?.sub ? `${selected.label} — ${selected.sub}` : selected?.label}
            aria-required={required || undefined}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? errId : helper ? helpId : undefined}
            className={cn(
              'flex items-center gap-2 text-left',
              compact
                ? 'h-auto min-h-[var(--control-height-sm)] w-full rounded-[var(--control-radius-sm)] border border-border bg-card px-2 py-1 text-control text-foreground hover:enabled:border-input [@media(pointer:coarse)]:min-h-11 disabled:cursor-not-allowed disabled:bg-secondary disabled:text-muted-foreground'
                : formControlShell,
              error && formControlInvalid,
            )}
          >
            {selected ? (
              <span className="flex min-w-0 flex-1 items-center gap-2 text-left">
                {selected.initials && <Avatar name={selected.label} initials={selected.initials} size="xs" decorative />}
                {/* #3581: the chosen record keeps what told it apart in the list. A short code sits beside the name, as in the
                    option row; a longer specification takes its own muted line, so two records with one name still differ. */}
                {selected.sub && selected.inlineSub ? (
                  // The name is cut, the code never: below about 120px of name the code drops to a second line.
                  <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2">
                    <span className="min-w-0 flex-1 basis-[7.5rem] truncate">{selected.label}</span>
                    <span className="shrink-0 text-muted-foreground"><span className="sr-only">{' · '}</span>{selected.sub}</span>
                  </span>
                ) : selected.sub && (selected.wrapLabel || selected.badges?.length) ? (
                  // w-0: the line is cut short to the field, never widens it (a fieldset grows to its content's width).
                  <span className="flex w-0 min-w-0 flex-1 flex-col py-0.5">
                    <span className="truncate">{selected.label}</span>
                    <span className="truncate text-muted-foreground">{selected.sub}</span>
                  </span>
                ) : selected.sub ? (
                  <>
                    <span className="min-w-0 flex-1 truncate">{selected.label}</span>
                    <span className="max-w-[50%] shrink-0 truncate text-muted-foreground">{selected.sub}</span>
                  </>
                ) : (
                  <span className="min-w-0 flex-1 truncate">{selected.label}</span>
                )}
              </span>
            ) : (
              <span className="min-w-0 flex-1 truncate text-left text-muted-foreground">{placeholder}</span>
            )}
            {selected && valueTag && <span className="shrink-0">{valueTag}</span>}
            {/* Reserves the clear button's 24px slot left of the chevron so the label wraps
                before it instead of running under it (the button is absolutely positioned). */}
            {clearable && value && <span aria-hidden="true" className="w-6 shrink-0" />}
            <Icon name="chev" className="size-[15px] shrink-0 rotate-90 text-muted-foreground" />
          </BaseCombobox.Trigger>
          {clearable && value && (
            <button
              type="button"
              disabled={disabled && !clearWhileDisabled}
              aria-label={t('combobox.clear', { defaultValue: 'Clear {{noun}}', noun })}
              onClick={(e) => {
                e.stopPropagation();
                onClear?.();
                setOpen(false);
                onOpenChange?.(false);
                setQuery('');
                triggerRef.current?.focus();
              }}
              className="absolute right-[33px] top-1/2 grid size-6 -translate-y-1/2 place-items-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              <Icon name="x" className="size-3" />
            </button>
          )}
        </div>

        {!errorElsewhere && <FieldError id={errId}>{error}</FieldError>}
        {helper && !error && <span id={helpId} className="text-control text-muted-foreground">{helper}</span>}

        {inline && <div ref={setInlineHost} data-testid="combobox-inline-host" />}
        <PopupHost host={inline ? inlineHost : null}>
          <BaseCombobox.Positioner align="start" sideOffset={5} collisionPadding={8} className={cn('z-[820]', inline && '!static !mt-1 !w-full !transform-none')}>
            <BaseCombobox.Popup
              ref={popupRef}
              aria-labelledby={labelId}
              data-instant={instant || undefined}
              style={{ '--menu-origin': 'var(--transform-origin)', ...(grownWidth ? { minWidth: grownWidth } : {}) } as React.CSSProperties}
              className={cn(
                'menu-pop-anim motion-reduce:animate-none overflow-hidden rounded-md',
                // Options to read: at least the field's width, growing to fit the longest name up to 480px (never past the viewport).
                // Loading, error and empty states keep the field's width.
                hasOptions ? 'w-max min-w-[var(--anchor-width)] max-w-[min(480px,calc(100vw-16px))]' : 'w-[var(--anchor-width)] max-w-[calc(100vw-16px)]',
                'border border-border bg-popover shadow-[0_10px_30px_hsl(240_10%_8%/0.16),0_2px_6px_hsl(240_10%_8%/0.08)]',
                // In the page flow the list is exactly as wide as the field.
                inline && '!w-full !min-w-0 !max-w-full',
              )}
            >
              <div className="flex items-center gap-2 border-b border-border px-3 py-2">
                <Icon name="search" className="size-[15px] shrink-0 text-muted-foreground" />
                <BaseCombobox.Input
                  ref={searchRef}
                  autoComplete="off"
                  aria-label={t('combobox.search.label', { defaultValue: 'Search {{nounPlural}}', noun, nounPlural: nounPluralLabel })}
                  placeholder={searchPlaceholder ?? t('combobox.search.placeholder', { defaultValue: 'Search {{nounPlural}}…', noun, nounPlural: nounPluralLabel })}
                  onKeyDown={(e) => {
                    // Server paging: ArrowDown past the last loaded option asks for the next page.
                    if (e.key === 'ArrowDown' && ss?.hasMore && highlightedRef.current === options[options.length - 1]) {
                      ss.onLoadMore?.();
                    }
                    // A disabled option stays listed (and readable) but the arrow keys do not stop on it: press the same arrow again until
                    // the highlight reaches an enabled option, or stops moving at the end of the list.
                    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && options.some((o) => o.disabled) && !(e.nativeEvent as { skipDisabled?: boolean }).skipDisabled) {
                      const input = e.currentTarget;
                      const key = e.key;
                      const step = (left: number, before: ComboboxOption | undefined) => setTimeout(() => {
                        const now = highlightedRef.current;
                        if (left <= 0 || !now?.disabled || now === before) return;
                        const again = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
                        (again as unknown as { skipDisabled?: boolean }).skipDisabled = true;
                        input.dispatchEvent(again);
                        step(left - 1, now);
                      }, 0);
                      step(options.length, undefined);
                    }
                  }}
                  className="w-full border-0 bg-transparent text-control text-foreground outline-none placeholder:text-muted-foreground"
                />
              </div>

              {state === 'loading' && (
                <div data-testid="combo-loading" className="px-2 py-1.5" aria-busy="true">
                  <div className="skel skel-line" style={{ width: '72%' }} />
                  <div className="skel skel-line" style={{ width: '58%' }} />
                  <div className="skel skel-line" style={{ width: '65%' }} />
                  <span className="sr-only">{t('combobox.loading', { defaultValue: 'Loading {{nounPlural}}…', noun, nounPlural: nounPluralLabel })}</span>
                </div>
              )}

              {state === 'error' && (
                <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 px-3 py-2 text-center text-control">
                  <span role="alert" className="break-words text-destructive-text">
                    {t('combobox.error.title', { defaultValue: "Couldn't load {{nounPlural}}.", noun, nounPlural: nounPluralLabel })}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      // Retry disappears while the read runs. Keep the keyboard in the search.
                      searchRef.current?.focus({ preventScroll: true });
                      if (searchSurface && module) trackSearchRetried(searchSurface, module);
                      if (ss) ss.onRetry();
                      else if (onRetry) onRetry();
                      else load();
                    }}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-md px-2 font-semibold text-primary-text hover:bg-accent"
                  >
                    <Icon name="refresh" className="size-[14px]" />
                    {t('combobox.error.retry', 'Retry')}
                  </button>
                </div>
              )}

              {state === 'ready' && (
                <>
                  {listWarning && (
                    <div role="status" className="flex w-0 min-w-full flex-wrap items-center gap-x-2 border-b border-border px-3 py-1 text-control text-warning-foreground">
                      <span className="min-w-0">{listWarning.text}</span>
                      <button
                        type="button"
                        aria-disabled={listWarning.retrying || undefined}
                        aria-busy={listWarning.retrying || undefined}
                        onClick={() => {
                          // The button goes when the read succeeds. Keep the keyboard in the search.
                          searchRef.current?.focus({ preventScroll: true });
                          if (!listWarning.retrying) listWarning.onRetry();
                        }}
                        className="inline-flex min-h-11 items-center rounded-md font-semibold text-primary-text hover:underline"
                      >
                        {t('combobox.error.retry', 'Retry')}
                      </button>
                    </div>
                  )}
                  <BaseCombobox.Empty className="px-3 py-3.5 text-center text-control text-muted-foreground empty:hidden">
                    {(() => {
                      const customMessage = typeof emptyMessage === 'function' ? emptyMessage(query) : emptyMessage;
                      if (customMessage !== undefined) return customMessage;
                      return query
                        ? t('combobox.empty.withQuery', { defaultValue: 'No {{noun}} matches “{{query}}”. Try a different search.', noun, query })
                        : t('combobox.empty.bare', { defaultValue: 'Nothing is available to select yet. Check this field’s prerequisites or ask an administrator to add an option.' });
                    })()}
                  </BaseCombobox.Empty>
                  <BaseCombobox.List
                    aria-label={t('combobox.listLabel', { defaultValue: '{{nounPlural}}', noun, nounPlural: nounPluralLabel })}
                    className="max-h-[220px] overflow-y-auto p-1.5 empty:hidden"
                  >
                    {(opt: ComboboxOption) => {
                      const sideSub = Boolean(opt.sub) && !opt.wrapLabel && !opt.badges?.length;
                      const check = (
                        <BaseCombobox.ItemIndicator className="ml-auto shrink-0">
                          <Icon name="check" className="size-[15px] text-primary-text" />
                        </BaseCombobox.ItemIndicator>
                      );
                      return (
                      <BaseCombobox.Item
                        key={opt.value}
                        value={opt}
                        disabled={opt.disabled}
                        {...(opt.detail ? { 'aria-labelledby': `${baseId}-${opt.value}-name`, 'aria-describedby': `${baseId}-${opt.value}-detail` } : {})}
                        className={cn(
                          'data-[disabled]:cursor-not-allowed data-[disabled]:opacity-50',
                          'flex cursor-pointer gap-2 rounded-sm px-2 text-control data-[selected]:bg-primary/[0.07] data-[highlighted]:bg-accent data-[highlighted]:data-[selected]:bg-primary/[0.07]',
                          'min-h-[34px] items-start py-1.5',
                        )}
                      >
                        {opt.initials && <Avatar name={opt.label} initials={opt.initials} size="xs" decorative />}
                        {opt.wrapLabel ? (
                          <div className="min-w-0 flex-1">
                            <span id={opt.detail ? `${baseId}-${opt.value}-name` : undefined} className="block whitespace-normal break-words">{opt.label}</span>
                            {opt.detail && <span id={`${baseId}-${opt.value}-detail`} className="mt-0.5 block whitespace-normal break-words">{opt.detail}</span>}
                            {opt.sub && (
                              <span title={opt.sub} className="mt-1 block whitespace-normal break-words text-control text-muted-foreground">{opt.sub}</span>
                            )}
                          </div>
                        ) : opt.badges?.length ? (
                          <div className="min-w-0 flex-1">
                            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                              <span className="min-w-0 flex-1 break-words">{opt.label}</span>
                              {opt.badges.map((badge) => opt.neutralBadges ? (
                                <StatusBadge key={badge}>{badge}</StatusBadge>
                              ) : (
                                <span
                                  key={badge}
                                  className="shrink-0 whitespace-nowrap rounded-full bg-warning/10 px-1.5 py-0.5 text-control font-medium leading-snug text-warning-foreground"
                                >
                                  {badge}
                                </span>
                              ))}
                            </div>
                            {opt.sub && (
                              <span title={opt.sub} className="mt-1 block min-w-0 break-words text-control text-muted-foreground">{opt.sub}</span>
                            )}
                          </div>
                        ) : sideSub ? (
                          <>
                            {/* The code or tag is its own right-aligned column: it never wraps, so the name gives way instead. */}
                            <span title={opt.label} className="min-w-0 flex-1 truncate">{opt.label}</span>
                            <span title={opt.sub} className="max-w-[50%] shrink-0 truncate whitespace-nowrap text-control text-muted-foreground">{opt.sub}</span>
                          </>
                        ) : (
                          <span className="min-w-0 break-words">{opt.label}</span>
                        )}
                        {/* A fixed slot beside the side column, so the tick of the selected row never moves the right edge of the others. */}
                        {sideSub ? <span className="size-[15px] shrink-0 self-center">{check}</span> : check}
                      </BaseCombobox.Item>
                      );
                    }}
                  </BaseCombobox.List>
                  {hiddenCount > 0 && (
                    <div className="border-t border-border px-3 py-2 text-control text-muted-foreground">
                      {t('combobox.moreHidden', {
                        defaultValue: 'Type to narrow ({{count}} more)',
                        count: hiddenCount,
                      })}
                    </div>
                  )}
                  {listNote && <div className="border-t border-border px-3 py-2 text-control text-muted-foreground">{listNote}</div>}
                </>
              )}

              {ss?.announcement && state === 'ready' && <span role="status" aria-live="polite" className="sr-only">{ss.announcement}</span>}

              {state === 'ready' && ss?.hasMore && ss.onLoadMore && (
                <button type="button" onClick={ss.onLoadMore} className="w-full border-t border-border px-3 py-2 text-control font-semibold text-primary-text hover:bg-accent">
                  {ss.moreLabel ?? 'Show more'}
                </button>
              )}
            </BaseCombobox.Popup>
          </BaseCombobox.Positioner>
        </PopupHost>
      </BaseCombobox.Root>
    </div>
  );
};

Combobox.displayName = 'Combobox';
