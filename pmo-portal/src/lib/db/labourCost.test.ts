import { describe, expect, it } from 'vitest';
import { validateRateInput, type LabourRateInput } from './labourCost';

const base: LabourRateInput = {
  subjectKind: 'role', roleKey: 'Engineer', classId: 'c1', basis: 'hourly', amount: '50000', overtimeMultiplier: '1.5',
  dayHours: '8', monthHours: '173', effectiveFrom: '2026-11-01',
};

describe('validateRateInput (#2670, mirrors save_labour_cost_rate; the database re-checks)', () => {
  it('AC-LCM-016 accepts a complete rate', () => expect(validateRateInput(base)).toBeNull());
  it('AC-LCM-016 refuses a zero, negative or three-decimal amount', () => {
    for (const amount of ['0', '-5', '10.123', 'abc', '']) expect(validateRateInput({ ...base, amount })).toBe('amount');
  });
  it('AC-LCM-016 refuses a multiplier below 1 or above 5', () => {
    expect(validateRateInput({ ...base, overtimeMultiplier: '0.9' })).toBe('multiplier');
    expect(validateRateInput({ ...base, overtimeMultiplier: '5.1' })).toBe('multiplier');
  });
  it('AC-LCM-016 refuses a day or month length out of range and reversed dates', () => {
    expect(validateRateInput({ ...base, dayHours: '25' })).toBe('dayHours');
    expect(validateRateInput({ ...base, monthHours: '0' })).toBe('monthHours');
    expect(validateRateInput({ ...base, effectiveTo: '2026-10-01' })).toBe('dates');
  });
  it('AC-NLL-009 a class rate names its class and needs no person or role', () => {
    expect(validateRateInput({ ...base, subjectKind: 'class', roleKey: null, personId: null })).toBeNull();
    expect(validateRateInput({ ...base, subjectKind: 'class', classId: '' })).toBe('class');
  });
  it('AC-LCM-016 needs a subject and a class', () => {
    expect(validateRateInput({ ...base, roleKey: null })).toBe('subject');
    expect(validateRateInput({ ...base, subjectKind: 'person', personId: null })).toBe('subject');
    expect(validateRateInput({ ...base, classId: '' })).toBe('class');
  });
});

// ── the IO surface (chainable builder mock, the agentRuns.test.ts reference pattern) ──────────────
const h = vi.hoisted(() => {
  type Res = { data: unknown; error: unknown };
  const results: Res[] = [];
  const calls: Record<string, unknown[]> = { from: [], rpc: [], select: [], insert: [], update: [], eq: [], neq: [], is: [], order: [], limit: [], range: [], maybeSingle: [] };
  const next = (): Res => (results.length ? (results.shift() as Res) : { data: null, error: null });
  const builder: Record<string, unknown> = {};
  for (const m of ['select', 'insert', 'update', 'eq', 'neq', 'is', 'order', 'limit', 'range'] as const) {
    builder[m] = (...a: unknown[]) => { calls[m].push(a.length <= 1 ? a[0] : a); return builder; };
  }
  builder.maybeSingle = () => Promise.resolve(next());
  builder.then = (res: (v: Res) => unknown, rej: (e: unknown) => unknown) => Promise.resolve(next()).then(res, rej);
  const from = vi.fn((t: string) => { calls.from.push(t); return builder; });
  const rpc = vi.fn((n: string, a?: unknown) => { calls.rpc.push(a ? [n, a] : n); return Promise.resolve(next()); });
  return { from, rpc, calls, results, push: (r: Res) => results.push(r) };
});
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { from: h.from, rpc: h.rpc } }));

import {
  applyLabourInterval, applyLabourChangeIfCurrent, addLabourClass, archiveLabourClassAssignment, archiveLabourRate, endLabourClassAssignment, endLabourRate, getLabourCostEnabled,
  getLabourPersonRates, getLabourRatePeople, listLabourClassAssignments, listLabourClasses, listLabourRates, listPeopleWithoutLogin, renameLabourClass,
  saveLabourClassAssignment, saveLabourPersonRate, saveLabourRate, setLabourClassArchived, setLabourCostEnabled, validateAssignmentInput,
} from './labourCost';
import { beforeEach, vi } from 'vitest';
import { AppError } from '@/src/lib/appError';

beforeEach(() => {
  h.from.mockClear(); h.rpc.mockClear();
  for (const k of Object.keys(h.calls) as (keyof typeof h.calls)[]) h.calls[k].length = 0;
  h.results.length = 0;
});

describe('labour cost IO (#2670)', () => {
  it('the switch reads with maybeSingle (unset is off) and writes through its RPC', async () => {
    h.push({ data: { enabled: true }, error: null });
    await expect(getLabourCostEnabled()).resolves.toBe(true);
    expect(h.calls.from).toEqual(['labour_cost_settings']);
    h.push({ data: null, error: null });
    await expect(getLabourCostEnabled()).resolves.toBe(false);
    h.push({ data: null, error: null });
    await setLabourCostEnabled(true);
    expect(h.calls.rpc).toEqual([['save_labour_cost_settings', { p_enabled: true }]]);
  });

  it('classes list oldest first, page by page; create trims both fields', async () => {
    h.push({ data: [{ id: 'c1', code: 'WELD', name: 'Welder', archived_at: null }], error: null });
    await expect(listLabourClasses()).resolves.toEqual([{ id: 'c1', code: 'WELD', name: 'Welder', archivedAt: null }]);
    expect(h.calls.order).toContainEqual(['created_at', { ascending: true }]);
    expect(h.calls.range).toContainEqual([0, 999]);
    h.push({ data: null, error: null });
    await addLabourClass('  FIT ', '  Fitter ');
    expect(h.calls.insert).toEqual([{ code: 'FIT', name: 'Fitter' }]);
  });

  it('rename refuses an empty or over-60 name before the database, and sends the trimmed name', async () => {
    await expect(renameLabourClass('c1', '   ')).rejects.toMatchObject({ code: 'validation' });
    await expect(renameLabourClass('c1', 'x'.repeat(61))).rejects.toBeInstanceOf(AppError);
    h.push({ data: [{ id: 'x' }], error: null });
    await renameLabourClass('c1', '  Renamed  ');
    expect(h.calls.update).toEqual([{ name: 'Renamed' }]);
    expect(h.calls.eq).toContainEqual(['id', 'c1']);
  });

  it('archive stamps or clears; rates list only live ones, newest effective first, money as text', async () => {
    h.push({ data: [{ id: 'x' }], error: null });
    await setLabourClassArchived('c1', true);
    expect((h.calls.update.at(-1) as Record<string, unknown>).archived_at).toBeTruthy();
    h.push({ data: [{ id: 'x' }], error: null });
    await setLabourClassArchived('c1', false);
    expect((h.calls.update.at(-1) as Record<string, unknown>).archived_at).toBeNull();

    h.push({
      data: [{
        id: 'r1', subject_kind: 'role', person_id: null, role_key: 'Engineer', class_id: 'c1', basis: 'monthly',
        amount: '50000.00', overtime_multiplier: '1.5', day_hours: '8', month_hours: '173', effective_from: '2026-11-01',
        effective_to: null,
      }],
      error: null,
    });
    await expect(listLabourRates()).resolves.toEqual([{
      id: 'r1', subjectKind: 'role', personId: null, workerId: null, roleKey: 'Engineer', classId: 'c1', basis: 'monthly',
      amount: '50000.00', overtimeMultiplier: '1.5', dayHours: '8', monthHours: '173', effectiveFrom: '2026-11-01', effectiveTo: null,
    }]);
    expect(h.calls.is).toContainEqual(['archived_at', null]);
    expect(h.calls.order).toContainEqual(['effective_from', { ascending: false }]);
    expect(h.calls.range).toContainEqual([0, 999]);
  });

  it('listLabourRates leaves out the rates of one person: they are read with that person', async () => {
    h.push({ data: [], error: null });
    await listLabourRates();
    expect(h.calls.neq).toEqual([['subject_kind', 'person']]);
  });

  it('saveLabourRate refuses a client-side invalid rate before any call, and maps the valid one onto the p argument', async () => {
    await expect(saveLabourRate({ ...base, amount: '0' })).rejects.toMatchObject({ code: 'validation' });
    expect(h.rpc).not.toHaveBeenCalled();
    h.push({ data: 'r1', error: null });
    await expect(saveLabourRate(base)).resolves.toBe('r1');
    expect(h.calls.rpc).toEqual([['save_labour_cost_rate', {
      p: {
        subject_kind: 'role', person_id: null, role_key: 'Engineer', class_id: 'c1', basis: 'hourly', amount: '50000',
        overtime_multiplier: '1.5', day_hours: '8', month_hours: '173', effective_from: '2026-11-01', effective_to: null,
      },
    }]]);
  });

  it('a person-scoped save nulls the role key, and end/archive go through their RPCs', async () => {
    h.push({ data: 'r2', error: null });
    await saveLabourRate({ ...base, subjectKind: 'person', personId: 'u1', roleKey: undefined });
    expect((h.calls.rpc.at(-1) as [string, { p: Record<string, unknown> }])[1].p.person_id).toBe('u1');
    expect((h.calls.rpc.at(-1) as [string, { p: Record<string, unknown> }])[1].p.role_key).toBeNull();
    h.push({ data: null, error: null });
    await endLabourRate('r1', '2026-12-31');
    expect(h.calls.rpc.at(-1)).toEqual(['end_labour_cost_rate', { p_id: 'r1', p_end: '2026-12-31' }]);
    h.push({ data: null, error: null });
    await archiveLabourRate('r1');
    expect(h.calls.rpc.at(-1)).toEqual(['archive_labour_cost_rate', { p_id: 'r1' }]);
  });

  it('AC-NLL-009 a class-rate save sends neither a person nor a role', async () => {
    h.push({ data: 'r3', error: null });
    await saveLabourRate({ ...base, subjectKind: 'class', roleKey: 'Engineer', personId: 'u1' });
    const p = (h.calls.rpc.at(-1) as [string, { p: Record<string, unknown> }])[1].p;
    expect(p).toMatchObject({ subject_kind: 'class', class_id: 'c1', person_id: null, role_key: null });
  });
});

describe('labour class assignments IO (no-login-labour-cost)', () => {
  it('AC-NLL-010 lists live assignments newest first with the person\'s name, paged', async () => {
    h.push({ data: [{ id: 'a1', worker_id: 'w1', class_id: 'c1', effective_from: '2026-11-01', effective_to: null, worker: { name: 'Budi', kind: 'own' } },
      { id: 'a2', worker_id: 'w2', class_id: 'c1', effective_from: '2026-11-01', effective_to: null, worker: { name: 'Adi', kind: 'vendor' } }], error: null });
    await expect(listLabourClassAssignments()).resolves.toEqual([
      { id: 'a1', workerId: 'w1', workerName: 'Budi', vendor: false, classId: 'c1', effectiveFrom: '2026-11-01', effectiveTo: null },
      { id: 'a2', workerId: 'w2', workerName: 'Adi', vendor: true, classId: 'c1', effectiveFrom: '2026-11-01', effectiveTo: null },
    ]);
    expect(h.calls.from).toEqual(['labour_class_assignments']);
    expect(h.calls.is).toContainEqual(['archived_at', null]);
    expect(h.calls.range).toContainEqual([0, 999]);
  });

  it('AC-NLL-010 the person picker lists live people with no login, by name, paged', async () => {
    h.push({ data: [{ id: 'w1', name: 'Budi', code: 'P-0001' }], error: null });
    await expect(listPeopleWithoutLogin()).resolves.toEqual([{ id: 'w1', name: 'Budi', code: 'P-0001' }]);
    expect(h.calls.eq).toContainEqual(['kind', 'own']); // a vendor's worker is never offered a class
    expect(h.calls.from).toEqual(['people']);
    expect(h.calls.is).toEqual(expect.arrayContaining([['profile_id', null], ['archived_at', null]]));
    expect(h.calls.order).toContainEqual(['name', { ascending: true }]);
  });

  it('AC-NLL-010 validates before any call, then saves through its action with no org_id', async () => {
    const ok = { workerId: 'w1', classId: 'c1', effectiveFrom: '2026-11-01', effectiveTo: null };
    expect(validateAssignmentInput(ok)).toBeNull();
    expect(validateAssignmentInput({ ...ok, workerId: '' })).toBe('person');
    expect(validateAssignmentInput({ ...ok, classId: '' })).toBe('class');
    expect(validateAssignmentInput({ ...ok, effectiveFrom: '' })).toBe('from');
    expect(validateAssignmentInput({ ...ok, effectiveTo: '2026-10-01' })).toBe('dates');
    await expect(saveLabourClassAssignment({ ...ok, workerId: '' })).rejects.toMatchObject({ code: 'validation' });
    expect(h.rpc).not.toHaveBeenCalled();
    h.push({ data: 'a1', error: null });
    await expect(saveLabourClassAssignment(ok)).resolves.toBe('a1');
    expect(h.calls.rpc).toEqual([['save_labour_class_assignment', { p: { worker_id: 'w1', class_id: 'c1', effective_from: '2026-11-01', effective_to: null } }]]);
  });

  it('AC-NLL-011 end and archive go through their actions, and a lock refusal keeps its code and sentence', async () => {
    h.push({ data: null, error: null });
    await endLabourClassAssignment('a1', '2026-11-30');
    expect(h.calls.rpc.at(-1)).toEqual(['end_labour_class_assignment', { p_id: 'a1', p_end: '2026-11-30' }]);
    h.push({ data: null, error: { message: 'LCM_CLASS_LOCKED: days are already costed by this class', code: '23514' } });
    const err = await archiveLabourClassAssignment('a1').catch((e: unknown) => e);
    expect(h.calls.rpc.at(-1)).toEqual(['archive_labour_class_assignment', { p_id: 'a1' }]);
    expect(err).toBeInstanceOf(AppError);
    expect(err).toMatchObject({ code: '23514', message: expect.stringContaining('LCM_CLASS_LOCKED') });
  });
});

it('compares the original switch and class values, including archive precision', async () => {
  const before = { id: 'c1', name: 'Guard', code: 'guard', archivedAt: '2026-12-20T01:02:03.456789Z' };
  await applyLabourChangeIfCurrent({ kind: 'create', code: ' crew ', name: ' Crew ' });
  await applyLabourChangeIfCurrent({ kind: 'switch', before: false, enabled: true });
  await applyLabourChangeIfCurrent({ kind: 'rename', before: { ...before, archivedAt: null }, name: ' Watch ' });
  await applyLabourChangeIfCurrent({ kind: 'archive', before, archived: false });
  expect(h.calls.rpc).toEqual([
    ['create_labour_class_if_absent', { p_code: 'crew', p_name: 'Crew' }],
    ['set_labour_cost_enabled_if_current', { p_expected: false, p_enabled: true }],
    ['rename_labour_class_if_current', { p_id: 'c1', p_expected_name: 'Guard', p_expected_archived_at: null, p_name: 'Watch' }],
    ['set_labour_class_archived_if_current', { p_id: 'c1', p_expected_name: 'Guard', p_expected_archived_at: before.archivedAt, p_archived: false }],
  ]);
  h.push({ data: null, error: { code: '40001', message: 'labour settings changed' } });
  await expect(applyLabourChangeIfCurrent({ kind: 'switch', before: true, enabled: false })).rejects.toMatchObject({ code: '40001' });
});

it('guards rate writes with exact text and every overlapping interval of the same subject', async () => {
  const row = { ...base, id: 'r', subjectKind: 'role' as const, roleKey: 'Engineer', personId: null, workerId: null,
    amount: '50000.00', effectiveTo: '2026-11-30' };
  const next = { ...row, id: 's', classId: 'c2', effectiveFrom: '2026-12-01', effectiveTo: null };
  const observed = [row, next, { ...row, id: 'other', roleKey: 'Admin' }];
  const expected = { id: 'r', subject_kind: 'role', role_key: 'Engineer', person_id: null, worker_id: null, class_id: 'c1', basis: 'hourly',
    amount: '50000.00', overtime_multiplier: '1.5', day_hours: '8', month_hours: '173', effective_from: '2026-11-01', effective_to: '2026-11-30' };
  await applyLabourInterval({ kind: 'rate', action: 'save', input: { ...base, effectiveTo: row.effectiveTo }, observed });
  await applyLabourInterval({ kind: 'rate', action: 'archive', row, observed });
  await applyLabourInterval({ kind: 'rate', action: 'end', row, endDate: '2026-12-01', observed });
  expect(h.calls.rpc).toEqual([
    ['save_labour_rate_if_current', { p: expect.objectContaining({ amount: '50000' }), p_expected: [expected] }],
    ['archive_labour_rate_if_current', { p_expected: expected, p_expected_intervals: [expected] }],
    ['end_labour_rate_if_current', { p_expected: expected, p_end: '2026-12-01', p_expected_intervals: [expected, expect.objectContaining({ id: 's' })] }],
  ]);
});

it('guards crew writes without sending display names or narrowing an open interval', async () => {
  const row = { id: 'a', workerId: 'w', workerName: 'Name', vendor: false, classId: 'c', effectiveFrom: '2026-01-01', effectiveTo: null };
  const observed = [row, { ...row, id: 'b', workerId: 'other' }];
  const expected = { id: 'a', worker_id: 'w', class_id: 'c', effective_from: '2026-01-01', effective_to: null };
  await applyLabourInterval({ kind: 'assignment', action: 'save', input: row, observed });
  await applyLabourInterval({ kind: 'assignment', action: 'end', row, endDate: '2026-11-01', observed });
  h.push({ data: null, error: { code: '40001', message: 'labour assignment changed' } });
  await expect(applyLabourInterval({ kind: 'assignment', action: 'archive', row, observed })).rejects.toMatchObject({ code: '40001' });
  expect(h.calls.rpc).toEqual([
    ['save_labour_assignment_if_current', { p: { worker_id: 'w', class_id: 'c', effective_from: '2026-01-01', effective_to: null }, p_expected: [expected] }],
    ['end_labour_assignment_if_current', { p_expected: expected, p_end: '2026-11-01', p_expected_intervals: [expected] }],
    ['archive_labour_assignment_if_current', { p_expected: expected, p_expected_intervals: [expected] }],
  ]);
});

describe('own rate for every person', () => {
  const person = { worker_id: 'w1', profile_id: null, name: 'Budi', code: 'K-0088', has_login: false, active: true, class_id: 'c1', version: 'v1',
    rate: { id: 'r1', source: 'class', amount: '35000.00', basis: 'hourly', class_id: 'c1', role_key: null, effective_from: '2026-10-01' },
    unpriced_hours: '40.00', unpriced_from: '2026-11-18', unpriced_to: '2026-11-23', unpriced_until: '2026-11-25' };
  const mapped = { workerId: 'w1', profileId: null, name: 'Budi', code: 'K-0088', hasLogin: false, active: true, classId: 'c1', version: 'v1',
    rate: { id: 'r1', source: 'class', amount: '35000.00', basis: 'hourly', classId: 'c1', roleKey: null, effectiveFrom: '2026-10-01' },
    unpricedHours: '40.00', unpricedFrom: '2026-11-18', unpricedTo: '2026-11-23', unpricedUntil: '2026-11-25' };
  const rate = { id: 'r2', source: 'own', subject_kind: 'person', worker_id: 'w1', person_id: null, role_key: null, class_id: 'c1', basis: 'hourly', amount: '38000.00',
    overtime_multiplier: '1.50', day_hours: '8.00', month_hours: '173.00', effective_from: '2026-03-01', effective_to: '2026-11-30', priced_hours: '1284.00', priced_until: '2026-11-23' };

  it('reads the people list in one call and keeps amounts and hours as text', async () => {
    h.push({ data: { as_of: '2026-12-01', unpriced_people: 1, unpriced_hours: '40.00', people: [person, { ...person, worker_id: null, profile_id: 'u1', rate: null }, { ...person, class_id: null }] }, error: null });
    await expect(getLabourRatePeople()).resolves.toEqual({ asOf: '2026-12-01', unpricedPeople: 1, unpricedHours: '40.00',
      people: [mapped, { ...mapped, workerId: null, profileId: 'u1', rate: null }, mapped] });
    expect(h.calls.rpc).toEqual(['labour_rate_people']);
  });

  it('reads one person by the people register, or by the login when the register does not hold them', async () => {
    h.push({ data: { person: { ...person, email: 'b@example.com' }, rates: [rate],
      changes: [{ at: '2026-11-27T07:05:00Z', actor: 'Tono', kind: 'added', effective_from: '2026-12-01', effective_to: null }] }, error: null });
    await expect(getLabourPersonRates({ workerId: 'w1', profileId: 'u1' })).resolves.toEqual({
      person: { ...mapped, email: 'b@example.com' },
      rates: [{ id: 'r2', source: 'own', subjectKind: 'person', workerId: 'w1', personId: null, roleKey: null, classId: 'c1', basis: 'hourly', amount: '38000.00',
        overtimeMultiplier: '1.50', dayHours: '8.00', monthHours: '173.00', effectiveFrom: '2026-03-01', effectiveTo: '2026-11-30', pricedHours: '1284.00', pricedUntil: '2026-11-23' }],
      changes: [{ at: '2026-11-27T07:05:00Z', actor: 'Tono', kind: 'added', effectiveFrom: '2026-12-01', effectiveTo: null }],
    });
    h.push({ data: { person: { ...person, email: null }, rates: [], changes: [] }, error: null });
    await getLabourPersonRates({ workerId: null, profileId: 'u1' });
    expect(h.calls.rpc).toEqual([['labour_person_rates', { p_worker: 'w1', p_profile: null }], ['labour_person_rates', { p_worker: null, p_profile: 'u1' }]]);
  });

  it('saves a person rate with the version that was on screen, and checks the values first', async () => {
    const input: LabourRateInput = { ...base, subjectKind: 'person', roleKey: null, workerId: 'w1', personId: null };
    await expect(saveLabourPersonRate({ ...input, workerId: null }, 'v1')).rejects.toMatchObject({ code: 'validation' });
    expect(h.rpc).not.toHaveBeenCalled();
    h.push({ data: { case: 'new', rate_id: 'r9', ended_rate_id: 'r2', ended_on: '2026-10-31', version: 'v2' }, error: null });
    await saveLabourPersonRate(input, 'v1');
    h.push({ data: { case: 'changed', rate_id: 'r9', version: 'v3' }, error: null });
    await saveLabourPersonRate(input, 'v2', 'r9');
    const p = { worker_id: 'w1', class_id: 'c1', basis: 'hourly', amount: '50000', overtime_multiplier: '1.5', day_hours: '8', month_hours: '173', effective_from: '2026-11-01', effective_to: null };
    expect(h.calls.rpc).toEqual([['save_labour_person_rate', { p, p_version: 'v1' }], ['save_labour_person_rate', { p: { ...p, rate_id: 'r9' }, p_version: 'v2' }]]);
    await saveLabourPersonRate({ ...input, workerId: null, personId: 'u1' }, 'v1');
    expect(h.calls.rpc.at(-1)).toEqual(['save_labour_person_rate', { p: expect.objectContaining({ person_id: 'u1' }), p_version: 'v1' }]);
    expect((h.calls.rpc.at(-1) as [string, { p: object }])[1].p).not.toHaveProperty('worker_id');
  });

  it('a refused date keeps the figures of the refusal', async () => {
    h.push({ data: null, error: { code: '23514', message: 'LCM_RATE_LOCKED: hours are priced', details: '{"priced_until":"2026-11-23","first_allowed":"2026-11-24"}' } });
    await expect(saveLabourPersonRate({ ...base, subjectKind: 'person', workerId: 'w1' }, 'v1')).rejects.toMatchObject({ code: '23514', details: expect.stringContaining('first_allowed') });
  });

  it('ends a person rate against every own rate of that person, whichever record holds it', async () => {
    const own = { ...base, id: 'r', subjectKind: 'person' as const, roleKey: null, personId: null, workerId: 'w1', effectiveTo: null };
    const login = { ...own, id: 's', workerId: null, personId: 'u1', effectiveFrom: '2026-12-01' };
    await applyLabourInterval({ kind: 'rate', action: 'end', row: own, endDate: '2026-11-30', observed: [login, own] });
    const [, args] = h.calls.rpc[0] as [string, { p_expected: object; p_expected_intervals: { id: string }[] }];
    expect(args.p_expected).toMatchObject({ id: 'r', worker_id: 'w1', person_id: null });
    expect(args.p_expected_intervals.map((r) => r.id)).toEqual(['s', 'r']);
  });
});
