/**
 * Task 6.4 (ADR-0058 §4) — the DB-backed `DispatchMoneyOutboxDeps` implementation. Tier-agnostic (no
 * ERPNext vocabulary — the outbox itself, `external_command_outbox` 0095, is a generic money-dispatch
 * concern any future money tier could reuse), so this lives alongside `readModelWriters.ts`, not under
 * `erpnext/**`. Wraps the `external_command_outbox` table + its two SECURITY DEFINER RPCs
 * (`claim_outbox_for_commit`/`quarantine_committing`) behind the pure `DispatchMoneyOutboxDeps`
 * interface `dispatch.ts`'s `dispatchMoneyWrite` consumes — every write-back is the SAME guarded
 * `WHERE id = $1 AND claim_generation = $token` shape the fencing-token contract requires (F4).
 *
 * `probeByRemarksKey` and `backoff` are NOT built here — the probe is tier-specific (ERPNext's
 * `remarks` stamp; a future tier's own anchor) and the production backoff delay is a policy choice —
 * both are injected by the caller (`index.ts`) into the returned deps object.
 *
 * Integration-only (like `index.ts`/`readModelWriters.ts`): not unit-tested through Vitest, verified by
 * `deno check` + `deno test moneyOutboxDeps.test.ts` against a structural fake client.
 */
import { AppError } from '../../../pmo-portal/src/lib/appError.ts';
import type { DispatchMoneyOutboxDeps, ExternalRefMapping, OutboxRow } from '../../../pmo-portal/src/lib/adapterSeam/dispatch.ts';
import type { PmoRecord } from '../../../pmo-portal/src/lib/adapterSeam/contract.ts';
import { emitErpPushOutcome, stableOutcomeCode } from '../_shared/erpPushOutcome.ts';
import type { ServerRunTrace } from '../_shared/serverTelemetry.ts';

/** Structural service-role client seam this module needs: `.from(t).{select,insert,update}` +
 *  `.rpc(fn,args)`. The real supabase-js client satisfies this at runtime but is not nominally
 *  assignable (thenable `PostgrestFilterBuilder`) — callers cast `as never` at the boundary, matching
 *  `index.ts`'s existing cast idiom. */
export interface OutboxServiceClient {
  from(table: string): OutboxTableClient;
  rpc(fn: string, args: Record<string, unknown>): Promise<{ data: unknown; error: { message: string; code?: string } | null }>;
}
export interface OutboxTableClient {
  select(columns: string): OutboxSelectChain;
  insert(row: unknown): OutboxInsertChain;
  update(patch: unknown): OutboxUpdateChain;
}
export interface OutboxSelectChain extends PromiseLike<{ data: unknown; error: { message: string; code?: string } | null }> {
  eq(column: string, value: string): OutboxSelectChain;
  maybeSingle(): Promise<{ data: unknown; error: { message: string; code?: string } | null }>;
}
export interface OutboxInsertChain {
  select(columns: string): { single(): Promise<{ data: unknown; error: { message: string; code?: string } | null }> };
}
export interface OutboxUpdateChain {
  eq(column: string, value: string): OutboxUpdateChain;
  select(columns: string): Promise<{ data: unknown[] | null; error: { message: string; code?: string } | null }>;
}

interface OutboxDbRow {
  id: string;
  domain: string;
  pmo_record_id: string;
  idempotency_key: string;
  state: OutboxRow['state'];
  external_record_id: string | null;
  canonical: PmoRecord | null;
  claim_generation: number;
  payload_digest: string | null;
  last_error?: string | null;
  attempt_count?: number;
  claimed_at?: string | null;
}

function mapRow(row: OutboxDbRow): OutboxRow {
  return {
    id: row.id,
    domain: row.domain,
    pmoRecordId: row.pmo_record_id,
    idempotencyKey: row.idempotency_key,
    state: row.state,
    externalRecordId: row.external_record_id,
    canonical: row.canonical,
    claimGeneration: row.claim_generation,
    payloadDigest: row.payload_digest ?? null,
    lastError: row.last_error ?? null,
  };
}

/** M-3 (audit): a stable canonical digest of the command's material payload — used to bind the
 *  idempotency key to its payload so key-reuse with a different amount/party/refs is rejected, not
 *  silently reconciled to the original. Sorted-key canonical JSON of the record (idempotencyKey itself
 *  excluded — it is the key, not the payload) + operation + domain, SHA-256 hex. */
export async function canonicalCommandDigest(command: { domain: string; operation: string; record: Record<string, unknown> }): Promise<string> {
  const canonical = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(canonical);
    if (v && typeof v === 'object') {
      return Object.keys(v as Record<string, unknown>).sort().reduce<Record<string, unknown>>((acc, k) => {
        acc[k] = canonical((v as Record<string, unknown>)[k]);
        return acc;
      }, {});
    }
    return v;
  };
  const material = JSON.stringify({ domain: command.domain, operation: command.operation, record: canonical(command.record) });
  const bytes = new TextEncoder().encode(material);
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** The claim's named refusal of a queued procurement create: `procurement-(payment|create)-refused: <reason>`. */
export function isQueuedProcurementRefusal(message: unknown): boolean {
  return typeof message === 'string' && /^procurement-(payment|create)-refused: [a-z_]+$/.test(message);
}

/** RPC helper: `claim_outbox_for_commit`/`quarantine_committing` both return a single composite row or
 *  `NULL` (not-claimable-now) — never a Postgrest error for the "not claimable" case. A real error
 *  (connectivity, bad grant) throws. */
async function callRowRpc(
  client: OutboxServiceClient, fn: string, id: string, onRaw?: (raw: OutboxDbRow) => void,
): Promise<OutboxRow | null> {
  const { data, error } = await client.rpc(fn, { p_id: id });
  if (error) {
    // The claim refuses a queued procurement create the org's current purchase rules would refuse (0368/0373): nothing
    // was claimed and nothing reaches ERP. That is a business refusal with a named reason, not a server failure.
    if (fn === 'claim_outbox_for_commit' && isQueuedProcurementRefusal(error.message)) throw new AppError(error.message, 'commit-rejected');
    throw new AppError(error.message, error.code);
  }
  // PostgREST serializes a NULL composite return as a row of ALL-NULL FIELDS (`{id:null,state:null,…}`),
  // NOT as JSON null — so the not-claimable case must be detected by the never-null PK, not by falsiness.
  // (Found live: a same-key retry against a fresh `committing` row — the F1 back-off flow — got a
  // state:null row here and 500'd in reconcileOutbox instead of backing off. Unit deps return real
  // nulls and pgTAP sees SQL NULL; only the served PostgREST boundary exposes this.)
  if (!data || (data as OutboxDbRow).id == null) return null;
  onRaw?.(data as OutboxDbRow);
  return mapRow(data as OutboxDbRow);
}

/** RPC helper for the int-returning fenced write-backs (`finalize_outbox`/`mark_outbox_held`): they
 *  return the affected row count (1 = this caller owned+applied; 0 = superseded/not-applicable). */
async function callCountRpc(client: OutboxServiceClient, fn: string, args: Record<string, unknown>): Promise<number> {
  const { data, error } = await client.rpc(fn, args);
  if (error) throw new AppError(error.message, error.code);
  return typeof data === 'number' ? data : Number(data ?? 0);
}

const defaultBackoff = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 250));

export interface DbMoneyOutboxDepsOpts {
  serviceClient: OutboxServiceClient;
  orgId: string;
  externalTier: string;
  /** The command's operation ('create'|'update'|'transition') — the outbox row's `operation` column
   *  (0095 NOT NULL) is fixed for the lifetime of one command's outbox row, so it is closed over here
   *  rather than threaded through every `DispatchMoneyOutboxDeps` method signature. */
  operation: 'create' | 'update' | 'transition';
  /** Tier-specific recovery probe (ERPNext's anchor-key / PE composite probe, ADR-0058 §3) — injected,
   *  not built here (this module is tier-agnostic). */
  probeByRemarksKey: DispatchMoneyOutboxDeps['probeByRemarksKey'];
  /** C-1 per-kind reissue policy (ADR-0058 §4): `false` for a MUTABLE-anchor money doc (Payment Entry)
   *  whose post-window recovery no-hit must be HELD not reissued; `true` (default) for every
   *  immutable-/no-anchor kind (reissue-capable). Set by the ERPNext factory from the doctype. */
  reissueOnInconclusiveAbsence?: boolean;
  /** C-1 composite-probe payload persisted at INSERT (party_type/party/paid_amount/reference names +
   *  the claim-window basis) so the SWEEP recovery path can run the same deterministic probe as the
   *  sync retry path. `undefined` (every non-PE / pre-C-1 caller) ⇒ no payload column written. */
  payload?: Record<string, unknown>;
  /** M-3 (audit): the canonical digest of THIS command's payload (`canonicalCommandDigest`) — persisted
   *  at insert + exposed on the deps so dispatch can reject key-reuse with a different payload. */
  payloadDigest?: string;
  /** Server-observed case lines, checked atomically against the pending outbox insert. */
  procurementSnapshot?: { caseId: string; lines: readonly { name: string; description?: string | null; quantity: number | string; rate: number | string | null }[] };
  /** Raw receipt command witness, set only at the trusted dispatch boundary. */
  procurementInputDigest?: string;
  /** #1783 item 1: verify a LEGACY accepted receipt row (no stored digest) before any new write.
   *  Only the receipt-line guard path sets this (the ORIGINAL inbound command carried caller-directed
   *  lines), so other document kinds and whole-purchase Basic receipts keep the shipped digest skip.
   *  `material` is the tier's own digest material rule — the SAME computation the resolver applies to
   *  a current payload (ERPNext excludes `created_after`; Odoo also excludes the window keys and
   *  `DERIVED_KEYS`). The synthesized digest is IN-MEMORY ONLY: nothing is persisted, no schema, no
   *  marker. An unreadable row (no payload / no operation) fails closed. */
  verifyLegacyReceiptDigest?: { material: (payload: Record<string, unknown>) => Record<string, unknown> };
  /** Older stored digests of this same command (`DispatchMoneyOutboxDeps.legacyPayloadDigests`). */
  legacyPayloadDigests?: readonly string[];
  /** BLOCK 7: the VERIFIED dispatching user (index.ts's `verified.sub` — never a client-supplied
   *  field), persisted at INSERT into `actor_user_id` (0108). The caller's identity otherwise lives
   *  only in the live request JWT, so a LATER sweep finalize cannot attribute the author and
   *  `sales_invoices.author_user_id` lands NULL — voiding the approver≠author SoD. `undefined` (a
   *  machine/sweep-originated command, and every pre-0108 caller) ⇒ the column is not written. */
  actorUserId?: string;
  /** Domain-specific `external_refs.external_record_id` encoder (e.g. the companies "<Doctype>:<name>"
   *  prefix, index.ts) applied INSIDE the fenced `finalize_outbox` write so the moved-in-RPC ref
   *  matches the pre-H-1 caller encoding. Default identity (the bare ERP name). */
  encodeExternalRecordId?: (mapping: ExternalRefMapping) => string;
  /** Production backoff delay before re-reading a fresh (live-owned) `committing` row. Defaults to a
   *  small real delay; tests inject an instant/fast one. */
  backoff?: () => Promise<void>;
  /** FIX 2 (round-9 SHOULD-FIX): the post-window RECOVERY-REISSUE authorization re-check. Supplied by
   *  the SWEEP recovery path (which reconstructs a frozen command with no fresh dispatch gate) so a
   *  quarantined immutable-anchor row reissued after its actor was demoted/deactivated is HELD, not
   *  posted. The synchronous dispatch path leaves it undefined — its gate already ran fresh for the
   *  current caller (see `dispatch.ts` `reauthorizeRecoveryReissue`). */
  reauthorizeRecoveryReissue?: () => Promise<{ ok: boolean; message: string }>;
  /** Server telemetry (#3305): the sweep run's trace. When present, each transition THIS deps instance
   *  made is recorded on it as a `money.push` child span (+ a failure log), parented to the run root.
   *  Purely observational: the write-backs are byte-for-byte unchanged without it. */
  trace?: ServerRunTrace;
}

/** attempt number + claim time from a raw outbox row, for erp_push_outcome on the recovery paths. */
function claimInfo(raw: OutboxDbRow): { attempt?: number; claimedAtMs?: number } {
  const t = raw.claimed_at ? Date.parse(raw.claimed_at) : NaN;
  return { attempt: raw.attempt_count, claimedAtMs: Number.isNaN(t) ? undefined : t };
}

/** Builds the DB-backed `DispatchMoneyOutboxDeps` for ONE request's org/tier/operation. */
export function createDbMoneyOutboxDeps(opts: DbMoneyOutboxDepsOpts): DispatchMoneyOutboxDeps {
  const { serviceClient, orgId, externalTier, operation } = opts;
  const encodeExternalRecordId = opts.encodeExternalRecordId ?? ((m: ExternalRefMapping) => m.externalRecordId);

  // #1532 S4: erp_push_outcome, emitted only when a fenced write-back reports THIS call transitioned the row
  // (count 1 / a quarantined row). Fire-and-forget after the write returned: never gates, retries or alters it.
  // #3305: opts.trace (the sweep run's telemetry) additionally records the transition as a correlated span.
  const meta = new Map<string, { domain: string; attempt?: number; claimedAtMs?: number }>();
  const outcome = (id: string, kind: 'confirmed' | 'failed' | 'quarantined' | 'held', code?: string): void => {
    const m = meta.get(id);
    if (!m) return; // never emit an event without a domain
    try {
      void emitErpPushOutcome({
        tier: externalTier, domain: m.domain, operation, outcome: kind, errorCode: code,
        attemptCount: m.attempt, durationMs: m.claimedAtMs ? Date.now() - m.claimedAtMs : undefined,
        orgId, outboxId: id,
      }, opts.trace).catch(() => undefined); // mut:ph-money-telemetry
    } catch { /* NFR-PHO-REL-001: a telemetry fault never touches the outbox */ }
  };

  return {
    async readOutbox(domain, pmoRecordId, idempotencyKey) {
      const { data, error } = await serviceClient
        .from('external_command_outbox')
        // Trimmed from '*' to the columns this path consumes. `payload` + `operation` were dropped in
        // the original trim and are read back ONLY for #1783 item 1's legacy-receipt verification
        // (a row with no stored digest, reached by a caller-line-intent command) — identity stays
        // scoped to the same 4-tuple, nothing is written back, and every other domain/kind ignores them.
        .select('id,domain,pmo_record_id,idempotency_key,state,external_record_id,canonical,claim_generation,payload_digest,payload,operation,last_error')
        .eq('org_id', orgId)
        .eq('domain', domain)
        .eq('pmo_record_id', pmoRecordId)
        .eq('idempotency_key', idempotencyKey)
        .maybeSingle();
      if (error) throw new AppError(error.message, error.code);
      if (!data) return null;
      const raw = data as OutboxDbRow & { payload: unknown; operation: unknown };
      const row = mapRow(raw);
      // Existence alone must not bypass the key↔payload binding: a legacy receipt row (pre-M-3, no
      // stored digest) reached by a caller-line-intent command is verified in memory against its
      // persisted payload + persisted operation, then compared through the SAME M-3 path below.
      if (!row.payloadDigest && opts.verifyLegacyReceiptDigest) {
        const payload = raw.payload;
        const operation = raw.operation;
        if (!payload || typeof payload !== 'object' || Array.isArray(payload)
            || typeof operation !== 'string' || operation.length === 0) {
          throw new AppError('The earlier attempt for this key cannot be verified from its stored command', 'commit-rejected');
        }
        row.payloadDigest = await canonicalCommandDigest({
          domain: row.domain,
          operation,
          record: opts.verifyLegacyReceiptDigest.material(payload as Record<string, unknown>),
        });
      }
      meta.set(row.id, { ...meta.get(row.id), domain: row.domain });
      return row;
    },

    async insertOutboxPending(domain, pmoRecordId, idempotencyKey) {
      if (domain === 'procurement' && opts.procurementSnapshot) {
        const { data, error } = await serviceClient.rpc('insert_procurement_outbox_pending', {
          p_org: orgId, p_record_id: pmoRecordId, p_key: idempotencyKey,
          p_tier: externalTier, p_operation: operation, p_payload: opts.payload ?? null,
          p_digest: opts.payloadDigest ?? null, p_actor: opts.actorUserId ?? null,
          p_case: opts.procurementSnapshot.caseId, p_snapshot: opts.procurementSnapshot.lines,
        });
        if (error) {
          const err = new Error(error.message) as Error & { code?: string };
          err.code = error.code;
          throw err;
        }
        return mapRow(data as OutboxDbRow);
      }
      // Slice A (migration 0151, AC-TSC-R2): the timesheets push INSERT is serialized against a
      // concurrent re-open and re-verifies status='Approved' server-side via the named-guard RPC, so a
      // sync push that raced a re-open (the sheet flipped to Draft between the gate read and this
      // insert) raises BEFORE inserting — no orphan row, no ERP POST, no reconcile loop (dispatch's
      // insertOutboxPending catch rethrows the non-23505). Every other domain takes the generic insert
      // byte-for-byte. The RPC adds NO command and NO ERP call — only the named lock + status re-check
      // around the EXISTING insert (F3).
      if (domain === 'timesheets') {
        const { data, error } = await serviceClient.rpc('insert_timesheet_outbox_pending', {
          p_org: orgId,
          p_domain: domain,
          p_record_id: pmoRecordId,
          p_key: idempotencyKey,
          p_tier: externalTier,
          p_operation: operation,
          p_payload: opts.payload ?? null,
          p_digest: opts.payloadDigest ?? null,
          p_actor: opts.actorUserId ?? null,
        });
        if (error) {
          // Preserve the raw pg error code (same shape as the generic insert below) — dispatch.ts's
          // dispatchMoneyWrite branches on `(error as { code?: string }).code`.
          const err = new Error(error.message) as Error & { code?: string };
          err.code = error.code;
          throw err;
        }
        return mapRow(data as OutboxDbRow);
      }
      const { data, error } = await serviceClient
        .from('external_command_outbox')
        .insert({
          org_id: orgId,
          domain,
          pmo_record_id: pmoRecordId,
          idempotency_key: idempotencyKey,
          external_tier: externalTier,
          operation,
          state: 'pending',
          // C-1: persist the composite-probe inputs so the sweep recovery path can probe deterministically.
          ...(opts.payload ? { payload: opts.payload } : {}),
          // M-3: persist the payload digest so a later key-reuse with a different payload is rejected.
          ...(opts.payloadDigest ? { payload_digest: opts.payloadDigest } : {}),
          ...(opts.procurementInputDigest ? { procurement_input_digest: opts.procurementInputDigest } : {}),
          // BLOCK 7 (0108): persist the VERIFIED dispatching actor so a deferred sweep finalize can
          // attribute the author (the request JWT is long gone by then). Omitted when unknown.
          ...(opts.actorUserId ? { actor_user_id: opts.actorUserId } : {}),
        })
        .select('id,domain,pmo_record_id,idempotency_key,state,external_record_id,canonical,claim_generation,payload_digest')
        .single();
      if (error) {
        // Preserve the raw pg error code (23505 = the unique 4-tuple race) — dispatch.ts's
        // dispatchMoneyWrite branches on `(error as { code?: string }).code`.
        const err = new Error(error.message) as Error & { code?: string };
        err.code = error.code;
        throw err;
      }
      return mapRow(data as OutboxDbRow);
    },

    async claimOutboxForCommit(id) {
      try {
        return await callRowRpc(serviceClient, 'claim_outbox_for_commit', id, (raw) =>
          meta.set(raw.id, { domain: raw.domain, attempt: raw.attempt_count, claimedAtMs: Date.now() }));
      } catch (err) {
        // A refused claim never wrote to ERP. Fail the never-claimed pending row (and spend its automatic attempts) so
        // it stops holding its bill and is never re-driven (0682); a row that was ever claimed is left alone. A failed
        // write here is ignored: the original refusal is what the caller needs, and 0682 releases a stale holder on demand.
        if (err instanceof AppError && err.code === 'commit-rejected' && isQueuedProcurementRefusal(err.message)) {
          await serviceClient.rpc('fail_refused_payment_claim', { p_id: id, p_error: err.message });
        }
        throw err;
      }
    },
    async quarantineCommitting(id) {
      let raw: OutboxDbRow | undefined;
      const row = await callRowRpc(serviceClient, 'quarantine_committing', id, (r) => { raw = r; });
      // 0096: a row comes back only when THIS call moved committing → quarantined (null otherwise).
      if (row && row.state === 'quarantined') {
        meta.set(id, { ...meta.get(id), domain: row.domain, ...(raw ? claimInfo(raw) : {}) });
        outcome(id, 'quarantined', 'committing-lease-expired');
      }
      return row;
    },

    async markOutboxCommitted(id, externalRecordId, canonical, claimGeneration) {
      const { data, error } = await serviceClient
        .from('external_command_outbox')
        .update({ state: 'committed', external_record_id: externalRecordId, canonical })
        .eq('id', id)
        .eq('claim_generation', String(claimGeneration))
        .select('id');
      if (error) throw new AppError(error.message, error.code);
      return data?.length ?? 0;
    },

    // H-1 (finalization TOCTOU fix): the fenced external_refs upsert (state stays committed). The
    // domain-specific external_record_id encoding (companies prefix) is applied here, BEFORE the RPC,
    // so the moved-in-RPC ref matches the pre-H-1 caller-side encoding.
    recordOutboxRef: (id, claimGeneration, mapping) =>
      callCountRpc(serviceClient, 'record_outbox_ref', {
        p_id: id,
        p_generation: claimGeneration,
        p_domain: mapping.domain,
        p_pmo_record_id: mapping.pmoRecordId,
        p_external_tier: mapping.externalTier,
        p_external_record_id: encodeExternalRecordId(mapping),
      }),

    // H-1: the fenced committed→confirmed promotion (run LAST, after the mirror).
    async confirmOutbox(id, claimGeneration) {
      const n = await callCountRpc(serviceClient, 'confirm_outbox', { p_id: id, p_generation: claimGeneration });
      if (n === 1) outcome(id, 'confirmed');
      return n;
    },

    // C-1 (PE mutable anchor): the fenced committing→held transition for a recovery-inconclusive PE.
    async markOutboxHeld(id, reason, claimGeneration) {
      const n = await callCountRpc(serviceClient, 'mark_outbox_held', { p_id: id, p_generation: claimGeneration, p_reason: reason });
      if (n === 1) outcome(id, 'held', stableOutcomeCode(reason));
      return n;
    },

    reissueOnInconclusiveAbsence: opts.reissueOnInconclusiveAbsence ?? true,

    async markOutboxFailed(id, lastError, claimGeneration, terminal) {
      if (terminal === 'setup-refusal') {
        // 2960: failed with the automatic attempts spent — the sweep never re-drives a refusal only a person can fix.
        const n = await callCountRpc(serviceClient, 'fail_outbox_setup_refusal', { p_id: id, p_generation: claimGeneration, p_error: lastError });
        if (n === 1) outcome(id, 'failed', stableOutcomeCode(lastError));
        return n;
      }
      if (terminal === true) {
        const n = await callCountRpc(serviceClient, 'fail_captured_invoice_payment', { p_id: id, p_generation: claimGeneration });
        if (n === 1) outcome(id, 'failed', 'captured_invoice_payment_rejected');
        return n;
      }
      const { data, error } = await serviceClient
        .from('external_command_outbox')
        // 0357: the retry delay runs from the failure, so the failure stamps updated_at.
        .update({ state: 'failed', last_error: lastError, updated_at: new Date().toISOString() })
        .eq('id', id)
        .eq('claim_generation', String(claimGeneration))
        .select('id');
      if (error) throw new AppError(error.message, error.code);
      const n = data?.length ?? 0;
      if (n === 1) outcome(id, 'failed', stableOutcomeCode(lastError));
      return n;
    },

    probeByRemarksKey: opts.probeByRemarksKey,
    backoff: opts.backoff ?? defaultBackoff,
    payloadDigest: opts.payloadDigest,
    ...(opts.legacyPayloadDigests?.length ? { legacyPayloadDigests: opts.legacyPayloadDigests } : {}),
    // FIX 2: undefined on the synchronous path (byte-for-byte); the sweep recovery path supplies it.
    ...(opts.reauthorizeRecoveryReissue ? { reauthorizeRecoveryReissue: opts.reauthorizeRecoveryReissue } : {}),
  };
}
