// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';

/**
 * #2984: every data helper passes a database refusal on with its DETAIL. The static guard
 * (src/lib/__tests__/appErrorDetails.test.ts) reads the source; this test runs each helper against a
 * client that refuses every request, so each helper's own error branch executes.
 */
const REFUSAL = { message: 'REFUSED: every request', code: 'P0001', details: 'kept-detail', hint: 'kept-hint' };

vi.mock('@/src/lib/supabase/client', () => {
  // Any chain (`from().select().eq()`, `rpc()`, `storage.from().upload()`) ends in the same refusal.
  const chain: unknown = new Proxy(function () {}, {
    get: (_t, key) => {
      if (key === 'then') return (resolve: (v: unknown) => void) => resolve({ data: null, error: REFUSAL, count: null });
      return chain;
    },
    apply: () => chain,
  });
  return { supabase: chain };
});

const ID = '00000000-0000-4000-8000-000000000001';
// ponytail: a few plain argument shapes, not a per-helper fixture. A helper that needs another shape throws
// before its request and is simply not counted; the floor below fails if many helpers stop being reached.
const ARGUMENT_SETS: unknown[][] = [
  [ID, ID, ID, ID, ID, ID],
  [{}, {}, {}, {}, {}, {}],
  [ID, {}, {}, {}, {}, {}],
  [ID, ID, {}, {}, {}, {}],
  [[ID], [ID], [ID], {}, {}, {}],
  [ID, [ID], [ID], {}, {}, {}],
];

// These files still rebuild the error in their own way (a domain error class, a refusal-code mapper, an upload).
// ponytail: listed per file, so a new drop inside a listed file is not caught; the list only shrinks (#2984).
const PENDING = ['adminUsers', 'dailySiteReports', 'equipmentAvailability', 'procurementCrud', 'procurementRecords', 'progressBilling',
  'quantityChanges', 'revenue', 'revenueNative', 'safetyDays', 'timeAndMaterials', 'timesheets'].map((name) => `../${name}.ts`);

const modules = import.meta.glob<Record<string, unknown>>(['../*.ts', '!../*.test.ts']);

describe('data helpers pass a database refusal on with its detail', () => {
  it('every helper that reaches the database keeps the detail of the refusal', async () => {
    const dropped: string[] = [];
    let kept = 0;
    for (const [path, load] of Object.entries(modules)) {
      const exported = await load();
      for (const [name, fn] of Object.entries(exported)) {
        if (typeof fn !== 'function' || /^[A-Z]/.test(name)) continue;
        for (const args of ARGUMENT_SETS) {
          let thrown: unknown;
          try {
            await Promise.race([
              (fn as (...a: unknown[]) => unknown)(...args),
              new Promise((_r, reject) => setTimeout(() => reject(new Error('no answer')), 200)),
            ]);
          } catch (e) { thrown = e; }
          const e = thrown as { message?: string; code?: string; details?: string } | undefined;
          if (e?.message !== REFUSAL.message) continue;
          // A helper may move a machine-key DETAIL into `code` (its own `fail()`); either place keeps it.
          if (e.details === REFUSAL.details || e.code === REFUSAL.details) kept += 1;
          else if (!PENDING.includes(path)) dropped.push(`${path} ${name}`);
          break;
        }
      }
    }
    expect(dropped).toEqual([]);
    expect(kept).toBeGreaterThan(1000);
  }, 120_000);
});
