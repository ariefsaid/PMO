/**
 * M3 — Commit validated procurement-cycle groups to the DB (ADR-0035).
 *
 * For each VALID group:
 *   1. Create the procurement header (case) via createProcurement.
 *   2. Create each group's records in canonical order PR→RFQ→Quotation→PO→GR→VI→Payment.
 *   3. Intra-group settlement: Payment.invoiceId = the VI created in step 2 (null if none).
 *
 * Per-case: header failure → whole group skipped (no children attempted).
 * Per-record: best-effort — one failure does NOT abort remaining records.
 * Invalid groups (valid=false) are silently skipped.
 *
 * org_id is NEVER client-supplied — RLS/RPC stamps it.
 *
 * Import mode resolves each case and record independently using a registered run and immutable
 * creation facts. Without import options, the ordinary create-only path remains available.
 */
import { classifyMutationError, trackBatchSaveFailed } from '@/src/lib/classifyMutationError';
import type { FrictionClass } from '@/src/lib/classifyMutationError';
import { createProcurement } from '@/src/lib/db/procurementCrud';
import {
  createPurchaseRequest,
  createRfq,
  createPurchaseOrder,
  createPayment,
} from '@/src/lib/db/procurementRecords';
import { createQuotation, createReceipt, createInvoice } from '@/src/lib/db/procurementLifecycle';
import type { TaxTreatment } from '@/src/lib/db/procurementLifecycle';
import type { RefLookup } from '@/src/lib/import/refLookup';
import { refId } from '@/src/lib/import/refLookup';
import { parseNeutralMoneyInputAtScale } from '@/src/lib/format';
import type { ImportSkipLookup } from '@/src/lib/db/procurementImportSkip';
import { caseDecider, recordDecider, TYPE_TO_TABLE, ambiguousIncomingCases, duplicateRecordRows } from './decisions';
import type { ImportDecision } from './decisions';
import { computeCaseImportKey, computeRecordImportKey, computeLegacyRecordImportKey, projectRecordFacts } from './importKey';
import type {
  ValidatedGroup,
  CycleRow,
  CycleType,
  CommitCaseResult,
  CommitRecordResult,
  CommitResult,
} from './types';
import { CYCLE_ORDER } from './types';
import { GR_STATUS, VI_STATUS, VI_TAX_TREATMENT } from './validate';

type GrStatus = (typeof GR_STATUS)[number];
type ViStatus = (typeof VI_STATUS)[number];

// ─── Commit options ────────────────────────────────────────────────────────────

export interface CommitOptions {
  requestedById: string;
  projectLookup: RefLookup;
  vendorLookup: RefLookup;
  /** Present only when the caller wants re-run-safe skip semantics (import commit path).
   *  Absent (undefined) ⇒ legacy create-only behavior (opt-in, FR-IDEM-003 NULL-key note) —
   *  used by any future non-import caller of commitGroups, preserving old behavior exactly. */
  importBatchId?: string;
  skipLookup?: ImportSkipLookup;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

/**
 * #684 (AC-PLC-009): the same neutral scale-2 parse `validateGroups` applied. Blank is "not stated";
 * a non-blank cell that does not parse can only arrive here if validation regressed, so it fails the
 * row loudly instead of being written as a missing (or rounded) amount.
 */
function parseAmount(raw: string | undefined): number | null {
  if (!raw?.trim()) return null;
  const n = parseNeutralMoneyInputAtScale(raw, 2);
  if (n === null) {
    throw new Error('a row reached commit with an invalid amount — validateGroups should have refused it');
  }
  return n;
}

function normalizeOptional(raw: string | undefined): string | null {
  return raw?.trim() || null;
}

/** Unique violations require a fresh identity read before any retry can be classified. */
function isUniqueViolation(err: unknown): boolean {
  return (
    typeof (err as { code?: unknown })?.code === 'string' &&
    (err as { code: string }).code === '23505'
  );
}

/** #505 code-quality follow-up: the commit-time guard on a VI row's tax treatment was checking
 *  only for EMPTINESS, not DOMAIN — `'Inclusive'` (wrong case) or any other non-empty garbage
 *  passed the guard and died on the DB's 23514 instead of the loud, specific guard error below.
 *  Checks membership in `VI_TAX_TREATMENT` (validate.ts's own domain, not a re-declared one) and
 *  narrows via a type predicate so the call site needs no `as TaxTreatment` cast. */
function isTaxTreatment(value: string): value is TaxTreatment {
  return (VI_TAX_TREATMENT as readonly string[]).includes(value);
}

// ─── Per-record dispatch ───────────────────────────────────────────────────────

/**
 * Dispatches a single CycleRow to its matching create fn.
 * Returns the created record's id or throws on failure.
 */
async function createRecord(
  row: CycleRow,
  procurementId: string,
  groupInvoiceId: string | null,
  vendorLookup: RefLookup,
  importKey?: string,
  importBatchId?: string,
  importedAt?: string,
): Promise<{ id: string }> {
  const type = row.type as CycleType;
  const ref = normalizeOptional(row.externalRef);
  const status = normalizeOptional(row.status);
  const date = normalizeOptional(row.date);
  const amount = parseAmount(row.amount);

  switch (type) {
    case 'PR': {
      const result = await createPurchaseRequest(
        procurementId,
        ref,
        status,
        date,
        amount,
        importKey,
        importBatchId,
        importedAt,
      );
      return { id: result.id };
    }

    case 'RFQ': {
      const result = await createRfq(
        procurementId,
        ref,
        status,
        date,
        amount,
        importKey,
        importBatchId,
        importedAt,
      );
      return { id: result.id };
    }

    case 'PO': {
      const result = await createPurchaseOrder(
        procurementId,
        ref,
        status,
        date,
        amount,
        importKey,
        importBatchId,
        importedAt,
      );
      return { id: result.id };
    }

    case 'Quotation': {
      const vendorIdStr = refId(vendorLookup, row.vendor ?? '');
      // vendorId must be non-null here (validate guarantees it for valid rows)
      const result = await createQuotation(
        procurementId,
        vendorIdStr ?? '',
        amount ?? 0,
        date ?? '',
        importKey,
        importBatchId,
        importedAt,
      );
      return { id: result.id };
    }

    case 'GR': {
      const grStatus = (status ?? '') as GrStatus;
      const result = await createReceipt(
        procurementId,
        grStatus,
        date ?? '',
        ref,
        importKey,
        importBatchId,
        importedAt,
      );
      return { id: result.id };
    }

    case 'VI': {
      const viStatus = (status ?? '') as ViStatus;
      // #505: validateGroups already REJECTED any VI row whose tax treatment/amount is missing or
      // out of domain, so a row reaching here carries both. ⚑ But it is asserted rather than
      // coerced, because the coercions are not safe ones: `Number('')` is **0**, not NaN, so a blank
      // cell would have become a confident "no tax" on a money row — the exact silent-wrong-figure
      // class this whole issue exists to remove — and `'' as TaxTreatment` would reach the RPC as a
      // non-NULL empty string, slipping past its NULL gate to die on the domain CHECK with the wrong
      // error. A validation regression must surface here as a loud per-row failure (the commit loop
      // records and continues), never as a plausible number.
      const taxTreatmentRaw = (row.taxTreatment ?? '').trim();
      const taxAmountRaw = (row.taxAmount ?? '').trim();
      // #505 code-quality follow-up: domain-checked via `isTaxTreatment`, not just emptiness — an
      // out-of-domain value (e.g. 'Inclusive', wrong case) must fail HERE with this specific
      // message, not reach the RPC and die on the DB's 23514 with a less actionable error.
      if (!isTaxTreatment(taxTreatmentRaw) || !taxAmountRaw) {
        throw new Error(
          'a VI row reached commit with no tax treatment or amount — validateGroups should have refused it',
        );
      }
      const taxAmount = parseNeutralMoneyInputAtScale(taxAmountRaw, 2);
      if (taxAmount === null) {
        throw new Error('a VI row reached commit with an invalid tax amount — validateGroups should have refused it');
      }
      const result = await createInvoice({
        procurementId,
        status: viStatus,
        invoiceDate: date ?? '',
        referenceNumber: ref,
        amount,
        taxTreatment: taxTreatmentRaw,
        taxAmount,
        importKey,
        importBatchId,
        importedAt,
      });
      return { id: result.id };
    }

    case 'Payment': {
      const result = await createPayment(
        procurementId,
        groupInvoiceId, // null if no VI in this group
        ref,
        status,
        date,
        amount,
        importKey,
        importBatchId,
        importedAt,
      );
      return { id: result.id };
    }

    default:
      throw new Error(`Unknown record type: "${type}"`);
  }
}

// ─── Case-level commit ────────────────────────────────────────────────────────

async function commitCase(
  validated: ValidatedGroup,
  { requestedById, projectLookup, vendorLookup, importBatchId, skipLookup }: CommitOptions,
  // SECURITY (2026-07-27 review round 2 #2, revised per code-quality review #2): a shared tally,
  // mutated in place across every case/record in this commitGroups() run, so the aggregate fired
  // once at the end preserves the PER-CLASSIFICATION reason distribution (RLS vs duplicates
  // stays answerable) instead of one lump total.
  classificationCounts: Partial<Record<FrictionClass, number>>,
  decideHeader?: ReturnType<typeof caseDecider>,
): Promise<CommitCaseResult> {
  const { group, rows: validatedRows } = validated;
  const { attrs } = group;
  const notAttemptedRows = (): CommitRecordResult[] => {
    const validNumbers = new Set(validatedRows.filter(row => row.valid).map(row => row.rowNumber));
    return group.rows.filter(row => validNumbers.has(row.rowNumber)).map(row => ({
      rowNumber: row.rowNumber, type: row.type, status: 'failed',
      error: 'not attempted because the case could not be resolved or created; retry this case.',
    }));
  };

  if (importBatchId && skipLookup) {
    const validNumbers = new Set(validatedRows.filter(row => row.valid).map(row => row.rowNumber));
    const validRows = group.rows.filter(row => validNumbers.has(row.rowNumber));
    const duplicates = duplicateRecordRows(validRows, vendorLookup);
    if (duplicates.size) return {
      caseRef: group.caseRef, headerStatus: 'failed', headerError: 'Duplicate source identities must be reconciled before import.',
      records: validRows.map(row => ({ rowNumber: row.rowNumber, type: row.type, status: 'failed',
        error: duplicates.has(row.rowNumber) ? 'Duplicate source identity in this case.' : 'Not attempted because this case contains duplicate identities.' })),
    };
  }

  // Resolve project and vendor for the header (vendor optional — may be null)
  const projectId = attrs.project ? refId(projectLookup, attrs.project) : null;
  // Header vendorId: pick from first Quotation row's vendor if present, else null
  const quotationRow = group.rows.find((r) => r.type === 'Quotation');
  const vendorId = quotationRow?.vendor ? refId(vendorLookup, quotationRow.vendor) : null;

  const caseImportKey = importBatchId ? computeCaseImportKey(group) : null;
  const importedAtIso = importBatchId ? new Date().toISOString() : undefined;

  // ── Case-header: skip-if-exists (FR-IDEM-003, independent of per-record decisions) ──
  let procurementId: string;
  let headerStatus: 'created' | 'skipped';
  let headerSkipReason: string | undefined;

  if (importBatchId && skipLookup && caseImportKey) {
    // org_id is resolved server-side by the skip-lookup's RLS-scoped read (never client-supplied).
    let decision;
    try {
      // One fresh read (#2113): the snapshot decision that used to come first was always overwritten.
      decision = await decideHeader!(caseImportKey, true);
    } catch (err) {
      const { headline, detail, classification } = classifyMutationError(err, undefined, { suppressCapture: true });
      classificationCounts[classification] = (classificationCounts[classification] ?? 0) + 1;
      return { caseRef: group.caseRef, headerStatus: 'failed', headerError: `${headline}: ${detail}`, records: notAttemptedRows() };
    }
    if (decision.kind === 'ambiguous') {
      return { caseRef: group.caseRef, headerStatus: 'failed', headerError: `Multiple cases match: ${decision.ids.join(', ')}. Reconcile these cases before import.`, records: notAttemptedRows() };
    }
    if (decision.kind !== 'new') {
      // A repeat of a file that now names another project would add its new documents to the old project. Report it instead.
      if (projectId && skipLookup.getCaseProject) {
        let existingProject: string | null;
        try {
          existingProject = await skipLookup.getCaseProject(decision.id);
        } catch (err) {
          const { headline, detail, classification } = classifyMutationError(err, undefined, { suppressCapture: true });
          classificationCounts[classification] = (classificationCounts[classification] ?? 0) + 1;
          return { caseRef: group.caseRef, headerStatus: 'failed', headerError: `${headline}: ${detail}`, records: notAttemptedRows() };
        }
        if (existingProject !== projectId) {
          return {
            caseRef: group.caseRef, headerStatus: 'failed',
            headerError: 'This purchase was imported earlier under another project. Nothing was added. Change the project on the purchase first, or use a new case reference.',
            records: notAttemptedRows(),
          };
        }
      }
      procurementId = decision.id;
      headerStatus = 'skipped';
      headerSkipReason = decision.kind === 'same'
        ? 'Already imported earlier.'
        : 'Already imported earlier.';
    } else {
      try {
        const header = await createProcurement(
          {
            title: attrs.title ?? attrs.project ?? group.caseRef,
            projectId,
            vendorId,
            importKey: caseImportKey ?? undefined,
            importBatchId,
            importedAt: importedAtIso,
          },
          requestedById,
        );
        procurementId = header.id;
        headerStatus = 'created';
      } catch (err) {
        if (isUniqueViolation(err)) {
          // A concurrent run created this case between our skip-check and this insert. The row
          // now exists; re-resolve it so the still-missing children can proceed (FR-IDEM-004a).
          let raced: ImportDecision;
          try {
            raced = await decideHeader!(caseImportKey, true);
          } catch (probeError) {
            const { headline, detail, classification } = classifyMutationError(probeError, undefined, { suppressCapture: true });
            classificationCounts[classification] = (classificationCounts[classification] ?? 0) + 1;
            return { caseRef: group.caseRef, headerStatus: 'failed', headerError: `${headline}: ${detail}`, records: notAttemptedRows() };
          }
          if (raced.kind === 'same') {
            procurementId = raced.id;
            headerStatus = 'skipped';
            headerSkipReason = 'Already imported just now.';
          } else {
            // SECURITY (2026-07-27 review round 2 #2): suppressCapture — this runs inside commitGroups'
            // per-group/per-record loop; a bulk commit failing wholesale must not fire one
            // save_failed event per case/record (PostHog overage discards permanently). See
            // trackBatchSaveFailed at the end of commitGroups for the per-classification aggregate.
            const { headline, detail, classification } = classifyMutationError(err, undefined, {
              suppressCapture: true,
            });
            classificationCounts[classification] = (classificationCounts[classification] ?? 0) + 1;
            return {
              caseRef: group.caseRef,
              headerStatus: 'failed',
              headerError: `${headline}: ${detail}`,
              records: notAttemptedRows(),
            };
          }
        } else {
          // SECURITY (2026-07-27 review round 2 #2): suppressCapture — this runs inside commitGroups'
          // per-group/per-record loop; a bulk commit failing wholesale must not fire one
          // save_failed event per case/record (PostHog overage discards permanently). See
          // trackBatchSaveFailed at the end of commitGroups for the per-classification aggregate.
          const { headline, detail, classification } = classifyMutationError(err, undefined, {
            suppressCapture: true,
          });
          classificationCounts[classification] = (classificationCounts[classification] ?? 0) + 1;
          return {
            caseRef: group.caseRef,
            headerStatus: 'failed',
            headerError: `${headline}: ${detail}`,
            records: notAttemptedRows(),
          };
        }
      }
    }
  } else {
    try {
      const header = await createProcurement(
        { title: attrs.title ?? attrs.project ?? group.caseRef, projectId, vendorId },
        requestedById,
      );
      procurementId = header.id;
      headerStatus = 'created';
    } catch (err) {
      // SECURITY (2026-07-27 review round 2 #2): suppressCapture — this runs inside commitGroups'
      // per-group/per-record loop; a bulk commit failing wholesale must not fire one
      // save_failed event per case/record (PostHog overage discards permanently). See
      // trackBatchSaveFailed at the end of commitGroups for the per-classification aggregate.
      const { headline, detail, classification } = classifyMutationError(err, undefined, { suppressCapture: true });
      classificationCounts[classification] = (classificationCounts[classification] ?? 0) + 1;
      return {
        caseRef: group.caseRef,
        headerStatus: 'failed',
        headerError: `${headline}: ${detail}`,
        records: notAttemptedRows(),
      };
    }
  }

  // Build a map from rowNumber → validated row (for valid-row filtering)
  const validRowNumbers = new Set(validatedRows.filter((r) => r.valid).map((r) => r.rowNumber));

  // Sort valid rows in canonical order, then create records best-effort
  const validRows = group.rows.filter((r) => validRowNumbers.has(r.rowNumber));
  validRows.sort((a, b) => {
    const ai = CYCLE_ORDER.indexOf(a.type as CycleType);
    const bi = CYCLE_ORDER.indexOf(b.type as CycleType);
    // Unknown types sort to the end
    return (ai === -1 ? 999 : ai) - (bi === -1 ? 999 : bi);
  });

  // Track the VI created (or pre-existing, if skipped) in this group (for Payment FK settlement)
  let groupInvoiceId: string | null = null;
  const records: CommitRecordResult[] = [];

  const decideRecord = importBatchId && skipLookup ? recordDecider(skipLookup, procurementId, importBatchId, validRows, vendorLookup) : null;

  for (const [rowIndex, row] of validRows.entries()) {
    const failRemaining = () => {
      for (const remaining of validRows.slice(rowIndex + 1)) {
        records.push({ rowNumber: remaining.rowNumber, type: remaining.type, status: 'failed', error: 'not attempted because an earlier lookup failed; retry this case.' });
      }
    };
    if (row.type === 'Payment' && group.rows.some(item => item.type === 'VI') &&
        (group.rows.filter(item => item.type === 'VI').length !== 1 || !groupInvoiceId)) {
      records.push({ rowNumber: row.rowNumber, type: row.type, status: 'failed', error: 'The linked invoice could not be uniquely resolved.' });
      continue;
    }
    const oldRecordKey = importBatchId ? computeLegacyRecordImportKey(row) : null;
    const recordImportKey = importBatchId ? computeRecordImportKey(row, projectRecordFacts(row, row.vendor ? refId(vendorLookup, row.vendor) : null, groupInvoiceId)) : null;

    // ── Per-record: skip-if-exists, evaluated INDEPENDENTLY of the header decision (FR-IDEM-003/005) ──
    if (importBatchId && skipLookup && recordImportKey) {
      const table = TYPE_TO_TABLE[row.type as CycleType];
      try {
        // One fresh read (#2113): the snapshot decision that used to come first was always overwritten.
        const decision: Exclude<ImportDecision, { kind: 'ambiguous' }> = table && decideRecord ? await decideRecord(table, row, true, groupInvoiceId) : { kind: 'new' };
        if (decision.kind === 'other') {
          records.push({ rowNumber: row.rowNumber, type: row.type, id: decision.id, status: 'failed',
            error: 'Existing source requires reconciliation before import.' });
          continue;
        }
        if (decision.kind === 'same') {
          if (row.type === 'VI') groupInvoiceId = decision.id;
          records.push({ rowNumber: row.rowNumber, type: row.type, id: decision.id, status: 'skipped',
            skipReason: 'matching creation identity already imported' });
          continue;
        }
      } catch (err) {
        const { headline, detail, classification } = classifyMutationError(err, undefined, { suppressCapture: true });
        classificationCounts[classification] = (classificationCounts[classification] ?? 0) + 1;
        records.push({ rowNumber: row.rowNumber, type: row.type, status: 'failed', error: `${headline}: ${detail}` });
        failRemaining();
        break;
      }
    }

    try {
      const { id } = await createRecord(
        row,
        procurementId,
        groupInvoiceId,
        vendorLookup,
        recordImportKey ?? undefined,
        importBatchId,
        importedAtIso,
      );
      // If this was a VI, capture its id for subsequent Payment rows
      if (row.type === 'VI') groupInvoiceId = id;
      records.push({ rowNumber: row.rowNumber, type: row.type, id, status: 'created' });
    } catch (err) {
      if (isUniqueViolation(err)) {
        // A concurrent run created this record between our skip-check and this insert (A4).
        const table = TYPE_TO_TABLE[row.type as CycleType];
        // The race path only runs in import mode: recordImportKey is only ever set when
        // importBatchId is set (line ~299), so this can't skip a genuinely-reachable case —
        // including importBatchId in the guard just makes that provable to the type checker.
        try {
          const raced = table && oldRecordKey && decideRecord && skipLookup?.listCaseRecords
            ? await decideRecord(table, row, true, groupInvoiceId) : null;
          if (raced?.kind === 'same') {
            if (row.type === 'VI') groupInvoiceId = raced.id;
            records.push({ rowNumber: row.rowNumber, type: row.type, id: raced.id, status: 'skipped',
              skipReason: 'matching creation identity imported concurrently' });
            continue;
          }
          if (raced?.kind === 'other') {
            records.push({ rowNumber: row.rowNumber, type: row.type, id: raced.id, status: 'failed',
              error: 'Existing source requires reconciliation before import.' });
            continue;
          }
        } catch (probeError) {
          const { headline, detail, classification } = classifyMutationError(probeError, undefined, { suppressCapture: true });
          classificationCounts[classification] = (classificationCounts[classification] ?? 0) + 1;
          records.push({ rowNumber: row.rowNumber, type: row.type, status: 'failed', error: `${headline}: ${detail}` });
          failRemaining();
          break;
        }
      }
      // SECURITY (2026-07-27 review round 2 #2): suppressCapture — this runs inside commitGroups'
      // per-group/per-record loop; a bulk commit failing wholesale must not fire one
      // save_failed event per case/record (PostHog overage discards permanently). See
      // trackBatchSaveFailed at the end of commitGroups for the per-classification aggregate.
      const { headline, detail, classification } = classifyMutationError(err, undefined, { suppressCapture: true });
      classificationCounts[classification] = (classificationCounts[classification] ?? 0) + 1;
      records.push({
        rowNumber: row.rowNumber,
        type: row.type,
        status: 'failed',
        error: `${headline}: ${detail}`,
      });
    }
  }

  return { caseRef: group.caseRef, procurementId, headerStatus, headerSkipReason, records };
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Commits all VALID validated groups to the DB.
 *
 * Groups where `valid=false` are silently skipped (no DB writes, not counted).
 * Per-case: header failure → children skipped; recorded as a failed case.
 * Per-record: best-effort — one failure does NOT abort the rest of the group.
 * When `importBatchId`/`skipLookup` are supplied, case-header and per-record skip
 * decisions are independent (FR-IDEM-003/005) — see module docstring.
 *
 * @param validatedGroups - Output of validateGroups.
 * @param options - requestedById (the importing user's id) + ref lookups (+ optional import provenance).
 * @returns CommitResult with aggregate created/failed counts + per-case detail.
 */
export async function commitGroups(
  validatedGroups: ValidatedGroup[],
  options: CommitOptions,
): Promise<CommitResult> {
  const cases: CommitCaseResult[] = [];
  let created = 0;
  let failed = 0;

  // SECURITY (2026-07-27 review round 2 #2, revised per code-quality review #2): a shared,
  // per-classification tally, mutated in place by every classifyMutationError call inside
  // commitCase across this whole run — see trackBatchSaveFailed below for why aggregating per
  // classification (not one lump total) matters.
  const classificationCounts: Partial<Record<FrictionClass, number>> = {};

  let incomingConflicts = new Set<ValidatedGroup>();
  let normalizationError: unknown;
  if (options.importBatchId && options.skipLookup) {
    try { incomingConflicts = await ambiguousIncomingCases(validatedGroups.filter(item => item.valid), options.skipLookup); }
    catch (error) { normalizationError = error; }
  }
  const decideHeader = options.importBatchId && options.skipLookup
    ? caseDecider(options.skipLookup, validatedGroups.filter(item => item.valid).map(item => computeCaseImportKey(item.group)), options.importBatchId)
    : undefined;
  for (const validated of validatedGroups) {
    // Skip invalid groups entirely
    if (!validated.valid) continue;

    const blocked = normalizationError || incomingConflicts.has(validated);
    const caseResult: CommitCaseResult = blocked ? {
      caseRef: validated.group.caseRef, headerStatus: 'failed',
      headerError: normalizationError ? 'Case normalization failed; retry the import.' : 'Case references are ambiguous; reconcile them before import.',
      records: validated.group.rows.filter(row => validated.rows.some(item => item.valid && item.rowNumber === row.rowNumber))
        .map(row => ({ rowNumber: row.rowNumber, type: row.type, status: 'failed', error: 'Not attempted because the case could not be resolved.' })),
    } : await commitCase(validated, options, classificationCounts, decideHeader);
    cases.push(caseResult);
    for (const rec of caseResult.records) {
      if (rec.status === 'created') created++;
      else if (rec.status === 'failed') failed++;
      // 'skipped' counts toward neither — surfaced via the per-case/per-record detail instead.
    }
    // headerStatus === 'failed' is tallied by classifyMutationError inside commitCase itself
    // (classificationCounts, above) — no separate counter needed here.
  }

  // A DISTINCT `bulk_import_failed` event, ONE PER NON-ZERO CLASSIFICATION BUCKET, for the whole
  // commit run — every classifyMutationError call above suppressed its own capture for exactly
  // this reason (a bulk commit failing wholesale must not multiply one click into N events), and
  // this is NOT `save_failed` with a lump `failed_count` (that would count EVENTS, making a
  // 5,000-row failure indistinguishable from one real failure and discarding the reason
  // distribution — see trackBatchSaveFailed's doc comment).
  trackBatchSaveFailed('procurement', classificationCounts);

  return { created, failed, cases };
}
