import React from 'react';
import { cn } from '@/src/components/shadcn/cn';
import { Button } from '@/src/components/shadcn/button';
import { Icon } from '@/src/components/blocks/Icon';
import { DataTable, type Column } from '@/src/components/templates/table/DataTable';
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
  renderAttribution?: (rowId: string) => React.ReactNode;
  renderDiscipline?: (rowId: string) => React.ReactNode;
  renderIdentity?: (rowId: string) => React.ReactNode;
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
  renderAttribution,
  renderDiscipline,
  renderIdentity,
}) => {
  const { t } = useTranslation();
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
        onCellChange={onCellChange}
        onNoteChange={onNoteChange}
        onDeleteRow={onDeleteRow}
        renderAttribution={renderAttribution}
        renderDiscipline={renderDiscipline}
        renderIdentity={renderIdentity}
      />
    );
  }

  const rowTotals = new Map(rows.map((r, i) => [r.id, editTotals ? editTotals.perRow[i] : r.hours.reduce((a, b) => a + b, 0)]));

  // Weekend tint lives INSIDE the cell (cn does not merge classes, so a column class cannot reliably
  // override the table's own header/cell backgrounds).
  const tint = (weekend: boolean | undefined) => cn('-mx-3 -my-2 flex flex-col items-center justify-center whitespace-nowrap px-1', weekend && 'bg-secondary/60');

  const columns: Column<TimesheetGridRow>[] = [
    {
      key: 'project',
      header: t('timesheets.projectColumn', 'Project'),
      kind: 'text',
      stickyLeft: true,
      size: 200,
      minSize: 140,
      cell: (r) => editable ? (
        // Desktop keeps identity and notes together; deletion has a trailing action column.
        // The phone card retains its always-visible delete control in the header.
        <div className="flex min-w-0 items-start gap-2">
          <div className="min-w-0 flex-1">
            {renderIdentity && <span id={`ts-identity-${encodeURIComponent(r.id)}`} className="sr-only">{renderIdentity(r.id)}</span>}
            <div className="break-words text-control font-medium" title={r.projectLegalName ?? r.project}>
              {r.project}
            </div>
            {r.code && (
              <div className="min-w-0">
                <span className="record-id">{r.code}</span>
              </div>
            )}
            {!renderAttribution && r.workOrderLabel && <div className="break-words text-control text-muted-foreground">{r.workOrderLabel}</div>}
            {renderAttribution?.(r.id)}
            {/* AC-W6-IXD-NOTE (B-4): demote the per-row note. Collapse-on-demand —
                an empty note is a quiet "+ Note" button; existing content renders
                expanded so content is never hidden. */}
            <NoteCell
              rowId={r.id}
              project={r.project}
              value={notes?.[r.id] ?? ''}
              onNoteChange={onNoteChange}
            />
          </div>
          <Button type="button" className="touch-target shrink-0" variant="ghost" size="icon" aria-label={t('timesheets.deleteProjectRow', 'Delete {{project}} row', { project: r.project })} onClick={() => onDeleteRow?.(r.id)}><Icon name="x" /></Button>
        </div>
      ) : (
        // Read-only branch — project name links to /projects/:id when projectId present
        // (AC-JR-W1-08); editable branch above stays plain text while in edit mode.
        <div className="min-w-0">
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
        </div>
      ),
    },
    {
      key: 'discipline',
      header: t('workOrderCost:discipline', 'Discipline'),
      kind: 'text',
      size: 120,
      cell: (r) => renderDiscipline?.(r.id) ?? (r.disciplineLabel || '—'),
    },
    ...days.map((d, i): Column<TimesheetGridRow> => ({
      key: `day-${i}`,
      header: (
        <span className={cn('flex flex-col items-center justify-center whitespace-nowrap px-1', d.weekend && 'bg-secondary/60')} style={{ minHeight: 38 }}>
          {d.label}
          <span className="mt-0.5 block text-control font-normal tabular text-muted-foreground">{d.dateNum}</span>
        </span>
      ),
      kind: 'number',
      align: 'center',
      size: 64,
      minSize: 56,
      // `weekend` is the marker class on header + cells; the visible tint is drawn inside the cell (see `tint`).
      colClassName: d.weekend ? 'weekend' : undefined,
      cell: (r) => {
        const h = r.hours[i] ?? 0;
        if (editable) {
          const invalid = invalidCells?.has(`${r.id}:${i}`) ?? false;
          // Prefer the raw as-typed string so in-progress values survive;
          // fall back to the numeric (blank for 0) when no raw map is given.
          const raw = rawHours?.[r.id]?.[i];
          const value = raw !== undefined ? raw : h === 0 ? '' : formatNumberExact(h);
          return (
            <div className={tint(d.weekend)} style={{ minHeight: 54 }}>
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
                <span
                  role="alert"
                  style={{ color: 'hsl(0 72% 42%)' }}
                  className="mt-0.5 block text-center text-control leading-tight"
                >
                  {t('timesheets.invalidHours', '0–24 only')}
                </span>
              )}
            </div>
          );
        }
        const filled = h > 0;
        return (
          <div className={tint(d.weekend)} style={{ minHeight: 54 }}>
            <div
              aria-label={t('timesheets.hoursCell', '{{project}}, {{day}} hours', { project: [r.project, r.workOrderLabel || r.workOrderId || t('timesheets:identityProjectLevel', 'Project level'), r.disciplineLabel || r.disciplineId || t('timesheets:identityNoDiscipline', 'No discipline')].join(', '), day: d.label })}
              className={cn(
                'mx-auto grid h-9 min-w-[44px] place-items-center rounded-md text-control tabular',
                filled ? 'bg-primary/[0.07] font-semibold text-foreground' : 'text-muted-foreground/45'
              )}
            >
              {filled ? formatNumberExact(h) : '·'}
            </div>
          </div>
        );
      },
    })),
    {
      key: 'total',
      header: t('timesheets.totalColumn', 'Total'),
      kind: 'number',
      align: 'center',
      size: 68,
      minSize: 56,
      cell: (r) => {
        const rowTotal = rowTotals.get(r.id) ?? 0;
        return (
          <span data-testid={`tsgrid-row-total-${r.id}`} className="text-sm font-semibold tabular">
            {rowTotal > 0 ? formatNumberExact(rowTotal) : '·'}
          </span>
        );
      },
    },
  ];



  const totals = [{
    key: 'daily',
    label: <span className="text-control font-semibold text-muted-foreground">{t('timesheets.dailyTotal', 'Daily total')}</span>,
    values: {
      ...Object.fromEntries(dailyTotals.map((total, i) => [
        `day-${i}`,
        <span key={i} data-testid={`tsgrid-daily-total-${i}`} className="text-sm font-semibold tabular">{formatNumberExact(total)}</span>,
      ])),
      total: <span data-testid="tsgrid-grand-total" className="text-sm font-bold tabular">{formatNumberExact(grandTotal)}</span>,
    } as Record<string, React.ReactNode>,
  }];

  return (
    // Scroll container: scroll-fade-x (PR-3, AC-IXD-MOBILE-W4-PR3-C1b): right-edge mask-image gradient
    // signals "more to scroll". CSS-only (mask-image, compositor); the sibling overlay carries the testid.
    <div className={cn('relative', className)} data-testid="tsgrid-table">
      <div
        data-testid="tsgrid-scroll"
        className={cn(
          'overflow-x-auto',
          '[mask-image:linear-gradient(to_right,#000_calc(100%-28px),transparent_100%)]',
        )}
      >
        <DataTable
          rows={rows}
          columns={columns}
          rowKey={(r) => r.id}
          tableId="timesheet-grid"
          accessibleName={t('timesheets.title', 'Timesheets')}
          totals={totals}
          className="min-w-[760px] rounded-none! border-0!"
        />
      </div>
      {/* Decorative scroll-fade overlay (aria-hidden + pointer-events-none). */}
      <div
        data-testid="tsgrid-fade"
        aria-hidden="true"
        className="pointer-events-none absolute right-0 top-0 h-full w-7"
      />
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
  onCellChange?: (rowId: string, dayIndex: number, raw: string) => void;
  onNoteChange?: (rowId: string, note: string) => void;
  onDeleteRow?: (rowId: string) => void;
  renderAttribution?: (rowId: string) => React.ReactNode;
  renderDiscipline?: (rowId: string) => React.ReactNode;
  renderIdentity?: (rowId: string) => React.ReactNode;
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
  onCellChange,
  onNoteChange,
  onDeleteRow,
  renderAttribution,
  renderDiscipline,
  renderIdentity,
}) => {
  const { t } = useTranslation();
  const [selectedDay, setSelectedDay] = React.useState(0);
  return (
    <div data-testid="tsgrid-mobile" className={cn('divide-y divide-border', className)}>
      <div className="grid grid-cols-7 gap-0.5 px-1 py-2" role="group" aria-label={t('timesheets:dayStrip', 'Select a day')}>
        {days.map((day, i) => (
          <button key={i} type="button" data-testid={`tsgrid-day-${i}`} aria-pressed={selectedDay === i}
            onClick={() => setSelectedDay(i)}
            className={cn('min-h-11 min-w-0 rounded-md px-0.5 py-1 text-center text-xs focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring', selectedDay === i ? 'bg-primary text-primary-foreground' : 'text-muted-foreground', day.weekend && selectedDay !== i && 'bg-secondary/60')}>
            <span className="block truncate">{day.label}</span>
            <span className="block tabular">{day.dateNum}</span>
            <span data-testid={`tsgrid-daily-total-${i}`} className="block font-semibold tabular">{formatNumberExact(dailyTotals[i] ?? 0)}</span>
          </button>
        ))}
      </div>
      {rows.map((r, rowIdx) => {
        const rowTotal = editTotals
          ? editTotals.perRow[rowIdx]
          : r.hours.reduce((a, b) => a + b, 0);

        return (
          <div key={r.id} data-testid={`tsgrid-row-${r.id}`} className="px-3.5 py-3">
            {/* Card header: project name + code + delete */}
            <div className="mb-2 flex min-w-0 items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                {editable && renderIdentity && <span id={`ts-identity-${encodeURIComponent(r.id)}`} className="sr-only">{renderIdentity(r.id)}</span>}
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
                {!renderAttribution && r.workOrderLabel && (
                  <div className="break-words text-control text-muted-foreground">
                    {r.workOrderLabel}
                  </div>
                )}
                {editable && renderAttribution?.(r.id)}
                {editable && renderDiscipline ? renderDiscipline(r.id) : r.disciplineLabel && <div className="break-words text-control text-muted-foreground">{r.disciplineLabel}</div>}
              </div>
              {editable && (
                <Button
                  type="button"
                  className="touch-target -mt-0.5 shrink-0"
                  variant="ghost"
                  size="icon"
                  aria-label={t('timesheets.deleteProjectRow', 'Delete {{project}} row', { project: r.project })}
                  onClick={() => onDeleteRow?.(r.id)}
                >
                  <Icon name="x" />
                </Button>
              )}
            </div>

            {/* The selected day retains the same row and day identity as the weekly grid. */}
            <div className="space-y-1">
              {days.map((day, i) => {
                if (i !== selectedDay) return null;
                const h = r.hours[i] ?? 0;
                const weekend = day.weekend;
                const invalid = editable && (invalidCells?.has(`${r.id}:${i}`) ?? false);

                if (editable) {
                  const raw = rawHours?.[r.id]?.[i];
                  const value = raw !== undefined ? raw : h === 0 ? '' : formatNumberExact(h);
                  return (
                    <div
                      key={i}
                      className={cn(
                        'flex items-center gap-3 rounded-md px-2 py-1',
                        weekend && 'bg-secondary/60'
                      )}
                    >
                      {/* Day label — occupies fixed width so inputs align */}
                      {/* Day label — occupies fixed width so inputs align. Full muted token:
                          the /70 alpha failed AA on the weekend tint in dark mode (axe
                          color-contrast, tidy sweep). The weekend reads through the row tint. */}
                      <span
                        className={cn(
                          'w-[52px] shrink-0 break-words text-control font-semibold',
                          'text-muted-foreground'
                        )}
                        aria-hidden="true"
                      >
                        {day.label}
                        <span className="ml-1 font-normal tabular">{day.dateNum}</span>
                      </span>
                      <div className="flex-1">
                        {renderIdentity && <span id={`ts-hours-${encodeURIComponent(r.id)}-${i}`} className="sr-only">{day.label} {t('timesheets:hoursUnit', 'hours')}</span>}
                        <TextField
                          aria-labelledby={renderIdentity ? `ts-identity-${encodeURIComponent(r.id)} ts-hours-${encodeURIComponent(r.id)}-${i}` : undefined}
                          label=""
                          hideLabel
                          fullWidth
                          aria-label={t('timesheets.hoursCell', '{{project}}, {{day}} hours', { project: r.project, day: day.label })}
                          aria-invalid={invalid || undefined}
                          value={value}
                          onChange={(next) => onCellChange?.(r.id, i, next)}
                          inputMode="decimal"
                          autoComplete="off"
                          className={cn(
                            'touch-target min-h-11 block w-full tabular text-base',
                            invalid ? 'border-destructive' : 'border-border',
                          )}
                        />
                        <span className="text-control text-muted-foreground">{t('timesheets:hoursUnit', 'hours')}</span>
                        {invalid && (
                          <span
                            role="alert"
                            style={{ color: 'hsl(0 72% 42%)' }}
                            className="mt-0.5 block text-control leading-tight"
                          >
                            {t('timesheets.invalidHours', '0–24 only')}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                }

                // Read-only mobile cell
                const filled = h > 0;
                return (
                  <div
                    key={i}
                    className={cn(
                      'flex items-center gap-3 rounded-md px-2 py-1',
                      weekend && 'bg-secondary/60'
                    )}
                  >
                    {/* Day label — occupies fixed width so inputs align. Full muted token:
                        the /70 alpha failed AA on the weekend tint in dark mode (axe
                        color-contrast, tidy sweep). The weekend reads through the row tint. */}
                    <span
                      className={cn(
                        'w-[52px] shrink-0 break-words text-control font-semibold',
                        'text-muted-foreground'
                      )}
                      aria-hidden="true"
                    >
                      {day.label}
                      <span className="ml-1 font-normal tabular">{day.dateNum}</span>
                    </span>
                    <div
                      aria-label={t('timesheets.hoursCell', '{{project}}, {{day}} hours', { project: [r.project, r.workOrderLabel || r.workOrderId || t('timesheets:identityProjectLevel', 'Project level'), r.disciplineLabel || r.disciplineId || t('timesheets:identityNoDiscipline', 'No discipline')].join(', '), day: day.label })}
                      className={cn(
                        'flex h-9 flex-1 items-center rounded-md px-3 text-control tabular',
                        filled
                          ? 'bg-primary/[0.07] font-semibold text-foreground'
                          : 'text-muted-foreground/45'
                      )}
                    >
                      {filled ? formatNumberExact(h) : '·'}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Row note (editable only) */}
            {editable && (
              <div className="mt-2">
                <NoteCell
                  rowId={r.id}
                  project={r.project}
                  value={notes?.[r.id] ?? ''}
                  onNoteChange={onNoteChange}
                />
              </div>
            )}

            {/* Row total */}
            <div
              data-testid={`tsgrid-row-total-${r.id}`}
              className="mt-2 flex items-center justify-end gap-1.5 text-control font-semibold tabular text-muted-foreground"
            >
              <span className="text-control">{t('timesheets.rowTotal', 'Row total')}</span>
              <span className="text-sm text-foreground">
                {formatNumberExact(rowTotal)} {t('timesheets:hoursUnit', 'hours')}
              </span>
            </div>
          </div>
        );
      })}

      {/* Grand total footer */}
      {!hideWeekTotal && <div className="flex items-center justify-between border-t border-border bg-secondary/40 px-3.5 py-3">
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
        className="touch-target mt-1 inline-flex items-center gap-1 text-control font-semibold text-muted-foreground hover:text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        <Icon name="plus" className="size-3" />
        {t('timesheets.note', 'Note')}
      </button>
    );
  }

  return (
    <TextArea
      ref={noteRef}
      rows={2}
      label=""
      hideLabel
      wrapperClassName="min-w-0 flex-1"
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
      className="touch-target mt-1 min-h-12 w-full resize-none overflow-hidden rounded-none border-0 border-b border-border bg-transparent px-0 py-3 md:py-1 text-base leading-6 text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:border-ring md:text-control"
    />
  );
};
