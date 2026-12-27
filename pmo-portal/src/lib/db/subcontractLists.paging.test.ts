import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * REQ-22: the subcontract rate card used to stop at 500 lines and the acceptances of one purchase order at 200, with no
 * sign. The mock models the server: one response never carries more than 1,000 rows, and a `.limit(n)` cuts a read at n.
 */
const h = vi.hoisted(() => {
  type Row = Record<string, unknown>;
  const tables: Record<string, Row[]> = {};
  const from = vi.fn((table: string) => {
    let limit: number | null = null;
    let afterId: string | null = null;
    let range: [number, number] | null = null;
    const q: Record<string, unknown> = {};
    for (const name of ['select', 'eq', 'order', 'in', 'is']) q[name] = () => q;
    q.gt = (_c: string, value: string) => { afterId = value; return q; };
    q.limit = (n: number) => { limit = n; return q; };
    q.range = (a: number, b: number) => { range = [a, b]; return q; };
    q.then = (resolve: (value: unknown) => unknown) => {
      const all = (tables[table] ?? []).slice().sort((a, b) => String(a.id).localeCompare(String(b.id)));
      const scoped = afterId === null ? all : all.filter((r) => String(r.id) > String(afterId));
      const start = range ? range[0] : 0;
      const window = Math.min(range ? range[1] - range[0] + 1 : 1000, 1000);
      const count = limit === null ? window : Math.min(window, limit);
      return resolve({ data: scoped.slice(start, start + count), error: null });
    };
    return q;
  });
  return { tables, from };
});
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { from: h.from, rpc: () => Promise.resolve({ data: [], error: null }) } }));

import { listRateLines } from './subcontractCertificates';
import { listSubcontractAcceptances } from './subcontracts';

const id = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;

beforeEach(() => { for (const k of Object.keys(h.tables)) delete h.tables[k]; });

describe('subcontract lists read every row (REQ-22)', () => {
  it('the rate card holds 1,205 lines, all of them are returned', async () => {
    h.tables.subcontractor_rate_lines = Array.from({ length: 1205 }, (_, n) => ({ id: id(n), vendor_company_id: 'v1', boq_item_id: id(n), version: 1 }));
    expect(await listRateLines()).toHaveLength(1205);
  });

  it('a purchase order with 230 acceptances returns all 230', async () => {
    h.tables.subcontract_acceptances = Array.from({ length: 230 }, (_, n) => ({ id: id(n), po_id: 'po1', confirmed_at: `2026-01-${String((n % 28) + 1).padStart(2, '0')}T00:00:00Z`, lines: [] }));
    expect(await listSubcontractAcceptances('po1')).toHaveLength(230);
  });
});
