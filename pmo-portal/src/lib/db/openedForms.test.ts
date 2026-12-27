import { beforeEach, describe, expect, it, vi } from 'vitest';

// #3797 REQ-01: the company, project, contact and person forms save what the person changed, against what the person opened.
const h = vi.hoisted(() => {
  type Res = { data: unknown; error: unknown };
  const results: Res[] = [];
  const calls: Array<[string, ...unknown[]]> = [];
  const builder: Record<string, unknown> = {};
  for (const m of ['select', 'update', 'eq', 'filter', 'is', 'order', 'range', 'in', 'or', 'limit']) builder[m] = (...a: unknown[]) => { calls.push([m, ...a]); return builder; };
  const next = () => (results.length ? (results.shift() as Res) : { data: [{ id: 'r1' }], error: null });
  builder.maybeSingle = () => Promise.resolve(next());
  builder.then = (res: (v: Res) => unknown, rej: (e: unknown) => unknown) => Promise.resolve(next()).then(res, rej);
  return { from: vi.fn((t: string) => { calls.push(['from', t]); return builder; }), calls, results, push: (r: Res) => results.push(r) };
});
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { from: h.from } }));

import { updateCompany } from './companies';
import { updateContact } from './contacts';
import { updatePerson } from './people';
import { updateProjectHeader } from './projects';

const updates = () => h.calls.filter(([k]) => k === 'update').map(([, v]) => v);
const conditions = () => h.calls.filter(([k]) => k === 'eq' || k === 'filter').map(([k, c, o, v]) => (k === 'eq' ? `eq:${String(c)}=${String(o)}` : `${String(o)}:${String(c)}=${String(v)}`));
beforeEach(() => { h.calls.length = 0; h.results.length = 0; });

describe('the four forms save only what the person changed', () => {
  it('company: a name change does not bring the old address back', async () => {
    await updateCompany('c1', { name: 'New', type: 'Client', address: 'Old road' }, { name: 'Old', type: 'Client', address: 'Old road' });
    expect(updates()).toEqual([{ name: 'New' }]);
    expect(conditions()).toEqual(['eq:id=c1', 'eq:name=Old']);
  });
  it('company: refuses when a colleague changed the same field', async () => {
    h.push({ data: [], error: null });
    h.push({ data: { name: 'Theirs' }, error: null });
    await expect(updateCompany('c1', { name: 'Mine', type: 'Client' }, { name: 'Old', type: 'Client' })).rejects.toMatchObject({ code: 'SAV02' });
  });
  it('company: without an opened copy it writes the whole input, as before', async () => {
    await updateCompany('c1', { name: 'New', type: 'Client' });
    expect(updates()).toEqual([{ name: 'New', type: 'Client' }]);
  });

  it('contact: a phone change does not bring the old email back', async () => {
    const input = { company_id: 'co1', full_name: 'Jane', title: null, email: 'old@x.id', phone: '2', notes: null };
    await updateContact('ct1', input, { ...input, phone: '1' });
    expect(updates()).toEqual([{ phone: '2' }]);
    expect(conditions()).toEqual(['eq:id=ct1', 'eq:phone=1']);
  });

  it('person: a manager change leaves the name, code and job title as they are', async () => {
    const input = { name: 'Ayu', code: 'P-1', job_title: null, profile_id: null, manager_id: 'm2' };
    await updatePerson('p1', input, { ...input, manager_id: null });
    expect(updates()).toEqual([{ manager_id: 'm2' }]);
    expect(conditions()).toEqual(['eq:id=p1', 'is:manager_id=null']);
  });

  it('project: a date change leaves the manager alone, and refuses when a colleague moved the same date', async () => {
    const input = { name: 'P', code: 'C-1', client_id: 'c1', end_client_id: null, project_manager_id: 'u1', start_date: '2026-01-01', end_date: '2026-12-01' };
    await updateProjectHeader('p1', { ...input, end_date: '2027-01-01' }, input);
    expect(updates()).toEqual([{ end_date: '2027-01-01' }]);
    expect(conditions()).toEqual(['eq:id=p1', 'eq:end_date=2026-12-01']);
    h.push({ data: [], error: null });
    h.push({ data: { end_date: '2026-11-01' }, error: null });
    await expect(updateProjectHeader('p1', { ...input, end_date: '2027-01-01' }, input)).rejects.toMatchObject({ code: 'SAV02' });
  });
});
