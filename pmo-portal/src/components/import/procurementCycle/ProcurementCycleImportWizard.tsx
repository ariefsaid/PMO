/**
 * ProcurementCycleImportWizard (ADR-0035 M4).
 *
 * A SIBLING of ImportWizard — same portal/scrim/focus-trap/ESC/token shell,
 * same a11y contract (role="dialog" aria-modal, role="alert" on errors,
 * role="status" aria-live on committing). The KEY difference from ImportWizard:
 * the preview step renders a GROUPED TREE (case → its records) instead of a flat
 * per-row table, reflecting the procurement-cycle case/record model (ADR-0035).
 *
 * Tokens: strictly DESIGN.md — bg-popover, border-border, text-muted-foreground,
 * text-destructive, text-foreground. Controls 32px (h-8). Shadow + confirm-anim
 * copied verbatim from ImportWizard.
 */
import { withEnglishOrgTerms } from '@/src/lib/i18n/orgTerms';
import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Dialog } from '@base-ui/react/dialog';
import { acquireBackgroundInert } from '@/src/lib/ui/backgroundInert';
import { UnsavedChangesDialog } from '@/src/components/blocks/dialogs';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { cn } from '@/src/lib/ui/cn';
import { overlayBackdropClassName, overlayBackdropStyle } from '@/src/components/blocks/OverlaySurface';
import { isAmbiguousNumberText, type RefLookup } from '@/src/lib/import';
import type { CycleRow, ValidatedGroup, ValidatedRow } from '@/src/lib/import/procurementCycle/types';
import { useOrgCurrency } from '@/src/hooks/useOrgCurrency';
import { formatCurrencyCents, parseNeutralMoneyInputAtScale } from '@/src/lib/format';
import {
  useProcurementCycleImport,
  CYCLE_FIELDS,
  MAX_IMPORT_ROWS,
  type CycleWizardStep,
  type CycleMapping,
  type CycleProgress,
} from './useProcurementCycleImport';
import { NumberReadingQuestion } from '../NumberReadingQuestion';
import { useNumberReadingWords } from '../useNumberReading';
import { useUnsavedChangesGuard } from '@/src/hooks/useUnsavedChangesGuard';

type PendingImportExit = { kind: 'close' | 'leave'; run: () => void };

// ── Props ─────────────────────────────────────────────────────────────────────

interface ProcurementCycleImportWizardProps {
  requestedById: string;
  projectLookup: RefLookup;
  vendorLookup: RefLookup;
  /** Close the wizard. `didImport` is true when at least one record was created. */
  onClose: (didImport: boolean) => void;
}

// ── Step titles / subtitles ───────────────────────────────────────────────────

const STEP_TITLE: Record<CycleWizardStep, string> = {
  upload: 'Import procurement cycle',
  mapping: 'Match columns',
  preview: 'Review before importing',
  committing: 'Importing…',
  result: 'Import complete',
};

const STEP_SUBTITLE: Record<CycleWizardStep, string> = {
  upload: `Upload an .xlsx file (up to ${MAX_IMPORT_ROWS} rows). One row per record, grouped by case.`,
  mapping: 'Confirm which column maps to each field.',
  preview: 'Cases and their records. Invalid records are skipped — only valid records are imported.',
  committing: 'Creating procurement cases and records…',
  result: 'Here is what happened.',
};

// ── Root wizard ───────────────────────────────────────────────────────────────

export function ProcurementCycleImportWizard({
  requestedById,
  projectLookup,
  vendorLookup,
  onClose,
}: ProcurementCycleImportWizardProps) {
  const wiz = useProcurementCycleImport(projectLookup, vendorLookup, requestedById);
  const subId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const [pendingExit, setPendingExit] = useState<PendingImportExit | null>(null);
  const dirty = (wiz.step === 'mapping' || wiz.step === 'preview') && wiz.parsed != null;

  const closeWizard = useCallback(() => onClose((wiz.result?.created ?? 0) > 0), [wiz.result, onClose]);
  const requestClose = useCallback(() => {
    if (wiz.step === 'committing') return;
    if (dirty) {
      setPendingExit({ kind: 'close', run: closeWizard });
      return;
    }
    closeWizard();
  }, [wiz.step, dirty, closeWizard]);

  useUnsavedChangesGuard({
    dirty,
    guardHistory: true,
    onBlocked: (leave) => setPendingExit({ kind: 'leave', run: leave }),
  });

  // AC-A11Y-MODAL-001 / CMP-009: background inert while open. Kept ALONGSIDE the library's
  // `modal="trap-focus"`: that mode traps Tab and Esc but does NOT inert the app shell behind
  // the dialog, so a pointer/screen-reader user could still reach it without this.
  useEffect(() => {
    return acquireBackgroundInert();
  }, []);

  // Initial focus: the step's first real CONTROL (the upload drop zone / a mapping select).
  // Form controls are preferred over buttons so focus lands on the work, not the header's
  // Close X (which is first in DOM order). Base UI restores focus to the opener on close.
  const initialFocus = useCallback(() => {
    const root = dialogRef.current;
    const firstField =
      root?.querySelector<HTMLElement>('input:not([disabled]), select:not([disabled]), textarea:not([disabled])') ??
      root?.querySelector<HTMLElement>('button:not([disabled])');
    return firstField ?? root ?? true;
  }, []);

  // How many valid records across all valid groups (for the Import button label).
  const validRecordCount = wiz.counts.validRecords;

  return (
    <>
    <Dialog.Root
      open
      modal="trap-focus"
      onOpenChange={(next, details) => {
        if (next) return;
        // The parent owns mount: Esc / scrim only ASK to close (blocked while committing).
        details.cancel();
        requestClose();
      }}
    >
      <Dialog.Portal>
        <div className="fixed inset-0 z-[800] flex items-center justify-center p-4">
          <Dialog.Backdrop data-testid="cycle-import-scrim" className={overlayBackdropClassName} style={overlayBackdropStyle} />
          <Dialog.Popup
            ref={dialogRef}
            initialFocus={initialFocus}
            aria-modal="true"
            aria-describedby={subId}
            className={cn(
              'confirm-anim relative z-[810] flex max-h-[85dvh] w-[calc(100%-32px)] max-w-[640px] flex-col rounded-lg border border-border bg-popover',
              'shadow-[0_10px_30px_hsl(240_10%_8%/0.16),0_2px_6px_hsl(240_10%_8%/0.08)]',
              'origin-center motion-reduce:animate-none',
            )}
          >
            {/* Header */}
            <div className="flex items-center gap-2 border-b border-border px-[var(--space-content-inset)] py-4">
              <div className="min-w-0 flex-1">
                <Dialog.Title
                  className="text-[16px] font-bold tracking-[-0.01em] text-popover-foreground"
                >
                  {STEP_TITLE[wiz.step]}
                </Dialog.Title>
                <Dialog.Description render={<p />} id={subId} className="mt-px text-control text-muted-foreground">
                  {STEP_SUBTITLE[wiz.step]}
                </Dialog.Description>
              </div>
              <Button
                variant="ghost"
                iconOnly
                aria-label="Close"
                onClick={requestClose}
                disabled={wiz.step === 'committing'}
              >
                <Icon name="x" />
              </Button>
            </div>

            {/* Body */}
            <div className="min-h-0 flex-1 overflow-y-auto px-[var(--space-content-inset)] py-4">
              {wiz.step === 'upload' && <CycleUploadStep wiz={wiz} />}
              {wiz.step === 'mapping' && <CycleMappingStep wiz={wiz} />}
              {wiz.step === 'preview' && <CyclePreviewStep wiz={wiz} />}
              {wiz.step === 'committing' && <CycleCommittingStep progress={wiz.progress} />}
              {wiz.step === 'result' && <CycleResultStep wiz={wiz} />}
            </div>

            {/* Footer */}
            <div className="flex flex-wrap items-center gap-2 border-t border-border px-[var(--space-content-inset)] py-3">
              {(wiz.step === 'mapping' || wiz.step === 'preview') && (
                <Button variant="ghost" size="sm" onClick={wiz.back}>
                  Back
                </Button>
              )}
              <div className="ml-auto flex items-center gap-2">
                {wiz.step === 'upload' && (
                  <Button variant="ghost" size="sm" onClick={requestClose}>
                    Cancel
                  </Button>
                )}
                {wiz.step === 'mapping' && (
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={wiz.goPreview}
                    disabled={!wiz.allRequiredMapped}
                  >
                    Next
                  </Button>
                )}
                {wiz.step === 'preview' && (
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => void wiz.commit()}
                    disabled={wiz.numberReading.pending || validRecordCount === 0 || !wiz.conflictReport}
                    aria-describedby={wiz.numberReading.pending ? 'cycle-number-reading-blocked' : undefined}
                  >
                    Import {validRecordCount} record{validRecordCount !== 1 ? 's' : ''}
                  </Button>
                )}
                {wiz.step === 'result' && (
                  <Button variant="primary" size="sm" onClick={requestClose}>
                    Done
                  </Button>
                )}
              </div>
            </div>
          </Dialog.Popup>
        </div>
      </Dialog.Portal>
    </Dialog.Root>
    <UnsavedChangesDialog
      open={pendingExit !== null}
      onDiscard={() => {
        const exit = pendingExit;
        setPendingExit(null);
        exit?.run();
      }}
      onKeepEditing={() => setPendingExit(null)}
    />
    </>
  );
}

// ── Step sub-components ───────────────────────────────────────────────────────

type Wiz = ReturnType<typeof useProcurementCycleImport>;

function CycleUploadStep({ wiz }: { wiz: Wiz }) {
  const inputId = useId();
  return (
    <div className="flex flex-col gap-3">
      <label
        htmlFor={inputId}
        className="flex flex-col items-center justify-center gap-2 rounded-card border border-dashed border-border bg-card px-4 py-8 text-center focus-within:ring-2 focus-within:ring-ring"
      >
        <Icon name="upload" className="size-6 text-muted-foreground" />
        <span className="text-control font-semibold text-foreground">Choose an .xlsx file</span>
        <span className="text-control text-muted-foreground">
          The first row must be column headers. Up to {MAX_IMPORT_ROWS} rows.
        </span>
        <input
          id={inputId}
          type="file"
          accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          aria-label="Choose an .xlsx file"
          className="sr-only"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void wiz.selectFile(f);
            e.target.value = '';
          }}
        />
      </label>
      {wiz.parsing && <p role="status">Reading file…</p>}
      {wiz.parseError && (
        <p role="alert" className="flex items-start gap-1.5 text-control text-destructive-text">
          <Icon name="alert" className="mt-px size-4 shrink-0" />
          {wiz.parseError}
        </p>
      )}
    </div>
  );
}

function CycleMappingStep({ wiz }: { wiz: Wiz }) {
  const { i18n } = useTranslation('import');
  const headers = wiz.parsed?.headers ?? [];
  return (
    <div className="flex flex-col gap-3">
      {CYCLE_FIELDS.map((field) => (
        <CycleMappingRow
          key={field.key}
          label={field.key === 'project' ? withEnglishOrgTerms(field.label, i18n.resolvedLanguage ?? i18n.language) : field.label}
          required={field.required}
          headers={headers}
          value={wiz.mapping[field.key as keyof CycleMapping] ?? null}
          onChange={(idx) =>
            wiz.setFieldMapping(
              field.key as keyof import('@/src/lib/import/procurementCycle/types').CycleRow,
              idx,
            )
          }
        />
      ))}
      {!wiz.allRequiredMapped && (
        <p role="alert" className="text-control text-destructive-text">
          Map the required fields (case_ref, type) to continue.
        </p>
      )}
    </div>
  );
}

function CycleMappingRow({
  label,
  required,
  headers,
  value,
  onChange,
}: {
  label: string;
  required: boolean;
  headers: string[];
  value: number | null;
  onChange: (idx: number | null) => void;
}) {
  const id = useId();
  return (
    <div className="grid grid-cols-[1fr_1fr] items-center gap-3">
      <label htmlFor={id} className="text-control font-medium text-foreground">
        {label}
        {required && <span className="ml-0.5 text-destructive">*</span>}
      </label>
      <select
        id={id}
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))}
        className="h-8 w-full rounded-md border border-border bg-card px-2 text-control text-foreground"
      >
        <option value="">— Not mapped —</option>
        {headers.map((h, i) => (
          <option key={i} value={i}>
            {h || `Column ${i + 1}`}
          </option>
        ))}
      </select>
    </div>
  );
}

// ── Preview: grouped case/record tree ─────────────────────────────────────────

function CyclePreviewStep({ wiz }: { wiz: Wiz }) {
  const { validatedGroups, counts } = wiz;
  const numberWords = useNumberReadingWords();
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const allCollapsed = validatedGroups.length > 0 && validatedGroups.every(vg => collapsed.has(vg.group.caseRef));
  const toggleCase = (id: string) => setCollapsed(previous => {
    const next = new Set(previous);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  return (
    <div className="flex flex-col gap-3">
      {/* Summary line + expand/collapse all */}
      <div className="flex items-center justify-between gap-2">
        <p className="text-control text-foreground" data-testid="cycle-import-summary">
          <b className="font-semibold tabular-nums">{counts.totalCases} cases</b>,{' '}
          <b className="font-semibold tabular-nums">{counts.validRecords} records valid</b>,{' '}
          <span className="tabular-nums">{counts.skippedRecords} skipped</span>
        </p>
        {counts.totalCases > 0 && (
          <button
            type="button"
            onClick={() => setCollapsed(allCollapsed ? new Set() : new Set(validatedGroups.map(vg => vg.group.caseRef)))}
            className="shrink-0 text-control text-primary-text hover:underline"
          >
            {allCollapsed ? 'Expand all' : 'Collapse all'}
          </button>
        )}
      </div>

      <NumberReadingQuestion state={wiz.numberReading} />
      {wiz.numberReading.pending && <p role="status" id="cycle-number-reading-blocked" className="text-control text-foreground">{numberWords.blocked}</p>}
      {wiz.parseError && (
        <div role="alert" className="text-control text-destructive-text">
          <p>{wiz.parseError}</p>
          <button type="button" onClick={() => void wiz.goPreview()} className="underline">Retry preview</button>
        </div>
      )}
      {!wiz.conflictReport && !wiz.parseError && <p role="status" className="text-control text-muted-foreground">Checking import identities…</p>}
      {wiz.conflictReport && <p className="text-control text-muted-foreground">{wiz.conflictReport.wouldCreate} to create, {wiz.conflictReport.wouldSkip} to skip, {wiz.conflictReport.wouldCollide} conflicts</p>}
      {wiz.conflictReport?.conflicts?.length ? (
        <div className="text-control text-destructive-text">
          <p>Reconcile these conflicts before importing the affected records:</p>
          <ul>
            {wiz.conflictReport.conflicts.map((conflict, index) => (
              <li key={`${conflict.caseRef}-${conflict.rowNumber ?? ''}-${conflict.id ?? ''}-${index}`}>
                <span className="break-all">{conflict.caseRef}{conflict.rowNumber != null ? ` · row ${conflict.rowNumber}` : ''}{conflict.type ? ` · ${conflict.type}` : ''}{conflict.id ? ` · ${conflict.id}` : ''}</span>{' '}
                <span>{conflict.message}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {/* Case/record tree */}
      <div className="flex flex-col gap-2">
        {validatedGroups.map((vg) => (
          <CaseCard key={vg.group.caseRef} vg={vg} marked={wiz.numberReading.pending ? wiz.numberReading.ambiguous.cells : undefined} expanded={!collapsed.has(vg.group.caseRef)} onToggle={() => toggleCase(vg.group.caseRef)} />
        ))}
      </div>

      {counts.totalCases === 0 && (
        <p className="text-control text-muted-foreground">No cases found in the sheet.</p>
      )}
    </div>
  );
}

/** A single case with its records (expandable). */
function CaseCard({ vg, marked, expanded, onToggle }: { vg: ValidatedGroup; marked?: ReadonlyMap<number, readonly number[]>; expanded: boolean; onToggle: () => void }) {
  // FR-L10N-020: an import PREVIEW row is a spreadsheet cell, not a stored record — there is no
  // per-row currency to read, and nothing is persisted yet. The org default is what the rows will
  // land in, so it is what the preview shows.
  const orgCurrency = useOrgCurrency();
  const { group, groupErrors, rows, valid } = vg;

  const validRowCount = rows.filter((r) => r.valid).length;
  const sourceByRow = new Map(group.rows.map((r) => [r.rowNumber, r]));
  const caseRef = group.caseRef;
  const caseTitle = group.attrs.title ?? group.attrs.project ?? caseRef;

  return (
    <div className="rounded-md border border-border bg-card">
      {/* Case header row */}
      <button
        type="button"
        onClick={onToggle}
        className="flex w-full items-center gap-2 px-3 py-2 text-left"
        aria-expanded={expanded}
      >
        <Icon
          name="chev"
          className={cn('size-3.5 shrink-0 text-muted-foreground transition-transform', {
            '-rotate-90': !expanded,
          })}
        />
        <span className="min-w-0 flex-1">
          <span className="record-id font-semibold text-foreground">{caseRef}</span>
          {caseTitle !== caseRef && (
            <span className="ml-2 truncate text-control text-muted-foreground">{caseTitle}</span>
          )}
          {/* D12: surface group errors on header so they're visible even when collapsed */}
          {!expanded && groupErrors.length > 0 && (
            <span className="ml-2 text-control text-destructive-text">
              {groupErrors[0]}
              {groupErrors.length > 1 && ` (+${groupErrors.length - 1} more)`}
            </span>
          )}
        </span>
        <span className="tabular-nums text-control text-muted-foreground">
          {validRowCount}/{rows.length} records
        </span>
        {valid ? (
          <StatusPill variant="won">Valid</StatusPill>
        ) : (
          <StatusPill variant="lost">Skipped</StatusPill>
        )}
      </button>

      {/* Group-level errors */}
      {groupErrors.length > 0 && (
        <div className="border-t border-border px-3 pb-2 pt-1.5">
          {groupErrors.map((e, i) => (
            <p key={i} className="flex items-start gap-1 text-control text-destructive-text">
              <Icon name="alert" className="mt-px size-3.5 shrink-0" />
              {e}
            </p>
          ))}
        </div>
      )}

      {/* Record rows (collapsible) */}
      {expanded && rows.length > 0 && (
        <div className="border-t border-border">
          {rows.map((row) => (
            <RecordRow key={row.rowNumber} row={row} source={sourceByRow.get(row.rowNumber)} currency={orgCurrency} marked={marked?.has(row.rowNumber - 2) ?? false} />
          ))}
        </div>
      )}
    </div>
  );
}

/** A single record row within a case card — shows what's being imported (type, ref, amount, date). */
function RecordRow({ row, source, currency, marked }: { row: ValidatedRow; source: CycleRow | undefined; currency: string; marked: boolean }) {
  const { t } = useTranslation('import');
  const numberWords = useNumberReadingWords();
  // ValidatedRow carries rowNumber + valid + errors; the human-meaningful fields (what TYPE of
  // record, its ref/amount/date) live on the joined source CycleRow so the user can review what
  // they're about to import — not just a bare row number.
  const type = source?.type?.trim();
  const ref = source?.externalRef?.trim();
  const amount = source?.amount?.trim();
  // #684 (AC-PLC-009): the SAME neutral scale-2 parse `validate.ts` checks and `commit.ts` writes,
  // shown to the cent — so the preview is the value that will be committed. A cell that parse
  // refuses is shown as typed (its row carries the error), never as a rounded figure.
  const committedAmount = amount ? parseNeutralMoneyInputAtScale(amount, 2) : null;
  const date = source?.date?.trim();
  const status = source?.status?.trim();

  return (
    <div
      className={cn('flex items-start gap-2 border-b border-border px-3 py-2 last:border-0', {
        'opacity-60': !row.valid,
      })}
    >
      <span className="w-5 shrink-0 text-control text-muted-foreground">{row.rowNumber}</span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-control">
          {type && <span className="font-semibold text-foreground">{type}</span>}
          {ref && <span className="record-id">{ref}</span>}
          {status && <span className="text-muted-foreground">{status}</span>}
          {amount && (
            <span className="tabular-nums text-muted-foreground">
              {committedAmount === null ? amount : formatCurrencyCents(committedAmount, currency)}
            </span>
          )}
          {date && <span className="text-muted-foreground">{date}</span>}
        </div>
        {marked && <p className="mt-0.5 text-control text-destructive-text">{numberWords.rowMarked([source?.amount, source?.taxAmount].map((v) => v?.trim() ?? '').find(isAmbiguousNumberText) ?? '')}</p>}
        {row.errors.length > 0 && (
          <ul className="mt-0.5 space-y-0.5">
            {row.errors.map((e, i) => (
              <li key={i} className="text-control text-destructive-text">
                {e}
              </li>
            ))}
          </ul>
        )}
      </div>
      {row.valid ? (
        // The same words and keys as the sibling ImportWizard preview table (import:preview.*) —
        // never hard-coded: the key already exists in both locales (id: "Valid" / "Dilewati").
        <StatusPill variant="won">{t('preview.valid', 'Valid')}</StatusPill>
      ) : (
        <StatusPill variant="lost">{t('preview.skipped', 'Skipped')}</StatusPill>
      )}
    </div>
  );
}

// ── Committing step ───────────────────────────────────────────────────────────

function CycleCommittingStep({ progress }: { progress: CycleProgress | null }) {
  return (
    <div
      className="flex flex-col items-center gap-2 py-6 text-center"
      role="status"
      aria-live="polite"
    >
      <Icon name="refresh" className="size-5 animate-spin text-muted-foreground" />
      {progress && progress.total > 0 ? (
        <p className="text-control text-foreground">
          Creating case{' '}
          <span className="tabular-nums">{progress.done}</span>
          {' '}of{' '}
          <span className="tabular-nums">{progress.total}</span>…
        </p>
      ) : (
        <p className="text-control text-foreground">Creating procurement cases and records…</p>
      )}
    </div>
  );
}

// ── Result step ───────────────────────────────────────────────────────────────

function CycleResultStep({ wiz }: { wiz: Wiz }) {
  const r = wiz.result;
  if (!r) return null;

  // Collect all failed records across all cases
  const failedRecords: Array<{
    caseRef: string;
    rowNumber: number;
    type: string;
    error: string;
  }> = [];
  for (const c of r.cases) {
    for (const rec of c.records) {
      if (rec.status === 'failed' && rec.error) {
        failedRecords.push({
          caseRef: c.caseRef,
          rowNumber: rec.rowNumber,
          type: rec.type,
          error: rec.error,
        });
      }
    }
    // Also surface header-failed cases
    if (c.headerStatus === 'failed' && c.headerError) {
      failedRecords.push({
        caseRef: c.caseRef,
        rowNumber: 0,
        type: 'Case header',
        error: c.headerError,
      });
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="text-control text-foreground" data-testid="cycle-result-summary">
        <b className="font-semibold tabular-nums">{r.created} created</b>
        {r.failed > 0 && <>, <span className="tabular-nums">{r.failed} failed</span></>}.
      </p>

      {r.created > 0 && (
        <p className="text-control text-muted-foreground">
          Documents can be attached to each case from its procurement detail page.
        </p>
      )}

      {failedRecords.length > 0 && (
        <ul className="flex flex-col gap-1.5 rounded-md border border-border bg-card p-3 text-control">
          {failedRecords.map((f, i) => (
            <li key={i} className="flex items-start gap-1.5">
              <Icon name="alert" className="mt-px size-3.5 shrink-0 text-destructive" />
              <span className="text-foreground">
                <span className="record-id text-foreground">{f.caseRef}</span>
                {f.rowNumber > 0 ? ` row ${f.rowNumber} (${f.type})` : ` (${f.type})`}:{' '}
                <span className="text-muted-foreground">{f.error}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
