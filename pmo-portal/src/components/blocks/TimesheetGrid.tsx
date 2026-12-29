import React from 'react';
import { cn } from '@/src/components/shadcn/cn';
import { Button } from '@/src/components/shadcn/button';
import { Badge } from '@/src/components/reui/badge';
import { Icon } from '@/src/components/blocks/Icon';
import { useTable, type ColumnDef } from '@tanstack/react-table';
import { DataGrid, dataGridFeatures, type DataGridFeatures } from '@/src/components/reui/data-grid/data-grid';
import { DataGridTable, DataGridTableFootRow, DataGridTableFootRowCell } from '@/src/components/reui/data-grid/data-grid-table';
import { computeTotals, type EditRow } from '@/src/lib/timesheet-edit';
import { useIsDesktop } from '@/src/hooks/useIsDesktop';
import { ProjectNameLink } from './ProjectNameLink';
import { useTranslation } from 'react-i18next';
import { formatNumberExact } from '@/src/lib/format';
import { TextArea, TextField } from '@/src/components/blocks/fields';

export interface TimesheetDay {
  /** Short weekday label, e.g. "Mon". */
  label: string;
  /** Day-of-month number, e.g. "2". */
  dateNum: string;
  /** Weekend day → quiet tint. */
  weekend: boolean;
  /** Long selected-day label for the phone day view, e.g. "Monday, 6 Jan" (VD-11). */
  longLabel?: string;
}

export interface TimesheetGridRow {
  id: string;
  project: string;
  code: string | null;
  /** Hours per day, parallel to `days` (length 7). */
  hours: number[];
  /** Owning project id — present only in read-only contexts; enables click-to-open (AC-JR-W1-08). */
  projectId?: string;
  /** Contractual title behind a short `project` label — hover + accessible description (#1325). */
  projectLegalName?: string;
  /** The work order this line is booked to, when it names one (read-only approval views). */
  workOrderLabel?: string;
  /** The work order's number and title separately, when known (SPK-leading rows, VD-08). */
  workOrderNumber?: string;
  workOrderTitle?: string;
  disciplineLabel?: string;
  workOrderId?: string | null;
  disciplineId?: string | null;
}

export interface TimesheetGridProps {
  days: TimesheetDay[];
  rows: TimesheetGridRow[];
  className?: string;
  /**
   * Editable mode (timesheet-entry FR-TSE-001): each cell becomes a labelled
   * numeric input, a per-row note input and a per-row delete control appear, and
   * totals derive from the edited (string) state. When false/omitted the grid is
   * the shipped read-only surface — byte-for-byte unchanged.
   */
  editable?: boolean;
  /** Per-row note text, keyed by row id (editable mode). */
  notes?: Record<string, string>;
  /**
   * Raw, as-typed cell strings keyed by row id (editable mode), length-7 each.
   * When present these are shown verbatim so in-progress values ("7.", a typed
   * "0", a leading blank) are preserved instead of round-tripping through a
   * numeric parse. Falls back to the numeric `rows[].hours` when absent.
   */
  rawHours?: Record<string, string[]>;
  /** "<rowId>:<dayIdx>" of cells that fail client validation (editable mode). */
  invalidCells?: Set<string>;
  /** Fired on each keystroke into an hour cell (rowId, dayIndex 0–6, raw string). */
  onCellChange?: (rowId: string, dayIndex: number, raw: string) => void;
  /** Fired on each keystroke into a row's note field. */
  onNoteChange?: (rowId: string, note: string) => void;
  /** Fired when a row's delete control is activated (page stages a ConfirmDialog). */
  onDeleteRow?: (rowId: string) => void;
  /** Omit the phone stack's week-total footer when the page already shows the week total beside its actions. */
  hideMobileWeekTotal?: boolean;
  /** Phone: the page draws "Add row" above the day strip, so the stack does not repeat it under the rows. */
  hideMobileAddRow?: boolean;
  renderAttribution?: (rowId: string) => React.ReactNode;
  renderDiscipline?: (rowId: string) => React.ReactNode;
  renderIdentity?: (rowId: string) => React.ReactNode;
  /** Editable mode: the row's edit control, drawn on one line with the note control under the row's identity. */
  renderRowTools?: (rowId: string) => React.ReactNode;
  /** Editable mode: shows the "Add row" trigger as the last row inside the grid. */
  onAddRow?: () => void;
  addRowLabel?: string;
  /** Editable mode: the row being added, drawn in the grid in place of the trigger. */
  draftRow?: TimesheetDraftRow | null;
  /** The empty-week line, drawn inside the grid under the day columns. */
  emptyContent?: React.ReactNode;
}

/** The new row's choices, each placed in its own grid cell (owner ruling 21 Dec 2026). */
export interface TimesheetDraftRow {
  /** Accessible name of the new row. */
  label: string;
  /** Project and SPK choices (the "SPK and project" cell). */
  project: React.ReactNode;
  /** Discipline choice (the "Discipline" cell). */
  discipline: React.ReactNode;
  /** Cancel and confirm actions (spanning the hour cells). */
  actions: React.ReactNode;
}

/**
 * Weekly hours grid (DESIGN.md `tsgrid`): project rows × 7 day cells, weekend
 * tinting, per-row + per-day + grand totals. In read-only mode cells are static
 * (a faint `primary` wash on filled cells, a centred dot on empty) and carry
 * per-cell `aria-label`s. In editable mode each cell is a labelled numeric input
 * (NFR-TSE-A11Y-001), a per-row note field and a delete control appear, and totals
 * track the edited values live via `computeTotals` (FR-TSE-012/013).
 *
 * Below 768px, a day strip selects the one visible cell per row. Desktop keeps
 * the weekly table. Only one responsive branch is in the DOM at a time.
 */
export const TimesheetGrid: React.FC<TimesheetGridProps> = ({
  days,
  rows,
  className,
  editable = false,
  notes,
  rawHours,
  invalidCells,
  onCellChange,
  onNoteChange,
  onDeleteRow,
  hideMobileWeekTotal = false,
  hideMobileAddRow = false,
  renderAttribution,
  renderDiscipline,
  renderIdentity,
  renderRowTools,
  onAddRow,
  addRowLabel,
  draftRow,
  emptyContent,
}) => {
  const isDesktop = useIsDesktop();

  // Read-only totals: the shipped numeric reduce. Editable totals: derive from
  // the (string) edited state via the pure, memo-friendly computeTotals selector.
  const editTotals = React.useMemo(() => {
    if (!editable) return null;
    const editRows: EditRow[] = rows.map((r) => ({
      project_id: r.id,
      project: r.project,
      code: r.code,
      hours: r.hours.map((h) => String(h)),
      note: notes?.[r.id] ?? '',
    }));
    return computeTotals(editRows);
  }, [editable, rows, notes]);

  const dailyTotals = editTotals
    ? editTotals.perDay
    : days.map((_, i) => rows.reduce((sum, r) => sum + (r.hours[i] ?? 0), 0));
  const grandTotal = editTotals
    ? editTotals.weekly
    : dailyTotals.reduce((a, b) => a + b, 0);

  // Render only the phone or desktop layout.
  if (!isDesktop) {
    return (
      <MobileTimesheetStack
        days={days}
        rows={rows}
        className={className}
        editable={editable}
        notes={notes}
        rawHours={rawHours}
        invalidCells={invalidCells}
        editTotals={editTotals}
        grandTotal={grandTotal}
        dailyTotals={dailyTotals}
        hideWeekTotal={hideMobileWeekTotal}
        hideAddRow={hideMobileAddRow}
        onCellChange={onCellChange}
        onNoteChange={onNoteChange}
        onDeleteRow={onDeleteRow}
        renderAttribution={renderAttribution}
        renderDiscipline={renderDiscipline}
        renderIdentity={renderIdentity}
        renderRowTools={renderRowTools}
        onAddRow={onAddRow}
        addRowLabel={addRowLabel}
        draftRow={draftRow}
        emptyContent={emptyContent}
      />
    );
  }

  return (
    <DesktopTimesheetGrid
      days={days}
      rows={rows}
      className={className}
      editable={editable}
      notes={notes}
      rawHours={rawHours}
      invalidCells={invalidCells}
      editTotals={editTotals}
      grandTotal={grandTotal}
      dailyTotals={dailyTotals}
      onCellChange={onCellChange}
      onNoteChange={onNoteChange}
      onDeleteRow={onDeleteRow}
      renderAttribution={renderAttribution}
      renderDiscipline={renderDiscipline}
      renderIdentity={renderIdentity}
      renderRowTools={renderRowTools}
      onAddRow={onAddRow}
      addRowLabel={addRowLabel}
      draftRow={draftRow}
      emptyContent={emptyContent}
    />
  );
};

/** The new row's id inside the grid data, and the DOM id of its row on desktop and phone. */
const NEW_ROW_ID = '__timesheet-new-row__';
export const NEW_ROW_DOM_ID = 'timesheets-new-row';

/** VD-13: the weekend tint is the cell surface itself (th, body td and tfoot td). The `!` keeps it over the header surface. */
const weekendColumn = (weekend: boolean) => (weekend ? 'weekend bg-secondary/60!' : undefined);

type GridBodyProps = Omit<TimesheetGridProps, 'hideMobileWeekTotal' | 'editable'> & {
  editable: boolean;
  editTotals: ReturnType<typeof computeTotals> | null;
  grandTotal: number;
  dailyTotals: number[];
};

/**
 * Desktop week on the ReUI data grid at the full content width (owner ruling 21 Dec 2026).
 * The empty line, the "Add row" trigger and the draft row all sit inside the grid body, after
 * the existing rows, so adding a row never moves the table down.
 */
const DesktopTimesheetGrid: React.FC<GridBodyProps> = ({
  days, rows, className, editable, notes, rawHours, invalidCells, editTotals, grandTotal, dailyTotals,
  onCellChange, onNoteChange, onDeleteRow, renderAttribution, renderDiscipline, renderIdentity, renderRowTools,
  onAddRow, addRowLabel, draftRow, emptyContent,
}) => {
  const { t } = useTranslation();
  const rowTotals = new Map(rows.map((r, i) => [r.id, editTotals ? editTotals.perRow[i] : r.hours.reduce((a, b) => a + b, 0)]));

  /** VD-07: an assigned discipline is a secondary badge; an unassigned one is muted words, never "—". */
  const disciplineCell = (label: string | undefined) => label ? (
    <Badge variant="secondary">{label}</Badge>
  ) : (
    <span className="text-control text-muted-foreground">{t('timesheets:noDiscipline', 'No discipline')}</span>
  );

  const projectCell = (r: TimesheetGridRow) => editable ? (
    // Desktop keeps identity and notes together; deletion has a trailing action column (VD-08).
    <div className="min-w-0 whitespace-normal">
      {renderIdentity && <span id={`ts-identity-${encodeURIComponent(r.id)}`} className="sr-only">{renderIdentity(r.id)}</span>}
      {renderAttribution ? renderAttribution(r.id) : (
        <>
          <div className="break-words text-control font-medium" title={r.projectLegalName ?? r.project}>
            {r.project}
          </div>
          {r.code && (
            <div className="min-w-0">
              <span className="record-id">{r.code}</span>
            </div>
          )}
          {r.workOrderLabel && <div className="break-words text-control text-muted-foreground">{r.workOrderLabel}</div>}
        </>
      )}
      {/* AC-W6-IXD-NOTE (B-4): an empty note is a quiet "+ Note" button; content shows expanded. */}
      <RowTools rowId={r.id} project={r.project} note={notes?.[r.id] ?? ''} onNoteChange={onNoteChange} renderRowTools={renderRowTools} />
    </div>
  ) : (
    // Read-only: the project name links to /projects/:id when projectId is present (AC-JR-W1-08).
    <div className="min-w-0 whitespace-normal">
      {r.workOrderTitle ? (
        <>
          <div className="break-words text-control font-medium text-foreground">{r.workOrderTitle}</div>
          <div title={r.projectLegalName} className="break-words text-label text-muted-foreground">{[r.workOrderNumber, r.code, r.project].filter(Boolean).join(' · ')}</div>
        </>
      ) : (
        <>
          <ProjectNameLink
            projectId={r.projectId}
            name={r.project}
            legalName={r.projectLegalName}
            className="break-words text-control font-medium"
          />
          {r.code && (
            <div className="min-w-0">
              <span className="record-id">{r.code}</span>
            </div>
          )}
          {r.workOrderLabel && <div className="break-words text-control text-muted-foreground">{r.workOrderLabel}</div>}
        </>
      )}
    </div>
  );

  const hourCell = (r: TimesheetGridRow, d: TimesheetDay, i: number) => {
    const h = r.hours[i] ?? 0;
    if (editable) {
      const invalid = invalidCells?.has(`${r.id}:${i}`) ?? false;
      // Prefer the raw as-typed string so in-progress values survive.
      const raw = rawHours?.[r.id]?.[i];
      const value = raw !== undefined ? raw : h === 0 ? '' : formatNumberExact(h);
      return (
        <div className="flex flex-col items-center">
          {renderIdentity && <span id={`ts-hours-${encodeURIComponent(r.id)}-${i}`} className="sr-only">{d.label} {t('timesheets:hoursUnit', 'hours')}</span>}
          <TextField
            aria-labelledby={renderIdentity ? `ts-identity-${encodeURIComponent(r.id)} ts-hours-${encodeURIComponent(r.id)}-${i}` : undefined}
            label=""
            hideLabel
            fullWidth
            aria-label={t('timesheets.hoursCell', '{{project}}, {{day}} hours', { project: r.project, day: d.label })}
            aria-invalid={invalid || undefined}
            value={value}
            onChange={(next) => onCellChange?.(r.id, i, next)}
            inputMode="decimal"
            autoComplete="off"
            className={cn(
              'touch-target mx-auto block max-w-[64px] text-center tabular',
              invalid ? 'border-destructive' : 'border-border',
            )}
          />
          {invalid && (
            <span role="alert" className="mt-0.5 block whitespace-nowrap text-center text-control leading-tight text-destructive-text">
              {t('timesheets.invalidHours', '0–24 only')}
            </span>
          )}
        </div>
      );
    }
    const filled = h > 0;
    return (
      <div
        role="group"
        aria-label={t('timesheets.hoursCell', '{{project}}, {{day}} hours', { project: [r.project, r.workOrderLabel || r.workOrderId || t('timesheets:identityProjectLevel', 'Project level'), r.disciplineLabel || r.disciplineId || t('timesheets:identityNoDiscipline', 'No discipline')].join(', '), day: d.label })}
        className={cn(
          'mx-auto grid h-9 min-w-[44px] place-items-center rounded-md text-control tabular',
          filled ? 'font-semibold text-foreground' : 'text-muted-foreground/45'
        )}
      >
        {filled ? formatNumberExact(h) : '·'}
      </div>
    );
  };

  const totalCell = (r: TimesheetGridRow) => {
    const rowTotal = rowTotals.get(r.id) ?? 0;
    return (
      <span data-testid={`tsgrid-row-total-${r.id}`} className="text-sm font-semibold tabular text-foreground">
        {rowTotal > 0 ? formatNumberExact(rowTotal) : '·'}
      </span>
    );
  };
  const deleteCell = (r: TimesheetGridRow) => (
    <Button
      type="button"
      className="touch-target"
      variant="ghost"
      size="icon"
      aria-label={t('timesheets.deleteProjectRow', 'Delete {{project}} row', { project: r.project })}
      onClick={() => onDeleteRow?.(r.id)}
    >
      <Icon name="trash" />
    </Button>
  );

  // flexRender treats a cell function as a component type: a new function each render would
  // remount the cell and drop the focus of the hour field being typed in. The column
  // definitions stay stable and read this render's renderers through a ref.
  const renderers = React.useRef({ projectCell, hourCell, totalCell, deleteCell, discipline: (r: TimesheetGridRow) => renderDiscipline?.(r.id) ?? disciplineCell(r.disciplineLabel) });
  renderers.current = { projectCell, hourCell, totalCell, deleteCell, discipline: (r: TimesheetGridRow) => renderDiscipline?.(r.id) ?? disciplineCell(r.disciplineLabel) };
  // The new row is a real grid row (owner ruling 21 Dec 2026): its choices sit in the project and
  // discipline cells, its hour cells line up with the day columns, and its actions use the last cell.
  if (editable && draftRow) {
    const live = renderers.current;
    const isDraft = (r: TimesheetGridRow) => r.id === NEW_ROW_ID;
    renderers.current = {
      projectCell: (r) => isDraft(r) ? <div className="grid min-w-0 gap-2 whitespace-normal">{draftRow.project}</div> : live.projectCell(r),
      discipline: (r) => isDraft(r) ? <div className="min-w-0 whitespace-normal">{draftRow.discipline}</div> : live.discipline(r),
      hourCell: (r, d, i) => isDraft(r)
        ? <div aria-hidden="true" className="mx-auto h-9 max-w-[64px] rounded-md border border-dashed border-border" />
        : live.hourCell(r, d, i),
      totalCell: (r) => isDraft(r) ? <span aria-hidden="true" className="text-sm text-muted-foreground">·</span> : live.totalCell(r),
      deleteCell: (r) => isDraft(r) ? <div className="flex flex-col items-center gap-1">{draftRow.actions}</div> : live.deleteCell(r),
    };
  }

  const projectTitle = t('timesheets:projectColumn', 'Work order and project');
  const disciplineTitle = t('workOrderCost:discipline', 'Discipline');
  const totalTitle = t('timesheets:totalColumn', 'Total (hours)');
  const deleteTitle = t('timesheets:deleteColumn', 'Delete row');
  // Callers may pass an equal `days` array with a new identity each render; key the columns on its content.
  const daysKey = JSON.stringify(days);
  const stableDays = React.useMemo(() => JSON.parse(daysKey) as TimesheetDay[], [daysKey]);
  const columns = React.useMemo<ColumnDef<DataGridFeatures, TimesheetGridRow>[]>(() => {
    const column = (
      id: string, title: string, size: number, header: React.ReactNode,
      cell: (r: TimesheetGridRow) => React.ReactNode, extraClass?: string, fill = false,
    ): ColumnDef<DataGridFeatures, TimesheetGridRow> => ({
      id, size, enableSorting: false, enableResizing: false,
      meta: {
        headerTitle: title, headerMenu: false,
        headerClassName: cn('whitespace-normal', extraClass),
        cellClassName: cn('align-top', extraClass),
        ...(fill ? { fillWidth: true } : {}),
      },
      header: () => header,
      cell: ({ row }) => cell(row.original),
    });
    return [
      column('project', projectTitle, 260, projectTitle, (r) => renderers.current.projectCell(r), undefined, true),
      column('discipline', disciplineTitle, 210, disciplineTitle, (r) => renderers.current.discipline(r)),
      ...stableDays.map((d, i) => column(`day-${i}`, `${d.label} ${d.dateNum}`, 72, (
        <span className="flex flex-col items-center justify-center whitespace-nowrap px-1" style={{ minHeight: 38 }}>
          {d.label}
          <span className="mt-0.5 block text-control font-normal tabular text-muted-foreground">{d.dateNum}</span>
        </span>
      ), (r) => renderers.current.hourCell(r, d, i), cn('text-center', weekendColumn(d.weekend)))),
      column('total', totalTitle, 84, totalTitle, (r) => renderers.current.totalCell(r), 'text-center'),
      ...(editable ? [column('delete', deleteTitle, 56, <span className="sr-only">{deleteTitle}</span>, (r) => renderers.current.deleteCell(r), 'text-center')] : []),
    ];
  }, [stableDays, editable, projectTitle, disciplineTitle, totalTitle, deleteTitle]);

  const data = React.useMemo(() => editable && draftRow
    ? [...rows, { id: NEW_ROW_ID, project: draftRow.label, code: null, hours: [0, 0, 0, 0, 0, 0, 0] }]
    : rows, [editable, draftRow, rows]);
  const table = useTable<DataGridFeatures, TimesheetGridRow>({
    features: dataGridFeatures,
    data,
    columns,
    getRowId: (r) => r.id,
    manualSorting: true,
    manualPagination: true,
    state: { pagination: { pageIndex: 0, pageSize: Math.max(data.length, 1) } },
  });

  const columnCount = columns.length;
  // An empty week carries its own add-row button in the empty line, so no second trigger follows it.
  const appendRow = editable && (draftRow || (rows.length === 0 && emptyContent)) ? null : editable && onAddRow ? (
    <tr data-testid="timesheets-add-project-control">
      <td className="border-t border-border p-1" colSpan={columnCount}>
        <Button type="button" variant="ghost" className="touch-target justify-start text-muted-foreground" onClick={onAddRow}>
          <Icon name="plus" aria-hidden />
          {addRowLabel ?? t('timesheets:addRow', 'Add row')}
        </Button>
      </td>
    </tr>
  ) : null;

  const footer = (
    <DataGridTableFootRow>
      <DataGridTableFootRowCell>
        <span className="text-control font-semibold text-muted-foreground">{t('timesheets:dailyTotal', 'Daily total (hours)')}</span>
      </DataGridTableFootRowCell>
      <DataGridTableFootRowCell />
      {dailyTotals.map((total, i) => (
        <DataGridTableFootRowCell key={i} className={cn('text-center', weekendColumn(days[i]?.weekend ?? false))}>
          <span data-testid={`tsgrid-daily-total-${i}`} className="text-sm font-semibold tabular text-foreground">{formatNumberExact(total)}</span>
        </DataGridTableFootRowCell>
      ))}
      <DataGridTableFootRowCell className="text-center">
        <span data-testid="tsgrid-grand-total" className="text-sm font-bold tabular text-foreground">{formatNumberExact(grandTotal)}</span>
      </DataGridTableFootRowCell>
      {editable && <DataGridTableFootRowCell />}
    </DataGridTableFootRow>
  );

  return (
    <div className={cn('relative w-full', className)} data-testid="tsgrid-table">
      <div data-testid="tsgrid-scroll" className="w-full overflow-x-auto">
        <DataGrid
          table={table}
          recordCount={data.length}
          getRowDomId={(r) => (r.id === NEW_ROW_ID ? NEW_ROW_DOM_ID : undefined)}
          tableLabel={t('timesheets.title', 'Timesheets')}
          emptyMessage={emptyContent ?? ' '}
          appendRow={appendRow}
          tableLayout={{ headerBackground: true, headerBorder: true, rowBorder: true, footerBackground: true, width: 'fixed' }}
          tableClassNames={{ base: 'min-w-[760px]' }}
        >
          {/* The grid draws its lines in the current text colour unless told; they take the border colour here. */}
          <div className="w-full [&_td]:border-border [&_th]:border-border [&_tr]:border-border"><DataGridTable footerContent={footer} /></div>
        </DataGrid>
      </div>
      {/* Decorative right-edge overlay kept for layout parity (aria-hidden + pointer-events-none). */}
      <div data-testid="tsgrid-fade" aria-hidden="true" className="pointer-events-none absolute right-0 top-0 h-full w-0" />
    </div>
  );
};

// Phone layout: one selected day across all rows, with the week totals retained.

interface MobileTimesheetStackProps {
  days: TimesheetDay[];
  rows: TimesheetGridRow[];
  className?: string;
  editable: boolean;
  notes?: Record<string, string>;
  rawHours?: Record<string, string[]>;
  invalidCells?: Set<string>;
  editTotals: ReturnType<typeof computeTotals> | null;
  grandTotal: number;
  dailyTotals: number[];
  hideWeekTotal?: boolean;
  hideAddRow?: boolean;
  onCellChange?: (rowId: string, dayIndex: number, raw: string) => void;
  onNoteChange?: (rowId: string, note: string) => void;
  onDeleteRow?: (rowId: string) => void;
  renderAttribution?: (rowId: string) => React.ReactNode;
  renderDiscipline?: (rowId: string) => React.ReactNode;
  renderIdentity?: (rowId: string) => React.ReactNode;
  renderRowTools?: (rowId: string) => React.ReactNode;
  onAddRow?: () => void;
  addRowLabel?: string;
  draftRow?: TimesheetDraftRow | null;
  emptyContent?: React.ReactNode;
}

const MobileTimesheetStack: React.FC<MobileTimesheetStackProps> = ({
  days,
  rows,
  className,
  editable,
  notes,
  rawHours,
  invalidCells,
  editTotals,
  grandTotal,
  dailyTotals,
  hideWeekTotal = false,
  hideAddRow = false,
  onCellChange,
  onNoteChange,
  onDeleteRow,
  renderAttribution,
  renderDiscipline,
  renderIdentity,
  renderRowTools,
  onAddRow,
  addRowLabel,
  draftRow,
  emptyContent,
}) => {
  const { t } = useTranslation();
  const [selectedDay, setSelectedDay] = React.useState(0);
  const day = days[selectedDay];
  // VD-11: the selected day is named once, under the strip, with its total and the unit —
  // no per-card day prefix repeating it beside every input.
  const selectedDayLabel = day ? (day.longLabel ?? `${day.label} ${day.dateNum}`) : '';
  const selectedDayTotal = dailyTotals[selectedDay] ?? 0;
  return (
    <div data-testid="tsgrid-mobile" className={cn('grid gap-3', className)}>
      <div className="grid grid-cols-7 gap-0.5 px-1 py-2" role="group" aria-label={t('timesheets:dayStrip', 'Select a day')}>
        {days.map((d, i) => (
          // VD-01: the selected tile is a card with a foreground border — the page's ONE
          // primary fill stays the submit button. Zero-hour days read "·", never a bare 0.
          <button key={i} type="button" data-testid={`tsgrid-day-${i}`} aria-pressed={selectedDay === i}
            onClick={() => setSelectedDay(i)}
            className={cn('min-h-11 min-w-0 rounded-md border px-0.5 py-1 text-center text-xs focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring', selectedDay === i ? 'border-foreground bg-card font-semibold text-foreground' : 'border-border bg-card text-muted-foreground', d.weekend && selectedDay !== i && 'bg-secondary/60')}>
            <span className="block truncate">{d.label}</span>
            <span className="block tabular">{d.dateNum}</span>
            <span data-testid={`tsgrid-daily-total-${i}`} className="block font-semibold tabular">{(dailyTotals[i] ?? 0) > 0 ? formatNumberExact(dailyTotals[i] ?? 0) : '·'}</span>
          </button>
        ))}
      </div>
      {/* VD-11: selected-day summary below the strip. */}
      <div data-testid="tsgrid-selected-day-summary" className="px-3.5 py-2 text-control font-semibold text-foreground">
        {selectedDayLabel} · {formatNumberExact(selectedDayTotal)} {t('timesheets:hoursUnit', 'hours')}
      </div>
      {rows.map((r, rowIdx) => {
        const rowTotal = editTotals
          ? editTotals.perRow[rowIdx]
          : r.hours.reduce((a, b) => a + b, 0);
        const i = selectedDay;
        const h = r.hours[i] ?? 0;
        const invalid = editable && (invalidCells?.has(`${r.id}:${i}`) ?? false);
        const raw = rawHours?.[r.id]?.[i];
        const value = raw !== undefined ? raw : h === 0 ? '' : formatNumberExact(h);

        // VD-02: a compact two-column card — attribution, discipline and the week total on the
        // left; the selected-day hour input (with the unit INSIDE it) and Delete on the right.
        return (
          <div key={r.id} data-testid={`tsgrid-row-${r.id}`} className="rounded-card border border-border bg-card px-3.5 py-3">
            <div className="flex items-start gap-3">
              <div className="min-w-0 flex-1">
                {editable && renderIdentity && <span id={`ts-identity-${encodeURIComponent(r.id)}`} className="sr-only">{renderIdentity(r.id)}</span>}
                {renderAttribution ? renderAttribution(r.id) : !editable && r.workOrderTitle ? (
                  <>
                    <div className="break-words text-control font-medium text-foreground">{r.workOrderTitle}</div>
                    <div title={r.projectLegalName} className="break-words text-label text-muted-foreground">{[r.workOrderNumber, r.code, r.project].filter(Boolean).join(' · ')}</div>
                  </>
                ) : (
                  <>
                    {editable ? (
                      // Editable mobile: plain text (no link while editing)
                      <div className="break-words text-control font-medium text-foreground" title={r.projectLegalName ?? r.project}>
                        {r.project}
                      </div>
                    ) : (
                      // Read-only mobile: link to project detail when projectId present (AC-JR-W1-08)
                      <ProjectNameLink
                        projectId={r.projectId}
                        name={r.project}
                        legalName={r.projectLegalName}
                        className="break-words text-control font-medium"
                      />
                    )}
                    {r.code && (
                      <div className="min-w-0">
                        <span className="record-id">{r.code}</span>
                      </div>
                    )}
                    {r.workOrderLabel && (
                      <div className="break-words text-control text-muted-foreground">
                        {r.workOrderLabel}
                      </div>
                    )}
                  </>
                )}
                {/* VD-07: discipline inline with the row total — a badge when set, muted words when not. */}
                <div className="mt-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 [&>span:not(:last-child)]:text-label">
                  {renderDiscipline
                    ? renderDiscipline(r.id)
                    : r.disciplineLabel
                      ? <Badge variant="secondary">{r.disciplineLabel}</Badge>
                      : <span className="text-control text-muted-foreground">{t('timesheets:noDiscipline', 'No discipline')}</span>}
                  <span data-testid={`tsgrid-row-total-${r.id}`} className="text-label font-normal tabular text-muted-foreground">
                    {t('timesheets:rowWeekTotal', 'This week {{hours}} hours', { hours: formatNumberExact(rowTotal) })}
                  </span>
                </div>
                {/* The edit control and the note sit on one line (editable only). */}
                {editable && (
                  <RowTools rowId={r.id} project={r.project} note={notes?.[r.id] ?? ''} onNoteChange={onNoteChange} renderRowTools={renderRowTools} />
                )}
              </div>
              <div className="w-28 shrink-0">
                {/* The selected day retains the same row and day identity as the weekly grid. */}
                {renderIdentity && <span id={`ts-hours-${encodeURIComponent(r.id)}-${i}`} className="sr-only">{day?.label} {t('timesheets:hoursUnit', 'hours')}</span>}
                {editable ? (
                  <div className="relative">
                    <TextField
                      aria-labelledby={renderIdentity ? `ts-identity-${encodeURIComponent(r.id)} ts-hours-${encodeURIComponent(r.id)}-${i}` : undefined}
                      label=""
                      hideLabel
                      fullWidth
                      aria-label={t('timesheets.hoursCell', '{{project}}, {{day}} hours', { project: r.project, day: day?.label })}
                      aria-invalid={invalid || undefined}
                      value={value}
                      onChange={(next) => onCellChange?.(r.id, i, next)}
                      inputMode="decimal"
                      autoComplete="off"
                      className={cn(
                        'touch-target h-11 block w-full tabular text-right text-base',
                        invalid ? 'border-destructive pr-12' : 'border-border pr-12',
                      )}
                    />
                    {/* VD-11: the read-only unit suffix sits inside the input shell, at its trailing end. */}
                    <span data-testid="tsgrid-input-unit" aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-control text-muted-foreground">
                      {t('timesheets:hoursUnit', 'hours')}
                    </span>
                  </div>
                ) : (
                  <div
                    role="group"
                    aria-label={t('timesheets.hoursCell', '{{project}}, {{day}} hours', { project: [r.project, r.workOrderLabel || r.workOrderId || t('timesheets:identityProjectLevel', 'Project level'), r.disciplineLabel || r.disciplineId || t('timesheets:identityNoDiscipline', 'No discipline')].join(', '), day: day?.label })}
                    className="flex min-h-11 items-start justify-end text-control tabular text-foreground"
                  >
                    {h > 0 ? <span className="font-semibold">{formatNumberExact(h)} <span className="font-normal text-muted-foreground">{t('timesheets:hoursUnit', 'hours')}</span></span> : <span className="text-muted-foreground/45">·</span>}
                  </div>
                )}
                {invalid && (
                  <span
                    role="alert"
                    className="mt-0.5 block text-control leading-tight text-destructive-text"
                  >
                    {t('timesheets.invalidHours', '0–24 only')}
                  </span>
                )}
                {editable && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="touch-target mt-1 w-full justify-center text-foreground"
                    aria-label={t('timesheets.deleteProjectRow', 'Delete {{project}} row', { project: r.project })}
                    onClick={() => onDeleteRow?.(r.id)}
                  >
                    <Icon name="trash" aria-hidden />
                    {t('timesheets:deleteRowLabel', 'Delete')}
                  </Button>
                )}
              </div>
            </div>
          </div>
        );
      })}

      {rows.length === 0 && !(editable && draftRow) && emptyContent}
      {editable && draftRow ? (
        <div id={NEW_ROW_DOM_ID} role="group" aria-label={draftRow.label} className="grid gap-3 px-3.5 py-3">
          {draftRow.project}
          {draftRow.discipline}
          <div className="flex flex-wrap justify-end gap-2">{draftRow.actions}</div>
        </div>
      ) : editable && onAddRow && !hideAddRow && !(rows.length === 0 && emptyContent) ? (
        <div data-testid="timesheets-add-project-control" className="px-1 py-1">
          <Button type="button" variant="ghost" className="touch-target justify-start text-muted-foreground" onClick={onAddRow}>
            <Icon name="plus" aria-hidden />
            {addRowLabel ?? t('timesheets:addRow', 'Add row')}
          </Button>
        </div>
      ) : null}

      {/* Grand total footer */}
      {!hideWeekTotal && <div className="flex items-center justify-between rounded-card border border-border bg-secondary/40 px-3.5 py-3">
        <span className="text-control font-semibold text-muted-foreground">
          {t('timesheets.weekTotal', 'Week total')}
        </span>
        <span
          data-testid="tsgrid-grand-total"
          className="text-sm font-bold tabular text-foreground"
        >
          {formatNumberExact(grandTotal)}
        </span>
      </div>}
    </div>
  );
};

/** The row's edit control (when the page gives one) and its note, side by side. */
const RowTools: React.FC<{
  rowId: string;
  project: string;
  note: string;
  onNoteChange?: (rowId: string, note: string) => void;
  renderRowTools?: (rowId: string) => React.ReactNode;
}> = ({ rowId, project, note, onNoteChange, renderRowTools }) => (
  <div data-testid={`tsgrid-row-tools-${rowId}`} className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5">
    {renderRowTools?.(rowId)}
    <NoteCell rowId={rowId} project={project} value={note} onNoteChange={onNoteChange} />
  </div>
);

/**
 * AC-W6-IXD-NOTE (B-4): the demoted per-row note cell.
 * - Collapsed (default, empty note): a quiet, real labelled `<button>` "+ Note"
 *   (`Add note to <project>`, `.touch-target`, keyboard-operable). Clicking it
 *   reveals the textarea and moves focus to it.
 * - Expanded (note has content OR the user clicked "+ Note"): the two-line textarea, demoted
 *   to a single bottom hairline (`border-0 border-b border-border bg-transparent
 *   rounded-none`) so it reads quieter than the bordered hour cells. Existing note
 *   content is always rendered expanded on mount, wraps into two lines, and keeps
 *   its full value in the title — content is never hidden.
 */
const NoteCell: React.FC<{
  rowId: string;
  project: string;
  value: string;
  onNoteChange?: (rowId: string, note: string) => void;
}> = ({ rowId, project, value, onNoteChange }) => {
  const { t } = useTranslation();
  const hasContent = value.trim().length > 0;
  const [expanded, setExpanded] = React.useState(hasContent);
  const noteRef = React.useRef<HTMLTextAreaElement>(null);
  // Tracks a user-driven expand (the "+ Note" click) so we focus the field only then,
  // never when content-driven expansion happens on mount/hydration.
  const focusOnExpand = React.useRef(false);

  // Existing content always shows expanded (the always-editable invariant) even if
  // the parent later hydrates a note into a row that started empty.
  React.useEffect(() => {
    if (hasContent) setExpanded(true);
  }, [hasContent]);

  // The note grows with its text so a long note is read whole, never cut mid-word.
  React.useLayoutEffect(() => {
    const el = noteRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [value, expanded]);

  // After the textarea mounts from a user "+ Note" click, move focus to it.
  React.useLayoutEffect(() => {
    if (expanded && focusOnExpand.current) {
      noteRef.current?.focus();
      focusOnExpand.current = false;
    }
  }, [expanded]);

  if (!expanded) {
    return (
      <button
        type="button"
        aria-label={t('timesheets.addNoteForProject', 'Add note to {{project}}', { project })}
        onClick={() => {
          focusOnExpand.current = true;
          setExpanded(true);
        }}
        className="touch-target inline-flex min-h-6 items-center gap-1 text-control text-muted-foreground hover:text-foreground max-sm:min-h-11 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        <Icon name="plus" className="size-3" />
        {t('timesheets.note', 'Note')}
      </button>
    );
  }

  return (
    <div className="group flex min-w-0 flex-1 basis-32 items-baseline gap-1.5">
    <span className="shrink-0 text-control text-muted-foreground">{t('timesheets.note', 'Note')}:</span>
    {/* The text at rest is placed from the box of the field, so the label's length in either language never matters (#2440). */}
    <div className="relative min-w-0 flex-1">
    <span aria-hidden="true" title={value} className="pointer-events-none absolute inset-y-0 start-0 end-0 truncate py-0.5 text-control leading-5 text-foreground group-focus-within:hidden max-sm:line-clamp-2 max-sm:whitespace-normal">{value}</span>
    <TextArea
      ref={noteRef}
      rows={1}
      wrap="off"
      label=""
      hideLabel
      unstyled
      // #2092 (WIG, Forms): free-text note, never an identity field — no browser saved-value dropdown.
      autoComplete="off"
      aria-label={t('timesheets.noteForProject', '{{project}} note', { project })}
      placeholder={t('timesheets.addNotePlaceholder', 'Add a note')}
      title={value}
      value={value}
      onChange={(next) => onNoteChange?.(rowId, next)}
      // Demoted to a single bottom hairline (Single-Border Rule) so the note reads
      // quieter than the bordered hour cells; touch-target keeps a ≥44px hit-area.
      className="min-h-6 w-full resize-none overflow-hidden whitespace-nowrap max-sm:min-h-10 not-focus:text-transparent rounded-none border-0 border-b border-border bg-transparent px-0 py-0.5 text-control leading-5 text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:border-ring"
    />
    </div>
    </div>
  );
};
