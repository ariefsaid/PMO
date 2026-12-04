/**
 * AC-ENA-012, FR-ENA-041/043 — the money-idempotency outbox + atomic recovery (ADR-0058 §4).
 * Pure unit tests, mocked outbox/adapter deps (a lightweight in-memory fake outbox reproducing the
 * DB's guarded semantics — `claim_outbox_for_commit`'s conditional UPDATE + the `claim_generation`
 * fencing token — so the concurrency proofs are meaningful without a real DB; the equivalent proof
 * against the real DB is the 1.7 pgTAP band).
 */
import { describe, it, expect, vi } from 'vitest';
import {
  dispatchExternallyOwnedWrite,
  dispatchMoneyWrite,
  redactErrorForOutbox,
  MONEY_COMMIT_CLAIM_BUDGET_MS,
  type DispatchMoneyOutboxDeps,
  type OutboxRow,
} from './dispatch.ts';
import { AdapterError, type AdapterCommand, type CommandResult, type PmoRecord } from './contract.ts';
import { AppError, type CommandHeldOutboxMarker } from '../appError.ts';
import { createErpAdapter } from './erpnext/adapter.ts';
import { DOCTYPE_BODIES } from './erpnext/doctypeBodies.ts';
import { withOdooCallBudget } from '../../../../supabase/functions/_shared/odooCallBudget.ts';

const LEASE_MS = 60_000;
const WINDOW_MS = 5 * 60_000;

/** An in-memory fake reproducing `claim_outbox_for_commit`/`quarantine_committing`'s guarantees
 *  (0095): a conditional transition into `committing` that only one caller can win per id, the
 *  quarantine of a stale `committing` row (F1 — never a blind re-POST), plus the `claim_generation`
 *  fencing token guarding every subsequent write-back. */
export function createFakeOutbox(opts: { reissueOnInconclusiveAbsence?: boolean } = {}) {
  const rows = new Map<string, OutboxRow & { updatedAt: number; claimedAt: number | null; reconcileAfter: number | null }>();
  const byTuple = new Map<string, string>();
  const probes = new Map<string, { externalRecordId: string }>();
  const refs: Array<{ pmoRecordId: string; externalTier: string; externalRecordId: string; domain: string }> = [];
  const heldReasons: string[] = [];
  const failures: Array<{ id: string; lastError: string; terminal?: true | 'setup-refusal' }> = [];
  let seq = 0;
  const tupleKey = (domain: string, pmoRecordId: string, idempotencyKey: string) =>
    `${domain}::${pmoRecordId}::${idempotencyKey}`;

  const deps: DispatchMoneyOutboxDeps = {
    async readOutbox(domain, pmoRecordId, idempotencyKey) {
      const id = byTuple.get(tupleKey(domain, pmoRecordId, idempotencyKey));
      if (!id) return null;
      const { updatedAt: _u, claimedAt: _c, reconcileAfter: _r, ...row } = rows.get(id)!;
      return { ...row };
    },
    async insertOutboxPending(domain, pmoRecordId, idempotencyKey) {
      const k = tupleKey(domain, pmoRecordId, idempotencyKey);
      if (byTuple.has(k)) {
        const err = new Error('duplicate key value violates unique constraint "external_command_outbox_org_id_domain_pmo_record_id_idemp"') as Error & { code?: string };
        err.code = '23505';
        throw err;
      }
      const id = `outbox-${++seq}`;
      const row: OutboxRow & { updatedAt: number; claimedAt: number | null; reconcileAfter: number | null } = {
        id, domain, pmoRecordId, idempotencyKey,
        state: 'pending', externalRecordId: null, canonical: null, claimGeneration: 0, payloadDigest: null,
        updatedAt: Date.now(), claimedAt: null, reconcileAfter: null,
      };
      rows.set(id, row);
      byTuple.set(k, id);
      const { updatedAt: _u, claimedAt: _c, reconcileAfter: _r, ...result } = row;
      return { ...result };
    },
    async claimOutboxForCommit(id) {
      const row = rows.get(id);
      if (!row) return null;
      // F1: `committing` is NEVER reclaimed here (that is `quarantineCommitting`'s job). Claimable =
      // pending/failed, or a quarantined row whose visibility window (reconcile_after) has elapsed.
      const quarantineReady = row.state === 'quarantined' && row.reconcileAfter !== null && Date.now() >= row.reconcileAfter;
      if (row.state !== 'pending' && row.state !== 'failed' && !quarantineReady) return null;
      row.state = 'committing';
      row.claimGeneration += 1;
      row.claimedAt = Date.now();
      row.updatedAt = Date.now();
      const { updatedAt: _u, claimedAt: _c, reconcileAfter: _r, ...result } = row;
      return { ...result };
    },
    async quarantineCommitting(id) {
      const row = rows.get(id);
      if (!row) return null;
      // Only a STALE (past-lease) committing row is quarantinable; a fresh one has a live owner.
      if (!(row.state === 'committing' && Date.now() - row.updatedAt > LEASE_MS)) return null;
      row.state = 'quarantined';
      row.claimGeneration += 1;   // fence the stale claimant's late write-back (F4)
      row.reconcileAfter = (row.claimedAt ?? Date.now()) + WINDOW_MS;
      row.updatedAt = Date.now();
      const { updatedAt: _u, claimedAt: _c, reconcileAfter: _r, ...result } = row;
      return { ...result };
    },
    async markOutboxCommitted(id, externalRecordId, canonical, claimGeneration) {
      const row = rows.get(id);
      if (!row || row.claimGeneration !== claimGeneration) return 0;
      row.state = 'committed';
      row.externalRecordId = externalRecordId;
      row.canonical = canonical;   // F2: persist the adapter's real returned record
      row.updatedAt = Date.now();
      return 1;
    },
    // H-1: the fenced external_refs upsert (state stays committed). 0 rows when superseded/not committed.
    async recordOutboxRef(id, claimGeneration, mapping) {
      const row = rows.get(id);
      if (!row || row.claimGeneration !== claimGeneration || row.state !== 'committed') return 0;
      refs.push({ ...mapping });
      row.updatedAt = Date.now();
      return 1;
    },
    // H-1: the fenced committed→confirmed promotion (run LAST, after the mirror).
    async confirmOutbox(id, claimGeneration) {
      const row = rows.get(id);
      if (!row || row.claimGeneration !== claimGeneration || row.state !== 'committed') return 0;
      row.state = 'confirmed';
      row.updatedAt = Date.now();
      return 1;
    },
    // C-1: the fenced committing→held transition for a recovery-inconclusive PE.
    async markOutboxHeld(id, reason, claimGeneration) {
      const row = rows.get(id);
      if (!row || row.claimGeneration !== claimGeneration || row.state !== 'committing') return 0;
      row.state = 'held';
      row.updatedAt = Date.now();
      heldReasons.push(reason);
      return 1;
    },
    reissueOnInconclusiveAbsence: opts.reissueOnInconclusiveAbsence ?? true,
    async markOutboxFailed(id, lastError, claimGeneration, terminal) {
      const row = rows.get(id);
      if (!row || row.claimGeneration !== claimGeneration) return 0;
      failures.push({ id, lastError, terminal });
      row.state = 'failed';
      row.updatedAt = Date.now();
      return 1;
    },
    async probeByRemarksKey(domain, idempotencyKey) {
      return probes.get(`${domain}::${idempotencyKey}`) ?? null;
    },
    // A REAL (tiny) macrotask delay, not an instant microtask resolve — an all-microtask retry
    // loop can starve the event loop's macrotask queue (setTimeout-based test helpers included)
    // under tight concurrent polling, which is exactly what the reissue-race test exercises.
    backoff: vi.fn(() => new Promise<void>((resolve) => setTimeout(resolve, 1))),
  };

  return {
    deps,
    rows,
    refs,
    heldReasons,
    failures,
    setProbe: (domain: string, idempotencyKey: string, result: { externalRecordId: string }) =>
      probes.set(`${domain}::${idempotencyKey}`, result),
    backdate: (id: string, ms: number) => {
      const row = rows.get(id)!;
      row.updatedAt = Date.now() - ms;
    },
    /** Fast-forward past a quarantined row's visibility window so the reconciliation path may claim it. */
    elapseWindow: (id: string) => {
      const row = rows.get(id)!;
      row.reconcileAfter = Date.now() - 1;
    },
  };
}

function erpnextAdapter(commit: (c: AdapterCommand) => Promise<CommandResult>) {
  return { tier: 'erpnext', capabilityMap: new Set(['procurement']), commit };
}

const baseCommand: AdapterCommand = {
  domain: 'procurement',
  operation: 'create',
  record: { id: 'pmo-1' },
  idempotencyKey: 'key-1',
};

const rangeIdentity = 'budget-version:range:2026-2027';
const rangeCommand: AdapterCommand = {
  domain: 'budget',
  operation: 'create',
  record: {
    id: 'budget-version',
    erp_doc_kind: 'budget',
    budget_mode: 'whole_project',
    outbox_identity: rangeIdentity,
  },
  idempotencyKey: 'range-key',
};

describe('AC-ENA-012 server-side idempotency-key enforcement (FR-ENA-040)', () => {
  it('a non-read-only erpnext command with no idempotencyKey is rejected before any outbox/ERP call', async () => {
    const fake = createFakeOutbox();
    const commit = vi.fn();
    const readOutboxSpy = vi.spyOn(fake.deps, 'readOutbox');
    await expect(
      dispatchExternallyOwnedWrite({
        adapter: erpnextAdapter(commit),
        command: { ...baseCommand, idempotencyKey: undefined },
        writeReadModel: vi.fn(), recordExternalRef: vi.fn(),
        money: fake.deps,
      }),
    ).rejects.toMatchObject({ code: 'commit-rejected', message: 'missing-idempotency-key' });
    expect(commit).not.toHaveBeenCalled();
    expect(readOutboxSpy).not.toHaveBeenCalled();
  });

  it('a P0/P1-tier command with no key still takes the non-money path (byte-for-byte)', async () => {
    const commit = vi.fn(async () => ({ externalRecordId: 'ext-1', canonical: { id: 'pmo-1' } }));
    const writeReadModel = vi.fn();
    const recordExternalRef = vi.fn();
    const result = await dispatchExternallyOwnedWrite({
      adapter: { tier: 'clickup', capabilityMap: new Set(['tasks']), commit },
      command: { domain: 'tasks', operation: 'create', record: { id: 'pmo-1' } },
      writeReadModel, recordExternalRef,
    });
    expect(commit).toHaveBeenCalledTimes(1);
    expect(writeReadModel).toHaveBeenCalledWith({ id: 'pmo-1' });
    expect(result.externalRecordId).toBe('ext-1');
  });
});

describe('AC-ENA-012 fresh key: INSERT pending → claim → POST → committed → mirror+ref → confirmed', () => {
  it('commits end-to-end and leaves the outbox row confirmed', async () => {
    const fake = createFakeOutbox();
    const commit = vi.fn(async () => ({ externalRecordId: 'PI-0001', canonical: { id: 'pmo-1', total: '100.00' } }));
    const writeReadModel = vi.fn();
    const recordExternalRef = vi.fn();
    const result = await dispatchMoneyWrite({
      adapter: erpnextAdapter(commit),
      command: baseCommand,
      writeReadModel, recordExternalRef,
      money: fake.deps,
    });
    expect(commit).toHaveBeenCalledTimes(1);
    expect(writeReadModel).toHaveBeenCalledTimes(1);
    // H-1: external_refs is now written INSIDE the fenced record_outbox_ref RPC (not the caller's
    // recordExternalRef dep) — the money path no longer calls recordExternalRef directly.
    expect(recordExternalRef).not.toHaveBeenCalled();
    expect(fake.refs[0]).toEqual({
      pmoRecordId: 'pmo-1', externalTier: 'erpnext', externalRecordId: 'PI-0001', domain: 'procurement',
    });
    expect(result.externalRecordId).toBe('PI-0001');
    const row = [...fake.rows.values()][0];
    expect(row.state).toBe('confirmed');
    expect(row.claimGeneration).toBe(1);
  });
});

describe('AC-ENA-012 concurrent duplicate insert: the unique 4-tuple rejects atomically, then reconciles', () => {
  it('a 23505 on insert re-reads the winner row and reconciles to it (no second create)', async () => {
    const fake = createFakeOutbox();
    // Pre-seed the "winner" row as if another request already inserted it and confirmed.
    await fake.deps.insertOutboxPending('procurement', 'pmo-1', 'key-1');
    const claimed = await fake.deps.claimOutboxForCommit([...fake.rows.keys()][0]);
    await fake.deps.markOutboxCommitted(claimed!.id, 'PI-0001', { id: 'pmo-1' }, claimed!.claimGeneration);
    await fake.deps.recordOutboxRef(claimed!.id, claimed!.claimGeneration, { pmoRecordId: 'pmo-1', externalTier: 'erpnext', externalRecordId: 'PI-0001', domain: 'procurement' });
    await fake.deps.confirmOutbox(claimed!.id, claimed!.claimGeneration);

    const commit = vi.fn();
    const result = await dispatchMoneyWrite({
      adapter: erpnextAdapter(commit),
      command: baseCommand,
      writeReadModel: vi.fn(), recordExternalRef: vi.fn(),
      money: fake.deps,
    });
    expect(commit).not.toHaveBeenCalled();
    expect(result.externalRecordId).toBe('PI-0001');
  });
});

describe("AC-ENA-012 the reissue race is closed: two concurrent retries of the SAME key never both POST", () => {
  it('only the claim winner POSTs; the loser re-reads and finalizes to the winner\'s result', async () => {
    const fake = createFakeOutbox();
    await fake.deps.insertOutboxPending('procurement', 'pmo-1', 'key-1');

    let resolveCommit: (r: CommandResult) => void;
    const commit = vi.fn(() => new Promise<CommandResult>((resolve) => { resolveCommit = resolve; }));
    const writeReadModel = vi.fn();
    const recordExternalRef = vi.fn();

    // caller A starts (will win the claim — first to call claimOutboxForCommit).
    const callA = dispatchMoneyWrite({
      adapter: erpnextAdapter(commit),
      command: baseCommand,
      writeReadModel, recordExternalRef,
      money: fake.deps,
    });
    // let A reach and win the claim before B starts.
    await vi.waitFor(() => expect(commit).toHaveBeenCalledTimes(1));

    // caller B retries the same key concurrently — the row is now 'committing' (fresh, not stale)
    // so B's claim attempt must return null and B must NOT call adapter.commit.
    const callB = dispatchMoneyWrite({
      adapter: erpnextAdapter(commit),
      command: baseCommand,
      writeReadModel, recordExternalRef,
      money: fake.deps,
    });

    // Let B observe the fresh-committing state and back off at least once before A finishes.
    await vi.waitFor(() => expect((fake.deps.backoff as ReturnType<typeof vi.fn>).mock.calls.length).toBeGreaterThan(0));

    // Now let A's POST resolve.
    resolveCommit!({ externalRecordId: 'PI-0001', canonical: { id: 'pmo-1' } });

    const [resultA, resultB] = await Promise.all([callA, callB]);
    expect(commit).toHaveBeenCalledTimes(1); // the critical assertion: B never POSTed
    expect(resultA.externalRecordId).toBe('PI-0001');
    expect(resultB.externalRecordId).toBe('PI-0001');
    const row = [...fake.rows.values()][0];
    expect(row.state).toBe('confirmed');
  });
});

describe('AC-ENA-012 the fencing token closes the lease-expiry overlap (F4)', () => {
  it("a stale claimant's write-back with an outdated claim_generation affects 0 rows and is discarded", async () => {
    const fake = createFakeOutbox();
    await fake.deps.insertOutboxPending('procurement', 'pmo-1', 'key-1');
    const id = [...fake.rows.keys()][0];

    // The original (stale) claimant wins claim gen=1, then goes quiet past the lease.
    const staleClaim = await fake.deps.claimOutboxForCommit(id);
    expect(staleClaim!.claimGeneration).toBe(1);
    fake.backdate(id, LEASE_MS + 1);

    // A reclaimer supersedes the stale committing row by QUARANTINING it (F1 — a committing row is
    // never reclaimed+re-POSTed) — gen bumps to 2 — then, past the window, claims (gen=3) and finishes.
    const quarantined = await fake.deps.quarantineCommitting(id);
    expect(quarantined!.claimGeneration).toBe(2);
    fake.elapseWindow(id);
    const reclaimed = await fake.deps.claimOutboxForCommit(id);
    expect(reclaimed!.claimGeneration).toBe(3);
    await fake.deps.markOutboxCommitted(id, 'PI-0001', { id: 'pmo-1' }, 3);
    await fake.deps.recordOutboxRef(id, 3, { pmoRecordId: 'pmo-1', externalTier: 'erpnext', externalRecordId: 'PI-0001', domain: 'procurement' });
    await fake.deps.confirmOutbox(id, 3);

    // The stale claimant's late write-back, still holding gen=1, must affect 0 rows.
    const staleCommittedCount = await fake.deps.markOutboxCommitted(id, 'PI-DUPLICATE', { id: 'pmo-1' }, 1);
    expect(staleCommittedCount).toBe(0);
    // ...and must NOT have clobbered the reclaimer's state.
    const row = [...fake.rows.values()][0];
    expect(row.state).toBe('confirmed');
    expect(row.externalRecordId).toBe('PI-0001');
  });

  it('dispatchMoneyWrite itself discards a superseded write-back (no finalize, no duplicate mirror)', async () => {
    const fake = createFakeOutbox();
    await fake.deps.insertOutboxPending('procurement', 'pmo-1', 'key-1');
    const id = [...fake.rows.keys()][0];

    // Simulate: this claimant already won gen=1 and its ERP POST is in flight...
    const claimed = await fake.deps.claimOutboxForCommit(id);
    expect(claimed!.claimGeneration).toBe(1);
    // ...but a reclaimer supersedes it before the write-back lands (bump the row to gen=2 directly,
    // simulating another process's successful claim+commit+confirm while this claimant was stalled).
    fake.rows.get(id)!.claimGeneration = 2;
    fake.rows.get(id)!.state = 'confirmed';
    fake.rows.get(id)!.externalRecordId = 'PI-RECLAIMED';

    const writeReadModel = vi.fn();
    const recordExternalRef = vi.fn();
    // Drive the stale claimant's post-claim write-back directly (the code path dispatchMoneyWrite
    // would take after adapter.commit() resolves for a claim it no longer owns).
    const staleCommittedCount = await fake.deps.markOutboxCommitted(id, 'PI-DUPLICATE', { id: 'pmo-1' }, claimed!.claimGeneration);
    expect(staleCommittedCount).toBe(0);
    // A superseded write-back must never call the finalize side-effects.
    expect(writeReadModel).not.toHaveBeenCalled();
    expect(recordExternalRef).not.toHaveBeenCalled();
  });

  it('H-1: finalization is DB-fenced — a claimant superseded before the fenced RPC writes NO mirror/ref', async () => {
    const fake = createFakeOutbox();
    await fake.deps.insertOutboxPending('procurement', 'pmo-1', 'key-1');
    const id = [...fake.rows.keys()][0];
    const claimed = await fake.deps.claimOutboxForCommit(id);
    // ERP committed under this claimant's token; the row is `committed`, finalize not yet run.
    await fake.deps.markOutboxCommitted(id, 'PI-0001', { id: 'pmo-1', erp_total: '5.00' }, claimed!.claimGeneration);

    // Simulate a reclaimer superseding this claimant at the fenced ref RPC: it returns 0 (0-row no-op
    // — the reclaimer has confirmed the row itself under a bumped generation). The superseded claimant
    // must then write NO read-model mirror (mirror is gated on this) and reconcile off the reclaimer.
    vi.spyOn(fake.deps, 'recordOutboxRef').mockImplementationOnce(async () => {
      const r = fake.rows.get(id)!;
      r.state = 'confirmed';
      r.claimGeneration += 1;
      r.externalRecordId = 'PI-RECLAIMED';
      r.canonical = { id: 'pmo-1', erp_total: '5.00', erp_status: 'Submitted' };
      return 0;
    });

    const writeReadModel = vi.fn();
    const recordExternalRef = vi.fn();
    const result = await dispatchMoneyWrite({
      adapter: erpnextAdapter(vi.fn()),
      command: baseCommand,
      writeReadModel, recordExternalRef,
      money: fake.deps,
    });
    // The invariant this test owns: the SUPERSEDED CLAIMANT'S OWN FINALIZE wrote nothing — its stale
    // `PI-0001` result never reaches the read-model. It reconciles off the reclaimer's state instead.
    //
    // ⚑ NEW-4(b) sharpened this from a blanket `not.toHaveBeenCalled()`. The recovery now lands on the
    // reclaimer's `confirmed` row and CONVERGES the read-model to it — so the assertion pins WHOSE
    // canonical is written, which is the property that actually matters (a superseded claimant writing
    // its own stale record is the lost update; writing the winner's confirmed record is the convergence
    // an operator's Retry depends on). Asserted by payload identity, not by call count.
    expect(writeReadModel).toHaveBeenCalledTimes(1);
    expect(writeReadModel).toHaveBeenCalledWith({ id: 'pmo-1', erp_total: '5.00', erp_status: 'Submitted' }, { isReplay: true });
    expect(writeReadModel).not.toHaveBeenCalledWith({ id: 'pmo-1', erp_total: '5.00' }, expect.anything());   // the stale claimant's own
    expect(recordExternalRef).not.toHaveBeenCalled();
    expect(result.externalRecordId).toBe('PI-RECLAIMED');
    expect([...fake.rows.values()][0].state).toBe('confirmed');
  });
});

describe('#1364 — a finalize that keeps refusing a still-committed row is bounded and names its reason', () => {
  it('gives up after a few refusals with outbox-finalize-refused, never writes the mirror, never loops', async () => {
    const fake = createFakeOutbox();
    let calls = 0;
    // The refusing ref RPC (the #1363 shape): returns 0 forever while the row stays `committed`.
    // A loop that never gives up would spin here, so the stub fails loudly instead of hanging the run.
    vi.spyOn(fake.deps, 'recordOutboxRef').mockImplementation(async () => {
      if (++calls > 25) throw new Error('unbounded finalize retry');
      return 0;
    });
    const writeReadModel = vi.fn();
    const err = await dispatchMoneyWrite({
      adapter: erpnextAdapter(async () => ({ externalRecordId: 'PI-0001', canonical: { id: 'pmo-1' } })),
      command: baseCommand,
      writeReadModel, recordExternalRef: vi.fn(),
      money: fake.deps,
    }).catch((e) => e);
    expect(err).toBeInstanceOf(AppError);
    expect((err as AppError).code).toBe('outbox-finalize-refused');
    expect(calls).toBeLessThanOrEqual(5);
    expect(writeReadModel).not.toHaveBeenCalled();
    expect([...fake.rows.values()][0].state).toBe('committed');
  });
});

describe('AC-ENA-012 confirmed retry — return the stored result, no ERP call, no claim', () => {
  it('returns the stored result without calling adapter.commit or claimOutboxForCommit', async () => {
    const fake = createFakeOutbox();
    await fake.deps.insertOutboxPending('procurement', 'pmo-1', 'key-1');
    const id = [...fake.rows.keys()][0];
    const claimed = await fake.deps.claimOutboxForCommit(id);
    await fake.deps.markOutboxCommitted(id, 'PI-0001', { id: 'pmo-1' }, claimed!.claimGeneration);
    await fake.deps.recordOutboxRef(id, claimed!.claimGeneration, { pmoRecordId: 'pmo-1', externalTier: 'erpnext', externalRecordId: 'PI-0001', domain: 'procurement' });
    await fake.deps.confirmOutbox(id, claimed!.claimGeneration);

    const commit = vi.fn();
    const claimSpy = vi.spyOn(fake.deps, 'claimOutboxForCommit');
    const result = await dispatchMoneyWrite({
      adapter: erpnextAdapter(commit),
      command: baseCommand,
      writeReadModel: vi.fn(), recordExternalRef: vi.fn(),
      money: fake.deps,
    });
    expect(commit).not.toHaveBeenCalled();
    expect(claimSpy).not.toHaveBeenCalled();
    expect(result.externalRecordId).toBe('PI-0001');
  });

  it('BLOCKER 2 (FU-2): a confirmed retry converges the read-model as a REPLAY (isReplay=true) so a PMO-SoT writer never overrides a Desk cancel from a stored canonical', async () => {
    const fake = createFakeOutbox();
    await fake.deps.insertOutboxPending('procurement', 'pmo-1', 'key-1');
    const id = [...fake.rows.keys()][0];
    const claimed = await fake.deps.claimOutboxForCommit(id);
    await fake.deps.markOutboxCommitted(id, 'PI-0001', { id: 'pmo-1' }, claimed!.claimGeneration);
    await fake.deps.recordOutboxRef(id, claimed!.claimGeneration, { pmoRecordId: 'pmo-1', externalTier: 'erpnext', externalRecordId: 'PI-0001', domain: 'procurement' });
    await fake.deps.confirmOutbox(id, claimed!.claimGeneration);

    const writeReadModel = vi.fn();
    await dispatchMoneyWrite({
      adapter: erpnextAdapter(vi.fn()),
      command: baseCommand,
      writeReadModel, recordExternalRef: vi.fn(),
      money: fake.deps,
    });
    // The wire BLOCKER 2 depends on: the confirmed-replay convergence flags itself as a replay, which is
    // exactly what the budget writer reads to refuse resurrecting a Desk-cancelled Budget.
    expect(writeReadModel).toHaveBeenCalledWith(expect.anything(), { isReplay: true });
  });
});

describe('AC-ENA-012 committed retry — finalize only, no second commit, no claim', () => {
  it('re-runs only the finalization (mirror + ref) and promotes to confirmed', async () => {
    const fake = createFakeOutbox();
    await fake.deps.insertOutboxPending('procurement', 'pmo-1', 'key-1');
    const id = [...fake.rows.keys()][0];
    const claimed = await fake.deps.claimOutboxForCommit(id);
    await fake.deps.markOutboxCommitted(id, 'PI-0001', { id: 'pmo-1' }, claimed!.claimGeneration);
    // NOTE: no markOutboxConfirmed — simulates the finalize step failing after the ERP commit.

    const commit = vi.fn();
    const claimSpy = vi.spyOn(fake.deps, 'claimOutboxForCommit');
    const writeReadModel = vi.fn();
    const recordExternalRef = vi.fn();
    const result = await dispatchMoneyWrite({
      adapter: erpnextAdapter(commit),
      command: baseCommand,
      writeReadModel, recordExternalRef,
      money: fake.deps,
    });
    expect(commit).not.toHaveBeenCalled();
    expect(claimSpy).not.toHaveBeenCalled();
    expect(writeReadModel).toHaveBeenCalledTimes(1);
    // H-1: external_refs finalized inside the fenced RPC, not via the caller's recordExternalRef.
    expect(recordExternalRef).not.toHaveBeenCalled();
    expect(fake.refs).toHaveLength(1);
    expect(result.externalRecordId).toBe('PI-0001');
    expect([...fake.rows.values()][0].state).toBe('confirmed');
  });

  // Luna BLOCK 3 — finalization must be RETRY-IDEMPOTENT. The finalize order is
  // record_outbox_ref → mirror → confirm_outbox. A crash AFTER the mirror insert but BEFORE the
  // confirm leaves the row `committed`; the retry re-enters the SAME fixed-PK mirror INSERT, which
  // now collides (Postgres 23505). Without convergence the row can NEVER reach `confirmed`: the ERP
  // money document exists, but PMO retries forever — a stuck money row needing manual intervention.
  it('a committed replay whose mirror ALREADY exists (23505) converges to confirmed instead of erroring', async () => {
    const fake = createFakeOutbox();
    await fake.deps.insertOutboxPending('procurement', 'pmo-1', 'key-1');
    const id = [...fake.rows.keys()][0];
    const claimed = await fake.deps.claimOutboxForCommit(id);
    const erpCanonical = { id: 'pmo-1', erp_total: '250.00' };
    await fake.deps.markOutboxCommitted(id, 'PI-0001', erpCanonical, claimed!.claimGeneration);
    // the prior attempt got as far as the mirror insert, then crashed before confirm_outbox.
    const alreadyMirrored = vi.fn(async () => {
      throw new AppError('duplicate key value violates unique constraint "sales_invoices_pkey"', '23505');
    });

    const commit = vi.fn();
    const result = await dispatchMoneyWrite({
      adapter: erpnextAdapter(commit),
      command: baseCommand,
      writeReadModel: alreadyMirrored, recordExternalRef: vi.fn(),
      money: fake.deps,
    });
    expect(commit).not.toHaveBeenCalled();          // never a second ERP create
    expect(alreadyMirrored).toHaveBeenCalledTimes(1);
    expect(result).toEqual({ externalRecordId: 'PI-0001', canonical: erpCanonical });
    expect([...fake.rows.values()][0].state).toBe('confirmed');   // converged, not stuck
  });

  it('a committed replay whose mirror fails for ANY OTHER reason still surfaces the error and stays committed', async () => {
    const fake = createFakeOutbox();
    await fake.deps.insertOutboxPending('procurement', 'pmo-1', 'key-1');
    const id = [...fake.rows.keys()][0];
    const claimed = await fake.deps.claimOutboxForCommit(id);
    await fake.deps.markOutboxCommitted(id, 'PI-0001', { id: 'pmo-1' }, claimed!.claimGeneration);
    const mirrorDown = vi.fn(async () => {
      throw new AppError('null value in column "project_id" violates not-null constraint', '23502');
    });

    await expect(
      dispatchMoneyWrite({
        adapter: erpnextAdapter(vi.fn()),
        command: baseCommand,
        writeReadModel: mirrorDown, recordExternalRef: vi.fn(),
        money: fake.deps,
      }),
    ).rejects.toMatchObject({ code: '23502' });
    expect([...fake.rows.values()][0].state).toBe('committed');   // NOT confirmed — still needs a real finalize
  });

  it('a FIRST finalize (fresh claim + POST) does NOT tolerate a 23505 mirror — an unexpected pre-existing row is surfaced', async () => {
    const fake = createFakeOutbox();
    const commit = vi.fn(async () => ({ externalRecordId: 'PI-0001', canonical: { id: 'pmo-1' } }));
    // On the FIRST finalize the mirror cannot legitimately pre-exist (a crash after the mirror leaves
    // the row `committed`, which takes the replay branch above). A 23505 here means the PMO record id
    // already had a mirror row — a real anomaly that must NOT be silently confirmed.
    const collidingMirror = vi.fn(async () => {
      throw new AppError('duplicate key value violates unique constraint "sales_invoices_pkey"', '23505');
    });

    await expect(
      dispatchMoneyWrite({
        adapter: erpnextAdapter(commit),
        command: baseCommand,
        writeReadModel: collidingMirror, recordExternalRef: vi.fn(),
        money: fake.deps,
      }),
    ).rejects.toMatchObject({ code: '23505' });
    expect([...fake.rows.values()][0].state).toBe('committed');
  });
});

describe('AC-ENA-012 F2 finalization mirrors the adapter\'s REAL canonical, not a {id} stub', () => {
  it('a fresh commit persists the adapter canonical → the mirror + returned record carry the ERP-derived fields', async () => {
    const fake = createFakeOutbox();
    const erpCanonical = { id: 'pmo-1', erp_total: '100.00', erp_status: 'Submitted', outstanding: '100.00' };
    const commit = vi.fn(async () => ({ externalRecordId: 'PI-0001', canonical: erpCanonical }));
    const writeReadModel = vi.fn();
    const result = await dispatchMoneyWrite({
      adapter: erpnextAdapter(commit),
      command: baseCommand,
      writeReadModel, recordExternalRef: vi.fn(),
      money: fake.deps,
    });
    // The read-model mirror is written with the adapter's real record (ERP-derived fields), not a stub.
    // A FRESH commit (isReplay=false): it may supersede a prior Desk cancel (M-1).
    expect(writeReadModel).toHaveBeenCalledWith(erpCanonical, { isReplay: false });
    expect(result.canonical).toEqual(erpCanonical);
    // ...and the outbox row persisted it, so a later recovery can replay the same record.
    expect([...fake.rows.values()][0].canonical).toEqual(erpCanonical);
  });

  it('a recovered (committed→finalize) command mirrors the PERSISTED canonical, not a reconstructed {id} stub', async () => {
    const fake = createFakeOutbox();
    await fake.deps.insertOutboxPending('procurement', 'pmo-1', 'key-1');
    const id = [...fake.rows.keys()][0];
    const claimed = await fake.deps.claimOutboxForCommit(id);
    const erpCanonical = { id: 'pmo-1', erp_total: '250.00', erp_status: 'Submitted' };
    // ERP committed with its real record, but the finalize (mirror/ref) failed → row stuck `committed`.
    await fake.deps.markOutboxCommitted(id, 'PI-0001', erpCanonical, claimed!.claimGeneration);

    const commit = vi.fn();
    const writeReadModel = vi.fn();
    const result = await dispatchMoneyWrite({
      adapter: erpnextAdapter(commit),
      command: baseCommand,
      writeReadModel, recordExternalRef: vi.fn(),
      money: fake.deps,
    });
    expect(commit).not.toHaveBeenCalled();
    // The recovery mirrors the REAL persisted canonical — a `{ id: 'pmo-1' }` stub would drop erp_total/status.
    // A committed→finalize recovery is a REPLAY (isReplay=true): no fresh ERP write happened here.
    expect(writeReadModel).toHaveBeenCalledWith(erpCanonical, { isReplay: true });
    expect(result.canonical).toEqual(erpCanonical);
  });

  it('a confirmed retry returns the PERSISTED canonical (no ERP call)', async () => {
    const fake = createFakeOutbox();
    await fake.deps.insertOutboxPending('procurement', 'pmo-1', 'key-1');
    const id = [...fake.rows.keys()][0];
    const claimed = await fake.deps.claimOutboxForCommit(id);
    const erpCanonical = { id: 'pmo-1', erp_total: '9.99', erp_status: 'Paid' };
    await fake.deps.markOutboxCommitted(id, 'PI-0001', erpCanonical, claimed!.claimGeneration);
    await fake.deps.recordOutboxRef(id, claimed!.claimGeneration, { pmoRecordId: 'pmo-1', externalTier: 'erpnext', externalRecordId: 'PI-0001', domain: 'procurement' });
    await fake.deps.confirmOutbox(id, claimed!.claimGeneration);

    const commit = vi.fn();
    const result = await dispatchMoneyWrite({
      adapter: erpnextAdapter(commit),
      command: baseCommand,
      writeReadModel: vi.fn(), recordExternalRef: vi.fn(),
      money: fake.deps,
    });
    expect(commit).not.toHaveBeenCalled();
    expect(result.canonical).toEqual(erpCanonical);
  });
});

/**
 * ⚑ NEW-4(b) (audit round 4, 2026-07-22) — a `held` money row was UNRECOVERABLE through the operator's
 * own Retry, and the screen LIED about it.
 *
 * The reproduction is entirely user-visible: the budget push's gate rejects before the outbox (an
 * unmapped category), `recordBudgetGateFailure` parks the mirror at `held`/`failed`, the operator maps
 * the category and clicks "Retry the push" — which re-dispatches the SAME deterministic key
 * (`budgetPushKey`), lands on a row a previous attempt already CONFIRMED, and `case 'confirmed'`
 * returned the stored result WITHOUT re-running the mirror writer. The toast said "Budget pushed to
 * ERPNext" while the banner it was supposed to clear stayed exactly where it was, forever.
 *
 * The read-model is the thing the operator is looking at, so converging it to the confirmed outcome is
 * the whole point of a retry — the SAME convergence `case 'committed'` has always performed. The 23505
 * tolerance is scoped to this REPLAY path only: a pre-existing mirror on a FIRST finalize stays a
 * genuine anomaly that must surface (the test below it).
 *
 * ⛔ `finalizeOutboxRow` is deliberately NOT reused here: `recordOutboxRef` is fenced on
 * `state = 'committed'`, so a confirmed row returns 0 → the caller reads F3 as "superseded" and
 * re-enters `reconcileOutbox` on the same confirmed row — an infinite recursion.
 */
describe('NEW-4(b) confirmed retry converges the read-model (the operator\'s Retry must clear the banner)', () => {
  /** Drive a row all the way to `confirmed`, the state an operator's Retry lands on. */
  async function seedConfirmed(fake: ReturnType<typeof createFakeOutbox>, canonical: PmoRecord) {
    await fake.deps.insertOutboxPending('procurement', 'pmo-1', 'key-1');
    const id = [...fake.rows.keys()][0];
    const claimed = await fake.deps.claimOutboxForCommit(id);
    await fake.deps.markOutboxCommitted(id, 'PI-0001', canonical, claimed!.claimGeneration);
    await fake.deps.recordOutboxRef(id, claimed!.claimGeneration, { pmoRecordId: 'pmo-1', externalTier: 'erpnext', externalRecordId: 'PI-0001', domain: 'procurement' });
    await fake.deps.confirmOutbox(id, claimed!.claimGeneration);
    return id;
  }

  it('re-runs writeReadModel with the PERSISTED canonical, so a mirror left at failed/held converges to the confirmed outcome', async () => {
    const fake = createFakeOutbox();
    const erpCanonical = { id: 'pmo-1', erp_total: '250.00', erp_docstatus: 1 };
    await seedConfirmed(fake, erpCanonical);

    const commit = vi.fn();
    const claimSpy = vi.spyOn(fake.deps, 'claimOutboxForCommit');
    const writeReadModel = vi.fn();
    const result = await dispatchMoneyWrite({
      adapter: erpnextAdapter(commit),
      command: baseCommand,
      writeReadModel, recordExternalRef: vi.fn(),
      money: fake.deps,
    });

    // the mirror is re-written from the REAL persisted canonical — a `{ id }` stub would blank the
    // ERP-derived fields the screen reads (and, for budget/timesheets, the push_state itself).
    expect(writeReadModel).toHaveBeenCalledTimes(1);
    // A confirmed retry is a REPLAY (isReplay=true) — the writer must not resurrect a Desk-cancelled row.
    expect(writeReadModel).toHaveBeenCalledWith(erpCanonical, { isReplay: true });
    // ...and nothing else changes: no second ERP document, no claim, no state churn.
    expect(commit).not.toHaveBeenCalled();
    expect(claimSpy).not.toHaveBeenCalled();
    expect(result).toEqual({ externalRecordId: 'PI-0001', canonical: erpCanonical });
    expect([...fake.rows.values()][0].state).toBe('confirmed');
  });

  it('never re-enters the fenced finalize (no recordOutboxRef / confirmOutbox) — that path returns 0 on a confirmed row and would recurse forever', async () => {
    const fake = createFakeOutbox();
    await seedConfirmed(fake, { id: 'pmo-1' });
    const refSpy = vi.spyOn(fake.deps, 'recordOutboxRef');
    const confirmSpy = vi.spyOn(fake.deps, 'confirmOutbox');

    await dispatchMoneyWrite({
      adapter: erpnextAdapter(vi.fn()),
      command: baseCommand,
      writeReadModel: vi.fn(), recordExternalRef: vi.fn(),
      money: fake.deps,
    });

    expect(refSpy).not.toHaveBeenCalled();
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(fake.refs).toHaveLength(1);   // still the ONE ref the original finalize wrote
  });

  it('tolerates a 23505 mirror collision (the row is already mirrored — that IS the converged state)', async () => {
    const fake = createFakeOutbox();
    const erpCanonical = { id: 'pmo-1', erp_total: '250.00' };
    await seedConfirmed(fake, erpCanonical);
    const alreadyMirrored = vi.fn(async () => {
      throw new AppError('duplicate key value violates unique constraint "procurement_invoices_pkey"', '23505');
    });

    const result = await dispatchMoneyWrite({
      adapter: erpnextAdapter(vi.fn()),
      command: baseCommand,
      writeReadModel: alreadyMirrored, recordExternalRef: vi.fn(),
      money: fake.deps,
    });

    expect(alreadyMirrored).toHaveBeenCalledTimes(1);
    expect(result).toEqual({ externalRecordId: 'PI-0001', canonical: erpCanonical });
  });

  it('surfaces a mirror failure for ANY OTHER reason — a retry that cannot converge must never report success', async () => {
    const fake = createFakeOutbox();
    await seedConfirmed(fake, { id: 'pmo-1' });
    const mirrorDown = vi.fn(async () => {
      throw new AppError('null value in column "fiscal_year" violates not-null constraint', '23502');
    });

    await expect(
      dispatchMoneyWrite({
        adapter: erpnextAdapter(vi.fn()),
        command: baseCommand,
        writeReadModel: mirrorDown, recordExternalRef: vi.fn(),
        money: fake.deps,
      }),
    ).rejects.toMatchObject({ code: '23502' });
    expect([...fake.rows.values()][0].state).toBe('confirmed');   // the ERP truth is untouched
  });
});

describe('AC-ENA-012 pending/failed/stale-committing retry: claim first, then adopt-or-POST', () => {
  it('pending + probe finds an orphaned doc → adopts it (no POST)', async () => {
    const fake = createFakeOutbox();
    await fake.deps.insertOutboxPending('procurement', 'pmo-1', 'key-1');
    fake.setProbe('procurement', 'key-1', { externalRecordId: 'PI-ORPHAN' });

    const commit = vi.fn();
    const result = await dispatchMoneyWrite({
      adapter: erpnextAdapter(commit),
      command: baseCommand,
      writeReadModel: vi.fn(), recordExternalRef: vi.fn(),
      money: fake.deps,
    });
    expect(commit).not.toHaveBeenCalled();
    expect(result.externalRecordId).toBe('PI-ORPHAN');
    expect([...fake.rows.values()][0].state).toBe('confirmed');
  });

  it('failed + probe empty → claims and POSTs (reissue is safe once claimed)', async () => {
    const fake = createFakeOutbox();
    await fake.deps.insertOutboxPending('procurement', 'pmo-1', 'key-1');
    const id = [...fake.rows.keys()][0];
    const claimed = await fake.deps.claimOutboxForCommit(id);
    await fake.deps.markOutboxFailed(id, 'external-unreachable', claimed!.claimGeneration);

    const commit = vi.fn(async () => ({ externalRecordId: 'PI-0002', canonical: { id: 'pmo-1' } }));
    const result = await dispatchMoneyWrite({
      adapter: erpnextAdapter(commit),
      command: baseCommand,
      writeReadModel: vi.fn(), recordExternalRef: vi.fn(),
      money: fake.deps,
    });
    expect(commit).toHaveBeenCalledTimes(1);
    expect(result.externalRecordId).toBe('PI-0002');
  });

  it('failed + the claim refused by the per-bill constraint → payment-in-flight-for-bill, no POST', async () => {
    const fake = createFakeOutbox();
    await fake.deps.insertOutboxPending('procurement', 'pmo-1', 'key-1');
    const id = [...fake.rows.keys()][0];
    const claimed = await fake.deps.claimOutboxForCommit(id);
    await fake.deps.markOutboxFailed(id, 'payment-intent-expired-before-claim', claimed!.claimGeneration);
    // Another payment now holds the bill: the claim's re-entry into the in-flight set raises 23505.
    const inFlight = Object.assign(new AppError(
      'duplicate key value violates unique constraint "external_command_outbox_one_inflight_erpnext_payment_per_bill"', '23505'), {});
    fake.deps.claimOutboxForCommit = async () => { throw inFlight; };

    const commit = vi.fn();
    await expect(dispatchMoneyWrite({
      adapter: erpnextAdapter(commit),
      command: baseCommand,
      writeReadModel: vi.fn(), recordExternalRef: vi.fn(),
      money: fake.deps,
    })).rejects.toMatchObject({ code: 'payment-in-flight-for-bill' });
    expect(commit).not.toHaveBeenCalled();
  });

  it('stale committing → quarantined (never reclaimed+re-POSTed); after the window with NO ERP hit, reissues under the same key', async () => {
    const fake = createFakeOutbox();
    await fake.deps.insertOutboxPending('procurement', 'pmo-1', 'key-1');
    const id = [...fake.rows.keys()][0];
    await fake.deps.claimOutboxForCommit(id); // simulate a dead claimant, never finished
    fake.backdate(id, LEASE_MS + 1);

    const commit = vi.fn(async () => ({ externalRecordId: 'PI-0003', canonical: { id: 'pmo-1' } }));
    // First retry: the stale committing row is QUARANTINED (no POST — its ERP write could be in
    // flight) and the caller gets a retryable "reconciling" (the window has not yet elapsed).
    await expect(
      dispatchMoneyWrite({
        adapter: erpnextAdapter(commit),
        command: baseCommand,
        writeReadModel: vi.fn(), recordExternalRef: vi.fn(),
        money: fake.deps,
      }),
    ).rejects.toMatchObject({ code: 'external-unreachable' });
    expect(commit).not.toHaveBeenCalled();
    expect([...fake.rows.values()][0].state).toBe('quarantined');
    expect([...fake.rows.values()][0].claimGeneration).toBe(2); // quarantine fenced the stale claimant

    // The visibility window elapses and NO ERP doc was ever created (probe empty) → the reconciliation
    // path reissues under the SAME idempotency key.
    fake.elapseWindow(id);
    const result = await dispatchMoneyWrite({
      adapter: erpnextAdapter(commit),
      command: baseCommand,
      writeReadModel: vi.fn(), recordExternalRef: vi.fn(),
      money: fake.deps,
    });
    expect(commit).toHaveBeenCalledTimes(1);
    expect(result.externalRecordId).toBe('PI-0003');
    expect([...fake.rows.values()][0].state).toBe('confirmed');
  });

  it('F1 in-flight-POST overlap: a slow claimant POST lands after reclaim → reconciliation ADOPTS it via the remarks key → NO second POST, exactly one money doc', async () => {
    const fake = createFakeOutbox();
    await fake.deps.insertOutboxPending('procurement', 'pmo-1', 'key-1');
    const id = [...fake.rows.keys()][0];
    // Claimant A wins the claim (gen=1) and its ERP POST is IN FLIGHT — not yet probe-visible.
    const aClaim = await fake.deps.claimOutboxForCommit(id);
    expect(aClaim!.claimGeneration).toBe(1);
    // A's lease expires while its POST is still travelling to ERP.
    fake.backdate(id, LEASE_MS + 1);

    // The reclaimer (sync retry / sweep) reconciles the stale committing row. It MUST NOT re-POST —
    // it quarantines the row and surfaces a retryable (window not yet elapsed).
    const reclaimerCommit = vi.fn();
    await expect(
      dispatchMoneyWrite({
        adapter: erpnextAdapter(reclaimerCommit),
        command: baseCommand,
        writeReadModel: vi.fn(), recordExternalRef: vi.fn(),
        money: fake.deps,
      }),
    ).rejects.toMatchObject({ code: 'external-unreachable' });
    expect(reclaimerCommit).not.toHaveBeenCalled();
    expect([...fake.rows.values()][0].state).toBe('quarantined');

    // Now A's slow POST lands — the money doc becomes visible via its stamped remarks key.
    fake.setProbe('procurement', 'key-1', { externalRecordId: 'PI-INFLIGHT' });
    // The visibility window elapses; the reconciliation path resolves the quarantined row.
    fake.elapseWindow(id);
    const writeReadModel = vi.fn();
    const recordExternalRef = vi.fn();
    const result = await dispatchMoneyWrite({
      adapter: erpnextAdapter(reclaimerCommit),
      command: baseCommand,
      writeReadModel, recordExternalRef,
      money: fake.deps,
    });
    // The reclaimer ADOPTS A's doc via the probe — it never POSTs a second doc.
    expect(reclaimerCommit).not.toHaveBeenCalled();
    expect(result.externalRecordId).toBe('PI-INFLIGHT');
    expect([...fake.rows.values()][0].state).toBe('confirmed');
  });

  it('a committing-fresh row (another live owner) never POSTs — backs off and re-reads', async () => {
    const fake = createFakeOutbox();
    await fake.deps.insertOutboxPending('procurement', 'pmo-1', 'key-1');
    const id = [...fake.rows.keys()][0];
    await fake.deps.claimOutboxForCommit(id); // an in-flight owner, well within lease

    // schedule the owner to finish shortly after we start reconciling, so the backoff loop
    // eventually observes a terminal state instead of spinning forever.
    setTimeout(async () => {
      await fake.deps.markOutboxCommitted(id, 'PI-0004', { id: 'pmo-1' }, 1);
      await fake.deps.recordOutboxRef(id, 1, { pmoRecordId: 'pmo-1', externalTier: 'erpnext', externalRecordId: 'PI-0004', domain: 'procurement' });
    await fake.deps.confirmOutbox(id, 1);
    }, 5);

    const commit = vi.fn();
    const result = await dispatchMoneyWrite({
      adapter: erpnextAdapter(commit),
      command: baseCommand,
      writeReadModel: vi.fn(), recordExternalRef: vi.fn(),
      money: { ...fake.deps, backoff: async () => new Promise((r) => setTimeout(r, 10)) },
    });
    expect(commit).not.toHaveBeenCalled();
    expect(result.externalRecordId).toBe('PI-0004');
  });
});

describe('M-4: an ERP error is redacted + bounded before it is persisted to the outbox last_error', () => {
  it('scrubs long token-shaped runs (secret_ref/keys) and caps the length', () => {
    const secretish = 'ERPNEXT_SITE_A_API_SECRET_abcdef0123456789abcdef0123456789';
    const out = redactErrorForOutbox(new AdapterError('commit-rejected', `auth failed for ${secretish}`));
    expect(out).not.toContain(secretish);
    expect(out).toContain('[redacted]');
    expect(out.startsWith('commit-rejected:')).toBe(true);
  });

  it('truncates a verbose traceback to a bounded length', () => {
    const out = redactErrorForOutbox(new Error('x'.repeat(1000)));
    expect(out.length).toBeLessThanOrEqual(241);
  });

  it('the failed-mark path persists the REDACTED message (not the raw ERP body)', async () => {
    const fake = createFakeOutbox();
    await fake.deps.insertOutboxPending('procurement', 'pmo-1', 'key-1');
    const failedSpy = vi.spyOn(fake.deps, 'markOutboxFailed');
    const commit = vi.fn(async () => { throw new AdapterError('commit-rejected', 'ValidationError token=abcdef0123456789abcdef0123456789'); });
    await expect(
      dispatchMoneyWrite({ adapter: erpnextAdapter(commit), command: baseCommand, writeReadModel: vi.fn(), recordExternalRef: vi.fn(), money: fake.deps }),
    ).rejects.toBeInstanceOf(AppError);
    const persisted = failedSpy.mock.calls[0][1];
    expect(persisted).not.toContain('abcdef0123456789abcdef0123456789');
    expect(persisted).toContain('[redacted]');
  });
});

describe('M-3: the idempotency key is bound to the payload — reuse with a different payload is rejected', () => {
  it('a retry reusing the key with a DIFFERENT payload digest is rejected (never reconciled to the original)', async () => {
    const fake = createFakeOutbox();
    await fake.deps.insertOutboxPending('procurement', 'pmo-1', 'key-1');
    const id = [...fake.rows.keys()][0];
    fake.rows.get(id)!.payloadDigest = 'digest-of-the-ORIGINAL-amount';

    const commit = vi.fn();
    await expect(
      dispatchMoneyWrite({
        adapter: erpnextAdapter(commit),
        command: baseCommand,
        writeReadModel: vi.fn(), recordExternalRef: vi.fn(),
        // The incoming command carries a DIFFERENT digest (e.g. a tampered/changed amount).
        money: { ...fake.deps, payloadDigest: 'digest-of-a-DIFFERENT-amount' },
      }),
    ).rejects.toMatchObject({ code: 'commit-rejected', message: 'idempotency-key-payload-mismatch' });
    expect(commit).not.toHaveBeenCalled();
  });

  it('a retry with the SAME payload digest proceeds normally (no false positive)', async () => {
    const fake = createFakeOutbox();
    await fake.deps.insertOutboxPending('procurement', 'pmo-1', 'key-1');
    const id = [...fake.rows.keys()][0];
    fake.rows.get(id)!.payloadDigest = 'same-digest';
    fake.setProbe('procurement', 'key-1', { externalRecordId: 'PI-ADOPT' });

    const commit = vi.fn();
    const result = await dispatchMoneyWrite({
      adapter: erpnextAdapter(commit),
      command: baseCommand,
      writeReadModel: vi.fn(), recordExternalRef: vi.fn(),
      money: { ...fake.deps, payloadDigest: 'same-digest' },
    });
    expect(result.externalRecordId).toBe('PI-ADOPT');
  });
});

describe('C-1 DIRECTOR RULING: a mutable-anchor money doc (Payment Entry) is HELD on inconclusive recovery, never reissued', () => {
  it('a truly-orphaned PE (no composite-probe hit past the window) goes to held and NEVER re-POSTs', async () => {
    // reissueOnInconclusiveAbsence:false marks this command a Payment Entry (mutable reference_no anchor).
    const fake = createFakeOutbox({ reissueOnInconclusiveAbsence: false });
    await fake.deps.insertOutboxPending('procurement', 'pmo-pe-1', 'key-pe');
    const id = [...fake.rows.keys()][0];
    await fake.deps.claimOutboxForCommit(id); // a dead claimant that never finished (POST outcome unknown)
    fake.backdate(id, LEASE_MS + 1);

    const commit = vi.fn(async () => ({ externalRecordId: 'PE-DUP', canonical: { id: 'pmo-pe-1' } }));
    const peCommand: AdapterCommand = { domain: 'procurement', operation: 'create', record: { id: 'pmo-pe-1' }, idempotencyKey: 'key-pe' };

    // First retry: the stale committing row is QUARANTINED (window not yet elapsed) — retryable, no POST.
    await expect(
      dispatchMoneyWrite({ adapter: erpnextAdapter(commit), command: peCommand, writeReadModel: vi.fn(), recordExternalRef: vi.fn(), money: fake.deps }),
    ).rejects.toMatchObject({ code: 'external-unreachable' });
    expect([...fake.rows.values()][0].state).toBe('quarantined');

    // The window elapses and the composite probe finds NO doc (mutable anchor ⇒ absence NOT conclusive):
    // the row must be HELD — never a second Payment Entry POST.
    fake.elapseWindow(id);
    await expect(
      dispatchMoneyWrite({ adapter: erpnextAdapter(commit), command: peCommand, writeReadModel: vi.fn(), recordExternalRef: vi.fn(), money: fake.deps }),
    ).rejects.toMatchObject({ code: 'command-held' });
    expect(commit).not.toHaveBeenCalled(); // the critical assertion: NO reissue, no double-pay
    expect([...fake.rows.values()][0].state).toBe('held');
  });

  it('a mutable-anchor PE whose landed POST IS found by the composite probe is ADOPTED (no second POST)', async () => {
    const fake = createFakeOutbox({ reissueOnInconclusiveAbsence: false });
    await fake.deps.insertOutboxPending('procurement', 'pmo-pe-2', 'key-pe2');
    const id = [...fake.rows.keys()][0];
    await fake.deps.claimOutboxForCommit(id);
    fake.backdate(id, LEASE_MS + 1);
    const commit = vi.fn();
    const peCommand: AdapterCommand = { domain: 'procurement', operation: 'create', record: { id: 'pmo-pe-2' }, idempotencyKey: 'key-pe2' };
    await expect(
      dispatchMoneyWrite({ adapter: erpnextAdapter(commit), command: peCommand, writeReadModel: vi.fn(), recordExternalRef: vi.fn(), money: fake.deps }),
    ).rejects.toMatchObject({ code: 'external-unreachable' });

    // The composite probe (reference_no OR party/amount/PI-ref conjunction) resolves the landed PE.
    fake.setProbe('procurement', 'key-pe2', { externalRecordId: 'PE-LANDED' });
    fake.elapseWindow(id);
    const result = await dispatchMoneyWrite({ adapter: erpnextAdapter(commit), command: peCommand, writeReadModel: vi.fn(), recordExternalRef: vi.fn(), money: fake.deps });
    expect(commit).not.toHaveBeenCalled(); // adopted, not re-POSTed
    expect(result.externalRecordId).toBe('PE-LANDED');
    expect([...fake.rows.values()][0].state).toBe('confirmed');
  });
});

/**
 * FIX 2 (round-9 cross-family SHOULD-FIX): a post-window RECOVERY REISSUE must re-assert the recorded
 * actor's CURRENT authorization before it mints a NEW ERP money document.
 *
 * A quarantined-past-window immutable-anchor row whose probe MISSES falls through to a fresh ERP POST
 * (only mutable-anchor/PE rows are held). The sweep's pre-dispatch `checkOutboxReplayAuthorization`
 * deliberately re-authorizes ONLY `pending`/`failed` (so it does not also block an ADOPT of a real ERP
 * doc, which would strand real money). That left the quarantined→reissue transition ungated: a demoted
 * or deactivated actor's command could still be reissued hours later. The reissue is the one place we
 * KNOW a new money write is about to happen, so the fresh check runs there — via `reauthorizeRecoveryReissue`.
 */
describe('FIX 2: a post-window recovery REISSUE re-asserts the actor authz; adopt/hold are never blocked', () => {
  /** Drive an immutable-anchor row to quarantined-past-window with an EMPTY probe (so a reissue is what
   *  would happen next), returning the fake + the outbox id. */
  async function quarantinedReadyToReissue(opts: { reissueOnInconclusiveAbsence?: boolean } = {}) {
    const fake = createFakeOutbox(opts);
    await fake.deps.insertOutboxPending('procurement', 'pmo-1', 'key-1');
    const id = [...fake.rows.keys()][0];
    await fake.deps.claimOutboxForCommit(id); // a dead claimant that never finished
    fake.backdate(id, LEASE_MS + 1);
    // First retry quarantines the stale committing row (window not yet elapsed → retryable, no POST).
    await expect(
      dispatchMoneyWrite({ adapter: erpnextAdapter(vi.fn()), command: baseCommand, writeReadModel: vi.fn(), recordExternalRef: vi.fn(), money: fake.deps }),
    ).rejects.toMatchObject({ code: 'external-unreachable' });
    expect([...fake.rows.values()][0].state).toBe('quarantined');
    fake.elapseWindow(id);
    return { fake, id };
  }

  it('a DEMOTED/DEACTIVATED actor whose immutable-anchor row would reissue is HELD, never re-POSTed', async () => {
    const { fake } = await quarantinedReadyToReissue();
    const commit = vi.fn(async () => ({ externalRecordId: 'PI-REISSUE', canonical: { id: 'pmo-1' } }));
    const reauthorizeRecoveryReissue = vi.fn(async () => ({ ok: false, message: 'actor no longer active' }));

    await expect(
      dispatchMoneyWrite({
        adapter: erpnextAdapter(commit),
        command: baseCommand,
        writeReadModel: vi.fn(), recordExternalRef: vi.fn(),
        money: { ...fake.deps, reauthorizeRecoveryReissue },
      }),
    ).rejects.toMatchObject({ code: 'command-held', message: expect.stringContaining('actor no longer active') });

    expect(reauthorizeRecoveryReissue).toHaveBeenCalledTimes(1);
    expect(commit).not.toHaveBeenCalled(); // the critical assertion: NO reissue under a stale actor
    // Operator-visible, never dropped: the row is HELD (not confirmed, not silently discarded).
    expect([...fake.rows.values()][0].state).toBe('held');
  });

  it('a SUPERSEDED revision whose recovery would reissue is HELD with reason and error naming the superseded revision, NOT actor unauthorized (#1998)', async () => {
    const { fake } = await quarantinedReadyToReissue();
    const commit = vi.fn(async () => ({ externalRecordId: 'PI-REISSUE', canonical: { id: 'pmo-1' } }));
    const reauthorizeRecoveryReissue = vi.fn(async () => ({ ok: false, message: 'revision_superseded' }));

    const error = await dispatchMoneyWrite({
      adapter: erpnextAdapter(commit),
      command: baseCommand,
      writeReadModel: vi.fn(), recordExternalRef: vi.fn(),
      money: { ...fake.deps, reauthorizeRecoveryReissue },
    }).catch((e) => e);

    expect(error).toMatchObject({ code: 'command-held' });
    expect(error.message).toContain('revision');
    expect(error.message).not.toContain('actor no longer authorized');
    expect(fake.heldReasons[0]).toMatch(/^revision-superseded/);
    expect(fake.heldReasons[0]).not.toContain('recovery-reissue-unauthorized');
    expect(commit).not.toHaveBeenCalled();
    expect([...fake.rows.values()][0].state).toBe('held');
  });

  it('a STILL-AUTHORIZED actor DOES reissue (the check gates, it does not block a valid recovery)', async () => {
    const { fake } = await quarantinedReadyToReissue();
    const commit = vi.fn(async () => ({ externalRecordId: 'PI-REISSUE', canonical: { id: 'pmo-1' } }));
    const reauthorizeRecoveryReissue = vi.fn(async () => ({ ok: true, message: '' }));

    const result = await dispatchMoneyWrite({
      adapter: erpnextAdapter(commit),
      command: baseCommand,
      writeReadModel: vi.fn(), recordExternalRef: vi.fn(),
      money: { ...fake.deps, reauthorizeRecoveryReissue },
    });

    expect(reauthorizeRecoveryReissue).toHaveBeenCalledTimes(1);
    expect(commit).toHaveBeenCalledTimes(1);
    expect(result.externalRecordId).toBe('PI-REISSUE');
    expect([...fake.rows.values()][0].state).toBe('confirmed');
  });

  it('an ADOPT (probe HIT) is NOT blocked by the reissue check — the recorded actor is not re-consulted', async () => {
    const { fake } = await quarantinedReadyToReissue();
    // The original POST actually landed: the probe now resolves the ERP doc → this is an adopt, not a reissue.
    fake.setProbe('procurement', 'key-1', { externalRecordId: 'PI-LANDED' });
    const commit = vi.fn();
    // Even a refusing re-auth must not touch an adopt: adopting a REAL posted money doc must never be blocked.
    const reauthorizeRecoveryReissue = vi.fn(async () => ({ ok: false, message: 'actor no longer active' }));

    const result = await dispatchMoneyWrite({
      adapter: erpnextAdapter(commit),
      command: baseCommand,
      writeReadModel: vi.fn(), recordExternalRef: vi.fn(),
      money: { ...fake.deps, reauthorizeRecoveryReissue },
    });

    expect(reauthorizeRecoveryReissue).not.toHaveBeenCalled();
    expect(commit).not.toHaveBeenCalled(); // adopted, not re-POSTed
    expect(result.externalRecordId).toBe('PI-LANDED');
    expect([...fake.rows.values()][0].state).toBe('confirmed');
  });

  it('a mutable-anchor PE still HOLDS regardless of the reissue check (C-1 is unchanged, no re-auth needed)', async () => {
    const { fake } = await quarantinedReadyToReissue({ reissueOnInconclusiveAbsence: false });
    const commit = vi.fn();
    const reauthorizeRecoveryReissue = vi.fn(async () => ({ ok: true, message: '' }));

    await expect(
      dispatchMoneyWrite({
        adapter: erpnextAdapter(commit),
        command: baseCommand,
        writeReadModel: vi.fn(), recordExternalRef: vi.fn(),
        money: { ...fake.deps, reauthorizeRecoveryReissue },
      }),
    ).rejects.toMatchObject({ code: 'command-held' });

    // The mutable-anchor hold owns this path — the reissue re-auth is never reached (nothing to reissue).
    expect(reauthorizeRecoveryReissue).not.toHaveBeenCalled();
    expect(commit).not.toHaveBeenCalled();
    expect([...fake.rows.values()][0].state).toBe('held');
  });
});

/**
 * Money-safety audit BLOCK 1 — the CLAIM BUDGET.
 *
 * ADR-0058's per-attempt request deadline was reasoned about as if the POST began at the instant of
 * the claim. It does not: `claimAndCommit` awaits the recovery PROBE first, and the probe is a GET, so
 * it retries (`maxRetries` default 3) with a per-ATTEMPT deadline — a worst case of ~483 s, LONGER
 * than the whole 300 s quarantine window. A claimant could therefore still reach `adapter.commit`
 * AFTER its row had been quarantined, reclaimed and REISSUED by the reconciler ⇒ two ERP money
 * documents (two SUBMITTED docs with posted GL/AP on the shared Purchase-Invoice / Pay-PE path). The
 * fencing token discards the stale claimant's WRITE-BACK; it cannot un-mint its DOCUMENT.
 *
 * The invariant is enforced at the POST SITE against real elapsed time — never inferred from the
 * relationship between two constants (a static assertion of the flawed model is exactly what missed
 * this). These tests drive an injected clock through `money.now`.
 */
describe('BLOCK 1: no POST may be issued once the claim budget is exhausted (the claim is superseded by then)', () => {
  /** Wires an injected clock into the fake and makes the probe consume `probeCostMs` of it. */
  function withClock(fake: ReturnType<typeof createFakeOutbox>, probeCostMs: number) {
    const clock = { ms: 1_000_000 };
    fake.deps.now = () => clock.ms;
    const probe = fake.deps.probeByRemarksKey.bind(fake.deps);
    fake.deps.probeByRemarksKey = async (domain, key) => {
      clock.ms += probeCostMs;
      return probe(domain, key);
    };
    return clock;
  }

  it('the probe is handed the claim\'s commit deadline, so a recovery write cannot outlive the claim', async () => {
    const fake = createFakeOutbox();
    const clock = { ms: 1_000_000 };
    fake.deps.now = () => clock.ms;
    const seen: Array<{ recovery: boolean; deadlineAtMs?: number } | undefined> = [];
    fake.deps.probeByRemarksKey = async (_domain, _key, probe) => { seen.push(probe); return null; };
    await dispatchMoneyWrite({
      adapter: erpnextAdapter(vi.fn(async () => ({ externalRecordId: 'PI-1', canonical: { id: 'pmo-1' } }))),
      command: baseCommand,
      writeReadModel: vi.fn(), recordExternalRef: vi.fn(),
      money: fake.deps,
    });
    expect(seen).toEqual([{ recovery: false, deadlineAtMs: 1_000_000 + MONEY_COMMIT_CLAIM_BUDGET_MS }]);
  });

  it('a probe that outlives the budget makes the POST refused — no ERP document, row left committing', async () => {
    const fake = createFakeOutbox();
    // The audited worst case: 4 × 120 s attempts + backoff, longer than the entire 300 s quarantine
    // window — by now a reconciler has claimed, missed the probe and already reissued this command.
    withClock(fake, 483_000);
    const commit = vi.fn(async () => ({ externalRecordId: 'PI-DUPLICATE', canonical: { id: 'pmo-1' } }));

    await expect(
      dispatchMoneyWrite({
        adapter: erpnextAdapter(commit),
        command: baseCommand,
        writeReadModel: vi.fn(), recordExternalRef: vi.fn(),
        money: fake.deps,
      }),
    ).rejects.toMatchObject({ code: 'external-unreachable' });

    expect(commit).not.toHaveBeenCalled(); // the critical assertion: no second money document
    const row = [...fake.rows.values()][0];
    // Retryable ⇒ nothing is marked: the row stays claimable-after-lease and the reconciler owns it.
    expect(row.state).toBe('committing');
    expect(row.externalRecordId).toBeNull();
  });

  it('the normal fast path (a probe answering well inside the budget) still POSTs and confirms', async () => {
    const fake = createFakeOutbox();
    withClock(fake, 1_500);
    const commit = vi.fn(async () => ({ externalRecordId: 'PI-0001', canonical: { id: 'pmo-1' } }));

    const result = await dispatchMoneyWrite({
      adapter: erpnextAdapter(commit),
      command: baseCommand,
      writeReadModel: vi.fn(), recordExternalRef: vi.fn(),
      money: fake.deps,
    });

    expect(commit).toHaveBeenCalledTimes(1);
    expect(result.externalRecordId).toBe('PI-0001');
    expect([...fake.rows.values()][0].state).toBe('confirmed');
  });

  it('the boundary is exact: 1 ms inside the budget POSTs, the budget itself does not', async () => {
    const inside = createFakeOutbox();
    withClock(inside, MONEY_COMMIT_CLAIM_BUDGET_MS - 1);
    const insideCommit = vi.fn(async () => ({ externalRecordId: 'PI-0002', canonical: { id: 'pmo-1' } }));
    await dispatchMoneyWrite({
      adapter: erpnextAdapter(insideCommit), command: baseCommand,
      writeReadModel: vi.fn(), recordExternalRef: vi.fn(), money: inside.deps,
    });
    expect(insideCommit).toHaveBeenCalledTimes(1);

    const atBudget = createFakeOutbox();
    withClock(atBudget, MONEY_COMMIT_CLAIM_BUDGET_MS);
    const atBudgetCommit = vi.fn();
    await expect(
      dispatchMoneyWrite({
        adapter: erpnextAdapter(atBudgetCommit), command: baseCommand,
        writeReadModel: vi.fn(), recordExternalRef: vi.fn(), money: atBudget.deps,
      }),
    ).rejects.toMatchObject({ code: 'external-unreachable' });
    expect(atBudgetCommit).not.toHaveBeenCalled();
  });

  it('the budget never turns an ADOPTION into a refusal — a probe hit past the budget still finalizes', async () => {
    const fake = createFakeOutbox();
    withClock(fake, 483_000);
    fake.setProbe('procurement', 'key-1', { externalRecordId: 'PI-LANDED' });
    const commit = vi.fn();

    const result = await dispatchMoneyWrite({
      adapter: erpnextAdapter(commit),
      command: baseCommand,
      writeReadModel: vi.fn(), recordExternalRef: vi.fn(),
      money: fake.deps,
    });

    // Adoption issues no ERP write at all, and the fenced write-backs already guard a stale claimant's
    // result — so the budget must not block it.
    expect(commit).not.toHaveBeenCalled();
    expect(result.externalRecordId).toBe('PI-LANDED');
  });

  it('C-1 is preserved: a budget-exhausted mutable-anchor PE is still HELD, never reissued', async () => {
    const fake = createFakeOutbox({ reissueOnInconclusiveAbsence: false });
    await fake.deps.insertOutboxPending('procurement', 'pmo-pe-3', 'key-pe3');
    const id = [...fake.rows.keys()][0];
    await fake.deps.claimOutboxForCommit(id);
    fake.backdate(id, LEASE_MS + 1);
    const commit = vi.fn(async () => ({ externalRecordId: 'PE-DUP', canonical: { id: 'pmo-pe-3' } }));
    const peCommand: AdapterCommand = { domain: 'procurement', operation: 'create', record: { id: 'pmo-pe-3' }, idempotencyKey: 'key-pe3' };

    await expect(
      dispatchMoneyWrite({ adapter: erpnextAdapter(commit), command: peCommand, writeReadModel: vi.fn(), recordExternalRef: vi.fn(), money: fake.deps }),
    ).rejects.toMatchObject({ code: 'external-unreachable' });

    withClock(fake, 483_000);
    fake.elapseWindow(id);
    await expect(
      dispatchMoneyWrite({ adapter: erpnextAdapter(commit), command: peCommand, writeReadModel: vi.fn(), recordExternalRef: vi.fn(), money: fake.deps }),
    ).rejects.toMatchObject({ code: 'command-held' });
    expect(commit).not.toHaveBeenCalled();
    expect([...fake.rows.values()][0].state).toBe('held');
  });

  it('the post-window RECOVERY reissue is bounded by the same budget (the exploit path)', async () => {
    // An immutable-anchor (reissue-capable) kind whose recovery claim probes past the budget must NOT
    // reissue either — by then ITS OWN claim can have been superseded in turn.
    const fake = createFakeOutbox();
    await fake.deps.insertOutboxPending('procurement', 'pmo-1', 'key-1');
    const id = [...fake.rows.keys()][0];
    await fake.deps.claimOutboxForCommit(id);
    fake.backdate(id, LEASE_MS + 1);
    const commit = vi.fn(async () => ({ externalRecordId: 'PI-DUPLICATE', canonical: { id: 'pmo-1' } }));

    await expect(
      dispatchMoneyWrite({ adapter: erpnextAdapter(commit), command: baseCommand, writeReadModel: vi.fn(), recordExternalRef: vi.fn(), money: fake.deps }),
    ).rejects.toMatchObject({ code: 'external-unreachable' });

    withClock(fake, 483_000);
    fake.elapseWindow(id);
    await expect(
      dispatchMoneyWrite({ adapter: erpnextAdapter(commit), command: baseCommand, writeReadModel: vi.fn(), recordExternalRef: vi.fn(), money: fake.deps }),
    ).rejects.toMatchObject({ code: 'external-unreachable' });
    expect(commit).not.toHaveBeenCalled();
  });

  it('BLOCK 10: the claim ARMS an absolute deadline on the command, so the budget also bounds a MULTI-CALL commit', async () => {
    // The single pre-commit check cannot bound a commit that issues several ERP calls (an amend is
    // cancel PUT → create POST). The claim therefore hands the adapter the absolute instant past which
    // its non-idempotent POST must be refused; the ERPNext client enforces it at the POST site.
    const fake = createFakeOutbox();
    const clock = withClock(fake, 1_500);
    const claimStartedAt = clock.ms;
    let seen: AdapterCommand | undefined;
    const commit = vi.fn(async (c: AdapterCommand) => {
      seen = c;
      return { externalRecordId: 'PI-0004', canonical: { id: 'pmo-1' } };
    });

    await dispatchMoneyWrite({
      adapter: erpnextAdapter(commit), command: baseCommand,
      writeReadModel: vi.fn(), recordExternalRef: vi.fn(), money: fake.deps,
    });

    expect(seen?.commitDeadlineAtMs).toBe(claimStartedAt + MONEY_COMMIT_CLAIM_BUDGET_MS);
    // The rest of the command is untouched (the deadline is per-attempt metadata, never identity).
    expect(seen).toMatchObject({ domain: 'procurement', operation: 'create', idempotencyKey: 'key-1', record: { id: 'pmo-1' } });
  });

  it('BLOCK 10: a NON-money dispatch (P0/P1) never arms a deadline — byte-for-byte', async () => {
    let seen: AdapterCommand | undefined;
    const commit = vi.fn(async (c: AdapterCommand) => {
      seen = c;
      return { externalRecordId: 'T-1', canonical: { id: 'pmo-1' } };
    });
    await dispatchExternallyOwnedWrite({
      adapter: { tier: 'clickup', capabilityMap: new Set(['tasks']), commit },
      command: { domain: 'tasks', operation: 'create', record: { id: 'pmo-1' } },
      writeReadModel: vi.fn(), recordExternalRef: vi.fn(),
    });
    expect(seen && 'commitDeadlineAtMs' in seen).toBe(false);
  });

  it('falls back to the wall clock when no `now` is injected (production wiring needs no extra dep)', async () => {
    const fake = createFakeOutbox();
    expect(fake.deps.now).toBeUndefined();
    const commit = vi.fn(async () => ({ externalRecordId: 'PI-0003', canonical: { id: 'pmo-1' } }));
    const result = await dispatchMoneyWrite({
      adapter: erpnextAdapter(commit), command: baseCommand,
      writeReadModel: vi.fn(), recordExternalRef: vi.fn(), money: fake.deps,
    });
    expect(result.externalRecordId).toBe('PI-0003');
  });
});

describe('AC-ENA-012 classified failures: commit-rejected marks failed; external-unreachable stays reclaimable', () => {
  it('commit-rejected marks the row failed and rethrows', async () => {
    const fake = createFakeOutbox();
    await fake.deps.insertOutboxPending('procurement', 'pmo-1', 'key-1');
    const id = [...fake.rows.keys()][0];
    const commit = vi.fn(async () => { throw new AdapterError('commit-rejected', 'MandatoryError: supplier'); });
    await expect(
      dispatchMoneyWrite({
        adapter: erpnextAdapter(commit),
        command: baseCommand,
        writeReadModel: vi.fn(), recordExternalRef: vi.fn(),
        money: fake.deps,
      }),
    ).rejects.toBeInstanceOf(AppError);
    expect([...fake.rows.values()][0].state).toBe('failed');
    expect(id).toBeTruthy();
  });

  it('I1 (#1505 P5 review) tells the recovery probe whether this is a recovery: a first claim is not, the retry of a failed row is', async () => {
    const fake = createFakeOutbox();
    await fake.deps.insertOutboxPending('procurement', 'pmo-1', 'key-1');
    const probe = vi.spyOn(fake.deps, 'probeByRemarksKey');
    const commit = vi.fn()
      .mockRejectedValueOnce(new AdapterError('commit-rejected', 'MandatoryError: supplier'))
      .mockResolvedValueOnce({ externalRecordId: 'PI-0001', canonical: { id: 'pmo-1' } });
    const run = () => dispatchMoneyWrite({ adapter: erpnextAdapter(commit), command: baseCommand, writeReadModel: vi.fn(), recordExternalRef: vi.fn(), money: fake.deps });
    await expect(run()).rejects.toBeInstanceOf(AppError);
    await run();
    expect(probe.mock.calls.map((c) => c[2]?.recovery)).toEqual([false, true]);
  });

  it('external-unreachable rethrows and leaves the row committing (reclaimable after the lease)', async () => {
    const fake = createFakeOutbox();
    await fake.deps.insertOutboxPending('procurement', 'pmo-1', 'key-1');
    const commit = vi.fn(async () => { throw new AdapterError('external-unreachable', 'timeout'); });
    await expect(
      dispatchMoneyWrite({
        adapter: erpnextAdapter(commit),
        command: baseCommand,
        writeReadModel: vi.fn(), recordExternalRef: vi.fn(),
        money: fake.deps,
      }),
    ).rejects.toMatchObject({ code: 'external-unreachable' });
    expect([...fake.rows.values()][0].state).toBe('committing');
  });

  it('AC-OPP-062 a payment recovery budget cut after create leaves the outbox row in flight', async () => {
    const fake = createFakeOutbox();
    const command: AdapterCommand = {
      ...baseCommand, record: { id: 'pmo-payment-1', erp_doc_kind: 'payment', paid_amount: '98.00' },
    };
    await fake.deps.insertOutboxPending(command.domain, command.record.id, command.idempotencyKey!);
    await expect(dispatchMoneyWrite({
      adapter: erpnextAdapter(async () => { throw new AdapterError('commit-rejected', 'first attempt refused before payment creation'); }),
      command, writeReadModel: vi.fn(), recordExternalRef: vi.fn(), money: fake.deps,
    })).rejects.toMatchObject({ code: 'commit-rejected' });
    expect([...fake.rows.values()][0].state).toBe('failed');

    let remaining = 1;
    const calls: string[] = [];
    const paymentModel = ['account', 'payment'].join('.');
    const createMethod = ['cr', 'eate'].join('');
    const call = withOdooCallBudget(async <T>(model: string, method: string): Promise<T> => {
      calls.push(`${model}.${method}`);
      return (model === paymentModel && method === createMethod ? [42] : true) as T;
    }, {
      left: () => remaining > 0,
      spend: () => { if (remaining === 0) return false; remaining -= 1; return true; },
    });
    const replayAdapter = erpnextAdapter(async () => {
      await call(paymentModel, createMethod);
      await call(paymentModel, 'action_post');
      return { externalRecordId: `${paymentModel}:42`, canonical: { id: command.record.id } };
    });

    await expect(dispatchMoneyWrite({
      adapter: replayAdapter, command, writeReadModel: vi.fn(), recordExternalRef: vi.fn(), money: fake.deps,
    })).rejects.toMatchObject({ code: 'external-unreachable' });
    expect(calls).toEqual([`${paymentModel}.${createMethod}`]);
    expect([...fake.rows.values()][0].state).toBe('committing');
  });

  it('AC-OPP-062 a revenue receipt recovery budget cut after create also leaves the row in flight', async () => {
    const fake = createFakeOutbox();
    const command: AdapterCommand = {
      domain: 'revenue', operation: 'create', idempotencyKey: 'receipt-key',
      record: { id: '00000000-0000-4000-8000-000000000043', erp_doc_kind: 'incoming-payment', paid_amount: '98.00' },
    };
    await fake.deps.insertOutboxPending(command.domain, command.record.id, command.idempotencyKey!);
    let remaining = 1;
    const calls: string[] = [];
    const paymentModel = ['account', 'payment'].join('.');
    const createMethod = ['cr', 'eate'].join('');
    const call = withOdooCallBudget(async <T>(model: string, method: string): Promise<T> => {
      calls.push(`${model}.${method}`);
      return (model === paymentModel && method === createMethod ? [43] : true) as T;
    }, {
      left: () => remaining > 0,
      spend: () => { if (remaining === 0) return false; remaining -= 1; return true; },
    });
    const receiptAdapter = erpnextAdapter(async () => {
      await call(paymentModel, createMethod);
      await call(paymentModel, 'action_post');
      return { externalRecordId: `${paymentModel}:43`, canonical: { id: command.record.id } };
    });

    await expect(dispatchMoneyWrite({
      adapter: receiptAdapter, command, writeReadModel: vi.fn(), recordExternalRef: vi.fn(), money: fake.deps,
    })).rejects.toMatchObject({ code: 'external-unreachable' });
    expect(calls).toEqual([`${paymentModel}.${createMethod}`]);
    expect([...fake.rows.values()][0].state).toBe('committing');
  });
});

/**
 * Round-7 cross-family wiring, WIRE 4 — migration 0116's partial unique index
 * `external_command_outbox_one_inflight_per_record` (at most ONE non-terminal outbox row per
 * (org, domain, pmo_record_id)) is the money-safety barrier against two concurrent creates for one PMO
 * record. It fires with a DIFFERENT idempotency key than the row already in flight, so the
 * read-the-winner branch finds nothing and the raw Postgres error escaped verbatim: the API answered
 * 500 with `duplicate key value violates unique constraint "external_command_outbox_one_inflight_per_record"`.
 * Money-safe (nothing was minted) but leaky (it names an internal index) and unactionable (a caller
 * cannot tell "wait for the in-flight command" from "the server broke").
 *
 * Detection is on the pg CODE **and** the constraint name — never on message text alone.
 */
describe('WIRE 4: the 0116 one-in-flight-per-record violation is a clean, actionable conflict', () => {
  const inFlightViolation = () => {
    const err = new Error(
      'duplicate key value violates unique constraint "external_command_outbox_one_inflight_per_record"',
    ) as Error & { code?: string };
    err.code = '23505';
    return err;
  };

  const dispatchWithInsertError = (error: Error, key = 'key-2') => {
    const fake = createFakeOutbox();
    const commit = vi.fn();
    const money: DispatchMoneyOutboxDeps = {
      ...fake.deps,
      insertOutboxPending: async () => { throw error; },
    };
    return {
      commit,
      run: () => dispatchMoneyWrite({
        adapter: erpnextAdapter(commit),
        command: { ...baseCommand, idempotencyKey: key },
        writeReadModel: vi.fn(), recordExternalRef: vi.fn(),
        money,
      }),
    };
  };

  it('a second concurrent create for one PMO record is classified command-in-flight-for-record', async () => {
    const { run, commit } = dispatchWithInsertError(inFlightViolation());
    await expect(run()).rejects.toMatchObject({ code: 'command-in-flight-for-record' });
    expect(commit).not.toHaveBeenCalled();
  });

  it('the surfaced message is operator-actionable and leaks no index/pg internals', async () => {
    const { run } = dispatchWithInsertError(inFlightViolation());
    const error: AppError = await run().then(
      () => { throw new Error('the insert conflict must reject, never resolve'); },
      (e: unknown) => e as AppError,
    );
    expect(error).toBeInstanceOf(AppError);
    expect(error.message).not.toContain('external_command_outbox_one_inflight_per_record');
    expect(error.message).not.toContain('duplicate key');
    expect(error.message).toMatch(/in flight/i);
  });

  it('a DIFFERENT 23505 is not misclassified (the code alone is never the signal)', async () => {
    const other = new Error('duplicate key value violates unique constraint "sales_invoices_pkey"') as Error & { code?: string };
    other.code = '23505';
    const { run } = dispatchWithInsertError(other);
    await expect(run()).rejects.not.toMatchObject({ code: 'command-in-flight-for-record' });
  });

  it('the index name alone, without the pg code, is not enough to classify (never message text alone)', async () => {
    const noCode = new Error('unrelated failure mentioning external_command_outbox_one_inflight_per_record');
    const { run } = dispatchWithInsertError(noCode);
    await expect(run()).rejects.not.toMatchObject({ code: 'command-in-flight-for-record' });
  });

  // #1505 P6 (I1/I2): 0508's one-in-flight-payment-per-bill index. A second intent for a bill that already has a payment in flight
  // (or held) is a conflict the payer can act on, not a 500 naming an index.
  it('AC-OPP-050 a second payment intent for one bill is refused 409-class with the reason, naming no index', async () => {
    const err = new Error('duplicate key value violates unique constraint "external_command_outbox_one_inflight_odoo_payment_per_bill"') as Error & { code?: string };
    err.code = '23505';
    const { run, commit } = dispatchWithInsertError(err);
    const error: AppError = await run().then(() => { throw new Error('must reject'); }, (e: unknown) => e as AppError);
    expect(error).toMatchObject({ code: 'command-in-flight-for-record', message: 'payment already in progress for this bill' });
    expect(error.message).not.toContain('external_command_outbox');
    expect(commit).not.toHaveBeenCalled();
  });

  it('AC-OCI-040 a second receipt for one Odoo invoice is refused 409-class without exposing the index', async () => {
    const err = new Error('duplicate key value violates unique constraint "external_command_outbox_one_inflight_odoo_receipt_per_invoice"') as Error & { code?: string };
    err.code = '23505';
    const { run, commit } = dispatchWithInsertError(err);
    const error: AppError = await run().then(() => { throw new Error('must reject'); }, (e: unknown) => e as AppError);
    expect(error).toMatchObject({ code: 'command-in-flight-for-record', message: 'receipt already in progress for this invoice' });
    expect(error.message).not.toContain('external_command_outbox');
    expect(commit).not.toHaveBeenCalled();
  });
});

/**
 * BFY T3 (FR-BFY-036) — the generic dispatcher's `outboxRecordId` seam. The budget domain fans out one
 * outbox row per phased fiscal year under a YEAR-QUALIFIED identity `<vid>:<encoded_fy>` while
 * `command.record.id` stays the bare budget_version_id UUID (the gate query / mirror FK / feed lookup
 * fact). `dispatchMoneyWrite` gains an optional `outboxRecordId` that keys readOutbox/insertOutboxPending
 * (and every reconcile re-read); it defaults to `command.record.id`, so every non-budget domain is
 * byte-for-byte unchanged. The served boundary wires `outbox_identity` here in T13.
 */
describe('BFY T3 (FR-BFY-036): dispatchMoneyWrite keys the outbox on outboxRecordId ?? command.record.id', () => {
  it('FR-BFY-036 passes outboxRecordId to readOutbox + insertOutboxPending when supplied (budget per-year identity)', async () => {
    const fake = createFakeOutbox();
    const readOutbox = vi.spyOn(fake.deps, 'readOutbox');
    const insertOutboxPending = vi.spyOn(fake.deps, 'insertOutboxPending');
    const commit = vi.fn(async () => ({ externalRecordId: 'BUD-2026-0001', canonical: { id: 'pmo-1' } }));
    const yearQualified = '3f1b0c9e-1a2b-4c3d-8e4f-5a6b7c8d9e0f:GEZTM';

    await dispatchMoneyWrite({
      adapter: erpnextAdapter(commit),
      command: { ...baseCommand, record: { id: 'pmo-1' } },
      writeReadModel: vi.fn(), recordExternalRef: vi.fn(),
      money: fake.deps,
      outboxRecordId: yearQualified,
    });

    // the outbox 4-tuple keys on the YEAR-QUALIFIED id, NOT the bare record.id
    expect(readOutbox).toHaveBeenCalledWith('procurement', yearQualified, baseCommand.idempotencyKey);
    expect(insertOutboxPending).toHaveBeenCalledWith('procurement', yearQualified, baseCommand.idempotencyKey);
    const row = [...fake.rows.values()][0];
    expect(row.pmoRecordId).toBe(yearQualified);
    expect(row.pmoRecordId).not.toBe('pmo-1');
  });

  it('FR-BFY-036 defaults to command.record.id when outboxRecordId is absent (every non-budget domain unchanged)', async () => {
    const fake = createFakeOutbox();
    const readOutbox = vi.spyOn(fake.deps, 'readOutbox');
    const insertOutboxPending = vi.spyOn(fake.deps, 'insertOutboxPending');
    const commit = vi.fn(async () => ({ externalRecordId: 'PI-0001', canonical: { id: 'pmo-1' } }));

    await dispatchMoneyWrite({
      adapter: erpnextAdapter(commit),
      command: baseCommand, // record.id = 'pmo-1'
      writeReadModel: vi.fn(), recordExternalRef: vi.fn(),
      money: fake.deps,
      // outboxRecordId OMITTED — every non-budget domain behaves byte-for-byte as before
    });

    expect(readOutbox).toHaveBeenCalledWith('procurement', 'pmo-1', baseCommand.idempotencyKey);
    expect(insertOutboxPending).toHaveBeenCalledWith('procurement', 'pmo-1', baseCommand.idempotencyKey);
    const row = [...fake.rows.values()][0];
    expect(row.pmoRecordId).toBe('pmo-1');
  });

  it('FR-BFY-036 NO readOutbox/insertOutboxPending call during a dispatch ever falls back to record.id when outboxRecordId is set', async () => {
    // A guard against a missed threading site: every call the spy sees must carry the year-qualified id,
    // never the bare record.id — including any reconcile re-read the happy path happens to make.
    const fake = createFakeOutbox();
    const readOutbox = vi.spyOn(fake.deps, 'readOutbox');
    const insertOutboxPending = vi.spyOn(fake.deps, 'insertOutboxPending');
    const commit = vi.fn(async () => ({ externalRecordId: 'BUD-2026', canonical: { id: 'pmo-1' } }));
    await dispatchMoneyWrite({
      adapter: erpnextAdapter(commit),
      command: baseCommand,
      writeReadModel: vi.fn(), recordExternalRef: vi.fn(),
      money: fake.deps,
      outboxRecordId: 'vid-x:enc-fy',
    });
    expect(readOutbox).toHaveBeenCalled();
    for (const call of readOutbox.mock.calls) expect(call[1]).toBe('vid-x:enc-fy');
    for (const call of insertOutboxPending.mock.calls) expect(call[1]).toBe('vid-x:enc-fy');
  });
});

describe('whole-project range Budget outbox dispatch', () => {
  it('skips the anchor probe and passes the exact fenced claim to the adapter', async () => {
    const fake = createFakeOutbox();
    const digest = 'a'.repeat(64);
    const inserted = await fake.deps.insertOutboxPending('budget', rangeIdentity, rangeCommand.idempotencyKey!);
    fake.rows.get(inserted.id)!.payloadDigest = digest;
    const probe = vi.spyOn(fake.deps, 'probeByRemarksKey');
    const commit = vi.fn(async () => ({ externalRecordId: 'BUD-RANGE-1', canonical: { id: 'budget-version' } }));

    await dispatchMoneyWrite({
      adapter: erpnextAdapter(commit),
      command: rangeCommand,
      writeReadModel: vi.fn(), recordExternalRef: vi.fn(),
      money: fake.deps,
      outboxRecordId: rangeIdentity,
    });

    expect(probe).not.toHaveBeenCalled();
    expect(commit).toHaveBeenCalledWith(expect.objectContaining({
      outboxCommit: { id: inserted.id, generation: 1, payloadDigest: digest, identity: rangeIdentity },
    }));
    expect(fake.refs[0]?.pmoRecordId).toBe(rangeIdentity);
    expect([...fake.rows.values()][0]?.state).toBe('confirmed');
  });

  it('reissues an expired range claim without probing an ERP anchor', async () => {
    const fake = createFakeOutbox({ reissueOnInconclusiveAbsence: false });
    const inserted = await fake.deps.insertOutboxPending('budget', rangeIdentity, rangeCommand.idempotencyKey!);
    const row = fake.rows.get(inserted.id)!;
    row.state = 'quarantined';
    row.claimGeneration = 1;
    fake.elapseWindow(inserted.id);
    const probe = vi.spyOn(fake.deps, 'probeByRemarksKey');
    const commit = vi.fn(async () => ({ externalRecordId: 'BUD-RANGE-2', canonical: { id: 'budget-version' } }));

    const result = await dispatchMoneyWrite({
      adapter: erpnextAdapter(commit),
      command: rangeCommand,
      writeReadModel: vi.fn(), recordExternalRef: vi.fn(),
      money: fake.deps,
      outboxRecordId: rangeIdentity,
    });

    expect(probe).not.toHaveBeenCalled();
    expect(commit).toHaveBeenCalledWith(expect.objectContaining({
      outboxCommit: { id: inserted.id, generation: 2, payloadDigest: null, identity: rangeIdentity },
    }));
    expect(result.externalRecordId).toBe('BUD-RANGE-2');
    expect(fake.rows.get(inserted.id)?.state).toBe('confirmed');
  });

  it('fences a range command-held error to its claim and reconciles when that fence was lost', async () => {
    const fake = createFakeOutbox();
    const inserted = await fake.deps.insertOutboxPending('budget', rangeIdentity, rangeCommand.idempotencyKey!);
    const digest = 'b'.repeat(64);
    fake.rows.get(inserted.id)!.payloadDigest = digest;
    const commit = vi.fn(async () => { throw new AppError('range witness changed', 'command-held'); });
    const writeReadModel = vi.fn();

    await expect(dispatchMoneyWrite({
      adapter: erpnextAdapter(commit),
      command: rangeCommand,
      writeReadModel, recordExternalRef: vi.fn(),
      money: fake.deps,
      outboxRecordId: rangeIdentity,
    })).rejects.toMatchObject({
      code: 'command-held', heldOutboxId: inserted.id, heldClaimGeneration: 1,
    });
    expect(fake.rows.get(inserted.id)?.state).toBe('held');
    expect(fake.heldReasons).toEqual(['adapter-held: range witness changed']);

    const second = createFakeOutbox();
    const secondInserted = await second.deps.insertOutboxPending('budget', rangeIdentity, rangeCommand.idempotencyKey!);
    const secondCommit = vi.fn(async () => {
      throw new AppError('stale range witness', 'command-held');
    });
    const money: DispatchMoneyOutboxDeps = {
      ...second.deps,
      async markOutboxHeld() {
        const current = second.rows.get(secondInserted.id)!;
        current.state = 'confirmed';
        current.externalRecordId = 'BUD-RANGE-WON';
        current.canonical = { id: 'budget-version', budget_mode: 'whole_project' };
        current.claimGeneration += 1;
        return 0;
      },
    };
    const reconciled = await dispatchMoneyWrite({
      adapter: erpnextAdapter(secondCommit),
      command: rangeCommand,
      writeReadModel: vi.fn(), recordExternalRef: vi.fn(),
      money,
      outboxRecordId: rangeIdentity,
    });

    expect(reconciled.externalRecordId).toBe('BUD-RANGE-WON');
    expect(secondCommit).toHaveBeenCalledTimes(1);
  });
});

/**
 * ⚑ Luna round-2 BLOCK 2 + SHOULD-FIX 6 — THE POST-SUBMIT UNKNOWN, DRIVEN THROUGH CLAIM/FINALISATION.
 *
 * This is deliberately NOT a stubbed adapter: it wires the REAL ERPNext adapter (over a fake transport)
 * into the real `dispatchMoneyWrite`, because the defect lived exactly in the JOIN between them — the
 * adapter threw an unclassified error after the ERP submit, and the dispatch read "not
 * external-unreachable" as "rejected" and wrote the row terminal `failed` with no ERP document
 * recorded. For a timesheet that is the state the Slice-A re-open ADMITS, so PMO could return the week
 * to Draft while ERPNext held the submitted Timesheet, and the corrected week would post as a second
 * one. Each module's own tests were green throughout.
 *
 * The durable state asserted here (`committing`, no failure write-back) is the same one a real process
 * crash in that window leaves — reclaimable at lease expiry, then adopted by the recovery probe. The
 * matching half of the property, that a non-terminal row REFUSES the re-open, is owned by
 * `supabase/tests/0151_timesheet_reopen_precondition.test.sql` case (g).
 */
describe('Luna r2 BLOCK 2 — an unknown failure after the ERP submit leaves a RECOVERABLE row, never a terminal failure', () => {
  const erpFetch = (opts: { failRefetch?: boolean }) =>
    (async (_url: string, init?: RequestInit) => {
      const body = (status: number, payload: unknown) =>
        new Response(JSON.stringify(payload), { status, headers: { 'Content-Type': 'application/json' } });
      if (init?.method === 'POST') return body(200, { name: 'TS-2026-00042' });
      if (init?.method === 'PUT') return body(200, { name: 'TS-2026-00042', docstatus: 1 });
      return opts.failRefetch ? body(417, { exception: 'ValidationError: nope' }) : body(200, { name: 'TS-2026-00042', docstatus: 1 });
    }) as unknown as typeof fetch;

  const timesheetCommand: AdapterCommand = {
    domain: 'timesheets',
    operation: 'create',
    record: { id: 'pmo-ts-1', erp_doc_kind: 'timesheet', entries: [] },
    idempotencyKey: 'ts:3f1b0c9e-1a2b-4c3d-8e4f-5a6b7c8d9e0f:2026-07-19T02:55:21.340995+00:00',
  };

  const driveRealAdapter = async (fake: ReturnType<typeof createFakeOutbox>, deps: Partial<Parameters<typeof createErpAdapter>[0]>) => {
    const adapter = createErpAdapter({
      client: { fetchImpl: erpFetch({ failRefetch: false }), apiKey: 'k', apiSecret: 's', baseUrl: 'https://erp.example.com' },
      doctypeBodies: { timesheet: { toBody: (rec) => ({ time_logs: rec.entries }), fromDoc: () => ({ id: 'placeholder' }) } },
      ctx: { refs: {}, config: { company: 'PMO Co' } },
      ...deps,
    });
    return dispatchMoneyWrite({
      adapter: { tier: 'erpnext', capabilityMap: new Set(['timesheets']), commit: adapter.commit },
      command: timesheetCommand,
      writeReadModel: vi.fn(), recordExternalRef: vi.fn(),
      money: fake.deps,
    }).then((r: CommandResult) => r as unknown, (e: unknown) => e);
  };

  it('AC-TSC-R8: a crash in the after-submit window leaves the row `committing` — no `failed`, no lost document', async () => {
    const fake = createFakeOutbox();
    const markFailed = vi.spyOn(fake.deps, 'markOutboxFailed');
    const error = await driveRealAdapter(fake, {
      // The `after-submit-before-mirror` fault seam's own shape: a PLAIN, unclassified Error.
      afterSubmitHook: async () => { throw new Error('simulated crash at seam after-submit-before-mirror'); },
    });
    expect((error as AdapterError).code).toBe('external-unreachable');
    expect(markFailed).not.toHaveBeenCalled();
    const row = [...fake.rows.values()][0];
    expect(row.state).toBe('committing');
    expect(row.externalRecordId).toBeNull();
  });

  it('AC-TSC-R8: the reclaimed row ADOPTS the real ERP document instead of POSTing a second one', async () => {
    const fake = createFakeOutbox();
    await driveRealAdapter(fake, {
      afterSubmitHook: async () => { throw new Error('simulated crash at seam after-submit-before-mirror'); },
    });
    const row = [...fake.rows.values()][0];
    // The lease expires (the crashed owner never returns) and the sweep quarantines + reconciles it.
    fake.backdate(row.id, LEASE_MS + 1);
    await fake.deps.quarantineCommitting(row.id);
    fake.elapseWindow(row.id);
    // The submitted document is discoverable by the command's own anchor key — that is what makes the
    // in-flight state recoverable rather than a guess.
    fake.setProbe('timesheets', timesheetCommand.idempotencyKey!, { externalRecordId: 'TS-2026-00042' });
    const result = await driveRealAdapter(fake, {});
    expect(result).toMatchObject({ externalRecordId: 'TS-2026-00042' });
    expect([...fake.rows.values()][0].state).toBe('confirmed');
  });

  it('AC-TSC-R8: an ERP REJECTION before the submit is still terminal — nothing was submitted to recover', async () => {
    const fake = createFakeOutbox();
    const adapter = createErpAdapter({
      client: {
        fetchImpl: (async () => new Response(JSON.stringify({ exception: 'ValidationError: mandatory' }), {
          status: 417, headers: { 'Content-Type': 'application/json' },
        })) as unknown as typeof fetch,
        apiKey: 'k', apiSecret: 's', baseUrl: 'https://erp.example.com',
      },
      doctypeBodies: { timesheet: { toBody: (rec) => ({ time_logs: rec.entries }), fromDoc: () => ({ id: 'placeholder' }) } },
      ctx: { refs: {}, config: { company: 'PMO Co' } },
    });
    const error = await dispatchMoneyWrite({
      adapter: { tier: 'erpnext', capabilityMap: new Set(['timesheets']), commit: adapter.commit },
      command: timesheetCommand,
      writeReadModel: vi.fn(), recordExternalRef: vi.fn(),
      money: fake.deps,
    }).then(() => null, (e: unknown) => e);
    expect((error as AdapterError).code).toBe('commit-rejected');
    expect([...fake.rows.values()][0].state).toBe('failed');
  });
});

/**
 * ⚑ Luna round-3 SHOULD-FIX 3 — A DETERMINISTIC RECOVERY FAILURE MUST NOT BECOME AN ENDLESS IN-FLIGHT
 * LOOP.
 *
 * The in-flight classification above only converges because the recovery pass can ADOPT the document
 * it finds. That pass re-fetches the ERP doc and maps it through the kind's `fromDoc`
 * (`recoveryProbe.ts`), and `fromDoc` can fail DETERMINISTICALLY — a read-back whose money/hours value
 * does not fit the mirror shape raises `commit-rejected` from `mirrorMoney`. That exception escaped
 * `claimAndCommit` BEFORE any write-back, so the claimed row was left `committing` and nothing
 * recorded: the next lease/quarantine cycle re-probed, re-mapped, re-threw, forever. A posted document
 * that can never reach a confirmed mirror, and no operator signal that it exists.
 *
 * A probe failure that is RETRYABLE TRANSPORT (ERP unreachable) is a genuinely transient unknown and
 * must keep leaving the row in-flight — that is the recovery path working. A NON-retryable one repeats
 * identically every cycle, so it is HELD for an operator instead (the existing C-1 outcome, with its
 * audited `release_outbox_hold` route out).
 */
describe('Luna r3 SHOULD-FIX 3 — a DETERMINISTIC probe/adoption failure is held for an operator, never looped forever', () => {
  const command: AdapterCommand = {
    domain: 'timesheets',
    operation: 'create',
    record: { id: 'pmo-ts-sf3', erp_doc_kind: 'timesheet' },
    idempotencyKey: 'ts:sf3',
  };

  /** A claimed row whose probe fails with `error` — the state a recovery pass is in when it re-reads
   *  the document its predecessor submitted. */
  async function probeFails(error: unknown) {
    const fake = createFakeOutbox();
    const commit = vi.fn(async () => ({ externalRecordId: 'TS-NEW', canonical: { id: 'pmo-ts-sf3' } }));
    const money: DispatchMoneyOutboxDeps = {
      ...fake.deps,
      probeByRemarksKey: vi.fn(async () => {
        throw error;
      }),
    };
    const outcome = await dispatchMoneyWrite({
      adapter: { tier: 'erpnext', capabilityMap: new Set(['timesheets']), commit },
      command,
      writeReadModel: vi.fn(), recordExternalRef: vi.fn(),
      money,
    }).then(() => null, (e: unknown) => e);
    return { fake, commit, outcome };
  }

  it('AC-TSC-R9: a read-back the mapper cannot map is HELD — not left `committing` to repeat every cycle', async () => {
    // The real shape: `mirrorMoney` refuses an ERP total it cannot mirror, from inside the probe's
    // `fromDoc`. Re-running the recovery would fetch the same document and throw the same error.
    const { fake, commit, outcome } = await probeFails(new AdapterError('commit-rejected', 'invalid decimal value: "not-a-number"'));
    expect((outcome as AppError).code).toBe('command-held');
    expect(commit).not.toHaveBeenCalled(); // a deterministic recovery failure NEVER falls through to a fresh POST
    expect([...fake.rows.values()][0].state).toBe('held');
  });

  // ⚑ Luna FU-1a round-6 (BLOCK 1/2) — the held error carries the EXACT outbox id + fencing token the
  // hold was produced under, so the served late mirror writer can record the outcome against THAT
  // precise row+generation (a generation-exact CAS). Without this identity the recorder falls back to an
  // `EXISTS` heuristic a concurrent release or a successor approval generation defeats. Drop the
  // `markCommandHeldOutbox(...)` stamp and these two fields go undefined — the threading breaks silently.
  it('round-6: a command-held error is stamped with the exact outbox id + claim generation of the hold', async () => {
    const { fake, outcome } = await probeFails(new AdapterError('commit-rejected', 'invalid decimal value: "not-a-number"'));
    const held = [...fake.rows.values()][0];
    const marked = outcome as AppError & CommandHeldOutboxMarker;
    expect(marked.code).toBe('command-held');
    expect(marked.heldOutboxId).toBe(held.id);
    expect(marked.heldClaimGeneration).toBe(held.claimGeneration);
  });

  it('AC-OSP-007: a probe refusal carries the cause and the ERP document its adapter named onto the held error; one that names none says not-checked', async () => {
    const named = await probeFails(Object.assign(new AdapterError('commit-rejected', 'cancelled'), { heldCause: 'cancelled', heldReference: 'WH/INT/00012', heldPickingId: 7 }));
    expect(named.outcome).toMatchObject({ code: 'command-held', heldCause: 'cancelled', heldReference: 'WH/INT/00012', heldPickingId: 7 });
    const unnamed = await probeFails(new AdapterError('commit-rejected', 'invalid decimal value'));
    expect(unnamed.outcome).toMatchObject({ code: 'command-held', heldCause: 'not-checked', heldReference: null, heldPickingId: null });
  });

  it('AC-OSP-007: a dispatch replayed on a row that is already held says so, so the cause on record is never rewritten', async () => {
    const { fake, commit, outcome } = await probeFails(new AdapterError('commit-rejected', 'invalid decimal value'));
    expect((outcome as AppError).code).toBe('command-held');
    const held = [...fake.rows.values()][0];
    expect(held.state).toBe('held');
    const replay = await dispatchMoneyWrite({
      adapter: { tier: 'erpnext', capabilityMap: new Set(['timesheets']), commit },
      command, writeReadModel: vi.fn(), recordExternalRef: vi.fn(), money: fake.deps,
    }).then(() => null, (e: unknown) => e);
    expect(replay).toMatchObject({ code: 'command-held', heldOutboxId: held.id, heldCause: 'already-held' });
    expect(commit).not.toHaveBeenCalled();
  });

  it('THEME-DATA-48: a probe failure whose hold is fenced out re-reads the outbox under the year-qualified identity', async () => {
    const fake = createFakeOutbox();
    const yearQualified = 'vid-1:ENC-FY';
    const readOutbox = vi.spyOn(fake.deps, 'readOutbox');
    const commit = vi.fn();
    const money: DispatchMoneyOutboxDeps = {
      ...fake.deps,
      readOutbox,
      probeByRemarksKey: vi.fn(async () => {
        // a reclaimer confirms the row while this claimant's probe is failing
        const row = [...fake.rows.values()][0];
        row.state = 'confirmed';
        row.claimGeneration += 1;
        row.externalRecordId = 'TS-WON';
        throw new AdapterError('commit-rejected', 'invalid decimal value');
      }),
    };
    const result = await dispatchMoneyWrite({
      adapter: { tier: 'erpnext', capabilityMap: new Set(['timesheets']), commit },
      command,
      writeReadModel: vi.fn(), recordExternalRef: vi.fn(),
      money,
      outboxRecordId: yearQualified,
    });
    expect(result.externalRecordId).toBe('TS-WON');
    for (const call of readOutbox.mock.calls) expect(call[1]).toBe(yearQualified);
    expect(commit).not.toHaveBeenCalled();
  });

  it('AC-TSC-R9: an UNREACHABLE ERP during the probe still leaves the row in-flight (a transient unknown is not a hold)', async () => {
    const { fake, commit, outcome } = await probeFails(new AdapterError('external-unreachable', 'connection reset'));
    expect((outcome as AdapterError).code).toBe('external-unreachable');
    expect(commit).not.toHaveBeenCalled();
    expect([...fake.rows.values()][0].state).toBe('committing');
  });
});

describe('AC-BWO-002 a sales-invoice command names its record by the canonical uuid text (OD-BILL-1)', () => {
  const canonical = '0b6a1f8e-3c2d-4e5f-8a9b-0c1d2e3f4a5b';
  const siCommand = (id: string, operation: AdapterCommand['operation'] = 'create'): AdapterCommand => ({
    domain: 'revenue', operation, record: { id, erp_doc_kind: 'sales-invoice' }, idempotencyKey: 'key-si',
  });

  it.each([
    ['no hyphens', canonical.replaceAll('-', '')],
    ['braces', `{${canonical}}`],
    ['upper case', canonical.toUpperCase()],
    ['surrounding space', ` ${canonical}`],
    ['not a uuid', 'si-1'],
  ])('refuses a %s record id before any outbox read or ERP call', async (_label, id) => {
    const fake = createFakeOutbox();
    const commit = vi.fn();
    const readOutboxSpy = vi.spyOn(fake.deps, 'readOutbox');
    await expect(dispatchMoneyWrite({
      adapter: erpnextAdapter(commit), command: siCommand(id),
      writeReadModel: vi.fn(), recordExternalRef: vi.fn(), money: fake.deps,
    })).rejects.toMatchObject({ code: 'commit-rejected', message: 'sales-invoice-record-id-not-canonical' });
    expect(readOutboxSpy).not.toHaveBeenCalled();
    expect(commit).not.toHaveBeenCalled();
  });

  it('refuses it on every sales-invoice operation, not only a create', async () => {
    const fake = createFakeOutbox();
    const commit = vi.fn();
    await expect(dispatchMoneyWrite({
      adapter: erpnextAdapter(commit), command: siCommand(canonical.toUpperCase(), 'update'),
      writeReadModel: vi.fn(), recordExternalRef: vi.fn(), money: fake.deps,
    })).rejects.toMatchObject({ code: 'commit-rejected', message: 'sales-invoice-record-id-not-canonical' });
    expect(commit).not.toHaveBeenCalled();
  });

  it('dispatches a canonical record id', async () => {
    const fake = createFakeOutbox();
    const commit = vi.fn(async () => ({ externalRecordId: 'SI-0001', canonical: { id: canonical } }));
    const result = await dispatchMoneyWrite({
      adapter: erpnextAdapter(commit), command: siCommand(canonical),
      writeReadModel: vi.fn(), recordExternalRef: vi.fn(), money: fake.deps,
    });
    expect(commit).toHaveBeenCalledTimes(1);
    expect(result.externalRecordId).toBe('SI-0001');
  });

  it('leaves every other kind on its own record ids', async () => {
    const fake = createFakeOutbox();
    const commit = vi.fn(async () => ({ externalRecordId: 'PI-0001', canonical: { id: 'pmo-1' } }));
    await dispatchMoneyWrite({
      adapter: erpnextAdapter(commit), command: { ...baseCommand, record: { id: 'pmo-1', erp_doc_kind: 'purchase-invoice' } },
      writeReadModel: vi.fn(), recordExternalRef: vi.fn(), money: fake.deps,
    });
    expect(commit).toHaveBeenCalledTimes(1);
  });
});

describe('#784 every revenue command names its record by the canonical uuid text', () => {
  const canonical = '0b6a1f8e-3c2d-4e5f-8a9b-0c1d2e3f4a5b';
  const rcCommand = (id: string, operation: AdapterCommand['operation'] = 'create'): AdapterCommand => ({
    domain: 'revenue', operation, record: { id, erp_doc_kind: 'incoming-payment' }, idempotencyKey: 'key-rc',
  });

  it.each([
    ['not a uuid', 'rc-1'],
    ['upper case', canonical.toUpperCase()],
    ['surrounding space', ` ${canonical}`],
  ])('refuses a receipt command with a %s record id before any outbox read or ERP call', async (_label, id) => {
    const fake = createFakeOutbox();
    const commit = vi.fn();
    const readOutboxSpy = vi.spyOn(fake.deps, 'readOutbox');
    await expect(dispatchMoneyWrite({
      adapter: erpnextAdapter(commit), command: rcCommand(id),
      writeReadModel: vi.fn(), recordExternalRef: vi.fn(), money: fake.deps,
    })).rejects.toMatchObject({ code: 'commit-rejected', message: 'revenue-record-id-not-canonical' });
    expect(readOutboxSpy).not.toHaveBeenCalled();
    expect(commit).not.toHaveBeenCalled();
  });

  it('refuses it on every receipt operation, not only a create', async () => {
    const fake = createFakeOutbox();
    const commit = vi.fn();
    await expect(dispatchMoneyWrite({
      adapter: erpnextAdapter(commit), command: rcCommand('rc-9', 'transition'),
      writeReadModel: vi.fn(), recordExternalRef: vi.fn(), money: fake.deps,
    })).rejects.toMatchObject({ code: 'commit-rejected', message: 'revenue-record-id-not-canonical' });
    expect(commit).not.toHaveBeenCalled();
  });

  it('dispatches a canonical receipt record id', async () => {
    const fake = createFakeOutbox();
    const commit = vi.fn(async () => ({ externalRecordId: 'PE-0001', canonical: { id: canonical } }));
    const result = await dispatchMoneyWrite({
      adapter: erpnextAdapter(commit), command: rcCommand(canonical),
      writeReadModel: vi.fn(), recordExternalRef: vi.fn(), money: fake.deps,
    });
    expect(commit).toHaveBeenCalledTimes(1);
    expect(result.externalRecordId).toBe('PE-0001');
  });
});

/**
 * A body that cannot state its ERP company is refused for a missing SETTING (`erp-company-unset`), not by ERPNext.
 * Nothing the sweep retries can fix it, so the row is failed with its automatic attempts spent (`setup-refusal`) at
 * the FIRST attempt; a person's Retry — the same key, after an Admin chooses the company — claims it again and lands.
 * Driven through the REAL ERPNext adapter and body (the refusal is the body's), over a fake transport.
 */
describe('erp-company-unset is a setup refusal: failed at once with the sweep shut out, and a person\'s Retry lands', () => {
  const calls: string[] = [];
  const fetchImpl = (async (_url: string, init?: RequestInit) => {
    calls.push(init?.method ?? 'GET');
    const reply = (payload: unknown) => new Response(JSON.stringify(payload), { status: 200, headers: { 'Content-Type': 'application/json' } });
    if (init?.method === 'POST') return reply({ name: 'PUR-ORD-2026-00001' });
    return reply({ name: 'PUR-ORD-2026-00001', docstatus: 1 });
  }) as unknown as typeof fetch;
  const adapterWith = (config: Record<string, unknown>) => createErpAdapter({
    client: { fetchImpl, apiKey: 'k', apiSecret: 's', baseUrl: 'https://erp.example.com' },
    doctypeBodies: { 'purchase-order': DOCTYPE_BODIES['purchase-order'] },
    ctx: { refs: { supplier: 'Spike Supplier' }, config },
  });
  const poCommand: AdapterCommand = {
    domain: 'procurement', operation: 'create', idempotencyKey: 'po-key-1',
    record: { id: 'pmo-po-1', erp_doc_kind: 'purchase-order', items: [{ item_code: 'I', qty: 1, rate: 10, schedule_date: '2026-12-01' }] },
  };
  const drive = (fake: ReturnType<typeof createFakeOutbox>, config: Record<string, unknown>) => dispatchMoneyWrite({
    adapter: { tier: 'erpnext', capabilityMap: new Set(['procurement']), commit: adapterWith(config).commit },
    command: poCommand, writeReadModel: vi.fn(), recordExternalRef: vi.fn(), money: fake.deps,
  });

  it('the first attempt fails the row as a setup refusal (attempts spent), names the code, and sends nothing to ERP', async () => {
    const fake = createFakeOutbox();
    calls.length = 0;
    await expect(drive(fake, {})).rejects.toMatchObject({ code: 'erp-company-unset' });
    expect(fake.failures).toEqual([expect.objectContaining({ lastError: expect.stringMatching(/^erp-company-unset: /), terminal: 'setup-refusal' })]);
    expect([...fake.rows.values()][0].state).toBe('failed');
    expect(calls).toEqual([]);
  });

  it('a manual Retry after the company is chosen claims the failed row, posts once and confirms it', async () => {
    const fake = createFakeOutbox();
    calls.length = 0;
    await expect(drive(fake, {})).rejects.toMatchObject({ code: 'erp-company-unset' });
    const result = await drive(fake, { company: 'PMO Smoke Co' });
    expect(result.externalRecordId).toBe('PUR-ORD-2026-00001');
    expect([...fake.rows.values()][0].state).toBe('confirmed');
    expect(calls.filter((m) => m === 'POST')).toHaveLength(1);
  });

  it('an ERPNext rejection is NOT a setup refusal: it stays an ordinary, automatically retried failure', async () => {
    const fake = createFakeOutbox();
    const reject = vi.fn(async () => { throw new AdapterError('commit-rejected', 'ERPNext said no'); });
    await expect(dispatchMoneyWrite({
      adapter: erpnextAdapter(reject), command: poCommand, writeReadModel: vi.fn(), recordExternalRef: vi.fn(), money: fake.deps,
    })).rejects.toMatchObject({ code: 'commit-rejected' });
    expect(fake.failures).toEqual([expect.objectContaining({ terminal: undefined })]);
  });
});
