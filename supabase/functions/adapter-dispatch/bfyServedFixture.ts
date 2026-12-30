/**
 * bfyServedFixture.ts (BFY Phase C) — the shared route table for the BFY served-boundary tests.
 *
 * ⚑ WHY THIS EXISTS. AC-BFY-009/030/027 all require the REAL `adapter-dispatch` handler (spec
 * NFR-BFY-TEST-001: "no AC hand-seeds a state the shipped writers cannot produce"), driven end to end
 * with `globalThis.fetch` mocked — the Supabase-documented edge-function testing shape the repo's
 * `edgeTestKit` already implements. Driving the shipped handler means satisfying EVERY read it makes
 * (JWKS → profiles → the two authorization RPCs → the binding → the gate's four reads → the ERP
 * calendar → the guards → the adapter's refs → the outbox → ERP → the mirror). That route table is
 * long, identical across the three tests, and belongs in one place; each test then varies only the
 * facts it is about.
 *
 * This file is a TEST FIXTURE (routes + seed data), never a re-implementation of handler logic — the
 * handler itself is always the shipped one, imported from `./index.ts`.
 */
import {
  erp,
  jsonResponse,
  supabaseRpc,
  supabaseSelect,
  type FetchCall,
  type MockRoute,
} from '../_shared/testing/edgeTestKit.ts';

export const ORG_ID = '11111111-1111-4111-8111-111111111111';
export const USER_ID = '22222222-2222-4222-8222-222222222222';
export const PROJECT_ID = '33333333-3333-4333-8333-333333333333';
export const VERSION_ID = '44444444-4444-4444-8444-444444444444';
export const ACTIVATED_AT = '2026-05-01T10:00:00+00:00';
/** `Date.parse('2026-05-01T10:00:00+00:00')` — the per-year key's epoch segment (FR-BFY-031). */
export const ACTIVATED_AT_EPOCH_MS = Date.parse(ACTIVATED_AT);

export const ERP_HOST = 'erp.bfy.test';
export const ERP_SITE_URL = `https://${ERP_HOST}`;
export const SECRET_REF = 'bfy-bench';
export const COMPANY = 'ACME Ltd';
export const ERP_PROJECT = 'ERP-PROJ-1';

/** A `Fiscal Year` row exactly as the client's own doctype returns it. */
export interface FiscalYear {
  name: string;
  year_start_date: string;
  year_end_date: string;
}

export interface LineItem {
  id: string;
  category: string;
  budgeted_amount: string;
  fiscal_year: string | null;
}

export interface ServedSeed {
  /** Budget version state for read-only activation prechecks; normal dispatch fixtures remain Active. */
  versionStatus?: 'Draft' | 'Active';
  budgetMode?: 'per_year' | 'whole_project';
  fiscalYears: FiscalYear[];
  lineItems: LineItem[];
  categoryMap: Array<{ category: string; erp_account: string }>;
  projectStartDate: string | null;
  projectEndDate: string | null;
  /** ERP `Budget` rows already occupying the grain, per fiscal year (the FR-BUD-121 upsert probe). */
  grainByFiscalYear?: Record<string, Array<Record<string, unknown>>>;
  /** v16 account grain occupancy, keyed as `<fiscal-year>|<account>`. */
  grainByAccountYear?: Record<string, Array<Record<string, unknown>>>;
  /** `external_refs.pmo_record_id` → external record id (the PMO ownership witness, FR-BFY-076). */
  externalRefs?: Record<string, string>;
  /** `record_outbox_ref` refuses (answers 0 rows) — the finalize step a still-`committed` row cannot pass. */
  refuseOutboxRef?: boolean;
  /** Test-only ERP validation rejection for one v16 Budget account. */
  rejectBudgetAccount?: string;
  /** Existing account mirror rows returned by the real handler's project-scoped keyset scan. */
  accountMirrorHistory?: Array<Record<string, unknown> & { org_id?: string; project_id?: string }>;
  distributionPlan?: Record<string, unknown> | null;
  distributionRows?: Array<Record<string, unknown> & { id?: string }>;
  archiveCancelIntents?: Array<{ id: string; state: string }>;
  issuedArchiveIntentIds?: string[];
}

/** The 2-fiscal-year, fully-phased seed AC-BFY-009 is about. */
export function twoYearPhasedSeed(overrides: Partial<ServedSeed> = {}): ServedSeed {
  return {
    fiscalYears: [
      { name: '2026', year_start_date: '2026-01-01', year_end_date: '2026-12-31' },
      { name: '2027', year_start_date: '2027-01-01', year_end_date: '2027-12-31' },
    ],
    lineItems: [
      { id: 'li-1', category: 'Labor', budgeted_amount: '90000.00', fiscal_year: '2026' },
      { id: 'li-2', category: 'Materials', budgeted_amount: '50000.00', fiscal_year: '2027' },
    ],
    categoryMap: [
      { category: 'Labor', erp_account: '5100 - Labor - AL' },
      { category: 'Materials', erp_account: '5200 - Materials - AL' },
    ],
    projectStartDate: '2026-06-01',
    projectEndDate: '2027-06-30',
    ...overrides,
  };
}

function objectResponse(body: unknown): Response {
  return jsonResponse(body, { headers: { 'content-type': 'application/vnd.pgrst.object+json' } });
}

/** `maybeSingle()` on an empty result: PostgREST answers `null` under the object accept header. */
function nullObjectResponse(): Response {
  return new Response('null', { status: 200, headers: { 'content-type': 'application/json' } });
}

export interface ServedRoutesResult {
  routes: MockRoute[];
  /** Every ERP `Budget` document the mocked ERP now holds, in creation order. */
  erpBudgets: Array<{ name: string; body: Record<string, unknown>; docstatus: number }>;
  accountMirrorRows: Array<Record<string, unknown>>;
  /** The per-year (`budget_version_erp_mirror`) rows upserted through this fixture — the v15 side mirror
   *  whose grain is (org, version, fiscal year), failures included. */
  budgetMirrorRows: Array<Record<string, unknown>>;
  /** The outbox rows this fixture holds, keyed `<pmo_record_id>|<idempotency_key>` — so a test can state the
   *  shape a row was left in (its saved canonical, its digest) by a writer outside this request. */
  outboxRows: Map<string, Record<string, unknown>>;
}

/**
 * The full route table for one served budget dispatch. Every route is a fact about the world the
 * handler reads; nothing here re-implements a handler decision.
 */
export function servedRoutes(seed: ServedSeed, versionMajor = 15, siteUrl = ERP_SITE_URL): ServedRoutesResult {
  const erpBudgets: ServedRoutesResult['erpBudgets'] = [];
  const accountMirrorRows: Array<Record<string, unknown>> = [];
  const budgetMirrorRows: Array<Record<string, unknown>> = [];
  let mirrorSeq = 0;
  let outboxSeq = 0;
  const outboxRows = new Map<string, Record<string, unknown>>();

  const routes: MockRoute[] = [
    // ── PMO reads ────────────────────────────────────────────────────────────────────────────────
    // Two different reads hit `profiles`: the caller's own org resolution (`.single()`) and the
    // action-required surface's Admin/Finance recipient list (a plain array).
    supabaseSelect('profiles', (call) =>
      call.url.searchParams.has('role')
        ? jsonResponse([{ id: USER_ID }])
        : objectResponse({ org_id: ORG_ID })),
    supabaseRpc('domain_owned_by_tier', () => jsonResponse(true)),
    // AC-BUD-003 (mig 0160): budget authorizes on the ACTIVE erpnext binding, not the ownership flip —
    // authGuard now calls org_has_active_erpnext_binding for BINDING_GATED_DOMAINS. This org is employing
    // (external_org_bindings mocked active below), so the predicate is true.
    supabaseRpc('org_has_active_erpnext_binding', () => jsonResponse(true)),
    supabaseRpc('actor_authorization_state', () => jsonResponse({ role: 'Admin', active: true })),
    supabaseSelect('external_org_bindings', () =>
      objectResponse({
        site_url: siteUrl,
        secret_ref: SECRET_REF,
        activated_at: '2026-01-01T00:00:00+00:00',
        version_major: versionMajor,
        config: { company: COMPANY, project_map: { [PROJECT_ID]: ERP_PROJECT } },
      })),
    // #651 / ADR-0072: the gate's fiscal read resolves the pair through the ONE shared resolver
    // (Vault first). This org (`bfy-bench`) holds NO Vault secret — the real local bench answers a
    // clean NULL — so the resolver falls back to the `BFY_BENCH_KEY`/`BFY_BENCH_SECRET` env pair
    // `installErpCredentials()` sets, exactly as this fixture did before the resolver existed.
    supabaseRpc('read_vault_secret', () => jsonResponse(null)),
    supabaseSelect('budget_versions', () =>
      objectResponse({
        id: VERSION_ID,
        org_id: ORG_ID,
        project_id: PROJECT_ID,
        status: seed.versionStatus ?? 'Active',
        activated_at: ACTIVATED_AT,
        budget_mode: seed.budgetMode ?? 'per_year',
      })),
    supabaseSelect('projects', () =>
      objectResponse({
        id: PROJECT_ID,
        org_id: ORG_ID,
        start_date: seed.projectStartDate,
        end_date: seed.projectEndDate,
      })),
    // Keyset-paged (`fetchAllRowsByKeyset`): page 1 is every row, page 2 (id=gt.<last>) is empty.
    supabaseSelect('budget_line_items', (call) =>
      jsonResponse(call.url.searchParams.has('id') ? [] : seed.lineItems)),
    supabaseSelect('budget_category_account_map', () => jsonResponse(seed.categoryMap)),
    supabaseSelect('budget_distribution_plans', () => objectResponse(seed.distributionPlan ?? null)),
    supabaseSelect('budget_year_distributions', (call) => {
      const afterId = call.url.searchParams.get('id')?.replace(/^gt\./, '');
      const rows = (seed.distributionRows ?? []).map((row, index) => ({ id: row.id ?? `distribution-${index + 1}`, ...row }))
        .filter((row) => !afterId || String(row.id) > afterId)
        .sort((left, right) => String(left.id).localeCompare(String(right.id)))
        .slice(0, Number(call.url.searchParams.get('limit') ?? '1000'));
      return jsonResponse(rows);
    }),
    supabaseSelect('budget_version_account_erp_mirror', (call) => {
      const param = (key: string) => call.url.searchParams.get(key)?.replace(/^eq\./, '');
      const account = param('erp_account');
      const year = param('fiscal_year');
      const version = param('budget_version_id');
      const afterId = call.url.searchParams.get('id')?.replace(/^gt\./, '');
      const project = param('budget_versions.project_id');
      const org = param('org_id');
      const rows = [...(seed.accountMirrorHistory ?? []), ...accountMirrorRows]
        .filter((row) => (!account || row.erp_account === account) && (!year || row.fiscal_year === year) &&
          (!version || row.budget_version_id === version) && (!afterId || String(row.id) > afterId) &&
          (!org || !row.org_id || row.org_id === org) && (!project || !row.project_id || row.project_id === project))
        .sort((a, b) => String(a.id).localeCompare(String(b.id)))
        .slice(0, Number(call.url.searchParams.get('limit') ?? '1000'));
      return call.headers.get('accept')?.includes('vnd.pgrst.object') ? objectResponse(rows[0] ?? null) : jsonResponse(rows);
    }),
    {
      label: 'legacy mirror keyless-refusal retirement', method: 'DELETE', pathname: '/rest/v1/budget_version_erp_mirror',
      response: (call) => {
        const year = call.url.searchParams.get('fiscal_year')?.replace(/^eq\./, '');
        for (let index = budgetMirrorRows.length - 1; index >= 0; index--) if (budgetMirrorRows[index]?.fiscal_year === year) budgetMirrorRows.splice(index, 1);
        return jsonResponse([]);
      },
    },
    {
      label: 'v16 account mirror sentinel retirement', method: 'DELETE', pathname: '/rest/v1/budget_version_account_erp_mirror',
      response: (call) => {
        const yearFilter = call.url.searchParams.get('fiscal_year')?.replace(/^(in|eq)\./, '').replace(/[()]/g, '').split(',') ?? [];
        for (let index = accountMirrorRows.length - 1; index >= 0; index--) {
          if (accountMirrorRows[index]?.erp_account === '' && yearFilter.includes(String(accountMirrorRows[index]?.fiscal_year))) accountMirrorRows.splice(index, 1);
        }
        return jsonResponse([]);
      },
    },
    {
      label: 'v16 account mirror upsert', method: 'POST', pathname: '/rest/v1/budget_version_account_erp_mirror',
      response: (call) => {
        const incomingRows = (Array.isArray(call.bodyJson) ? call.bodyJson : [call.bodyJson]) as Array<Record<string, unknown>>;
        for (const incoming of incomingRows) {
          const key = ['budget_version_id', 'fiscal_year', 'to_fiscal_year', 'erp_account'].map((field) => incoming[field]).join('|');
          const old = accountMirrorRows.find((row) => [row.budget_version_id, row.fiscal_year, row.to_fiscal_year, row.erp_account].join('|') === key);
          if (old) Object.assign(old, incoming);
          else accountMirrorRows.push({ id: `mirror-${++mirrorSeq}`, ...incoming });
        }
        return jsonResponse([]);
      },
    },
    {
      label: 'v16 account mirror wait-state update', method: 'PATCH', pathname: '/rest/v1/budget_version_account_erp_mirror',
      response: (call) => {
        const param = (key: string) => call.url.searchParams.get(key)?.replace(/^eq\./, '');
        for (const row of accountMirrorRows) {
          if (param('org_id') && row.org_id !== param('org_id')) continue;
          if (param('budget_version_id') && row.budget_version_id !== param('budget_version_id')) continue;
          if (param('fiscal_year') && row.fiscal_year !== param('fiscal_year')) continue;
          if (param('to_fiscal_year') && row.to_fiscal_year !== param('to_fiscal_year')) continue;
          const accounts = call.url.searchParams.get('erp_account')?.replace(/^in\./, '').replace(/[()]/g, '').split(',');
          if (accounts && accounts.length > 0 && !accounts.includes(String(row.erp_account))) continue;
          if (call.bodyJson && typeof call.bodyJson === 'object') Object.assign(row, call.bodyJson);
        }
        return jsonResponse([]);
      },
    },
    supabaseSelect('budget_archive_cancel_intents', (call) => {
      const p = call.url.searchParams;
      const eq = (key: string) => p.get(key)?.replace(/^eq\./, '');
      const afterId = p.get('id')?.replace(/^gt\./, '');
      const rows = (seed.archiveCancelIntents ?? []).filter((row) => row.state !== 'complete'
        && (!eq('org_id') || eq('org_id') === ORG_ID)
        && (!eq('project_id') || eq('project_id') === PROJECT_ID)
        && (!afterId || row.id > afterId))
        .sort((left, right) => left.id.localeCompare(right.id))
        .slice(0, Number(p.get('limit') ?? '1000'));
      return jsonResponse(rows);
    }),
    // ECA-6: a push that meets an ERP budget PMO did not create asks for a recorded replace consent. None by default
    // (the refusal is the behaviour under test elsewhere); budgetOccupant.served.test.ts supplies its own rows.
    supabaseSelect('budget_occupant_consents', () => nullObjectResponse()),
    // Both directions are asked: `resolveExternalRef` (pmo_record_id → external_record_id, the
    // create-target guard) and `findPmoRecordId` (external_record_id → pmo_record_id, the FR-BFY-076
    // ownership witness).
    supabaseSelect('external_refs', (call) => {
      const eq = (p: string) => {
        const raw = call.url.searchParams.get(p);
        return raw?.startsWith('eq.') ? decodeURIComponent(raw.slice(3)) : (raw ?? null);
      };
      const refs = seed.externalRefs ?? {};
      const pmoRecordId = eq('pmo_record_id');
      if (pmoRecordId !== null) {
        const mapped = refs[pmoRecordId];
        return mapped ? objectResponse({ external_record_id: mapped }) : nullObjectResponse();
      }
      const externalRecordId = eq('external_record_id');
      const owner = Object.entries(refs).find(([, ext]) => ext === externalRecordId)?.[0];
      return owner ? objectResponse({ pmo_record_id: owner }) : nullObjectResponse();
    }),

    // ── the money outbox ─────────────────────────────────────────────────────────────────────────
    {
      label: 'outbox read',
      method: 'GET',
      pathname: '/rest/v1/external_command_outbox',
      response: (call) => {
        const archiveJob = call.url.searchParams.get('payload->>budget_archive_cancel_job_id')?.replace(/^eq\./, '');
        if (archiveJob) {
          return jsonResponse((seed.issuedArchiveIntentIds ?? []).includes(archiveJob)
            ? [{ id: `archive-outbox-${archiveJob}` }]
            : []);
        }
        const key = outboxKeyOf(call);
        const row = outboxRows.get(key);
        return row ? objectResponse(row) : nullObjectResponse();
      },
    },
    {
      label: 'outbox insert',
      method: 'POST',
      pathname: '/rest/v1/external_command_outbox',
      response: (call) => {
        const body = call.bodyJson as Record<string, unknown>;
        const row = {
          id: `outbox-${++outboxSeq}`,
          domain: body.domain,
          pmo_record_id: body.pmo_record_id,
          idempotency_key: body.idempotency_key,
          state: 'pending',
          external_record_id: null,
          canonical: null,
          claim_generation: 0,
          payload_digest: body.payload_digest ?? null,
        };
        outboxRows.set(`${String(body.pmo_record_id)}|${String(body.idempotency_key)}`, row);
        return objectResponse(row);
      },
    },
    {
      label: 'outbox update (committed/failed)',
      method: 'PATCH',
      pathname: '/rest/v1/external_command_outbox',
      response: (call) => {
        // The committed write-back is what moves the row on; without it a refusing `record_outbox_ref`
        // could never be reached (the row would read back `committing` for ever).
        const body = (call.bodyJson ?? {}) as Record<string, unknown>;
        const id = new URL(call.url).searchParams.get('id')?.replace(/^eq\./, '');
        const row = [...outboxRows.values()].find((r) => r.id === id);
        if (row && body.state === 'committed') Object.assign(row, { state: 'committed', external_record_id: body.external_record_id ?? null, canonical: body.canonical ?? null });
        return jsonResponse([{ id: 'outbox-updated' }]);
      },
    },
    supabaseRpc('claim_outbox_for_commit', (call) => {
      const id = String((call.bodyJson as { p_id?: unknown })?.p_id ?? '');
      const row = [...outboxRows.values()].find((r) => r.id === id);
      if (row) {
        row.state = 'committing';
        row.claim_generation = 1;
      }
      return jsonResponse(row ? { ...row } : null);
    }),
    supabaseRpc('quarantine_committing', () => jsonResponse(null)),
    supabaseRpc('record_outbox_ref', () => jsonResponse(seed.refuseOutboxRef ? 0 : 1)),
    supabaseRpc('confirm_outbox', (call) => {
      const id = String((call.bodyJson as { p_id?: unknown })?.p_id ?? '');
      const row = [...outboxRows.values()].find((r) => r.id === id);
      if (row) row.state = 'confirmed';
      return jsonResponse(1);
    }),

    // ── the read-model mirror + the operator surface ─────────────────────────────────────────────
    // The per-year side mirror. The only READ the served push makes of it is the budget writer's replay
    // tombstone check (`select('erp_cancelled_at')…maybeSingle()`) — a Desk-cancelled Budget must stay
    // cancelled even when a stored-canonical replay converges (BLOCKER 2/FU-2). Every write is an upsert
    // on the mirror's own (org_id, budget_version_id, fiscal_year) grain.
    supabaseSelect('budget_version_erp_mirror', (call) => {
      const eq = (key: string) => {
        const raw = call.url.searchParams.get(key);
        return raw?.startsWith('eq.') ? decodeURIComponent(raw.slice(3)) : null;
      };
      const org = eq('org_id');
      const version = eq('budget_version_id');
      const year = eq('fiscal_year');
      const row = budgetMirrorRows.find((candidate) => (!org || candidate.org_id === org) &&
        (!version || candidate.budget_version_id === version) && (!year || candidate.fiscal_year === year));
      return row ? objectResponse({ erp_cancelled_at: row.erp_cancelled_at ?? null }) : nullObjectResponse();
    }),
    {
      label: 'budget mirror upsert (per-year grain)',
      method: 'POST',
      pathname: '/rest/v1/budget_version_erp_mirror',
      response: (call) => {
        const incomingRows = (Array.isArray(call.bodyJson) ? call.bodyJson : [call.bodyJson]) as Array<Record<string, unknown>>;
        // The real per-year table has no range or account column (0578 added them to the account table only), and PostgREST refuses the row.
        const stranger = ['to_fiscal_year', 'erp_account', 'budget_intent'].find((column) => incomingRows.some((row) => column in row));
        if (stranger) return jsonResponse({ code: 'PGRST204', message: `Could not find the '${stranger}' column of 'budget_version_erp_mirror' in the schema cache` }, { status: 400 });
        for (const incoming of incomingRows) {
          const keyOf = (row: Record<string, unknown>) => ['org_id', 'budget_version_id', 'fiscal_year'].map((field) => row[field]).join('|');
          const old = budgetMirrorRows.find((row) => keyOf(row) === keyOf(incoming));
          if (old) Object.assign(old, incoming);
          else budgetMirrorRows.push({ ...incoming });
        }
        return jsonResponse([]);
      },
    },
    supabaseRpc('surface_action_required', () => jsonResponse(null)),
    {
      label: 'notifications (the action-required surface: de-dup read, then insert)',
      pathname: '/rest/v1/notifications',
      response: (call) => (call.method === 'GET' ? jsonResponse([]) : jsonResponse([])),
    },

    // ── ERPNext ──────────────────────────────────────────────────────────────────────────────────
    // `URL.pathname` percent-encodes the space in the `Fiscal Year` doctype path.
    erp(ERP_HOST, '/api/resource/Fiscal%20Year', () => jsonResponse({ data: seed.fiscalYears })),
    {
      label: 'ERP Budget grain probe / create',
      host: ERP_HOST,
      pathname: '/api/resource/Budget',
      response: (call) => {
        if (call.method === 'GET') {
          const filters = call.url.searchParams.get('filters') ?? '[]';
          const fy = fiscalYearOfFilters(filters);
          const account = accountOfFilters(filters);
          return jsonResponse({ data: (fy && account && seed.grainByAccountYear?.[`${fy}|${account}`]) ??
            (fy && seed.grainByFiscalYear?.[fy]) ?? [] });
        }
        const body = (call.bodyJson ?? {}) as Record<string, unknown>;
        if (seed.rejectBudgetAccount !== undefined && seed.rejectBudgetAccount === body.account) return jsonResponse({ exc: 'budget account rejected' }, { status: 422 });
        const name = `BUDGET-${erpBudgets.length + 1}`;
        erpBudgets.push({ name, body, docstatus: 0 });
        return jsonResponse({ data: { ...body, name, docstatus: 0 } });
      },
    },
    {
      label: 'ERP Budget submit / read-back',
      host: ERP_HOST,
      pathname: /^\/api\/resource\/Budget\/.+$/,
      response: (call) => {
        const name = decodeURIComponent(call.url.pathname.split('/').pop() ?? '');
        const doc = erpBudgets.find((b) => b.name === name);
        if (call.method === 'PUT') {
          const patch = (call.bodyJson ?? {}) as { docstatus?: number };
          if (doc && typeof patch.docstatus === 'number') doc.docstatus = patch.docstatus;
        }
        return jsonResponse({ data: { ...(doc?.body ?? {}), name, docstatus: doc?.docstatus ?? 1 } });
      },
    },
  ];

  return { routes, erpBudgets, accountMirrorRows, budgetMirrorRows, outboxRows };
}

/** `?pmo_record_id=eq.<id>&idempotency_key=eq.<key>` → the map key the fixture stores rows under. */
function outboxKeyOf(call: FetchCall): string {
  const strip = (v: string | null) => (v && v.startsWith('eq.') ? decodeURIComponent(v.slice(3)) : (v ?? ''));
  return `${strip(call.url.searchParams.get('pmo_record_id'))}|${strip(call.url.searchParams.get('idempotency_key'))}`;
}

/** The `fiscal_year` coordinate of a `listDocsByFilters` grain probe. */
function fiscalYearOfFilters(filters: string): string | null {
  try {
    const parsed = JSON.parse(filters) as Array<[string, string, unknown]>;
    const row = parsed.find((f) => f[0] === 'fiscal_year' || f[0] === 'from_fiscal_year');
    return row ? String(row[2]) : null;
  } catch {
    return null;
  }
}

function accountOfFilters(filters: string): string | null {
  try {
    const parsed = JSON.parse(filters) as Array<[string, string, unknown]>;
    const row = parsed.find((f) => f[0] === 'account');
    return row ? String(row[2]) : null;
  } catch {
    return null;
  }
}

/** Install the ERP credential env pair this fixture's `secret_ref` names. */
export function installErpCredentials(): () => void {
  const prefix = SECRET_REF.toUpperCase().replace(/[^A-Z0-9]+/g, '_');
  const previous = { key: Deno.env.get(`${prefix}_KEY`), secret: Deno.env.get(`${prefix}_SECRET`) };
  Deno.env.set(`${prefix}_KEY`, 'test-key');
  Deno.env.set(`${prefix}_SECRET`, 'test-secret');
  return () => {
    if (previous.key === undefined) Deno.env.delete(`${prefix}_KEY`);
    else Deno.env.set(`${prefix}_KEY`, previous.key);
    if (previous.secret === undefined) Deno.env.delete(`${prefix}_SECRET`);
    else Deno.env.set(`${prefix}_SECRET`, previous.secret);
  };
}
