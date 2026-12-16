import { describe, it, expect, vi, beforeEach } from 'vitest';

// Fictional data in the shape the server returns (101 eligible lines for one project, the oldest by id is the target; decoys in
// another project and unposted). The fake query builder applies the same filters, order and limit the real read asks for.
interface Row { id: string; item_id: string; quantity: string; boq_item_id: null; item: { code: string; name: string; unit: { code: string } }; boq: null; document: { id: string; number: string; occurred_on: string; warehouse_id: string; work_order_id: null; kind: string; status: string; project_id: string } }
const pad = (n: number, w: number) => String(n).padStart(w, '0');
const ITEMS = [{ code: 'FX-PIPE-25', name: 'Fictional pipe 25 mm' }, { code: 'FX-CABLE-4', name: 'Fictional cable 4 mm' }, { code: 'FX-BOLT-M12', name: 'Fictional bolt M12' }];
const mk = (lineId: string, number: string, i: number, status = 'Posted', project = 'fx-proj-alpha'): Row => ({
  id: lineId, item_id: `fx-item-${i % 3}`, quantity: '2', boq_item_id: null, item: { ...ITEMS[i % 3], unit: { code: 'm' } }, boq: null,
  document: { id: `d-${lineId}`, number, occurred_on: '2026-06-01', warehouse_id: 'fx-wh', work_order_id: null, kind: 'issue', status, project_id: project },
});
const ALL: Row[] = [
  ...Array.from({ length: 101 }, (_, i) => mk(`fx-sl-${pad(i, 3)}`, `ISS-2026-${pad(100 + i, 5)}`, i)),
  mk('fx-sl-b01', 'ISS-2026-00010', 1, 'Posted', 'fx-proj-bravo'),
  mk('fx-sl-d01', 'ISS-2026-00210', 2, 'Draft'),
];

const h = vi.hoisted(() => ({ rows: [] as unknown[], reads: [] as Array<{ filters: unknown[]; limit: number | null }> }));
vi.mock('@/src/lib/supabase/client', () => ({
  supabase: {
    from: () => {
      const filters: Array<[string, ...unknown[]]> = [];
      let limit: number | null = null;
      const b: Record<string, unknown> = {};
      for (const n of ['eq', 'ilike', 'or', 'lt', 'in']) b[n] = (...a: unknown[]) => { filters.push([n, ...a]); return b; };
      b.select = () => b; b.order = () => b;
      b.limit = (n: number) => { limit = n; return b; };
      b.then = (resolve: (v: unknown) => unknown) => {
        h.reads.push({ filters: [...filters], limit });
        let rows = (h.rows as Row[]).filter((r) => true);
        for (const [op, col, val, opts] of filters) {
          if (op === 'eq') { const [t, c] = String(col).split('.'); rows = rows.filter((r) => (t === 'document' ? (r.document as Record<string, unknown>)[c] : (r as unknown as Record<string, unknown>)[col as string]) === val); }
          if (op === 'ilike') rows = rows.filter((r) => String((r.document as Record<string, unknown>)[String(col).split('.')[1]]).toLowerCase().includes(String(val).replace(/%/g, '').toLowerCase()));
          if (op === 'or') { const terms = String(col).split(',').map((x) => x.split('.ilike.%')[0] + '|' + x.split('.ilike.%')[1]?.replace(/%$/, '')); void opts; rows = rows.filter((r) => terms.some((t) => { const [c, v] = t.split('|'); return String((r.item as Record<string, unknown>)[c]).toLowerCase().includes(String(v).toLowerCase()); })); }
          if (op === 'lt') rows = rows.filter((r) => r.id < String(val));
          if (op === 'in') rows = rows.filter((r) => (val as string[]).includes(r.id));
        }
        rows = [...rows].sort((a, b2) => (a.id < b2.id ? 1 : -1));
        if (limit !== null) rows = rows.slice(0, limit);
        return resolve({ data: rows, error: null });
      };
      return b;
    },
    rpc: vi.fn(),
  },
}));

import { listProjectIssueLinesPage } from './stockDocuments';

beforeEach(() => { h.rows = ALL; h.reads = []; });

describe('#3558 stock return source lines, paged on the server', () => {
  it('the first page is not the whole set: the target is the 101st line by id and is on the next page, with its id intact', async () => {
    const first = await listProjectIssueLinesPage({ projectId: 'fx-proj-alpha', pageSize: 50 });
    expect(first.rows).toHaveLength(50);
    expect(first.hasMore).toBe(true);
    const second = await listProjectIssueLinesPage({ projectId: 'fx-proj-alpha', pageSize: 50, afterId: first.nextCursor });
    const third = await listProjectIssueLinesPage({ projectId: 'fx-proj-alpha', pageSize: 50, afterId: second.nextCursor });
    expect(first.rows.some((r) => r.id === 'fx-sl-000')).toBe(false);
    expect(third.rows.map((r) => r.id)).toEqual(['fx-sl-000']);
    expect(third.rows[0].document.number).toBe('ISS-2026-00100');
    expect(third.hasMore).toBe(false);
  });

  it('a search by the issue number finds the target on the first page', async () => {
    const page = await listProjectIssueLinesPage({ projectId: 'fx-proj-alpha', search: 'ISS-2026-00100', pageSize: 20 });
    expect(page.rows.map((r) => r.id)).toEqual(['fx-sl-000']);
  });

  it('a search by the material name or code finds lines through the item, and the same line is not listed twice', async () => {
    const byName = await listProjectIssueLinesPage({ projectId: 'fx-proj-alpha', search: 'cable', pageSize: 20 });
    expect(byName.rows.length).toBe(20);
    expect(byName.rows.every((r) => r.item?.name.includes('cable'))).toBe(true);
    const byCode = await listProjectIssueLinesPage({ projectId: 'fx-proj-alpha', search: 'FX-BOLT', pageSize: 100 });
    expect(new Set(byCode.rows.map((r) => r.id)).size).toBe(byCode.rows.length);
  });

  it('never offers another project\'s line or an unposted one, whatever is typed', async () => {
    for (const search of ['', 'ISS-2026-00010', 'ISS-2026-00210', 'fx-sl-d01']) {
      let cursor: string | null = null;
      const seen: string[] = [];
      for (let i = 0; i < 5; i += 1) {
        const p = await listProjectIssueLinesPage({ projectId: 'fx-proj-alpha', search, pageSize: 50, afterId: cursor });
        seen.push(...p.rows.map((r) => r.id));
        if (!p.hasMore) break;
        cursor = p.nextCursor;
      }
      expect(seen).not.toContain('fx-sl-b01');
      expect(seen).not.toContain('fx-sl-d01');
    }
  });

  it('every read asks for the posted issue lines of the project and a bounded page', async () => {
    await listProjectIssueLinesPage({ projectId: 'fx-proj-alpha', search: 'pipe', pageSize: 20 });
    expect(h.reads.length).toBeGreaterThan(0);
    for (const r of h.reads) {
      expect(r.filters).toContainEqual(['eq', 'document.kind', 'issue']);
      expect(r.filters).toContainEqual(['eq', 'document.status', 'Posted']);
      expect(r.filters).toContainEqual(['eq', 'document.project_id', 'fx-proj-alpha']);
      expect(r.limit).toBe(20);
    }
  });

  it('a saved line that is no longer eligible is simply absent from the id lookup (stale source)', async () => {
    h.rows = ALL.map((r) => (r.id === 'fx-sl-005' ? { ...r, document: { ...r.document, status: 'Cancelled' } } : r));
    const found = await listProjectIssueLinesPage({ projectId: 'fx-proj-alpha', ids: ['fx-sl-005', 'fx-sl-006'] });
    expect(found.rows.map((r) => r.id)).toEqual(['fx-sl-006']);
    expect((await listProjectIssueLinesPage({ projectId: 'fx-proj-alpha', ids: [] })).rows).toEqual([]);
  });
});
