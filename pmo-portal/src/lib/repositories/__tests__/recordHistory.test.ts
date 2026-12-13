import { describe, it, expect, vi, beforeEach } from 'vitest';

const rpc = vi.fn();
const from = vi.fn();
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a), from: (...a: unknown[]) => from(...a) } }));

import { recordHistoryRepository } from '../recordHistory';
import { setHidePricesActive } from '@/src/lib/priceReadPath';

const change = (seq: number, at: string, extra: Record<string, unknown> = {}) => ({
  source: 'change', seq, event_id: `e${seq}`, entity_type: 'project', entity_id: 'p1', parent_type: null,
  parent_id: null, op: 'update', action: null, actor_id: 'u1', changes: { name: { old: 'A', new: 'B' } },
  detail: null, currency: 'USD', created_at: at, ...extra,
});
const audit = (id: string, at: string) => ({
  source: 'audit', seq: null, event_id: id, entity_type: 'project', entity_id: 'p1', parent_type: null,
  parent_id: null, op: null, action: 'project_document.create', actor_id: 'u2', changes: null,
  detail: { title: 'Spec' }, currency: null, created_at: at,
});

describe('recordHistoryRepository.list', () => {
  // Block body: an arrow returning the mock would hand vitest a function it then runs as a cleanup hook.
  beforeEach(() => {
    rpc.mockReset();
    from.mockReset();
  });

  it('AC-CHG-017: calls the read RPC with the record, filters and cursor — never an org_id', async () => {
    rpc.mockResolvedValue({ data: [], error: null });
    await recordHistoryRepository.list({
      entityType: 'project', entityId: 'p1', includeChildren: true, entityTypes: ['task'],
      cursor: { seq: 9, at: '2026-10-06T10:00:00Z' }, limit: 25,
    });
    expect(rpc).toHaveBeenCalledWith('list_record_history', {
      p_entity_type: 'project', p_entity_id: 'p1', p_include_children: true, p_entity_types: ['task'],
      p_before_seq: 9, p_before_at: '2026-10-06T10:00:00Z', p_limit: 25,
    });
    expect(JSON.stringify(rpc.mock.calls[0])).not.toMatch(/org_id/);
  });

  it('AC-CHG-017: an Admin result merges audit lines in order; the audit line is mapped as source audit', async () => {
    rpc.mockResolvedValue({
      data: [change(5, '2026-10-06T10:05:00Z'), audit('a1', '2026-10-06T10:03:00Z')], error: null,
    });
    const page = await recordHistoryRepository.list({ entityType: 'project', entityId: 'p1' });
    expect(page.events.map((e) => [e.source, e.id])).toEqual([['change', 'e5'], ['audit', 'a1']]);
    expect(page.events[1]).toMatchObject({ action: 'project_document.create', actorId: 'u2', seq: null });
    expect(page.events[0].changes.name).toEqual({ old: 'A', new: 'B' });
  });

  it('AC-CHG-017: a non-Admin result (RPC returns no audit rows) shows none', async () => {
    rpc.mockResolvedValue({ data: [change(5, '2026-10-06T10:05:00Z')], error: null });
    const page = await recordHistoryRepository.list({ entityType: 'project', entityId: 'p1' });
    expect(page.events.some((e) => e.source === 'audit')).toBe(false);
  });

  it('AC-CHG-016: a full page of change rows yields a next cursor (smallest seq / created_at); a short page ends', async () => {
    rpc.mockResolvedValue({
      data: [change(7, '2026-10-06T10:07:00Z'), change(6, '2026-10-06T10:06:00Z')], error: null,
    });
    const full = await recordHistoryRepository.list({ entityType: 'project', entityId: 'p1', limit: 2 });
    expect(full.nextCursor).toEqual({ seq: 6, at: '2026-10-06T10:06:00Z' });
    const short = await recordHistoryRepository.list({ entityType: 'project', entityId: 'p1', limit: 3 });
    expect(short.nextCursor).toBeNull();
  });

  it('requests only the first 50 changes of a long record history and continues from its cursor', async () => {
    const total = 5000;
    rpc.mockImplementation(async (_fn: string, args: { p_before_seq?: number; p_limit: number }) => {
      const end = args.p_before_seq ?? total + 1;
      const data = Array.from({ length: Math.min(args.p_limit, end - 1) }, (_, i) =>
        change(end - i - 1, '2026-10-06T10:00:00Z'));
      return { data, error: null };
    });

    const first = await recordHistoryRepository.list({ entityType: 'project', entityId: 'p1' });
    expect(first.events).toHaveLength(50);
    expect(first.events[0].seq).toBe(5000);
    expect(first.nextCursor?.seq).toBe(4951);
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc.mock.calls[0][1].p_limit).toBe(50);

    const second = await recordHistoryRepository.list({ entityType: 'project', entityId: 'p1', cursor: first.nextCursor });
    expect(second.events).toHaveLength(50);
    expect(second.events[0].seq).toBe(4950);
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it('AC-CHG-016: the cursor is the MINIMUM seq of the page, not the last row in created_at order — paging never repeats or skips an event', async () => {
    // seq and created_at disagree (a backdated / clock-skewed write): created_at-desc order is 7, 9, 8, then 6, 5.
    const all = [
      change(7, '2026-10-06T10:09:00Z'),
      change(9, '2026-10-06T10:08:00Z'),
      change(8, '2026-10-06T10:07:00Z'),
      change(6, '2026-10-06T10:06:00Z'),
      change(5, '2026-10-06T10:05:00Z'),
    ];
    // A faithful fake of the RPC's change-row paging: the `limit` highest seqs below the cursor, returned by created_at desc.
    rpc.mockImplementation(async (_fn: string, args: { p_before_seq?: number; p_limit: number }) => {
      const page = all
        .filter((r) => args.p_before_seq === undefined || r.seq < args.p_before_seq)
        .sort((a, b) => b.seq - a.seq)
        .slice(0, args.p_limit)
        .sort((a, b) => b.created_at.localeCompare(a.created_at));
      return { data: page, error: null };
    });
    const first = await recordHistoryRepository.list({ entityType: 'project', entityId: 'p1', limit: 3 });
    expect(first.events.map((e) => e.seq)).toEqual([7, 9, 8]);
    expect(first.nextCursor).toEqual({ seq: 7, at: '2026-10-06T10:07:00Z' });
    const second = await recordHistoryRepository.list({
      entityType: 'project', entityId: 'p1', limit: 3, cursor: first.nextCursor,
    });
    const seen = [...first.events, ...second.events].map((e) => e.seq);
    expect(new Set(seen).size).toBe(seen.length);
    expect([...seen].sort()).toEqual([5, 6, 7, 8, 9]);
  });

  it('resolves names for all visible child events when one kind exceeds fifty ids', async () => {
    const ids = Array.from({ length: 75 }, (_, i) => `child-${i + 1}`);
    const requested: string[][] = [];
    const query = {
      select: vi.fn().mockReturnThis(),
      in: vi.fn((_column: string, values: string[]) => {
        requested.push(values);
        return Promise.resolve({ data: values.map((id) => ({ id, pr_number: `PR-${id}`, reference_number: null })), error: null });
      }),
    };
    from.mockReturnValue(query);

    const names = await recordHistoryRepository.lookupNames({ purchase_request: ids });

    expect(requested[0]).toHaveLength(50);
    expect(requested.flat()).toEqual(ids);
    expect(requested.every((batch) => batch.length <= 50)).toBe(true);
    expect(names.purchase_request?.get('child-1')).toBe('PR-child-1');
    expect(names.purchase_request?.get('child-75')).toBe('PR-child-75');
  });

  it('limits history people lookups to the requested actor and reference IDs', async () => {
    const query = {
      select: vi.fn().mockReturnThis(),
      in: vi.fn().mockResolvedValue({ data: [{ id: 'u1', full_name: 'Dana', role: null, built_in_role: null }], error: null }),
    };
    from.mockReturnValue(query);
    const profiles = await recordHistoryRepository.lookupProfiles(['u1', 'u2', 'u1']);
    expect(from).toHaveBeenCalledWith('profiles');
    expect(query.in).toHaveBeenCalledWith('id', ['u1', 'u2']);
    expect(profiles).toEqual([{ id: 'u1', full_name: 'Dana', role: null, built_in_role: null }]);
  });

  it('limits milestone names to referenced IDs within the project RPC', async () => {
    const query = { select: vi.fn().mockReturnThis(), in: vi.fn().mockReturnThis(), limit: vi.fn().mockResolvedValue({ data: [{ id: 'm1', name: 'Design' }], error: null }) };
    rpc.mockReturnValue(query);
    await expect(recordHistoryRepository.lookupMilestones('p1', ['m1', 'm2'])).resolves.toEqual([{ id: 'm1', name: 'Design' }]);
    expect(rpc).toHaveBeenCalledWith('get_project_milestones', { p_project_id: 'p1' });
    expect(query.in).toHaveBeenCalledWith('id', ['m1', 'm2']);
    expect(query.limit).toHaveBeenCalledWith(50);
  });

  it('limits work-order names by project and the requested IDs', async () => {
    const query = { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), in: vi.fn().mockReturnThis(), limit: vi.fn().mockResolvedValue({ data: [{ id: 'w1', wo_number: 'WO-1', title: 'Works' }], error: null }) };
    from.mockReturnValue(query);
    await expect(recordHistoryRepository.lookupWorkOrders('p1', ['w1'])).resolves.toEqual([{ id: 'w1', wo_number: 'WO-1', title: 'Works' }]);
    expect(query.eq).toHaveBeenCalledWith('project_id', 'p1');
    expect(query.in).toHaveBeenCalledWith('id', ['w1']);
    expect(query.limit).toHaveBeenCalledWith(50);
  });

  it('limits procurement names by project and the requested IDs', async () => {
    const query = { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), in: vi.fn().mockReturnThis(), limit: vi.fn().mockResolvedValue({ data: [{ id: 'pr1', code: 'PR-1', title: 'Valves' }], error: null }) };
    from.mockReturnValue(query);
    await expect(recordHistoryRepository.lookupProcurements('p1', ['pr1'])).resolves.toEqual([{ id: 'pr1', code: 'PR-1', title: 'Valves' }]);
    expect(query.eq).toHaveBeenCalledWith('project_id', 'p1');
    expect(query.in).toHaveBeenCalledWith('id', ['pr1']);
    expect(query.limit).toHaveBeenCalledWith(50);
  });

  it('uses the masked procurement source when prices are hidden', async () => {
    const query = { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), in: vi.fn().mockReturnThis(), limit: vi.fn().mockResolvedValue({ data: [], error: null }) };
    from.mockReturnValue(query);
    setHidePricesActive(true);
    try {
      await recordHistoryRepository.lookupProcurements('p1', ['pr1']);
      expect(from).toHaveBeenCalledWith('procurements_masked');
      expect(query.select).toHaveBeenCalledWith('id,code,title');
    } finally { setHidePricesActive(null); }
  });

  it('limits budget labels by project and visible IDs without requesting amounts', async () => {
    const query = { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), in: vi.fn().mockReturnThis(), limit: vi.fn().mockResolvedValue({ data: [], error: null }) };
    from.mockReturnValue(query);
    await recordHistoryRepository.lookupBudgetVersions('p1', ['bv1']);
    await recordHistoryRepository.lookupBudgetLines('p1', ['li1']);
    expect(query.eq.mock.calls).toEqual([['project_id', 'p1'], ['budget_versions.project_id', 'p1']]);
    expect(query.in.mock.calls).toEqual([['id', ['bv1']], ['id', ['li1']]]);
    expect(query.select.mock.calls.flat().join(' ')).not.toMatch(/amount|total|rate/);
  });

  it('deduplicates ids and leaves missing rows unresolved', async () => {
    const requested: string[][] = [];
    from.mockReturnValue({ select: () => ({ in: (_column: string, values: string[]) => {
      requested.push(values);
      return Promise.resolve({ data: [{ id: 'found', pr_number: 'PR-1', reference_number: null }], error: null });
    } }) });
    const names = await recordHistoryRepository.lookupNames({ purchase_request: ['found', '', 'missing', 'found'] });
    expect(requested).toEqual([['found', 'missing']]);
    expect(names.purchase_request?.get('found')).toBe('PR-1');
    expect(names.purchase_request?.has('missing')).toBe(false);
  });

  it('bounds concurrent name queries across kinds and rejects a later failed chunk', async () => {
    let active = 0;
    let maxActive = 0;
    const releases: Array<() => void> = [];
    from.mockImplementation((table: string) => ({ select: () => ({ in: (_column: string, values: string[]) => new Promise((resolve) => {
      active += 1;
      maxActive = Math.max(active, maxActive);
      releases.push(() => { active -= 1; resolve({ data: [], error: table === 'purchase_requests' && values.includes('id-51') ? { message: 'later failure', code: 'XX000' } : null }); });
    }) }) }));
    const ids = Array.from({ length: 120 }, (_, i) => `id-${i + 1}`);
    const pending = recordHistoryRepository.lookupNames({ purchase_request: ids, rfq: ids, project: ids });
    const rejected = expect(pending).rejects.toMatchObject({ message: 'later failure' });
    while (releases.length || active) {
      const batch = releases.splice(0);
      batch.forEach((release) => release());
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    await rejected;
    expect(maxActive).toBeLessThanOrEqual(4);
    expect(maxActive).toBeGreaterThan(1);
  });

  it('AC-PFIN-008 resolves project names in bounded 200-id batches, including archived rows', async () => {
    const ids = Array.from({ length: 401 }, (_, i) => `project-${i}`);
    const requested: string[][] = [];
    const query = {
      select: vi.fn().mockReturnThis(),
      in: vi.fn((_column: string, values: string[]) => {
        requested.push(values);
        return Promise.resolve({ data: values.map((id) => ({ id, name: `Name ${id}`, archived_at: '2026-01-01' })), error: null });
      }),
    };
    from.mockReturnValue(query);
    const names = await recordHistoryRepository.lookupNames({ project: ids });
    expect(requested.map((batch) => batch.length)).toEqual([200, 200, 1]);
    expect(query.select).toHaveBeenCalledWith('id,name');
    expect(names.project?.get('project-400')).toBe('Name project-400');
  });

  it('#961 history-bill-label resolves a withholding-link id to its vendor bill number', async () => {
    const query = {
      select: vi.fn().mockReturnThis(),
      in: vi.fn().mockResolvedValue({ data: [
        { id: 'link-1', invoice: { vi_number: 'VI-2026-01', reference_number: 'ref-1' } },
        { id: 'link-2', invoice: { vi_number: null, reference_number: 'SUP-REF-02' } },
      ], error: null }),
    };
    from.mockReturnValue(query);

    const names = await recordHistoryRepository.lookupNames({ vendor_withholding_slip_bill: ['link-1', 'link-2'] });

    expect(from).toHaveBeenCalledWith('vendor_withholding_slip_bills');
    expect(query.select).toHaveBeenCalledWith('id,invoice:procurement_invoices!vendor_withholding_slip_bills_org_id_invoice_id_fkey(vi_number,reference_number)');
    expect(query.in).toHaveBeenCalledWith('id', ['link-1', 'link-2']);
    expect(names.vendor_withholding_slip_bill?.get('link-1')).toBe('VI-2026-01');
    expect(names.vendor_withholding_slip_bill?.get('link-2')).toBe('SUP-REF-02');
  });

  it('#961 hidden joined invoice stays unresolved when RLS omits it', async () => {
    const query = {
      select: vi.fn().mockReturnThis(),
      in: vi.fn().mockResolvedValue({ data: [{ id: 'private-link-id-42', invoice: null }], error: null }),
    };
    from.mockReturnValue(query);

    const names = await recordHistoryRepository.lookupNames({ vendor_withholding_slip_bill: ['private-link-id-42'] });

    expect(names.vendor_withholding_slip_bill?.has('private-link-id-42')).toBe(false);
  });

  it('#961 archived but readable joined invoice still resolves to its bill number', async () => {
    const query = {
      select: vi.fn().mockReturnThis(),
      in: vi.fn().mockResolvedValue({ data: [
        { id: 'archived-link', invoice: { vi_number: 'VI-ARCHIVED-01', reference_number: 'archive-ref', archived_at: '2026-10-01T00:00:00Z' } },
      ], error: null }),
    };
    from.mockReturnValue(query);

    const names = await recordHistoryRepository.lookupNames({ vendor_withholding_slip_bill: ['archived-link'] });

    expect(names.vendor_withholding_slip_bill?.get('archived-link')).toBe('VI-ARCHIVED-01');
  });

  it('surfaces an RPC error as an AppError carrying the code', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'boom', code: '42501' } });
    await expect(recordHistoryRepository.list({ entityType: 'project', entityId: 'p1' })).rejects.toMatchObject({
      message: 'boom', code: '42501',
    });
  });
});
