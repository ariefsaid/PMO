import { StatusDotProvider } from '@/src/components/blocks/StatusPill';
import React from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { RecordMenu, type RecordMenuItem } from './RecordMenu';
import { cn } from '@/src/lib/ui/cn';
import { Card } from '@/src/components/shadcn/card';
import { Separator } from '@/src/components/shadcn/separator';
import { Button } from '@/src/components/shadcn/button';
import { Skeleton } from '@/src/components/shadcn/skeleton';
import { Popover } from '@base-ui/react/popover';
import { buttonClasses } from '@/src/components/blocks/ActionButton/buttonClasses';
import { useIsDesktop } from '@/src/hooks/useIsDesktop';
import { menuItemClass, menuItemDanger } from '@/src/lib/ui/menuStyles';
import { Icon } from '@/src/components/blocks/Icon';
import { Figure } from '@/src/components/blocks/figures';
import { MobileActionBar } from './MobileActionBar';
import { RecordTransitionName } from '@/src/components/blocks/RecordTransitionName';

export type { RecordMenuItem };

/** The decorative record icon, also used beside identities in list rows. */
export function RecordHeaderIcon({ children, variant = 'primary', color }: { children: React.ReactNode; variant?: 'primary' | 'quiet'; color?: string }) {
  return <span aria-hidden="true" className={cn(
    variant === 'quiet'
      ? 'grid size-8 shrink-0 place-items-center rounded-md border bg-card text-muted-foreground'
      : 'grid size-9 shrink-0 place-items-center rounded-lg text-sm font-bold text-primary-foreground [&_svg]:size-4',
  )} style={variant === 'primary' ? { background: color ?? 'hsl(var(--primary-text))' } : undefined}>{children}</span>;
}

/** One fact in the key-facts row: a short label over its value. */
export interface PageStat {
  label: string;
  value: React.ReactNode;
  /** Render the value with the shared header-tier money figure part. */
  figure?: boolean;
  /** The value in full, shown on hover where a long value is cut to one line (a plain-text value is its own title). */
  title?: string;
  /** When `compactStatsOnMobile` is set, facts marked secondary sit behind a tap on phone (<640px) so the active content starts above the fold. */
  secondaryOnMobile?: boolean;
  /** A long fact (a project name) takes the whole row on a phone. It keeps one column on a wide screen. */
  wide?: boolean;
  /** A basis caption under the value, 6 words or fewer ("By contract value"). */
  caption?: React.ReactNode;
  /**
   * The approved figure states. `loading` keeps the slot as a skeleton, `failed` takes the value slot and keeps the
   * other facts, `unknown` draws "—" with its caption, `hidden` is not drawn and is named once in the hidden-figure line.
   */
  state?: 'loading' | 'failed' | 'unknown' | 'hidden';
  /** Retry for a failed fact. */
  onRetry?: () => void;
}

export interface RecordHeaderProps {
  /** Leading icon tile glyph or node; omit (or null) inside drawers, where the tile is decoration. */
  icon?: React.ReactNode;
  iconColor?: string;
  /** Quiet outlined icon for a compact record identity. */
  iconVariant?: 'primary' | 'quiet';
  /** The record's title (an h1; 24px on a page). */
  name: React.ReactNode;
  /** The record's address (`/projects/<id>`): its name moves here from the list row that opened it (#2148). */
  recordPath?: string;
  /** Record number shown between the title and its status. */
  recordNumber?: React.ReactNode;
  /** 2 when the page already carries its own h1 above (a record whose number is the page title). */
  headingLevel?: 1 | 2;
  /** Status pill, mandatory on every record. Use `<StatusPill record=... state=... />` so the colour comes from the shared map. */
  status: React.ReactNode;
  /** Keep short status badges legible beside the title on a phone. */
  statusNoShrinkOnMobile?: boolean;
  /** Phone: the name takes the full row and the status pill sits on its own line under it, never beside the actions. On by default; the pill never truncates. */
  statusBelowMetaOnMobile?: boolean;
  /** Phone: the name takes at most two lines; a tap on a cut name shows it whole. */
  clampNameOnMobile?: boolean;
  /** Quiet identity line under the title (reference number, client). Not a sentence. */
  meta?: React.ReactNode;
  metaId?: string;
  /** Render the identity line under the whole title row (full width, beneath the actions) instead of under the title only. */
  metaFullWidth?: boolean;
  /** Control at the end of the holder row. */
  holderEnd?: React.ReactNode;
  /** Current holder and next step, above the facts. */
  holder?: React.ReactNode;
  /** A ready-made facts row (a page with its own fact cells), placed after the held line like the stats. */
  factsRow?: React.ReactNode;
  /** The key-facts row under the title (label + value pairs). */
  stats?: PageStat[];
  /** The fix named in the hidden-figure line, such as "Ask an administrator for access". */
  hiddenFix?: React.ReactNode;
  /** Show all facts without a details toggle. */
  showAllStats?: boolean;
  /** A decision banner at the top of the card. */
  leading?: React.ReactNode;
  /** Move the primary to a fixed phone bar. */
  dockPrimaryOnMobile?: boolean;
  /** Keep an asynchronously resolved primary mounted without showing an empty phone bar. */
  mobilePrimaryHidden?: boolean;
  /** The ONE filled primary action of the record (right side, before the overflow menu). */
  primaryAction?: React.ReactNode;
  /** Every other action, as an overflow menu (Base UI Menu: focus, keyboard, dismissal, positioning). No items, no trigger. */
  menuItems?: RecordMenuItem[];
  /** Accessible name of the overflow trigger. */
  menuLabel?: string;
  /**
   * @deprecated Legacy free-form action slot (several buttons in a row). A record has ONE filled
   * `primaryAction` and the rest in `menuItems`; callers still on this slot are switched by the screen sweeps.
   * Wrapped in a `data-testid="record-header-actions"` slot so the placement contract is testable.
   */
  actions?: React.ReactNode;
  /** The actions render their own persistent phone bar and must stay mounted outside the menu. */
  mobileActionsPersistent?: boolean;
  /** Preserve an existing direct action's position after the primary action during a staged migration. */
  actionsAfterPrimary?: boolean;
  /**
   * `page` (default) renders the bordered card header used on `/x/:id` pages.
   * `drawer` drops the card chrome so the host Drawer supplies its own border seam, and puts the
   * actions on their own row so the name is never truncated by them.
   */
  variant?: 'page' | 'drawer';
  /** Page variant: the action zone stays on the title row at every width (the default). Pass false to let it wrap to its own row. A drawer always wraps. */
  actionsOnTitleRow?: boolean;
  /** Page variant: collapse `secondaryOnMobile` stats behind a Details toggle on phone (<640px) so page content starts above the fold. */
  compactStatsOnMobile?: boolean;
  /** Page variant: pad the panel on the panel inset (24px desktop / 16px phone) so it shares its left edge with `RecordSection` panels. */
  panelInset?: boolean;
  /** A block under the identity row (and the facts), after a rule: a record's stage track or status steps. */
  band?: React.ReactNode;
  /** Notes that belong to the record (one muted line each), inside the header panel under the facts. */
  children?: React.ReactNode;
  className?: string;
  'data-testid'?: string;
}

/**
 * RecordHeader: the ONE header for a record (project, purchase, company, invoice, document, meeting).
 *
 *   [icon] Title  [status pill]                [primary action] [⋯]
 *          identity line
 *   ── key facts: label over value, label over value … ──
 *
 * One filled action at most; everything else lives in the menu. Callers pass the pill from the shared
 * status map so the same state is the same colour and name on every screen.
 */
export const RecordHeader: React.FC<RecordHeaderProps> = ({
  icon,
  iconColor,
  iconVariant,
  name,
  recordPath,
  recordNumber,
  headingLevel = 1,
  status,
  statusNoShrinkOnMobile = false,
  statusBelowMetaOnMobile = true,
  clampNameOnMobile = false,
  meta,
  metaId,
  metaFullWidth = false,
  stats: allStats,
  factsRow,
  hiddenFix,
  holder,
  holderEnd,
  showAllStats = false,
  primaryAction,
  leading,
  dockPrimaryOnMobile = false,
  mobilePrimaryHidden = false,
  menuItems,
  menuLabel,
  actions,
  mobileActionsPersistent = false,
  actionsAfterPrimary = false,
  variant = 'page',
  actionsOnTitleRow: actionsOnTitleRowProp,
  compactStatsOnMobile = false,
  band,
  children,
  className,
  'data-testid': dataTestId = 'record-header',
}) => {
  const { t } = useTranslation();
  const label = menuLabel ?? t('uxs14.moreActions', 'More actions');
  const stats = allStats?.filter((s) => s.state !== 'hidden');
  const hiddenLabels = (allStats ?? []).filter((s) => s.state === 'hidden').map((s) => s.label);
  const hasMenu = Boolean(menuItems && menuItems.length > 0);
  // With no held line, the end control (History) sits at the right of the facts row instead of alone on a line.
  const hasFacts = Boolean(factsRow || (stats && stats.length > 0));
  const endBesideFacts = !holder && holderEnd && hasFacts;
  const isDrawer = variant === 'drawer';
  // The record template puts the actions top right at every width, as its model does. A drawer keeps them on their own row.
  const actionsOnTitleRow = actionsOnTitleRowProp ?? !isDrawer;
  const Heading = headingLevel === 2 ? 'h2' : 'h1';
  const [nameOpen, setNameOpen] = React.useState(false);
  const [mobileStatsOpen, setMobileStatsOpen] = React.useState(false);
  const [extraStatsOpen, setExtraStatsOpen] = React.useState(false);
  const [actionsOpen, setActionsOpen] = React.useState(false);
  const desktop = useIsDesktop(640);
  const hasSecondaryStats = Boolean(compactStatsOnMobile && stats?.some((s) => s.secondaryOnMobile));
  const hasExtraStats = !showAllStats && (stats?.length ?? 0) > 3;
  const mobilePrimary = dockPrimaryOnMobile && !desktop && !isDrawer;
  const zone = actions || (primaryAction && !mobilePrimary) || hasMenu ? (
    <span data-testid="record-header-actions" className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
      {desktop || isDrawer ? <>
        {actionsAfterPrimary ? <>{primaryAction}{actions}</> : <>{actions}{primaryAction}</>}
        {hasMenu && <RecordMenu items={menuItems!} ariaLabel={label} />}
      </> : dockPrimaryOnMobile && !actions ? <>{hasMenu && <RecordMenu items={menuItems!} ariaLabel={label} />}</> : <>
        {mobileActionsPersistent && actions}
        {((primaryAction && !mobilePrimary) || hasMenu || (!mobileActionsPersistent && actions)) && <Popover.Root open={actionsOpen} onOpenChange={setActionsOpen}>
        <Popover.Trigger aria-label={label} className={buttonClasses('outline', 'icon')}><span aria-hidden="true">⋯</span></Popover.Trigger>
        <Popover.Portal keepMounted><Popover.Positioner align="end" sideOffset={4} className="z-50"><Popover.Popup aria-label={label} className="flex min-w-48 flex-col gap-2 rounded-lg bg-popover p-2 text-popover-foreground shadow-md ring-1 ring-foreground/10 [&_button]:min-h-11">
          {actionsAfterPrimary ? <>{!mobilePrimary && primaryAction}{!mobileActionsPersistent && actions}</> : <>{!mobileActionsPersistent && actions}{!mobilePrimary && primaryAction}</>}
          {menuItems?.map((item) => <button key={item.key} type="button" data-testid={item.testId} disabled={item.disabled}
            className={cn(menuItemClass, item.danger && menuItemDanger)}
            onClick={() => { item.onSelect(); setActionsOpen(false); }}>{item.label}</button>)}
        </Popover.Popup></Popover.Positioner></Popover.Portal>
        </Popover.Root>}
      </>}
    </span>
  ) : undefined;
  const Frame = (isDrawer ? 'div' : Card) as React.ElementType;
  return (
    <Frame
      data-testid={dataTestId}
      className={cn(
        // The drawer host already supplies a border-bottom seam + popover surface (no double border / nested radius).
        !isDrawer && 'relative mb-[var(--space-panel-gap)] gap-0 px-4 py-3 text-[length:inherit]',
        isDrawer && '[&_h1]:text-control [&_h1]:font-semibold [&_h1]:leading-5',
        className,
      )}
    >
      {leading}
      {mobilePrimary && primaryAction && typeof document !== 'undefined' && createPortal(<MobileActionBar dock="phone" hidden={mobilePrimaryHidden} data-testid="record-mobile-primary" className="[&_button]:min-h-11 [&_button]:w-full [&_a]:min-h-11 [&_a]:w-full">{primaryAction}</MobileActionBar>, document.body)}
      {/* Narrow widths: the record name gets width priority; the action zone can wrap below. */}
      <div className="flex flex-wrap items-start gap-3">
        {icon && (
          <RecordHeaderIcon color={iconColor} variant={iconVariant}>{icon}</RecordHeaderIcon>
        )}
        <div className={cn('flex-1', actionsOnTitleRow ? 'min-w-0' : 'min-w-[min(100%,18rem)]', !isDrawer && (icon ? 'max-sm:basis-[calc(100%-3rem)]' : 'max-sm:basis-full'), !isDrawer && zone && 'max-sm:pr-12')}>
          <div className={cn(
            'min-w-0 gap-2',
            statusBelowMetaOnMobile
              ? 'grid grid-cols-[minmax(0,1fr)_auto] items-baseline sm:flex sm:flex-nowrap'
              : 'flex flex-nowrap items-baseline',
          )}>
            <RecordTransitionName record={recordPath}><Heading
              className={cn(
              'min-w-0 text-page font-semibold max-sm:whitespace-normal max-sm:break-words',
              statusBelowMetaOnMobile
                ? 'col-span-2 row-start-1 break-words sm:col-span-1 sm:row-start-auto sm:flex-[0_1_auto]'
                : 'flex-[0_1_auto] truncate',
              clampNameOnMobile && 'max-sm:max-w-full max-sm:whitespace-normal max-sm:break-words max-sm:leading-7',
              !isDrawer && 'sm:truncate',
            )}>{clampNameOnMobile && !desktop ? <button type="button" title={typeof name === 'string' ? name : undefined} aria-expanded={nameOpen} onClick={() => setNameOpen((open) => !open)} className={cn('max-w-full text-left cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring', !nameOpen && 'line-clamp-2')}>{name}</button> : name}</Heading></RecordTransitionName>
            {recordNumber != null && <span className="record-id shrink-0 text-sm text-muted-foreground">{recordNumber}</span>}
            {status != null && status !== false && <span className={cn(
              // The pill is never cut: its words wrap before they would ellipsize.
              'min-w-0 max-w-full self-baseline sm:max-w-1/2 sm:shrink-0 [overflow-wrap:anywhere] [&>*]:h-auto [&>*]:min-h-5 [&>*]:whitespace-normal [&>*>span]:overflow-visible [&>*>span]:break-words',
              statusNoShrinkOnMobile && 'max-sm:shrink-0',
              statusBelowMetaOnMobile && 'col-span-2 row-start-3 justify-self-start sm:col-span-1 sm:row-start-auto',
            )}><StatusDotProvider>{status}</StatusDotProvider></span>}
          </div>
          {meta && !metaFullWidth && <div id={metaId} className={cn(
            'mt-0.5 text-sm font-normal text-muted-foreground',
            statusBelowMetaOnMobile && 'col-span-2 row-start-2 sm:row-start-auto',
          )}>{meta}</div>}
        </div>
        {zone && <div className={cn('flex shrink-0 items-center gap-2', actionsOnTitleRow ? 'ml-auto max-w-full' : cn('w-full', !isDrawer && 'ml-auto sm:w-auto'), !isDrawer && 'max-sm:absolute max-sm:right-4 max-sm:top-3')}>{zone}</div>}
      </div>
      {meta && metaFullWidth && <div id={metaId} className="mt-0.5 text-sm font-normal text-muted-foreground">{meta}</div>}
      {(holder || (holderEnd && !hasFacts)) && <Separator className="mt-3" />}
      {(holder || (holderEnd && !hasFacts)) && <div className="mt-3 flex items-start justify-between gap-3 text-sm text-muted-foreground"><div className="min-w-0 flex-1">{holder}</div>{holderEnd && <div className="shrink-0">{holderEnd}</div>}</div>}
      {factsRow && <>{!holder && <Separator className="mt-3" />}<div className={cn('mt-3', endBesideFacts && 'flex items-start gap-3 max-sm:flex-col-reverse max-sm:gap-1')}><div className="min-w-0 flex-1">{factsRow}</div>{endBesideFacts && !(stats && stats.length > 0) && <div className="shrink-0">{holderEnd}</div>}</div></>}
      {stats && stats.length > 0 && (
        <>
          {!holder && <Separator className="mt-3" />}
          <div className={endBesideFacts ? 'mt-3 flex items-start gap-3 max-sm:flex-col-reverse max-sm:gap-1' : 'contents'}>
          <div
            className={cn(endBesideFacts ? 'min-w-0 flex-1 grid gap-x-4 gap-y-2' : 'mt-3 grid gap-x-4 gap-y-2')}
            // Deliberate exception to "columns end level" (owner ruling): a long name wraps whole, so its fact ends lower.
            data-layout-ignore
            // Wraps to as many columns as fit (two on a phone) instead of squeezing five facts into 390px.
            style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(8rem, 1fr))' }}
          >
            {stats.map((s, i) => (
              // Each fact spans two rows of the header's grid: every label sits on the first (bottom-aligned, so labels
              // share one baseline even when one wraps), every value starts at the top of the second.
              <div key={i} hidden={hasExtraStats && i >= 3 && !extraStatsOpen} className={cn('row-span-2 grid min-w-0 grid-rows-subgrid gap-y-0.5', s.wide && 'max-sm:col-span-full', hasExtraStats && i >= 3 && !extraStatsOpen && 'hidden', hasSecondaryStats && s.secondaryOnMobile && !mobileStatsOpen && 'max-sm:hidden')}>
                <div className="self-end text-xs font-medium text-muted-foreground">{s.label}</div>
                <div className="flex min-w-0 max-w-full flex-col gap-0.5 self-start">
                {s.state === 'loading' ? (
                  <span role="status" className="self-start"><span className="sr-only">{t('ui:recordHeader.loading', 'Loading…')}</span><Skeleton aria-hidden="true" className="h-5 w-16" /></span>
                ) : s.state === 'failed' ? (
                  <div className="flex flex-col items-start gap-0.5 self-start text-sm font-normal text-foreground"><span role="status" className="inline-flex items-center gap-1.5"><Icon name="alert" aria-hidden className="size-4 shrink-0 text-destructive" />{t('ui:recordHeader.failed', 'Could not load')}</span>{s.onRetry && <Button type="button" variant="link" onClick={s.onRetry} className="h-auto gap-1.5 p-0 text-primary-text max-sm:min-h-11"><Icon name="refresh" aria-hidden className="size-4" />{t('ui:recordHeader.retry', 'Retry')}</Button>}</div>
                ) : s.state === 'unknown' ? (
                  <div className="self-start text-sm font-semibold">—</div>
                ) : s.figure ? (
                  <Figure
                    tier="header"
                    className="min-w-0 max-w-full self-start [overflow-wrap:anywhere]"
                    title={s.title ?? (typeof s.value === 'string' ? s.value : undefined)}
                  >
                    {s.value}
                  </Figure>
                ) : (
                  <div className="min-w-0 max-w-full self-start text-sm font-semibold tabular [overflow-wrap:anywhere]" title={s.title ?? (typeof s.value === 'string' ? s.value : undefined)}>{s.value}</div>
                )}
                {(s.state === 'unknown' || (s.caption && s.state !== 'loading' && s.state !== 'failed')) && <div className="text-xs font-normal text-muted-foreground">{s.caption ?? t('ui:recordHeader.unknown', 'Not yet known')}</div>}
                </div>
              </div>
            ))}
          </div>
          {endBesideFacts && !factsRow && <div className="shrink-0">{holderEnd}</div>}
          </div>
        </>
      )}
      {hiddenLabels.length > 0 && <p role="status" data-testid="record-header-hidden-line" className="mt-3 text-sm text-muted-foreground">
        {t('ui:recordHeader.hiddenFigures', { count: hiddenLabels.length, figures: hiddenLabels.join(', '), defaultValue_one: '{{count}} figure hidden for your role: {{figures}}', defaultValue_other: '{{count}} figures hidden for your role: {{figures}}' })}
        {hiddenFix ? <>{' · '}{hiddenFix}</> : null}
      </p>}
      {hasSecondaryStats && !hasExtraStats && (
        <div className="mt-2 sm:hidden">
          <button
            type="button"
            aria-expanded={mobileStatsOpen}
            onClick={() => setMobileStatsOpen((v) => !v)}
            className="text-control font-medium text-primary-text hover:underline"
            data-testid="record-header-details-toggle"
          >
            {mobileStatsOpen ? t('ui:tabs.hideDetails', 'Hide details') : t('ui:tabs.showDetails', 'Show details')}
          </button>
        </div>
      )}
      {hasExtraStats && <div className="mt-2"><button type="button" aria-expanded={extraStatsOpen} onClick={() => { setExtraStatsOpen((v) => !v); setMobileStatsOpen((v) => !v); }} className="text-control font-medium text-primary-text hover:underline">{extraStatsOpen ? t('ui:tabs.hideDetails', 'Hide details') : t('ui:tabs.showDetails', 'Show details')}</button></div>}
      {band != null && band !== false && <div data-testid="record-header-band" className="mt-3 border-t border-border pt-3">{band}</div>}
      {children != null && children !== false && <div data-testid="record-header-notes" className="mt-2 flex flex-col gap-1 text-xs text-muted-foreground">{children}</div>}
    </Frame>
  );
};

RecordHeader.displayName = 'RecordHeader';
