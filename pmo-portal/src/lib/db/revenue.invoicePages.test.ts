/**
 * #2480: the invoice list read six pages one after the other. It now reads the first page and the total, then the other
 * pages together, at most four at once. This fake is a LIVE table: a row can arrive between two page reads.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Row = { id: string; invoice_date: string | null; created_at: string };
const h = vi.hoisted(() => {
  const state = { rows: [] as Row[], requests: 0, live: 0, maxLive: 0, counts: [] as unknown[], onRequest: undefined as undefined | ((n: number) => void) };
  const from = () => {
    const tests: Array<(r: Row) => boolean> = [];
    const orders: Array<[keyof Row, boolean]> = [];
    let window: [number, number] = [0, 999];
    let count = false;
    const b = {
      select(_: string, opts?: { count?: string }) { state.counts.push(opts?.count); count = opts?.count === 'exact'; return b; },
      is: () => b,
      gt(_: string, id: string) { tests.push((r) => r.id > id); return b; },
      lte(_: string, id: string) { tests.push((r) => r.id <= id); return b; },
      order(column: keyof Row, opts?: { ascending?: boolean }) { orders.push([column, opts?.ascending !== false]); return b; },
      limit(n: number) { window = [0, n - 1]; return b; },
      range(a: number, z: number) { window = [a, z]; return b; },
      async then(resolve: (v: unknown) => void) {
        state.live++; state.maxLive = Math.max(state.maxLive, state.live);
        state.onRequest?.(++state.requests);
        const set = state.rows.filter((r) => tests.every((t) => t(r))).sort((x, y) => {
          for (const [c, asc] of orders) if (x[c] !== y[c]) return ((x[c] ?? '~') < (y[c] ?? '~') ? -1 : 1) * (asc ? 1 : -1);
          return 0;
        });
        await new Promise((r) => setTimeout(r, 1));
        state.live--;
        resolve({ data: set.slice(window[0], Math.min(window[1] + 1, window[0] + 1000)), error: null, count: count ? set.length : null });
      },
    };
    return b;
  };
  return { state, from };
});
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { from: h.from } }));
import { listSalesInvoices } from './revenue';

/** Ids do not follow the dates, as in a real table. */
const invoice = (n: number): Row => ({
  id: String((n * 7919) % 100_000).padStart(8, '0'), invoice_date: n % 50 === 0 ? null : `2026-0${1 + (n % 9)}-10`, created_at: `2026-01-01T00:00:0${n % 7}+00:00`,
});
beforeEach(() => { Object.assign(h.state, { rows: Array.from({ length: 5027 }, (_, n) => invoice(n)), requests: 0, live: 0, maxLive: 0, counts: [], onRequest: undefined }); });

describe('listSalesInvoices past one page (#2480)', () => {
  it('reads the pages after the first together, at most four at once, and asks for the total once', async () => {
    expect(await listSalesInvoices()).toHaveLength(5027);
    expect(h.state.maxLive).toBe(4);
    expect(h.state.counts.filter((c) => c === 'exact')).toHaveLength(1);
  });

  it('keeps the list order: newest invoice date first (no date on top), then newest created, then id', async () => {
    const want = [...h.state.rows].sort((a, b) =>
      (a.invoice_date === b.invoice_date ? 0 : (a.invoice_date ?? '~') < (b.invoice_date ?? '~') ? 1 : -1)
      || (a.created_at === b.created_at ? 0 : a.created_at < b.created_at ? 1 : -1) || (a.id < b.id ? -1 : 1));
    expect((await listSalesInvoices()).map((r) => r.id)).toEqual(want.map((r) => r.id));
  });

  it.each([2, 3, 6, 8])('loses no row and doubles none when an invoice is added before request %i', async (at) => {
    const before = h.state.rows.map((r) => r.id);
    // Newest date and lowest id: the row that moves every later row by one place under either order.
    const added = { id: '00000000-new', invoice_date: '2027-01-01', created_at: '2027-01-01T00:00:00+00:00' };
    h.state.onRequest = (n) => { if (n === at) h.state.rows = [added, ...h.state.rows]; };
    const ids = (await listSalesInvoices()).map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.filter((id) => id !== added.id).sort()).toEqual([...before].sort());
  });
});
