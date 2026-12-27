import { beforeEach, describe, expect, it, vi } from 'vitest';

// #3797 REQ-01: a form saves only the fields the person changed, and only while each is still what the person opened.
const h = vi.hoisted(() => {
  type Res = { data: unknown; error: unknown };
  const results: Res[] = [];
  const calls: Array<[string, ...unknown[]]> = [];
  const builder: Record<string, unknown> = {};
  for (const m of ['select', 'update', 'eq', 'filter']) builder[m] = (...a: unknown[]) => { calls.push([m, ...a]); return builder; };
  const next = () => (results.length ? (results.shift() as Res) : { data: [{ id: 'r1' }], error: null });
  builder.maybeSingle = () => { calls.push(['maybeSingle']); return Promise.resolve(next()); };
  builder.then = (res: (v: Res) => unknown, rej: (e: unknown) => unknown) => Promise.resolve(next()).then(res, rej);
  const from = vi.fn((t: string) => { calls.push(['from', t]); return builder; });
  return { from, calls, results, push: (r: Res) => results.push(r) };
});
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { from: h.from } }));

import { updateFromOpened } from './openedWrite';

const writes = () => h.calls.filter(([k]) => k === 'update').map(([, v]) => v);
const conditions = () => h.calls.filter(([k]) => k === 'eq' || k === 'filter').map(([k, c, o, v]) => (k === 'eq' ? `eq:${String(c)}=${String(o)}` : `${String(o)}:${String(c)}=${String(v)}`));
const io = {
  write: (patch: Record<string, unknown>) => (h.from('companies') as { update: (v: unknown) => never }).update(patch),
  read: (columns: string) => (h.from('companies') as { select: (c: string) => { maybeSingle: () => never } }).select(columns).maybeSingle(),
};

const base = { id: 'c1', notFound: 'Company not found.', ...io };

beforeEach(() => { h.calls.length = 0; h.results.length = 0; });

describe('updateFromOpened', () => {
  it('without an opened copy writes everything, as before, and refuses 0 rows with the old message', async () => {
    await updateFromOpened({ ...base, next: { name: 'B', address: null } });
    expect(writes()).toEqual([{ name: 'B', address: null }]);
    h.push({ data: [], error: null });
    await expect(updateFromOpened({ ...base, next: { name: 'B' } })).rejects.toMatchObject({ code: '42501', message: 'Company not found.' });
  });

  it('sends only the changed fields, each conditioned on the value the person opened', async () => {
    await updateFromOpened({ ...base, next: { name: 'B', address: null, type: 'Client' }, opened: { name: 'A', address: 'Road 1', type: 'Client' } });
    expect(writes()).toEqual([{ name: 'B', address: null }]);
    expect(conditions()).toEqual(['eq:id=c1', 'eq:name=A', 'eq:address=Road 1']);
  });

  it('conditions a field that was empty when opened with IS NULL', async () => {
    await updateFromOpened({ ...base, next: { address: 'Road 2' }, opened: { address: null } });
    expect(conditions()).toEqual(['eq:id=c1', 'is:address=null']);
  });

  it('writes nothing when nothing changed', async () => {
    await updateFromOpened({ ...base, next: { name: 'A' }, opened: { name: 'A' } });
    expect(h.from).not.toHaveBeenCalled();
  });

  it('writes a field the opened copy did not carry, without a condition for it', async () => {
    await updateFromOpened({ ...base, next: { name: 'B', address: 'x' }, opened: { name: 'A' } });
    expect(writes()).toEqual([{ name: 'B', address: 'x' }]);
    expect(conditions()).toEqual(['eq:id=c1', 'eq:name=A']);
  });

  it('refuses with SAV_CHANGED when someone else changed a field the person changed', async () => {
    h.push({ data: [], error: null });                       // the conditioned update touches 0 rows
    h.push({ data: { name: 'C' }, error: null });            // the row is there, with another name than the person opened
    await expect(updateFromOpened({ ...base, next: { name: 'B' }, opened: { name: 'A' } }))
      .rejects.toMatchObject({ code: 'SAV02', message: expect.stringContaining('SAV_CHANGED') });
  });

  it('keeps the permission refusal when the row still has the opened values (0 rows is then the policy)', async () => {
    h.push({ data: [], error: null });
    h.push({ data: { name: 'A' }, error: null });
    await expect(updateFromOpened({ ...base, next: { name: 'B' }, opened: { name: 'A' } })).rejects.toMatchObject({ code: '42501', message: 'Company not found.' });
  });

  it('keeps the permission refusal when the row cannot be read at all', async () => {
    h.push({ data: [], error: null });
    h.push({ data: null, error: null });
    await expect(updateFromOpened({ ...base, next: { name: 'B' }, opened: { name: 'A' } })).rejects.toMatchObject({ code: '42501' });
  });

  it('passes a database error through with its code', async () => {
    h.push({ data: null, error: { message: 'dup', code: '23505' } });
    await expect(updateFromOpened({ ...base, next: { name: 'B' }, opened: { name: 'A' } })).rejects.toMatchObject({ code: '23505' });
  });
});
