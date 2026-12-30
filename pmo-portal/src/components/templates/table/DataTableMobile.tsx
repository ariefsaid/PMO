import React, { memo } from 'react';
import { rowContentKey, useLiveRowProps } from '@/src/hooks/useLiveRowProps';
import { RowOpenControl } from '@/src/components/blocks/RowOpenControl';
import { useTranslation } from 'react-i18next';
import type { TableRow } from './DataTableShared';
import { cn } from '@/src/lib/ui/cn';
import { Checkbox } from '@/src/components/blocks/Checkbox';
import { RowMenu, type RowMenuItem } from './RowMenu';
import type {
  CardLines,
  Column,
  DataTableSelection,
} from './DataTable';
import { LeadSlot, PrimaryCell } from './DataTableShared';
import type { GroupedRowEntry } from './DataTableShared';
import { isBlankCell, isNumericColumn } from './dataTableColumns';

/**
 * Strips responsive-hide classes (e.g. "hidden xl:table-cell") from colClassName
 * when projecting a column into the card branch. Cards have vertical room that the
 * table doesn't, so every column should render in the card regardless of the
 * desktop hiding strategy. Alignment and other utilities are preserved.
 *
 * Pattern stripped: any class that starts with "hidden" or contains ":hidden" or
 * matches "hidden [breakpoint]:table-cell" compound patterns.
 */
function stripHiddenClasses(colClassName?: string): string {
  if (!colClassName) return '';
  return colClassName
    .split(' ')
    .filter((cls) => {
      // Strip bare "hidden" and any responsive-hide pattern like "hidden xl:table-cell"
      // or "sm:hidden" etc. Alignment classes (text-right, tabular) pass through.
      return !cls.startsWith('hidden') && !cls.endsWith(':hidden');
    })
    .join(' ');
}

/** The card is the phone parity of the desktop's whole-row click (#3403): a tap on the card's plain area opens the
 *  record. The same guard as the desktop <tr> ignores clicks that originate from interactive elements inside the card
 *  (links, buttons, inputs); the title's activation control, checkbox and rowMenu also stop propagation themselves,
 *  so this is defence-in-depth for cells like a linked work-order number. */
function activateFromCard(event: React.MouseEvent, activate: () => void) {
  if ((event.target as HTMLElement).closest(
    'button, a, select, input, textarea, label, [role="checkbox"], [role="menuitem"], [contenteditable]'
  )) return;
  activate();
}

/** Line one is the name and the status, with the row's controls at its end; line two is customer, value and progress. */
function TwoLineBody({ lines, open, controls }: {
  lines: CardLines;
  /** Wraps the name in the row's open control. Absent: the name brings its own, or the row does not open. */
  open?: (name: React.ReactNode) => React.ReactNode;
  controls: React.ReactNode;
}) {
  const valueFirst = lines.valueFirst === true;
  const facts = [
    { key: 'customer', fact: lines.customer, className: 'min-w-24 flex-1 text-muted-foreground' },
    ...(valueFirst ? [] : [{ key: 'value', fact: lines.value, className: 'ms-auto text-right tabular tabular-nums text-foreground' }]),
    { key: 'progress', fact: lines.progress, className: valueFirst ? 'ms-auto whitespace-nowrap tabular tabular-nums text-muted-foreground' : 'whitespace-nowrap tabular tabular-nums text-muted-foreground' },
  ].filter(({ fact }) => fact && !isBlankCell(fact.content));
  const valueHere = valueFirst && lines.value && !isBlankCell(lines.value.content);
  const statusHere = !isBlankCell(lines.status);
  return <>
    <div data-card-line="1" className="flex min-h-6 items-start gap-2">
      {/* The name's own link or button covers the whole row (its ::after fills the card), so the hit area is the row
          and not one 20px line of text. The checkbox and the row's controls sit above it. */}
      <div className="min-w-0 flex-1 break-words font-semibold [&_:is(a,button)]:min-h-0! [&_:is(a,button)]:after:absolute [&_:is(a,button)]:after:inset-0 [&_:is(a,button)]:after:content-[''] [&_.line-clamp-1]:line-clamp-2">
        {open ? open(<span className="line-clamp-2">{lines.name}</span>) : lines.name}
      </div>
      {valueHere && <div className="shrink-0 text-right tabular tabular-nums"><span className="sr-only">{lines.value!.label}</span>{lines.value!.content}</div>}
      {!valueFirst && statusHere && <div className="shrink-0 [&>.flex-col]:items-end">{lines.status}</div>}
      {controls}
    </div>
    {facts.length > 0 && <dl data-card-line="2" className="flex flex-wrap items-baseline gap-x-3 text-control">
      {facts.map(({ key, fact, className }) => <div key={key} className={className}>
        <dt className="sr-only">{fact!.label}</dt>
        <dd className={key === 'customer' ? 'truncate' : undefined} title={key === 'customer' && typeof fact!.content === 'string' ? fact!.content : undefined}>{fact!.content}</dd>
      </div>)}
    </dl>}
    {valueFirst && statusHere && <div data-card-line="3" className="flex flex-wrap items-center gap-x-2">{lines.status}</div>}
    {!isBlankCell(lines.note) && <div>{lines.note}</div>}
  </>;
}

interface DataTableMobileCardProps<Row> {
  row: Row;
  rowId: string;
  modelRow: TableRow<Row>;
  columns: Column<Row>[];
  targetId?: string;
  /** The card's own `data-testid`, from the table's `rowTestId`. */
  testId?: string;
  selected: boolean;
  isSelected: boolean;
  accessibleRowLabel: (row: Row) => string | undefined;
  onActivate?: (row: Row) => void;
  rowHref?: string;
  canActivate: boolean;
  rowMenu?: (row: Row) => RowMenuItem[] | undefined;
  onRowMenuOpenChange?: (open: boolean) => void;
  selection?: DataTableSelection<Row>;
  selectionLabel: (row: Row, primaryColumn?: Column<Row>) => string;
  mobileCardTitle?: (row: Row) => React.ReactNode;
  mobileCardDetails?: (row: Row) => React.ReactNode;
  cardLines?: (row: Row) => CardLines;
  rowExpander?: (row: Row) => React.ReactNode;
  rowDetail?: (row: Row, card: boolean) => React.ReactNode;
  cardValuesEnd?: boolean;
  cardFootColumn?: string;
  /** Cards: pin the row menu in the card's top-right corner so it adds no height; the first line leaves room for it. Default off. */
  cardMenuCorner?: boolean;
  fingerprint: string;
  /** Serialised output of the row callbacks (labels, menu content) — see useLiveRowProps. */
  contentKey: string;
}

/** Card memo (#2102): keyed on the row DATA plus the flags that change what a card paints —
 *  same contract as the desktop row memo. `columns` is compared by IDENTITY (closures capture
 *  page state; only a new array can mean new semantics), callbacks are not compared. A locale
 *  switch changes `fingerprint` (the list's own t()-built labels). */
function mobileCardPropsEqual<Row>(a: Readonly<DataTableMobileCardProps<Row>>, b: Readonly<DataTableMobileCardProps<Row>>): boolean {
  return a.row === b.row
    && a.rowId === b.rowId
    && a.targetId === b.targetId
    && a.testId === b.testId
    && a.rowHref === b.rowHref
    && a.selected === b.selected
    && a.isSelected === b.isSelected
    && a.columns === b.columns
    && a.fingerprint === b.fingerprint
    && a.contentKey === b.contentKey
    && Boolean(a.cardLines) === Boolean(b.cardLines)
    && a.cardValuesEnd === b.cardValuesEnd
    && a.cardFootColumn === b.cardFootColumn
    && a.cardMenuCorner === b.cardMenuCorner
    // PRESENCE, not identity (same rule as the desktop row memo, #2102 review I1): the card's
    // checkbox, ⋯ menu and activation button appear/disappear with these props, so a permission
    // flip beside a stable `columns` array must repaint the card instead of leaving it stale.
    && a.canActivate === b.canActivate
    && Boolean(a.onActivate) === Boolean(b.onActivate)
    && Boolean(a.rowMenu) === Boolean(b.rowMenu)
    && Boolean(a.rowExpander) === Boolean(b.rowExpander)
    && Boolean(a.rowDetail) === Boolean(b.rowDetail)
    && a.onRowMenuOpenChange === b.onRowMenuOpenChange
    && Boolean(a.selection) === Boolean(b.selection);
}

function DataTableMobileCardInner<Row>({
  row,
  rowId,
  modelRow,
  columns,
  targetId,
  testId,
  selected,
  isSelected,
  accessibleRowLabel,
  onActivate: tableOnActivate,
  rowHref,
  canActivate,
  rowMenu,
  onRowMenuOpenChange,
  selection,
  selectionLabel,
  mobileCardTitle,
  mobileCardDetails,
  cardLines,
  rowExpander,
  rowDetail,
  cardValuesEnd,
  cardFootColumn,
  cardMenuCorner,
}: DataTableMobileCardProps<Row>) {
  // A `rowLabel` that answers '' marks a row that does not open: no pointer, no activation button.
  const onActivate = accessibleRowLabel(row) === '' ? undefined : tableOnActivate;
  const [titleCol, ...cardCols] = columns;
  // N10: an actions column (its own ⋯ menu) sits top-right like rowMenu, never as a trailing card line.
  const actionCols = mobileCardDetails ? [] : cardCols.filter((col) => col.kind === 'actions');
  const restCols = cardCols.filter((col) => !actionCols.includes(col));
  const hasMenu = !!rowMenu;
  const menuItems = hasMenu ? (rowMenu!(row) ?? []) : [];
  // #3403: the foot column (e.g. the work-order link) leaves the label/value grid for a bounded
  // line at the card's foot, so no mid-card tap target sits on the card's centre.
  const footCol = cardFootColumn ? restCols.find((col) => col.key === cardFootColumn) : undefined;
  const dlCols = footCol ? restCols.filter((col) => col !== footCol) : restCols;
  const footContent = footCol ? footCol.cell(row) : null;
  if (cardLines) {
    const opens = canActivate && onActivate && titleCol.ownActivation !== true;
    return (
      <li
        id={targetId}
        data-testid={testId || undefined}
        tabIndex={targetId ? -1 : undefined}
        data-record-row=""
        onClick={onActivate ? (event) => activateFromCard(event, () => onActivate(row)) : undefined}
        className={cn(
          'relative px-[var(--table-cell-inset)] py-3 text-control transition-colors',
          selection && 'grid grid-cols-[16px_minmax(0,1fr)] items-start gap-2',
          onActivate && 'cursor-pointer active:bg-surface-pressed',
          selected && 'bg-surface-selected',
        )}
      >
        {selection && <span className="relative z-10 flex h-11 shrink-0 items-center" onClick={(event) => event.stopPropagation()}>
          <Checkbox checked={isSelected} onChange={(checked) => modelRow.toggleSelected(checked)} label={selectionLabel(row, titleCol)} />
        </span>}
        <div className="flex min-w-0 flex-col gap-1">
          <TwoLineBody
            lines={cardLines(row)}
            open={opens ? (name) => <RowOpenControl href={rowHref} label={accessibleRowLabel(row) ?? ''} onActivate={() => onActivate(row)}>{name}</RowOpenControl> : undefined}
            // 44px controls beside a 24px line: the negative margins give the extra height and the inset back.
            controls={(rowExpander || menuItems.length > 0) && <div className="relative z-10 -my-2.5 -me-3 flex shrink-0">
              {rowExpander?.(row)}
              {menuItems.length > 0 && <RowMenu items={menuItems} onOpenChange={onRowMenuOpenChange} />}
            </div>}
          />
          {rowDetail && <div className="relative z-10 empty:hidden">{rowDetail(row, true)}</div>}
        </div>
      </li>
    );
  }
  return (
    // data-record-row marks this as ONE record of the list for the rendered UX gate
    // (the retired word budget): record words are data, never chrome. Keep it when
    // restructuring the card — inference alone lets the first card into the word budget.
    <li
      key={rowId}
      id={targetId}
      data-testid={testId || undefined}
      tabIndex={targetId ? -1 : undefined}
      data-record-row=""
      onClick={
        onActivate
          ? (e) => activateFromCard(e, () => onActivate(row))
          : undefined
      }
      className={cn(
        'relative min-h-[var(--table-row-min-height)] gap-2 p-[var(--table-cell-inset)] text-control transition-colors',
        selection ? 'grid grid-cols-[16px_minmax(0,1fr)] items-start' : 'flex flex-col',
        onActivate && 'cursor-pointer active:bg-surface-pressed',
        selected && 'bg-surface-selected'
      )}
    >
          {selection && <span className="mt-0.5 flex h-11 shrink-0 items-center" onClick={(event) => event.stopPropagation()}>
            <Checkbox
              checked={isSelected}
              onChange={(checked) => modelRow.toggleSelected(checked)}
              label={selectionLabel(row, titleCol)}
            />
          </span>}
      <div className="flex min-w-0 flex-col gap-2">
      {/* Title row: first column + rowMenu ⋯ pinned top-right */}
      <div className={cn('flex items-start justify-between gap-3', cardMenuCorner && hasMenu && menuItems.length > 0 && 'pe-8')}>
        {/* Card title — activation button if rowLabel+onActivate supplied. Text that
            outgrows the card wraps so its full meaning stays visible at phone widths. */}
        <div className="flex min-w-0 flex-1 items-start gap-2">

          <div className="min-w-0 flex-1 break-words font-semibold [&_.truncate]:block [&_.truncate]:break-words [&_.truncate]:overflow-visible [&_.truncate]:text-clip [&_.truncate]:whitespace-normal">
            <LeadSlot lead={titleCol.lead?.(row)}>
            {canActivate && onActivate && titleCol.ownActivation !== true ? (
              <RowOpenControl href={rowHref} label={accessibleRowLabel(row) ?? ''} onActivate={() => onActivate(row)}>
                {mobileCardTitle ? mobileCardTitle(row) : titleCol.kind === 'primary' ? <PrimaryCell title={titleCol.cell(row)} titleText={titleCol.primaryTitle?.(row)} secondary={titleCol.secondaryCell?.(row)} /> : titleCol.cell(row)}
              </RowOpenControl>
            ) : (
              mobileCardTitle ? mobileCardTitle(row) : titleCol.kind === 'primary' ? <PrimaryCell title={titleCol.cell(row)} titleText={titleCol.primaryTitle?.(row)} secondary={titleCol.secondaryCell?.(row)} /> : titleCol.cell(row)
            )}
            </LeadSlot>
          </div>
        </div>
        {rowExpander && <div className="shrink-0">{rowExpander(row)}</div>}
        {/* rowMenu ⋯ — top-right of the card, .touch-target for ≥44px on coarse pointer */}
        {hasMenu && menuItems.length > 0 && (
          <div className={cn('shrink-0', cardMenuCorner && 'absolute end-1 top-1')}>
            <RowMenu items={menuItems} onOpenChange={onRowMenuOpenChange} />
          </div>
        )}
        {actionCols.map((col) => {
          const content = col.cell(row);
          return content == null || content === false ? null : <div key={col.key} data-card-actions={col.key} className="shrink-0">{content}</div>;
        })}
      </div>

      {/* Remaining columns as a definition list. A cell that renders nothing for THIS row
          (null/undefined/false — e.g. a fact that only one record type carries) is left out of
          the card: a label with no value is noise, and a <dt> without its <dd> is invalid. */}
      {mobileCardDetails ? mobileCardDetails(row) : dlCols.length > 0 && (
        <dl className="grid grid-cols-2 gap-x-3 gap-y-2">
          {dlCols.map((col) => {
            const content = col.cell(row);
            if (isBlankCell(content)) return null;
            return (
              <div key={col.key} className="min-w-0">
                <dt className={cn('text-label font-normal text-muted-foreground', stripHiddenClasses(col.colClassName))}>
                  {col.header}
                </dt>
                <dd
                  className={cn(
                    // Table content wraps instead of hiding the end of an identity or label.
                    'min-w-0 break-words text-control text-foreground [&_.truncate]:block [&_.truncate]:break-words [&_.truncate]:overflow-visible [&_.truncate]:text-clip [&_.truncate]:whitespace-normal',
                    // ONE value alignment in cards: every value starts at the label
                    // column's x — money keeps its tabular figures but loses the
                    // desktop column's right alignment here (director fix).
                    isNumericColumn(col) && 'tabular tabular-nums',
                    col.align === 'center' && 'text-center',
                    stripHiddenClasses(col.colClassName),
                    // A cell whose desktop column stacks right-aligned (money cells
                    // render `flex-col items-end`) left-aligns its block on cards —
                    // unless the table opts in to one right edge (`cardValuesEnd`).
                    cardValuesEnd && isNumericColumn(col) ? 'text-right [&>div]:items-end' : '[&>div]:items-start',
                  )}
                >
                  {content}
                </dd>
              </div>
            );
          })}
        </dl>
      )}
      {rowDetail?.(row, true)}
      {/* The foot column as one bounded line under the card body (#3403): its own edge, off the
          card's centre, so the record's tap area stays the card and the cell's own control (a
          linked work-order number) stays clearly its own target. */}
      {footCol && !isBlankCell(footContent) && (
        <div data-card-foot={footCol.key} className="flex min-w-0 flex-wrap items-baseline gap-x-2 border-t border-border/70 pt-2">
          <span className="text-control font-semibold text-muted-foreground">{footCol.header}</span>
          <span className="min-w-0 text-control text-foreground">{footContent}</span>
        </div>
      )}
      </div>
    </li>
  );
}

const DataTableMobileCard = memo(DataTableMobileCardInner, mobileCardPropsEqual) as typeof DataTableMobileCardInner;

export interface DataTableMobileProps<Row> {
  columns: Column<Row>[];
  groupedRows: GroupedRowEntry<Row>[];
  collapsedGroups: Set<string>;
  groupToggle: (key: string, count: number) => React.ReactNode;
  groupHeader?: (label: string, rows: Row[]) => React.ReactNode;
  tableInstanceId: string;
  accessibleName?: string;
  onActivate?: (row: Row) => void;
  rowHref?: (row: Row) => string | undefined;
  rowLabel?: (row: Row) => string;
  accessibleRowLabel: (row: Row) => string | undefined;
  rowTarget?: (row: Row) => string | undefined;
  rowTestId?: (row: Row) => string | undefined;
  selectedKey?: string;
  rowMenu?: (row: Row) => RowMenuItem[] | undefined;
  onRowMenuOpenChange?: (open: boolean) => void;
  selection?: DataTableSelection<Row>;
  selectAllChecked: boolean | 'mixed';
  toggleAllRows: (checked: boolean) => void;
  selectionLabel: (row: Row, primaryColumn?: Column<Row>) => string;
  visibleSelectionIds: string[];
  state?: 'loading' | 'empty' | 'error';
  listStateNode: React.ReactNode;
  totals?: Array<{ key: string; label: React.ReactNode; values?: Record<string, React.ReactNode> }>;
  mobileCardTitle?: (row: Row) => React.ReactNode;
  mobileCardDetails?: (row: Row) => React.ReactNode;
  cardLines?: (row: Row) => CardLines;
  rowExpander?: (row: Row) => React.ReactNode;
  rowDetail?: (row: Row, card: boolean) => React.ReactNode;
  cardValuesEnd?: boolean;
  cardFootColumn?: string;
  /** Cards: pin the row menu in the card's top-right corner so it adds no height; the first line leaves room for it. Default off. */
  cardMenuCorner?: boolean;
}

export function DataTableMobile<Row>({
  columns,
  groupedRows,
  collapsedGroups,
  groupToggle,
  groupHeader,
  tableInstanceId,
  accessibleName,
  onActivate,
  rowHref,
  rowLabel,
  accessibleRowLabel,
  rowTarget,
  rowTestId,
  selectedKey,
  rowMenu,
  onRowMenuOpenChange,
  selection,
  selectAllChecked,
  toggleAllRows,
  selectionLabel,
  visibleSelectionIds,
  state,
  listStateNode,
  totals,
  mobileCardTitle,
  mobileCardDetails,
  cardLines,
  rowExpander,
  rowDetail,
  cardValuesEnd,
  cardFootColumn,
  cardMenuCorner,
}: DataTableMobileProps<Row>) {
  const { t, i18n } = useTranslation('projects');
  // Locale stamp for the list's own t()-built labels (select-all, activation aria-labels);
  // semantic column changes propagate through the `columns` identity comparison instead.
  const cardFingerprint = i18n.language;
  const live = useLiveRowProps({ onActivate, rowHref, rowMenu, accessibleRowLabel, selectionLabel });
  // Mount the first cards promptly, then retain every remaining card for search and assistive technology.
  const batchSize = 3;
  const visibleIds = groupedRows.flatMap((entry) => entry.type === 'data' && !(entry.group && collapsedGroups.has(entry.group)) ? [entry.modelRow.id] : []);
  const batchKey = JSON.stringify(groupedRows.flatMap((entry) => entry.type === 'data' ? [entry.modelRow.id] : []));
  const [rendered, setRendered] = React.useState({ key: batchKey, count: batchSize });
  const limit = rendered.key === batchKey ? rendered.count : batchSize;
  const complete = Boolean(state) || limit >= visibleIds.length;
  React.useEffect(() => {
    if (complete) return;
    const frame = requestAnimationFrame(() => {
      React.startTransition(() => setRendered({ key: batchKey, count: Math.min(limit + batchSize * 2, visibleIds.length) }));
    });
    return () => cancelAnimationFrame(frame);
  }, [batchKey, batchSize, complete, limit, visibleIds.length]);
  let shown = 0;

  return (
    /* ── Mobile card branch (<768px — only branch in the DOM) ─────────────
     * OD-W4-4 / AC-IXD-MOBILE-W4-C1: stacked record-card list.
     * Card anatomy (DESIGN.md tokens):
     *   - Container: bg-card, border, rounded-md (8px), p-4 (16px), gap-2 (8px) between cards
     *   - Title row: first column = activation <button> (rowLabel accessible name)
     *   - Field rows: <dl> grid — <dt> = column header (overline/label voice), <dd> = cell value
     *   - Numeric columns: tabular + text-right on <dd>
     *   - rowMenu ⋯: top-right corner of the card, .touch-target
     * Sorting is a desktop-density affordance — not reproduced on cards (sort headers not shown).
     * All columns render in the card (no hidden data) regardless of colClassName responsive-hide.
     *
     * AT scoping: at <768px this card branch is the ONLY structure rendered, so it
     * is fully AT-readable. No aria-hidden is needed (or wanted — it would hide the
     * sole row data from a mobile screen-reader user); the table branch simply isn't
     * in the DOM at this viewport.
     */
    <ul
      data-testid="dt-card-branch"
      data-dt-cards=""
      role="list"
      aria-label={accessibleName}
      aria-busy={complete ? undefined : true}
      className="divide-y divide-border/70"
    >
      {selection && !state && (!selection.selectAllAfterFirst || selection.selectedIds.size > 0) && <li className="flex items-center gap-2 border-b border-border/70 bg-secondary/30 px-4 py-2">
        <span onClick={(event) => event.stopPropagation()}>
          <Checkbox checked={selectAllChecked} onChange={toggleAllRows} label={t('table.selectAllRows', 'Select all rows')} labelledBy={`${tableInstanceId}-select-all`} disabled={visibleSelectionIds.length === 0} />
        </span>
        <span id={`${tableInstanceId}-select-all`} className="cursor-default select-none text-control text-muted-foreground" onClick={() => { if (visibleSelectionIds.length > 0) toggleAllRows(selectAllChecked !== true); }}>{t('table.selectAllRows', 'Select all rows')}</span>
      </li>}
      {state ? (
        <li className="p-0">{listStateNode}</li>
      ) : (
        groupedRows.map((entry, entryIndex) => {
          if (entry.type === 'heading' && !complete && shown >= limit) return null;
          if (entry.type === 'heading') return <li key={`group-${entry.label}-${entryIndex}`} className="flex min-h-[var(--table-row-min-height)] flex-nowrap items-center justify-between gap-x-3 [&>button]:min-w-0 [&>button]:overflow-hidden [&>button]:text-ellipsis [&>button]:text-left [&>*:last-child]:shrink-0 bg-secondary/40 px-[var(--table-cell-inset)] py-3 max-sm:py-2 text-control font-semibold text-foreground">{groupToggle(entry.label, entry.count)}{groupHeader?.(entry.label, entry.rows.map((modelRow) => modelRow.original))}</li>;
          if (entry.group && collapsedGroups.has(entry.group)) return null;
          if (shown++ >= limit) return null;
          const modelRow = entry.modelRow;
          return (
            <DataTableMobileCard
              key={modelRow.id}
              row={modelRow.original}
              rowId={modelRow.id}
              modelRow={modelRow}
              columns={columns}
              targetId={rowTarget?.(modelRow.original)}
              testId={rowTestId?.(modelRow.original)}
              selected={modelRow.id === selectedKey}
              isSelected={modelRow.getIsSelected()}
              accessibleRowLabel={live.accessibleRowLabel}
              onActivate={onActivate ? live.onActivate : undefined}
              rowHref={rowHref?.(modelRow.original)}
              canActivate={Boolean(onActivate && rowLabel)}
              rowMenu={rowMenu ? live.rowMenu : undefined}
              onRowMenuOpenChange={onRowMenuOpenChange}
              selection={selection}
              selectionLabel={live.selectionLabel}
              contentKey={rowContentKey(modelRow.original, { onActivate, rowHref, rowMenu, accessibleRowLabel, selectionLabel, rowTarget }, columns[0])}
              mobileCardTitle={mobileCardTitle}
              mobileCardDetails={mobileCardDetails}
              cardLines={cardLines}
              rowExpander={rowExpander}
              rowDetail={rowDetail}
              cardValuesEnd={cardValuesEnd}
              cardFootColumn={cardFootColumn}
              cardMenuCorner={cardMenuCorner}
              fingerprint={cardFingerprint}
            />
          );
        })
      )}
      {!state && totals?.map((total) => <li key={`total-${total.key}`} className="min-h-[var(--table-row-min-height)] border-t-[1.5px] border-border bg-secondary/40 px-[var(--table-cell-inset)] py-3 text-control font-semibold tabular">
        <dl className="grid grid-cols-[minmax(6.5rem,auto)_minmax(0,1fr)] gap-x-3 gap-y-1.5">
          {columns.map((column, index) => {
            const value = total.values && Object.prototype.hasOwnProperty.call(total.values, column.key)
              ? total.values[column.key]
              : index === 0 ? total.label : null;
            return value == null ? null : <React.Fragment key={column.key}><dt className="text-muted-foreground">{column.header}</dt><dd className={cn('min-w-0', isNumericColumn(column) && 'tabular tabular-nums', cardValuesEnd && isNumericColumn(column) && 'text-right')}>{value}</dd></React.Fragment>;
          })}
        </dl>
      </li>)}
    </ul>
  );
}
