import { describe, expect, it, onTestFinished } from 'vitest';
import { attendanceHoursNotSet } from './attendanceHours';
import { addFollower, anyHoursNotSet, buildTickRows, hoursFieldText, initialTickState, isoWeekStart, type TickState } from './attendanceTick';
import { resetActiveLocale, setActiveLocale } from '@/src/lib/locale/activeLocale';

/** Everyone marked present, as a recorder does by hand: nobody starts as present (OD-R1125-1). */
const allPresent = (s: TickState): TickState => ({
  ...s, people: Object.fromEntries(Object.entries(s.people).map(([id, p]) => [id, p.status === 'unmarked' ? { ...p, status: 'present' as const } : p])),
});

const members = ['w1', 'w2', 'w3', 'w4', 'w5', 'w6'].map((id) => ({ worker_id: id, off_rotation: false }));

describe('attendance tick (#2528)', () => {
  it('AC-CRW-005 marking a 6-person crew present for 8 hours with one override to 6 yields six rows with the right hours', () => {
    const state: TickState = { ...allPresent(initialTickState(members, [])), defaultHours: '8' };
    state.people.w4 = { ...state.people.w4, hours: '6' };
    const { rows, errors } = buildTickRows(state);
    expect(errors).toEqual({});
    expect(rows).toHaveLength(6);
    expect(rows.map((r) => [r.worker_id, r.status, r.hours])).toEqual([
      ['w1', 'present', 8], ['w2', 'present', 8], ['w3', 'present', 8],
      ['w4', 'present', 6], ['w5', 'present', 8], ['w6', 'present', 8],
    ]);
  });

  it('AC-CRW-005 an absent person sends no hours, and a blank override falls back to the crew default', () => {
    const state: TickState = { ...allPresent(initialTickState(members.slice(0, 2), [])), defaultHours: '7.5' };
    state.people.w1 = { ...state.people.w1, status: 'absent', hours: '4' };
    state.people.w2 = { ...state.people.w2, hours: '  ' };
    expect(buildTickRows(state).rows).toEqual([
      { worker_id: 'w1', status: 'absent', hours: null, overtime_hours: null, reason: null },
      { worker_id: 'w2', status: 'present', hours: 7.5, overtime_hours: null, reason: null },
    ]);
  });

  it.each([['id-ID', '7,5', 7.5], ['en-US', '7.5', 7.5]])('%s: crew hours typed "%s" are sent as %s', (numberLocale, typed, hours) => {
    setActiveLocale({ locale: numberLocale.slice(0, 2), numberLocale, timezone: 'Asia/Jakarta' });
    const state: TickState = { ...allPresent(initialTickState(members.slice(0, 1), [])), defaultHours: typed };
    expect(buildTickRows(state).rows[0]).toMatchObject({ worker_id: 'w1', status: 'present', hours });
    resetActiveLocale();
  });
  const hourCases: [string, number | null][] = [['7.5', 7.5], ['7,5', 7.5], ['1.250', 1.25], ['25', null], ['abc', null], ['', null]];
  describe.each(['id-ID', 'en-US'])('%s: hours rule is the same in both languages', (numberLocale) => {
    it.each(hourCases)('crew hours typed "%s" are sent as %s', (typed, hours) => {
      setActiveLocale({ locale: numberLocale.slice(0, 2), numberLocale, timezone: 'Asia/Jakarta' });
      try {
        const state: TickState = { ...allPresent(initialTickState(members.slice(0, 1), [])), defaultHours: typed };
        const { rows, errors } = buildTickRows(state);
        if (hours === null) { expect(rows).toEqual([]); expect(Object.keys(errors)).toHaveLength(1); }
        else expect(rows[0]).toMatchObject({ status: 'present', hours });
      } finally { resetActiveLocale(); }
    });
    it.each(hourCases)('overtime typed "%s" is sent as %s', (typed, ot) => {
      setActiveLocale({ locale: numberLocale.slice(0, 2), numberLocale, timezone: 'Asia/Jakarta' });
      try {
        const state: TickState = { ...allPresent(initialTickState(members.slice(0, 1), [])), defaultHours: '8' };
        state.people.w1 = { ...state.people.w1, overtime: typed };
        const { rows, errors } = buildTickRows(state);
        if (typed !== '' && ot === null) { expect(rows).toEqual([]); expect(errors.w1).toBe('overtimeRange'); }
        else expect(rows[0]).toMatchObject({ hours: 8, overtime_hours: typed === '' ? null : ot });
      } finally { resetActiveLocale(); }
    });
  });
  it.each([['id-ID', '7.5', '7,5'], ['id-ID', '7,5', '7,5'], ['id-ID', '1.250', '1,25'], ['id-ID', 'abc', 'abc'], ['en-US', '7,5', '7.5'], ['en-US', '7.5', '7.5'], ['en-US', '', '']])('%s: "%s" is shown again as "%s"', (numberLocale, typed, shown) => {
    setActiveLocale({ locale: numberLocale.slice(0, 2), numberLocale, timezone: 'Asia/Jakarta' });
    try { expect(hoursFieldText(typed)).toBe(shown); } finally { resetActiveLocale(); }
  });

  it('AC-CRW-005 marking a 6-person crew present for 8 hours with one override to 6 yields six rows with the right hours', () => {
    const state: TickState = { ...allPresent(initialTickState(members, [])), defaultHours: '8' };
    state.people.w4 = { ...state.people.w4, hours: '6' };
    const { rows, errors } = buildTickRows(state);
    expect(errors).toEqual({});
    expect(rows).toHaveLength(6);
    expect(rows.map((r) => [r.worker_id, r.status, r.hours])).toEqual([
      ['w1', 'present', 8], ['w2', 'present', 8], ['w3', 'present', 8],
      ['w4', 'present', 6], ['w5', 'present', 8], ['w6', 'present', 8],
    ]);
  });

  it('AC-CRW-005 an absent person sends no hours, and a blank override falls back to the crew default', () => {
    const state: TickState = { ...allPresent(initialTickState(members.slice(0, 2), [])), defaultHours: '7.5' };
    state.people.w1 = { ...state.people.w1, status: 'absent', hours: '4' };
    state.people.w2 = { ...state.people.w2, hours: '  ' };
    expect(buildTickRows(state).rows).toEqual([
      { worker_id: 'w1', status: 'absent', hours: null, overtime_hours: null, reason: null },
      { worker_id: 'w2', status: 'present', hours: 7.5, overtime_hours: null, reason: null },
    ]);
  });

  it('AC-CRW-005 hours outside 0..24 or a present day with no hours are field errors, not rows', () => {
    const state: TickState = { ...allPresent(initialTickState(members.slice(0, 2), [])), defaultHours: '' };
    state.people.w1 = { ...state.people.w1, hours: '25' };
    const { rows, errors } = buildTickRows(state);
    expect(rows).toEqual([]);
    expect(errors).toEqual({ w1: 'hoursRange', w2: 'hoursRequired' });
  });

  it('AC-CRW-006 an off-rotation person defaults to off rotation and needs a reason to be marked present', () => {
    const state = { ...initialTickState([{ worker_id: 'w1', off_rotation: true }], []), defaultHours: '8' };
    expect(state.people.w1.status).toBe('off_rotation');
    state.people.w1 = { ...state.people.w1, status: 'present' };
    expect(buildTickRows(state).errors).toEqual({ w1: 'reasonRequired' });
    state.people.w1 = { ...state.people.w1, reason: 'Called in' };
    expect(buildTickRows(state).rows[0]).toMatchObject({ status: 'present', hours: 8, reason: 'Called in' });
  });

  it('OD-R1125-1 nobody starts present: an un-recorded member is unmarked and saving sends only who was marked', () => {
    const state: TickState = { ...initialTickState(members.slice(0, 3), []), defaultHours: '8' };
    expect(Object.values(state.people).map((p) => p.status)).toEqual(['unmarked', 'unmarked', 'unmarked']);
    expect(buildTickRows(state)).toEqual({ rows: [], errors: {} });
    state.people.w2 = { ...state.people.w2, status: 'present' };
    state.people.w3 = { ...state.people.w3, status: 'absent' };
    expect(buildTickRows(state).rows.map((r) => [r.worker_id, r.status])).toEqual([['w2', 'present'], ['w3', 'absent']]);
  });

  it('OD-R1125-1 a person who told the crew leader they are absent starts absent; an added follower starts unmarked', () => {
    const s = initialTickState([{ worker_id: 'w1', off_rotation: false, reported_absent: true }], []);
    expect(s.people.w1.status).toBe('absent');
    expect(addFollower(s, 'w9').people.w9.status).toBe('unmarked');
  });

  it('pre-fills from records already held for the day', () => {
    const state = initialTickState(members.slice(0, 1), [
      { worker_id: 'w1', status: 'present', hours: 6, overtime_hours: 1, reason: null },
    ]);
    expect(state.people.w1).toEqual({ status: 'present', hours: '6', overtime: '1', reason: '' });
  });

  it('hours already held open in the person\'s number format and save unchanged', () => {
    setActiveLocale({ locale: 'id', numberLocale: 'id-ID', timezone: 'Asia/Jakarta' });
    onTestFinished(() => resetActiveLocale());
    const state = initialTickState(members.slice(0, 1), [{ worker_id: 'w1', status: 'present', hours: 7.5, overtime_hours: 1.25, reason: null }]);
    expect(state.people.w1).toMatchObject({ hours: '7,5', overtime: '1,25' });
    const saved = buildTickRows(state);
    expect(saved.errors).toEqual({});
    expect(saved.rows[0]).toMatchObject({ hours: 7.5, overtime_hours: 1.25 });
  });

  it('finds the Monday of a date', () => {
    expect(isoWeekStart('2026-11-19')).toBe('2026-11-16');
    expect(isoWeekStart('2026-11-16')).toBe('2026-11-16');
    expect(isoWeekStart('2026-11-22')).toBe('2026-11-16');
  });

  it('AC-FOL-008 a person added from another crew is sent with the followed crew; the crew\'s own members are not', () => {
    const state = addFollower({ ...allPresent(initialTickState(members.slice(0, 1), [])), defaultHours: '8' }, 'w9');
    state.people.w9 = { ...state.people.w9, status: 'present' };
    expect(state.order).toEqual(['w1', 'w9']);
    expect(buildTickRows(state, 'c-recv').rows).toEqual([
      { worker_id: 'w1', status: 'present', hours: 8, overtime_hours: null, reason: null },
      { worker_id: 'w9', status: 'present', hours: 8, overtime_hours: null, reason: null, followed_crew_id: 'c-recv' },
    ]);
  });

  it('AC-FOL-008 adding the same person twice, or a member already listed, changes nothing', () => {
    const base = initialTickState(members.slice(0, 1), []);
    const once = addFollower(base, 'w9');
    expect(addFollower(once, 'w9')).toBe(once);
    expect(addFollower(base, 'w1')).toBe(base);
  });
});

describe('#3237 a clock-in whose hours are not set', () => {
  const clocked = { worker_id: 'w1', status: 'present' as const, hours: 0, overtime_hours: null, reason: null, source: 'phone_check_in', tick_hours: null, phone_hours: null };
  it.each([
    ['phone clock-in, nothing set', clocked, true],
    ['hours null counts as not set', { ...clocked, hours: null }, true],
    ['roster hours set', { ...clocked, tick_hours: 8, hours: 8 }, false],
    ['phone hours set (older record)', { ...clocked, phone_hours: 6, hours: 6 }, false],
    ['a roster record', { ...clocked, source: 'roster_tick' }, false],
    ['0 hours on a roster tick is a real figure', { ...clocked, source: 'roster_tick', tick_hours: 0 }, false],
  ])('predicate: %s', (_n, row, want) => expect(attendanceHoursNotSet(row)).toBe(want));

  it('starts present with blank hours, so the crew default applies, and is marked', () => {
    const state = initialTickState(members.slice(0, 1), [clocked]);
    expect(state.people.w1).toMatchObject({ status: 'present', hours: '', hoursNotSet: true });
    expect(anyHoursNotSet(state)).toBe(true);
  });
  it('saving sends the crew default as the day hours', () => {
    const state = { ...initialTickState(members.slice(0, 1), [clocked]), defaultHours: '8' };
    expect(buildTickRows(state).rows).toEqual([{ worker_id: 'w1', status: 'present', hours: 8, overtime_hours: null, reason: null }]);
  });
  it('a day with hours set keeps them and carries no mark', () => {
    const state = initialTickState(members.slice(0, 1), [{ ...clocked, source: 'roster_tick', tick_hours: 7, hours: 7 }]);
    expect(state.people.w1).toMatchObject({ status: 'present', hours: '7' });
    expect(state.people.w1.hoursNotSet).toBeUndefined();
    expect(anyHoursNotSet(state)).toBe(false);
  });
});
