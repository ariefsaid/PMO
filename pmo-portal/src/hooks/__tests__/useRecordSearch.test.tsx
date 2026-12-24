import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import React from 'react';
import { ImpersonationProvider } from '@/src/auth/impersonation';

// The ⌘K index gates procurement + pipeline rows on the viewer's real role (A-8,
// AC-W2-RBAC-015). These behaviour tests exercise the indexing itself, so they render
// under an authorized role (Admin sees every module's rows) — the gate's own two-sided
// proof lives in useRecordSearch.rbac.test.tsx.
const wrapAdmin = ({ children }: { children: React.ReactNode }) => (
  <ImpersonationProvider realRole="Admin">{children}</ImpersonationProvider>
);

// Mock the three cached list hooks the index reads. Each test sets the return
// value before rendering (vi.hoisted so the factory can close over the holder).
const { state } = vi.hoisted(() => ({
  state: {
    projects: { data: undefined, isPending: false, isError: false } as {
      data: unknown;
      isPending: boolean;
      isError: boolean;
    },
    procurements: { data: undefined, isPending: false, isError: false } as {
      data: unknown;
      isPending: boolean;
      isError: boolean;
    },
    pipeline: { data: undefined, isPending: false, isError: false } as {
      data: unknown;
      isPending: boolean;
      isError: boolean;
    },
  },
}));

// Companies + Contacts + Incidents cached-list holders (⌘K indexes master data — CW-7 +
// the incident register — CW-4a).
const { stateCC } = vi.hoisted(() => ({
  stateCC: {
    companies: { data: undefined, isPending: false, isError: false } as {
      data: unknown;
      isPending: boolean;
      isError: boolean;
    },
    contacts: { data: undefined, isPending: false, isError: false } as {
      data: unknown;
      isPending: boolean;
      isError: boolean;
    },
    incidents: { data: undefined, isPending: false, isError: false } as {
      data: unknown;
      isPending: boolean;
      isError: boolean;
    },
  },
}));

vi.mock('@/src/hooks/useProjects', () => ({ useProjects: () => state.projects }));
vi.mock('@/src/hooks/useProcurements', () => ({ useProcurements: () => state.procurements }));
vi.mock('@/src/hooks/useDashboard', () => ({ useSalesPipeline: () => state.pipeline }));
vi.mock('@/src/hooks/useCompanies', () => ({ useCompanyOptions: () => stateCC.companies }));
vi.mock('@/src/hooks/useContacts', () => ({ useContactNames: () => stateCC.contacts }));
const useIncidentsSpy = vi.hoisted(() => vi.fn());
vi.mock('@/src/hooks/useIncidents', () => ({ useIncidents: (...args: unknown[]) => { useIncidentsSpy(...args); return stateCC.incidents; } }));

import { useRecordSearch, rankRecords } from '../useRecordSearch';

const navigate = vi.fn();

beforeEach(() => {
  navigate.mockClear();
  state.projects = { data: undefined, isPending: false, isError: false };
  state.procurements = { data: undefined, isPending: false, isError: false };
  state.pipeline = { data: undefined, isPending: false, isError: false };
  stateCC.companies = { data: undefined, isPending: false, isError: false };
  stateCC.contacts = { data: undefined, isPending: false, isError: false };
  stateCC.incidents = { data: undefined, isPending: false, isError: false };
});

it('AC-SHELL-IDLE-001: indexes no cached rows while closed and reads the latest rows on reopen', () => {
  const readName = vi.fn(() => 'Cached project');
  const row = { id: 'p1', get name() { return readName(); } };
  state.projects.data = [row];
  const { result, rerender } = renderHook(({ enabled }) => useRecordSearch(navigate, { enabled }), {
    initialProps: { enabled: false }, wrapper: wrapAdmin,
  });
  expect(readName).toHaveBeenCalledTimes(0);
  expect(result.current.records).toEqual([]);
  rerender({ enabled: true });
  expect(result.current.records[0].title).toBe('Cached project');
  result.current.records[0].run();
  expect(navigate).toHaveBeenCalledWith('/projects/p1');
  rerender({ enabled: false });
  readName.mockClear();
  state.projects.data = [{ id: 'p2', get name() { return readName(); } }];
  rerender({ enabled: false });
  expect(readName).toHaveBeenCalledTimes(0);
  expect(result.current.records).toEqual([]);
  rerender({ enabled: true });
  expect(result.current.records[0].id).toBe('projects:p2');
});

describe('useRecordSearch — index of the 3 cached lists', () => {
  // AC-CMDK-001: projects appear as Records rows with title + code + module sub-label.
  it('AC-CMDK-001 / UIP-001: maps projects to Records rows with code, sub-label, and a run() → /projects/:id', () => {
    state.projects = {
      data: [{ id: 'p1', name: 'Harbour Expansion', code: 'PRJ-0142' }],
      isPending: false,
      isError: false,
    };
    const { result } = renderHook(() => useRecordSearch(navigate), { wrapper: wrapAdmin });
    const proj = result.current.records.find((r) => r.id.includes('p1'));
    expect(proj).toBeDefined();
    expect(proj!.group).toBe('Records');
    expect(proj!.title).toBe('Harbour Expansion');
    expect(proj!.code).toBe('Client Project Code: PRJ-0142');
    expect(proj!.sub).toBe('Project');
    expect(proj!.icon).toBe('projects');
    proj!.run();
    expect(navigate).toHaveBeenCalledWith('/projects/p1');
  });

  it('AC-002 #1325: cached global search shows aliases, searches both names, falls back, and keeps duplicate aliases distinct by UUID', () => {
    state.projects = { data: [
      { id: 'active-one', name: 'Contractual North Terminal', short_name: 'North Terminal' },
      { id: 'active-plain', name: 'Contractual South Terminal', short_name: '  ' },
      { id: 'active-two', name: 'Contractual North Expansion', short_name: 'North Terminal' },
    ], isPending: false, isError: false };
    state.pipeline = { data: { stages: [], projects: [
      { id: 'pipeline-1', name: 'Contractual West Package', short_name: 'West Package' },
    ] }, isPending: false, isError: false };
    const { result } = renderHook(() => useRecordSearch(navigate), { wrapper: wrapAdmin });
    const active = result.current.records.find((record) => record.id === 'projects:active-one')!;
    const pipeline = result.current.records.find((record) => record.id === 'sales:pipeline-1')!;
    expect(active.title).toBe('North Terminal');
    expect(active.sub).toContain('Contractual North Terminal');
    expect(pipeline.title).toBe('West Package');
    expect(pipeline.sub).toContain('Contractual West Package');
    expect(result.current.records.find((record) => record.id === 'projects:active-plain')?.title).toBe('Contractual South Terminal');
    expect(rankRecords(result.current.records, 'Contractual North Terminal').items.map((record) => record.id)).toContain('projects:active-one');
    expect(rankRecords(result.current.records, 'North Terminal').items.map((record) => record.id)).toEqual(expect.arrayContaining(['projects:active-one', 'projects:active-two']));
    active.run();
    expect(navigate).toHaveBeenLastCalledWith('/projects/active-one');
  });

  it('AC-CODE-003: indexes and ranks PMO Project Number and Client Project Code for active and pipeline projects', () => {
    state.projects = { data: [{ id: 'p771', name: 'Active site', pmo_project_number: 'PMO-26-7711', code: 'CLIENT-81' }], isPending: false, isError: false };
    state.pipeline = { data: { stages: [], projects: [{ id: 'o771', name: 'Pipeline site', pmo_project_number: 'PMO-26-7712', code: 'CLIENT-82' }] }, isPending: false, isError: false };
    const { result } = renderHook(() => useRecordSearch(navigate), { wrapper: wrapAdmin });
    const active = result.current.records.find((r) => r.id === 'projects:p771')!;
    const pipeline = result.current.records.find((r) => r.id === 'sales:o771')!;
    expect(active.code).toContain('PMO Project Number: PMO-26-7711');
    expect(active.code).toContain('Client Project Code: CLIENT-81');
    expect(rankRecords(result.current.records, 'PMO-26-7711').items).toContain(active);
    expect(rankRecords(result.current.records, 'CLIENT-81').items).toContain(active);
    expect(rankRecords(result.current.records, 'PMO-26-7712').items).toContain(pipeline);
    expect(rankRecords(result.current.records, 'CLIENT-82').items).toContain(pipeline);
  });

  it('AC-S40-001: indexes the active project customer order reference and ranks its exact alias first', () => {
    state.projects = {
      data: [
        { id: 'p-order-prefix', name: 'Reference follow-up', customer_contract_ref: 'PO-2026-081-A' },
        { id: 'p-order-exact', name: 'North service contract', code: 'PO-2026-081', customer_contract_ref: 'PO-2026-081' },
      ],
      isPending: false,
      isError: false,
    };
    const { result } = renderHook(() => useRecordSearch(navigate), { wrapper: wrapAdmin });
    const exact = result.current.records.find((record) => record.id === 'projects:p-order-exact');

    expect(exact?.searchCodes).toContain('PO-2026-081');
    expect(exact?.searchCodes?.filter((alias) => alias === 'PO-2026-081')).toHaveLength(1);
    expect(exact?.code).toContain('Customer order reference: PO-2026-081');
    const ranked = rankRecords(result.current.records, 'PO-2026-081');
    expect(ranked.items[0]?.id).toBe('projects:p-order-exact');
  });

  // Model B (ADR-0020): a pipeline record drills to the ONE canonical route /projects/:id
  // (was /sales/:id) — the deliberate UX change; the goal (open the record's detail page)
  // is preserved.
  it('UIP-001: indexes pipeline opportunities and procurements with entity-specific glyphs', () => {
    state.pipeline = {
      data: { stages: [], projects: [{ id: 'o1', name: 'Acme Tender' }] },
      isPending: false,
      isError: false,
    };
    state.procurements = {
      data: [{ id: 'pr1', title: 'Crane hire', code: 'PROC-2026-002' }],
      isPending: false,
      isError: false,
    };
    const { result } = renderHook(() => useRecordSearch(navigate), { wrapper: wrapAdmin });

    const opp = result.current.records.find((r) => r.title === 'Acme Tender');
    expect(opp?.sub).toBe('Project · Pipeline');
    expect(opp?.icon).toBe('pipeline');
    opp!.run();
    expect(navigate).toHaveBeenCalledWith('/projects/o1');

    const pr = result.current.records.find((r) => r.title === 'Crane hire');
    expect(pr?.sub).toBe('Procurement');
    expect(pr?.icon).toBe('procurement');
    expect(pr?.code).toBe('PROC-2026-002');
    pr!.run();
    expect(navigate).toHaveBeenCalledWith('/procurement/pr1');
  });

  it('finds a procurement case by its purchase-request number as well as its own code', () => {
    state.procurements = {
      data: [{ id: 'pr2', title: 'HV cabling kit', code: 'SP2402-004', pr_number: 'PR-2511100001' }],
      isPending: false,
      isError: false,
    };
    const { result } = renderHook(() => useRecordSearch(navigate), { wrapper: wrapAdmin });

    for (const typed of ['PR-2511100001', 'sp2402-004']) {
      const ranked = rankRecords(result.current.records, typed);
      expect(ranked.items[0]?.title).toBe('HV cabling kit');
    }
    expect(result.current.records.find((r) => r.id === 'procurement:pr2')?.code).toBe('SP2402-004 · PR-2511100001');
  });

  // AC-CMDK-004: isPending passthrough while any list is still fetching.
  it('AC-CMDK-004: reports isPending when any cached list is still fetching', () => {
    state.projects = { data: undefined, isPending: true, isError: false };
    const { result } = renderHook(() => useRecordSearch(navigate), { wrapper: wrapAdmin });
    expect(result.current.isPending).toBe(true);
  });

  // AC-CMDK-005: isError passthrough when a list query failed.
  it('AC-CMDK-005: reports isError when a cached list query failed', () => {
    state.procurements = { data: undefined, isPending: false, isError: true };
    const { result } = renderHook(() => useRecordSearch(navigate), { wrapper: wrapAdmin });
    expect(result.current.isError).toBe(true);
  });

  // CW-7: ⌘K must index master data (Companies + Contacts), not just projects/procurement —
  // searching a company/contact name returned nothing before this fix.
  it('CW-7 / UIP-001: indexes companies → /companies with the right sub-label and entity glyph', () => {
    stateCC.companies = {
      data: [{ id: 'co1', name: 'Innovate Corp', type: 'Client' }],
      isPending: false,
      isError: false,
    };
    const { result } = renderHook(() => useRecordSearch(navigate), { wrapper: wrapAdmin });
    const co = result.current.records.find((r) => r.title === 'Innovate Corp');
    expect(co).toBeDefined();
    expect(co!.group).toBe('Records');
    expect(co!.sub).toBe('Company');
    expect(co!.icon).toBe('companies');
    co!.run();
    // CW-4b: ⌘K now navigates to the routable `/companies/:id` record page (the interim
    // `?focus=<id>` drawer-open is retired).
    expect(navigate).toHaveBeenCalledWith('/companies/co1');
  });

  it('CW-7 / UIP-001: indexes contacts → /contacts with the right sub-label and entity glyph', () => {
    stateCC.contacts = {
      data: [{ id: 'ct1', full_name: 'Dana Buyer', company_id: 'co1' }],
      isPending: false,
      isError: false,
    };
    const { result } = renderHook(() => useRecordSearch(navigate), { wrapper: wrapAdmin });
    const ct = result.current.records.find((r) => r.title === 'Dana Buyer');
    expect(ct).toBeDefined();
    expect(ct!.sub).toBe('Contact');
    expect(ct!.icon).toBe('contacts');
    ct!.run();
    // CW-4b: ⌘K now navigates to the routable `/contacts/:id` record page (interim focus retired).
    expect(navigate).toHaveBeenCalledWith('/contacts/ct1');
  });

  // CW-4a: incidents indexing is gated by the interim UI feature flag (FEATURES.incidents = false).
  // With the flag off, incident rows are excluded even when useIncidents returns data.
  // The flag-on proof (incidents ARE indexed when enabled) lives in useRecordSearch.features.test.tsx.
  it('CW-4a (flag-off): incidents are NOT indexed while the feature flag is off', () => {
    stateCC.incidents = {
      data: [{ id: 'in1', type: 'Near Miss', severity: 'Low', status: 'Open' }],
      isPending: false,
      isError: false,
    };
    const { result } = renderHook(() => useRecordSearch(navigate), { wrapper: wrapAdmin });
    const inc = result.current.records.find((r) => r.title === 'Near Miss');
    // Flag off → no incident entry in the index. See useRecordSearch.features.test.tsx for flag-on.
    expect(inc).toBeUndefined();
  });

  it('reads the incident register as id and type rows only', () => {
    useIncidentsSpy.mockClear();
    renderHook(() => useRecordSearch(navigate), { wrapper: wrapAdmin });
    expect(useIncidentsSpy).toHaveBeenCalledWith(undefined, expect.objectContaining({ narrow: 'search' }));
  });

  it('returns no records (empty index) when all lists are empty', () => {
    state.projects = { data: [], isPending: false, isError: false };
    state.procurements = { data: [], isPending: false, isError: false };
    state.pipeline = { data: { stages: [], projects: [] }, isPending: false, isError: false };
    stateCC.companies = { data: [], isPending: false, isError: false };
    stateCC.contacts = { data: [], isPending: false, isError: false };
    stateCC.incidents = { data: [], isPending: false, isError: false };
    const { result } = renderHook(() => useRecordSearch(navigate), { wrapper: wrapAdmin });
    expect(result.current.records).toHaveLength(0);
  });
});

describe('rankRecords — filter + exact-code-first + per-group cap', () => {
  const make = (id: string, title: string, code?: string) => ({
    id: `projects:${id}`,
    group: 'Records' as const,
    title,
    sub: 'Project',
    code,
    icon: 'folder' as const,
    run: vi.fn(),
  });

  it('substring-matches title and code (case-insensitive)', () => {
    const recs = [make('1', 'Harbour Expansion', 'PRJ-0142'), make('2', 'Bridge Repair', 'PRJ-0200')];
    const out = rankRecords(recs, 'harbour');
    expect(out.items.map((r) => r.title)).toEqual(['Harbour Expansion']);
  });

  // AC-CMDK-002: an exact code match ranks first.
  it('AC-CMDK-002: an exact code match ranks first', () => {
    const recs = [
      make('1', 'Alpha PROC related', 'PROC-2026-010'),
      make('2', 'Beta', 'PROC-2026-002'),
      make('3', 'PROC mention in name', 'PRJ-1'),
    ];
    const out = rankRecords(recs, 'PROC-2026-002');
    expect(out.items[0].code).toBe('PROC-2026-002');
  });

  // AC-CMDK-006: per-group cap of 8 with an overflow count.
  it('AC-CMDK-006: caps at 8 rows and reports the overflow count', () => {
    const recs = Array.from({ length: 12 }, (_, i) => make(String(i), `Match ${i}`));
    const out = rankRecords(recs, 'match');
    expect(out.items).toHaveLength(8);
    expect(out.overflow).toBe(4);
  });

  it('reports zero overflow when at or under the cap', () => {
    const recs = Array.from({ length: 5 }, (_, i) => make(String(i), `Match ${i}`));
    const out = rankRecords(recs, 'match');
    expect(out.items).toHaveLength(5);
    expect(out.overflow).toBe(0);
  });

  it('empty query returns no records (records are shown only while searching)', () => {
    const recs = [make('1', 'Harbour')];
    expect(rankRecords(recs, '').items).toHaveLength(0);
  });
});


it('company palette display uses the short name and either name finds the same record', () => {
  stateCC.companies = { data: [{ id: 'c1', name: 'Example Legal Company', short_name: 'Example' }], isPending: false, isError: false };
  const { result } = renderHook(() => useRecordSearch(navigate), { wrapper: wrapAdmin });
  expect(rankRecords(result.current.records, 'Example Legal').items[0].title).toBe('Example');
  expect(rankRecords(result.current.records, 'Example').items[0].id).toBe('companies:c1');
});
