import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * Mock the Supabase query builder chain:
 *   supabase.from('projects').select(SELECT)           → thenable
 *   supabase.from('projects').select(SELECT).eq(k, v)  → thenable
 *
 * All mocks are hoisted so they are available to vi.mock factories.
 */
const { mockEq, mockIn, mockIs, mockSelect, mockFrom, mockRpc, mockRange, mockMaybeSingle, mockOrder } = vi.hoisted(() => {
  const mockMaybeSingle = vi.fn();
  const mockEq = vi.fn();
  const mockIn = vi.fn();
  const mockIs = vi.fn();
  const mockSelect = vi.fn();
  const mockFrom = vi.fn();
  const mockRpc = vi.fn();
  const mockRange = vi.fn();
  const mockOrder = vi.fn();
  return { mockEq, mockIn, mockIs, mockSelect, mockFrom, mockRpc, mockRange, mockMaybeSingle, mockOrder };
});

vi.mock('@/src/lib/supabase/client', () => ({ supabase: { from: mockFrom, rpc: mockRpc } }));

import {
  listProjects,
  getProject,
  createProject,
  updateProjectHeader,
  updateProjectGetProbability,
  updateProjectGoProbability,
  archiveProject,
  deleteProject,
  setProjectContractValue,
  confirmProjectContractValue,
  getProjectVatEditability,
  proposeProjectNumber,
} from './projects';
import { ON_HAND_STATUSES, INTERNAL_STATUSES } from './projectTransitions';
import { AppError } from '@/src/lib/appError';

/** Wire the builder chain and set what it resolves to. */
function makeBuilder(resolved: { data: unknown; error: unknown }) {
  const builder = {
    select: mockSelect,
    eq: mockEq,
    in: mockIn,
    is: mockIs,
    order: mockOrder,
    range: mockRange,
    maybeSingle: mockMaybeSingle,
    then: (resolve: (v: typeof resolved) => void, reject?: (e: unknown) => void) =>
      Promise.resolve(resolved).then(resolve, reject),
  };
  mockSelect.mockReturnValue(builder);
  mockEq.mockReturnValue(builder);
  mockIn.mockReturnValue(builder);
  mockIs.mockReturnValue(builder);
  mockOrder.mockReturnValue(builder);
  mockRange.mockReturnValue(builder);
  mockMaybeSingle.mockImplementation(() => Promise.resolve(resolved));
  mockFrom.mockReturnValue(builder);
  return builder;
}

/**
 * A fuller chainable write-builder for insert/update/delete paths. Every method
 * records its args and returns the same builder so chaining order is free; the
 * builder is thenable so `await builder` resolves the queued result. `.single()`
 * / `.maybeSingle()` also resolve the result so create returns the row.
 */
function makeWriteBuilder(resolved: { data: unknown; error: unknown }) {
  const calls = {
    insert: [] as unknown[],
    update: [] as unknown[],
    delete: 0,
    eq: [] as unknown[],
    select: 0,
    single: 0,
  };
  const builder: Record<string, unknown> = {};
  builder.insert = (arg: unknown) => {
    calls.insert.push(arg);
    return builder;
  };
  builder.update = (arg: unknown) => {
    calls.update.push(arg);
    return builder;
  };
  builder.delete = () => {
    calls.delete++;
    return builder;
  };
  builder.eq = (...args: unknown[]) => {
    calls.eq.push(args);
    return builder;
  };
  builder.select = () => {
    calls.select++;
    return builder;
  };
  builder.single = () => {
    calls.single++;
    return Promise.resolve(resolved);
  };
  builder.then = (resolve: (v: typeof resolved) => void, reject?: (e: unknown) => void) =>
    Promise.resolve(resolved).then(resolve, reject);
  mockFrom.mockReturnValue(builder);
  return calls;
}

beforeEach(() => {
  mockFrom.mockReset();
  mockSelect.mockReset();
  mockEq.mockReset();
  mockIn.mockReset();
  mockIs.mockReset();
  mockRpc.mockReset();
  mockRange.mockReset();
  mockOrder.mockReset();
});

describe('listProjects', () => {
  it('selects projects joining client name + PM name; returns rows (AC-409, FR-DAL-001)', async () => {
    const rows = [{
      id: '40000000-0000-0000-0000-000000000001', name: 'Innovate Corp HQ Fit-Out',
      status: 'Ongoing Project', client_id: 'c2', project_manager_id: 'a2',
      contract_value: 5000000, budget: 4700000, spent: 2100000,
      start_date: '2026-01-06', end_date: '2026-12-18',
      client: { name: 'Innovate Corp' }, pm: { full_name: 'Alice Manager' },
    }];
    makeBuilder({ data: rows, error: null });
    const result = await listProjects();
    expect(mockFrom).toHaveBeenCalledWith('projects');
    // ⚑ The `profiles` embed MUST name its constraint — `projects` has had two FKs to `profiles`
    // since 0177 (`project_manager_id` and the money-SoD witness `contract_value_set_by`), and
    // PostgREST errors on an ambiguous embed rather than picking one.
    //
    // Note what this assertion is and is not. It pins the STRING, against a MOCKED client — so it
    // stayed green for the entire time that string was a guaranteed runtime error, and 19 e2e
    // specs were red. It cannot validate the embed against a real schema; nothing at this layer
    // can. The real guard is supabase/tests/postgrest_embed_ambiguity_guard.test.sql, which fails
    // the moment a new FK makes any embed ambiguous. This line only stops a silent revert.
    expect(mockSelect).toHaveBeenCalledWith(
      '*, client:companies!projects_client_id_fkey(name, short_name), end_client:companies!projects_end_client_id_fkey(name, short_name), pm:profiles!projects_project_manager_id_fkey(full_name)',
    );
    expect(result[0].client?.name).toBe('Innovate Corp');
    expect(result[0].pm?.full_name).toBe('Alice Manager');
  });

  // AC-EC-002/#758: the SELECT resolves the end customer by its FK name, and the row carries it.
  it('AC-EC-002: listProjects resolves the end customer relation by FK-qualified embed', async () => {
    const rows = [{
      id: '40000000-0000-0000-0000-000000000001', name: 'Subcontractor Fit-Out',
      status: 'Ongoing Project', client_id: 'c2', end_client_id: 'c9', project_manager_id: 'a2',
      contract_value: 100000, budget: 90000, spent: 20000,
      client: { name: 'Main Contractor' }, end_client: { name: 'Asset Owner' }, pm: { full_name: 'Alice Manager' },
    }];
    makeBuilder({ data: rows, error: null });
    const result = await listProjects();
    expect(result[0].end_client?.name).toBe('Asset Owner');
  });

  it('AC-PRJ-005b: default list filters out archived projects at PostgREST', async () => {
    makeBuilder({ data: [], error: null });
    await listProjects();
    expect(mockIs).toHaveBeenCalledTimes(1);
    expect(mockIs).toHaveBeenCalledWith('archived_at', null);
  });

  it('sends no org_id (RLS scopes it) (FR-DAL-004)', async () => {
    makeBuilder({ data: [], error: null });
    await listProjects();
    expect(JSON.stringify(mockSelect.mock.calls)).not.toContain('org_id');
    expect(JSON.stringify(mockEq.mock.calls)).not.toContain('org_id');
  });

  it('throws on PostgREST error (AC-409, FR-DAL-003)', async () => {
    makeBuilder({ data: null, error: { message: 'boom' } });
    await expect(listProjects()).rejects.toThrow('boom');
  });

  // AC-IXD-PROJ-003 (Model B, ADR-0020): the ACTIVE Projects list is the on-hand ∪ internal
  // partition. A pre-win pipeline status (Tender Submitted) is EXCLUDED — it lives in the
  // Sales Pipeline; an Ongoing Project is INCLUDED. The default scope is a single
  // `.in('status', [...ON_HAND, ...INTERNAL])` PostgREST filter — no status .eq().
  it('AC-IXD-PROJ-003: default-scopes to the on-hand ∪ internal partition via .in("status", [...])', async () => {
    makeBuilder({ data: [], error: null });
    await listProjects();
    expect(mockFrom).toHaveBeenCalledWith('projects');
    // exactly one status .in() filter with the union of on-hand + internal statuses
    const inStatusCalls = mockIn.mock.calls.filter(([k]) => k === 'status');
    expect(inStatusCalls).toHaveLength(1);
    const scoped = inStatusCalls[0][1] as string[];
    const expected = [...ON_HAND_STATUSES, ...INTERNAL_STATUSES];
    expect([...scoped].sort()).toEqual([...expected].sort());
    // a Tender Submitted (pipeline) status is NOT in the active scope; Ongoing Project IS.
    expect(scoped).not.toContain('Tender Submitted');
    expect(scoped).not.toContain('Leads');
    expect(scoped).not.toContain('Loss Tender');
    expect(scoped).toContain('Ongoing Project');
    expect(scoped).toContain('Internal Project');
  });

  it('AC-PRJ-005b: Lost/Declined status list filters out archived projects at PostgREST', async () => {
    makeBuilder({ data: [], error: null });
    await listProjects({ statuses: ['Loss Tender', 'Declined'] });
    expect(mockIs).toHaveBeenCalledTimes(1);
    expect(mockIs).toHaveBeenCalledWith('archived_at', null);
  });

  it('AC-DEC-001: a statuses[] override filters with one .in("status", …) (the Lost column = Loss Tender + Declined)', async () => {
    makeBuilder({ data: [], error: null });
    await listProjects({ statuses: ['Loss Tender', 'Declined'] });
    const inStatusCalls = mockIn.mock.calls.filter(([k]) => k === 'status');
    expect(inStatusCalls).toHaveLength(1);
    expect(inStatusCalls[0][1]).toEqual(['Loss Tender', 'Declined']);
    expect(mockEq).not.toHaveBeenCalledWith('status', expect.anything());
  });

  it('AC-IXD-PROJ-003: an explicit status override wins over the default partition (e.g. a Lost filter)', async () => {
    makeBuilder({ data: [], error: null });
    await listProjects({ status: 'Loss Tender' });
    // override → a precise status .eq(), and NOT the default partition .in()
    expect(mockEq).toHaveBeenCalledWith('status', 'Loss Tender');
    const inStatusCalls = mockIn.mock.calls.filter(([k]) => k === 'status');
    expect(inStatusCalls).toHaveLength(0);
  });

  it('calls .eq("status", …) when status param is provided (OD-3)', async () => {
    makeBuilder({ data: [], error: null });
    await listProjects({ status: 'Ongoing Project' });
    expect(mockEq).toHaveBeenCalledWith('status', 'Ongoing Project');
  });

  it('does NOT call .eq("status", …) when status param is absent (the default uses .in not .eq)', async () => {
    makeBuilder({ data: [], error: null });
    await listProjects();
    const statusCalls = mockEq.mock.calls.filter(([k]) => k === 'status');
    expect(statusCalls).toHaveLength(0);
  });

  it('calls .eq("project_manager_id", …) when pmId param is provided (OD-3)', async () => {
    makeBuilder({ data: [], error: null });
    await listProjects({ pmId: 'u-alice' });
    expect(mockEq).toHaveBeenCalledWith('project_manager_id', 'u-alice');
  });

  it('does NOT call .eq("project_manager_id", …) when pmId param is absent', async () => {
    makeBuilder({ data: [], error: null });
    await listProjects();
    const pmCalls = mockEq.mock.calls.filter(([k]) => k === 'project_manager_id');
    expect(pmCalls).toHaveLength(0);
  });

  // ⚑ #1774 replaced the former "does NOT range-bound the query when called with no params
  // (opt-in pagination)" assertion, which pinned exactly the defect: an unbounded read of the
  // whole table truncated silently at PostgREST's 1,000-row cap. The read is now PAGED —
  // dynamically, from the first page — so this asserts the fixed behaviour, and
  // `atRiskReads.paging.test.ts` proves the completeness (1,005 rows returned).
  it('#1774: pages from the first page in a total id order', async () => {
    makeBuilder({ data: [], error: null });
    await listProjects();
    expect(mockOrder).toHaveBeenCalledWith('id', { ascending: true });
    expect(mockRange).toHaveBeenCalledWith(0, 999);
  });

});

describe('AC-PRJ-003 createProject (create a Leads / Internal opportunity)', () => {
  it('AC-PRJ-003: inserts name/status/client/pm/value/dates, NEVER org_id, returns the new row', async () => {
    const calls = makeWriteBuilder({
      data: { id: 'new', name: 'Harborside Terminal', status: 'Leads' },
      error: null,
    });
    const row = await createProject({
      name: 'Harborside Terminal',
      status: 'Leads',
      client_id: 'c2',
      end_client_id: 'c9',
      project_manager_id: 'a2',
      contract_value: 4820000,
      tax_treatment: 'exclusive',
      tax_amount: 530200,
      start_date: null,
      end_date: null,
    });
    expect(mockFrom).toHaveBeenCalledWith('projects');
    const insert = calls.insert[0] as Record<string, unknown>;
    expect(insert).toMatchObject({
      name: 'Harborside Terminal',
      status: 'Leads',
      client_id: 'c2',
      end_client_id: 'c9',
      project_manager_id: 'a2',
      contract_value: 4820000,
    });
    // org_id is NEVER sent — RLS stamps it from the column default.
    expect(JSON.stringify(calls.insert)).not.toContain('org_id');
    expect(calls.single).toBe(1);
    expect(row.id).toBe('new');
  });

  it('AC-EC-002: createProject sends end_client_id as NULL when cleared/unset', async () => {
    const calls = makeWriteBuilder({ data: { id: 'new' }, error: null });
    await createProject({
      name: 'Internal R&D',
      status: 'Internal Project',
      client_id: null,
      end_client_id: null,
      project_manager_id: null,
      contract_value: 0,
      start_date: null,
      end_date: null,
    });
    const insert = calls.insert[0] as Record<string, unknown>;
    expect(insert.end_client_id).toBeNull();
  });

  it('#3708: records an already won project with its contract facts, and refuses a lead recorded that way', async () => {
    const calls = makeWriteBuilder({ data: { id: 'won' }, error: null });
    const input = {
      name: 'Gudang', client_id: 'c2', end_client_id: null, project_manager_id: null, contract_value: 0 as const, start_date: null, end_date: null,
      won: { customer_contract_ref: 'CPO-1', contract_date: '2026-11-18' },
    };
    await createProject({ ...input, status: 'Ongoing Project' });
    expect(calls.insert[0]).toMatchObject({ status: 'Ongoing Project', recorded_as_won: true, customer_contract_ref: 'CPO-1', contract_date: '2026-11-18' });
    await expect(createProject({ ...input, status: 'Leads' })).rejects.toThrow(/Invalid origination status/);
    expect(calls.insert).toHaveLength(1);
  });

  it('AC-PRJ-003: an on-hand origination status is rejected client-side (win-transition only)', async () => {
    makeWriteBuilder({ data: null, error: null });
    // Director decision: on-hand is reached ONLY via transition_project win; never created directly.
    await expect(
      createProject({
        name: 'Bad',
        status: 'Ongoing Project',
        client_id: 'c2',
        end_client_id: null,
        project_manager_id: null,
        contract_value: 0,
        start_date: null,
        end_date: null,
      }),
    ).rejects.toThrow(/origination/i);
    expect(mockFrom).not.toHaveBeenCalled();
  });

  it('AC-PRJ-003: throws AppError preserving code 42501 when RLS denies the insert', async () => {
    makeWriteBuilder({ data: null, error: { message: 'new row violates RLS', code: '42501' } });
    await expect(
      createProject({
        name: 'X',
        status: 'Leads',
        client_id: null,
        end_client_id: null,
        project_manager_id: null,
        contract_value: 0,
        start_date: null,
        end_date: null,
      }),
    ).rejects.toMatchObject({ code: '42501' });
  });
});

describe('#1794 createProject currency', () => {
  const input = { name: 'Overseas bid', status: 'Leads' as const, client_id: 'co1', project_manager_id: null, contract_value: 0 as const, start_date: null, end_date: null };

  it('sends the stated currency, and omits it when none is stated so the database applies the organisation default', async () => {
    const insert = vi.fn(() => ({ select: () => ({ single: () => Promise.resolve({ data: { id: 'p1' }, error: null }) }) }));
    mockFrom.mockReturnValue({ insert });
    await createProject({ ...input, currency: 'USD' });
    await createProject(input);
    const rows = insert.mock.calls as unknown[][];
    expect(rows[0][0]).toMatchObject({ currency: 'USD' });
    expect(rows[1][0]).not.toHaveProperty('currency');
  });

  it('refuses a code that is not a currency before any request', async () => {
    mockFrom.mockClear();
    await expect(createProject({ ...input, currency: 'XXZ' })).rejects.toMatchObject({ details: 'currency-unsupported' });
    expect(mockFrom).not.toHaveBeenCalled();
  });
});

describe('AC-CODE-002 project identifier DAL contract', () => {
  it('AC-CODE-002 proposes only through the client-scoped RPC', async () => {
    mockRpc.mockResolvedValue({ data: 'PMO-26-0001', error: null });
    await expect(proposeProjectNumber('client-1')).resolves.toBe('PMO-26-0001');
    expect(mockRpc).toHaveBeenCalledWith('propose_project_number', { p_client_id: 'client-1' });
  });

  it('AC-CODE-002 creates with PMO number and Client Project Code as separate optional values', async () => {
    const calls = makeWriteBuilder({ data: { id: 'p1' }, error: null });
    await createProject({
      name: 'New Project', status: 'Internal Project', client_id: 'client-1',
      project_manager_id: null, start_date: null, end_date: null, contract_value: 0,
      pmo_project_number: 'PMO-26-0001', code: 'CLIENT-42',
    });
    expect(calls.insert[0]).toMatchObject({ pmo_project_number: 'PMO-26-0001', code: 'CLIENT-42' });
  });

  it('AC-001 #1325: create trims the optional alias independently and never sends org_id', async () => {
    const calls = makeWriteBuilder({ data: { id: 'p1', name: 'Contractual project', short_name: 'North Terminal' }, error: null });
    await createProject({
      name: 'Contractual project', short_name: '  North Terminal  ', status: 'Leads', client_id: 'client-1',
      project_manager_id: null, start_date: null, end_date: null, contract_value: 0,
    });
    expect(calls.insert[0]).toMatchObject({ name: 'Contractual project', short_name: 'North Terminal' });
    expect(calls.insert[0]).not.toHaveProperty('org_id');

    const omitted = makeWriteBuilder({ data: { id: 'p2' }, error: null });
    await createProject({
      name: 'Required contractual project', status: 'Leads', client_id: null,
      project_manager_id: null, start_date: null, end_date: null, contract_value: 0,
    });
    expect(omitted.insert[0]).not.toHaveProperty('short_name');
  });

  it('AC-CODE-002 preserves a duplicate-number 23505 as an AppError code', async () => {
    makeWriteBuilder({ data: null, error: { message: 'duplicate key', code: '23505' } });
    await expect(createProject({
      name: 'Duplicate', status: 'Internal Project', client_id: 'client-1',
      project_manager_id: null, start_date: null, end_date: null, contract_value: 0,
      pmo_project_number: 'PMO-26-0001',
    })).rejects.toMatchObject({ code: '23505' });
  });
});

describe('AC-PRJ-004 updateProjectHeader (edit name/client/PM/code/dates)', () => {
  it('AC-PRJ-004: updates only header columns (no contract_value, no status), NEVER org_id', async () => {
    const calls = makeWriteBuilder({ data: [{ id: 'p1' }], error: null });
    await updateProjectHeader('p1', {
      name: 'Renamed',
      code: 'OPP-2041',
      client_id: 'c3',
      end_client_id: 'c9',
      project_manager_id: 'a2',
      start_date: '2026-01-06',
      end_date: '2026-12-18',
    });
    expect(mockFrom).toHaveBeenCalledWith('projects');
    const patch = calls.update[0] as Record<string, unknown>;
    expect(patch).toMatchObject({
      name: 'Renamed',
      code: 'OPP-2041',
      client_id: 'c3',
      end_client_id: 'c9',
      project_manager_id: 'a2',
    });
    // contract_value and status are NOT part of the header patch (SoD-gated / RPC-only).
    expect(patch).not.toHaveProperty('contract_value');
    expect(patch).not.toHaveProperty('status');
    expect(calls.eq).toContainEqual(['id', 'p1']);
    expect(JSON.stringify(patch)).not.toContain('org_id');
  });

  it('AC-WHA-007: updateProjectHeader writes the default receipt withholding article only when given', async () => {
    const base = { name: 'N', code: null, client_id: null, end_client_id: null, project_manager_id: null, start_date: null, end_date: null };
    const given = makeWriteBuilder({ data: [{ id: 'p1' }], error: null });
    await updateProjectHeader('p1', { ...base, receipt_withholding_article: 'pph4_2' });
    expect(given.update[0]).toHaveProperty('receipt_withholding_article', 'pph4_2');
    const cleared = makeWriteBuilder({ data: [{ id: 'p1' }], error: null });
    await updateProjectHeader('p1', { ...base, receipt_withholding_article: null });
    expect(cleared.update[0]).toHaveProperty('receipt_withholding_article', null);
    const omitted = makeWriteBuilder({ data: [{ id: 'p1' }], error: null });
    await updateProjectHeader('p1', base);
    expect(omitted.update[0]).not.toHaveProperty('receipt_withholding_article');
  });

  it('AC-001 #1325: alias header updates trim values, clear explicit blank/null, and omission preserves the column', async () => {
    const set = makeWriteBuilder({ data: [{ id: 'p1' }], error: null });
    await updateProjectHeader('p1', {
      name: 'Contractual name unchanged', short_name: '  North Terminal  ', code: null, client_id: null,
      end_client_id: null, project_manager_id: null, start_date: null, end_date: null,
    });
    expect(set.update[0]).toMatchObject({ name: 'Contractual name unchanged', short_name: 'North Terminal' });
    expect(set.update[0]).not.toHaveProperty('org_id');

    const blank = makeWriteBuilder({ data: [{ id: 'p1' }], error: null });
    await updateProjectHeader('p1', {
      name: 'Contractual name unchanged', short_name: '   ', code: null, client_id: null,
      end_client_id: null, project_manager_id: null, start_date: null, end_date: null,
    });
    expect(blank.update[0]).toHaveProperty('short_name', null);

    const cleared = makeWriteBuilder({ data: [{ id: 'p1' }], error: null });
    await updateProjectHeader('p1', {
      name: 'Contractual name unchanged', short_name: null, code: null, client_id: null,
      end_client_id: null, project_manager_id: null, start_date: null, end_date: null,
    });
    expect(cleared.update[0]).toHaveProperty('short_name', null);

    const omitted = makeWriteBuilder({ data: [{ id: 'p1' }], error: null });
    await updateProjectHeader('p1', {
      name: 'Contractual name unchanged', code: null, client_id: null,
      end_client_id: null, project_manager_id: null, start_date: null, end_date: null,
    });
    expect(omitted.update[0]).not.toHaveProperty('short_name');
  });

  it('AC-EC-002: updateProjectHeader sends end_client_id as NULL when cleared', async () => {
    const calls = makeWriteBuilder({ data: [{ id: 'p1' }], error: null });
    await updateProjectHeader('p1', {
      name: 'Y',
      code: null,
      client_id: null,
      end_client_id: null,
      project_manager_id: null,
      start_date: null,
      end_date: null,
    });
    const patch = calls.update[0] as Record<string, unknown>;
    expect(patch.end_client_id).toBeNull();
  });

  it('AC-PRJ-004: throws AppError with code on a denied update', async () => {
    makeWriteBuilder({ data: null, error: { message: 'denied', code: '42501' } });
    await expect(
      updateProjectHeader('p1', {
        name: 'Y',
        code: null,
        client_id: null,
        end_client_id: null,
        project_manager_id: null,
        start_date: null,
        end_date: null,
      }),
    ).rejects.toMatchObject({ code: '42501' });
  });

  it('#534: a using-denied update (0 rows matched, no error) throws 42501 instead of resolving as success', async () => {
    const calls = makeWriteBuilder({ data: [], error: null });
    const patch = {
      name: 'Y',
      code: null,
      client_id: null,
      end_client_id: null,
      project_manager_id: null,
      start_date: null,
      end_date: null,
    };
    await expect(updateProjectHeader('p1', patch)).rejects.toBeInstanceOf(AppError);
    await expect(updateProjectHeader('p1', patch)).rejects.toMatchObject({ code: '42501' });
    expect(calls.update.length).toBeGreaterThan(0);
  });
});

describe('AC-1796 updateProjectGetProbability', () => {
  it('writes only the project Get estimate and never accepts a value outside 0–1', async () => {
    const calls = makeWriteBuilder({ data: [{ id: 'p1' }], error: null });
    await updateProjectGetProbability('p1', 0.65);
    expect(calls.update[0]).toEqual({ get_probability: 0.65 });
    expect(calls.eq).toContainEqual(['id', 'p1']);
    expect(JSON.stringify(calls.update)).not.toContain('org_id');
    await expect(updateProjectGetProbability('p1', 1.01)).rejects.toThrow('between 0 and 1');
  });
});

describe('AC-1796 updateProjectGoProbability', () => {
  it('writes the project-level Go override within the permitted range', async () => {
    const calls = makeWriteBuilder({ data: [{ id: 'p1' }], error: null });
    await updateProjectGoProbability('p1', 0.55);
    expect(calls.update[0]).toEqual({ go_probability: 0.55 });
    await expect(updateProjectGoProbability('p1', -0.01)).rejects.toThrow('between 0 and 1');
  });
});

describe('AC-PRJ-005 archiveProject (soft-archive via archived_at)', () => {
  it('AC-PRJ-005: sets archived_at via update by id, NEVER org_id', async () => {
    const calls = makeWriteBuilder({ data: [{ id: 'p1' }], error: null });
    await archiveProject('p1');
    expect(mockFrom).toHaveBeenCalledWith('projects');
    const patch = calls.update[0] as Record<string, unknown>;
    expect(patch).toHaveProperty('archived_at');
    expect(patch.archived_at).not.toBeNull();
    expect(calls.eq).toContainEqual(['id', 'p1']);
    expect(JSON.stringify(patch)).not.toContain('org_id');
  });

  it('AC-PRJ-005: throws AppError with code on a denied archive', async () => {
    makeWriteBuilder({ data: null, error: { message: 'denied', code: '42501' } });
    await expect(archiveProject('p1')).rejects.toMatchObject({ code: '42501' });
  });

  it('#534: a using-denied archive (0 rows matched, no error) throws 42501 instead of resolving as success', async () => {
    const calls = makeWriteBuilder({ data: [], error: null });
    await expect(archiveProject('p1')).rejects.toBeInstanceOf(AppError);
    await expect(archiveProject('p1')).rejects.toMatchObject({ code: '42501' });
    expect(calls.update.length).toBeGreaterThan(0);
  });
});

describe('AC-PRJ-007 deleteProject (hard delete, Admin-only)', () => {
  it('AC-PRJ-007: deletes by id, NEVER org_id', async () => {
    const calls = makeWriteBuilder({ data: [{ id: 'p1' }], error: null });
    await deleteProject('p1');
    expect(mockFrom).toHaveBeenCalledWith('projects');
    expect(calls.delete).toBe(1);
    expect(calls.eq).toContainEqual(['id', 'p1']);
    expect(JSON.stringify(calls.eq)).not.toContain('org_id');
  });

  it('AC-PRJ-007: throws AppError preserving the Postgres code on a denied/blocked delete', async () => {
    makeWriteBuilder({ data: null, error: { message: 'denied', code: '42501' } });
    await expect(deleteProject('p1')).rejects.toBeInstanceOf(AppError);
    makeWriteBuilder({ data: null, error: { message: 'referenced', code: '23503' } });
    await expect(deleteProject('p1')).rejects.toMatchObject({ code: '23503' });
  });

  it('#534: a using-denied delete (0 rows matched, no error) throws 42501 instead of resolving as success', async () => {
    const calls = makeWriteBuilder({ data: [], error: null });
    await expect(deleteProject('p1')).rejects.toBeInstanceOf(AppError);
    await expect(deleteProject('p1')).rejects.toMatchObject({ code: '42501' });
    expect(calls.delete).toBeGreaterThan(0);
  });
});

describe('AC-PRJ-006 setProjectContractValue (SoD-gated RPC, ADR-0019)', () => {
  it('AC-DPP-001: carries the exact base fraction to the witnessed contract writer', async () => {
    mockRpc.mockResolvedValue({ error: null });
    await setProjectContractValue({ id: 'p1', value: 1110, taxTreatment: 'inclusive', taxAmount: 110,
      taxRate: 12, taxBaseNumerator: 11, taxBaseDenominator: 12 });
    expect(mockRpc).toHaveBeenCalledWith('set_project_contract_value', expect.objectContaining({
      p_tax_rate: 12, p_tax_base_numerator: 11, p_tax_base_denominator: 12,
    }));
  });
  it('AC-PRJ-006: calls the set_project_contract_value RPC with p_id + p_value, NEVER org_id', async () => {
    mockRpc.mockResolvedValue({ error: null });
    await setProjectContractValue({
      id: 'p1',
      value: 5140000,
      taxTreatment: 'exclusive',
      taxAmount: 565400,
    });
    expect(mockRpc).toHaveBeenCalledWith(
      'set_project_contract_value',
      expect.objectContaining({ p_id: 'p1', p_value: 5140000 }),
    );
    expect(JSON.stringify(mockRpc.mock.calls)).not.toContain('org_id');
  });

  // #513: the RPC raises P0001 unless the basis travels with the value, so the DAL must send all
  // four params — not just the two it used to. Every one of them, by name.
  it('AC-PRJ-006 (#513): sends the tax treatment, amount, rate and template as RPC params', async () => {
    mockRpc.mockResolvedValue({ error: null });
    await setProjectContractValue({
      id: 'p1',
      value: 5140000,
      taxTreatment: 'inclusive',
      taxAmount: 509_000,
      taxRate: 11,
      taxTemplate: 'PPN 11% - RIS',
    });
    expect(mockRpc).toHaveBeenCalledWith('set_project_contract_value', {
      p_id: 'p1',
      p_value: 5140000,
      p_tax_treatment: 'inclusive',
      p_tax_amount: 509_000,
      p_tax_rate: 11,
      p_tax_template: 'PPN 11% - RIS',
    });
  });

  // The two optional params are absent-not-null when unstated: 0197 keeps `tax_rate` NULLABLE
  // because "not recorded" is not "0%", and sending an explicit null would say the wrong thing.
  it('AC-PRJ-006 (#513): omits tax_rate/tax_template when the caller did not state them', async () => {
    mockRpc.mockResolvedValue({ error: null });
    await setProjectContractValue({
      id: 'p1',
      value: 0,
      taxTreatment: 'exclusive',
      taxAmount: 0,
    });
    expect(mockRpc).toHaveBeenCalledWith('set_project_contract_value', {
      p_id: 'p1',
      p_value: 0,
      p_tax_treatment: 'exclusive',
      p_tax_amount: 0,
      p_tax_rate: undefined,
      p_tax_template: undefined,
    });
  });

  it('AC-PRJ-006: surfaces the RPC SoD rejection as AppError preserving code 42501', async () => {
    mockRpc.mockResolvedValue({ error: { message: 'not authorized', code: '42501' } });
    const err = await setProjectContractValue({
      id: 'p1',
      value: 1,
      taxTreatment: 'exclusive',
      taxAmount: 0,
    }).catch((e) => e);
    expect(err).toBeInstanceOf(AppError);
    expect(err.code).toBe('42501');
  });

  it('#3708: a second person confirms the figure they read, and a refusal keeps its code', async () => {
    mockRpc.mockResolvedValueOnce({ error: null });
    await confirmProjectContractValue('p1', 4_850_000_000);
    expect(mockRpc).toHaveBeenCalledWith('confirm_project_contract_value', { p_id: 'p1', p_value: 4_850_000_000 });
    mockRpc.mockResolvedValueOnce({ error: { message: 'AWP_VALUE_CHANGED: changed', code: 'PW006' } });
    await expect(confirmProjectContractValue('p1', 1)).rejects.toMatchObject({ code: 'PW006' });
  });
});

// ── #513: the basis travels with the value on the INSERT path too ────────────
describe('AC-PRJ-003 createProject — contract-value tax basis (#513, migration 0197)', () => {
  it('AC-PRJ-003 (#513): inserts the four tax columns alongside a non-zero contract value', async () => {
    const calls = makeWriteBuilder({ data: { id: 'new' }, error: null });
    await createProject({
      name: 'Harborside Terminal',
      status: 'Leads',
      client_id: 'c2',
      end_client_id: null,
      project_manager_id: 'a2',
      contract_value: 4820000,
      tax_treatment: 'inclusive',
      tax_amount: 477_000,
      tax_rate: 11,
      tax_template: 'PPN 11% - RIS',
      start_date: null,
      end_date: null,
    });
    expect(calls.insert[0] as Record<string, unknown>).toMatchObject({
      contract_value: 4820000,
      tax_treatment: 'inclusive',
      tax_amount: 477_000,
      tax_rate: 11,
      tax_template: 'PPN 11% - RIS',
    });
  });

  // 0197 ties the constraint to the VALUE, not to the row: a project at 0 states nothing and must
  // not be made to. So the insert carries no basis at all — not a null basis, and above all not a
  // backfilled 'exclusive' nobody chose.
  it('AC-PRJ-003 (#513): a project created at 0 carries NO tax treatment at all', async () => {
    const calls = makeWriteBuilder({ data: { id: 'new' }, error: null });
    await createProject({
      name: 'Internal R&D',
      status: 'Internal Project',
      client_id: null,
      end_client_id: null,
      project_manager_id: null,
      contract_value: 0,
      start_date: null,
      end_date: null,
    });
    const insert = calls.insert[0] as Record<string, unknown>;
    expect(insert.contract_value).toBe(0);
    expect(insert).not.toHaveProperty('tax_treatment');
    expect(insert).not.toHaveProperty('tax_amount');
  });

  // An unstated rate is ABSENT, never 0 — 0197's column comment: "NULL = not recorded, never 0%".
  it('AC-PRJ-003 (#513): an unstated tax rate/template inserts null, never 0 or a guess', async () => {
    const calls = makeWriteBuilder({ data: { id: 'new' }, error: null });
    await createProject({
      name: 'Harborside Terminal',
      status: 'Leads',
      client_id: 'c2',
      end_client_id: null,
      project_manager_id: null,
      contract_value: 1000,
      tax_treatment: 'exclusive',
      tax_amount: 0,
      start_date: null,
      end_date: null,
    });
    expect(calls.insert[0] as Record<string, unknown>).toMatchObject({
      tax_rate: null,
      tax_template: null,
    });
  });
});

describe('AC-TAG-002 project classification writes', () => {
  const tags = { service_line: 'Engineering', sector: 'Energy', location: 'West Java', award_type: 'tender', bidding_entity: 'consortium' };
  const base = { name: 'Classified project', status: 'Leads' as const, client_id: 'c1', project_manager_id: null, start_date: null, end_date: null };
  it('persists all five authored classifications on creation without accepting an org from the caller', async () => {
    const calls = makeWriteBuilder({ data: { id: 'p1' }, error: null });
    await createProject({ ...base, contract_value: 0, ...tags });
    expect(calls.insert).toEqual([expect.objectContaining(tags)]);
    expect(calls.insert[0]).not.toHaveProperty('org_id');
  });
  it('updates all five classification fields through the existing header write', async () => {
    const calls = makeWriteBuilder({ data: [{ id: 'p1' }], error: null });
    await updateProjectHeader('p1', { ...base, code: null, ...tags });
    expect(calls.update).toEqual([expect.objectContaining(tags)]);
    expect(calls.update[0]).not.toHaveProperty('contract_value');
    expect(calls.update[0]).not.toHaveProperty('status');
  });
  it('sends explicit nulls when an editor clears optional classifications', async () => {
    const calls = makeWriteBuilder({ data: [{ id: 'p1' }], error: null });
    const cleared = { service_line: null, sector: null, location: null, award_type: null, bidding_entity: null };
    await updateProjectHeader('p1', { ...base, code: null, ...cleared });
    expect(calls.update).toEqual([expect.objectContaining(cleared)]);
  });
});

describe('getProject (AC-OVERFETCH-002)', () => {
  it('reads ONE project by id at any stage — no status partition, same ref embeds as the list', async () => {
    makeBuilder({ data: { id: 'p1', name: 'Alpha', status: 'Leads' }, error: null });
    const row = await getProject('p1');
    expect(mockFrom).toHaveBeenCalledWith('projects');
    expect(mockSelect).toHaveBeenCalledWith(expect.stringContaining('client:companies!projects_client_id_fkey'));
    expect(mockEq).toHaveBeenCalledWith('id', 'p1');
    expect(mockIn).not.toHaveBeenCalled();
    expect(row?.id).toBe('p1');
  });

  it('returns null when the project is absent or not visible', async () => {
    makeBuilder({ data: null, error: null });
    expect(await getProject('nope')).toBeNull();
  });
});

describe('project VAT editability DAL', () => {
  it('AC-PPNC-019 calls the scoped RPC and validates the eligibility-only result', async () => {
    mockRpc.mockResolvedValueOnce({ data: { eligible: false, reason: 'vat-live-invoice', hasInvoices: true }, error: null });
    await expect(getProjectVatEditability('project-1')).resolves.toEqual({ eligible: false, reason: 'vat-live-invoice', hasInvoices: true });
    expect(mockRpc).toHaveBeenCalledWith('get_project_vat_editability', { p_id: 'project-1' });
  });

  it('preserves PostgREST detail and rejects malformed reader data', async () => {
    mockRpc.mockResolvedValueOnce({ data: null, error: { message: 'denied', code: '42501', details: 'vat-not-authorized' } });
    await expect(getProjectVatEditability('project-1')).rejects.toMatchObject({ code: '42501', details: 'vat-not-authorized' });
    mockRpc.mockResolvedValueOnce({ data: { eligible: true, reason: 'unexpected', hasInvoices: false }, error: null });
    await expect(getProjectVatEditability('project-1')).rejects.toThrow('Project VAT editability is unavailable');
  });
});
