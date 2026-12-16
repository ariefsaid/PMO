import { beforeEach, describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { DsrReportDetail } from '@/src/lib/db/dailySiteReports';
import { clearSiteReportDraft, loadSiteReportDraft, saveSiteReportDraft } from './siteReportDraftStore';
import { EMPTY_SITE_REPORT_FORM } from './siteReportForm';
import { useSiteReportDraft } from './useSiteReportDraft';

const detail = (note: string | null): DsrReportDetail => ({
  report: { start_time: null, end_time: null, weather_id: null, weather_note: null, note, crew_id: null, person_id: null, area_id: null },
  progress: [], idle: [], consumables: [],
} as unknown as DsrReportDetail);
const scope = { orgId: 'o1', userId: 'u1', reportId: 'r1' };
const mount = (d = detail(null), editable = true) =>
  renderHook((p: { d: DsrReportDetail; editable: boolean }) => useSiteReportDraft({ ...scope, editable: p.editable, detail: p.d }), { initialProps: { d, editable } });

beforeEach(() => window.localStorage.clear());

describe('useSiteReportDraft', () => {
  it('follows the server until the first edit, then keeps the typed text on this device', () => {
    const { result, rerender } = mount();
    rerender({ d: detail('server note'), editable: true });
    expect(result.current.form.note).toBe('server note');
    act(() => result.current.update({ note: 'mine' }));
    rerender({ d: detail('newer server note'), editable: true });
    expect(result.current.form.note).toBe('mine');
    expect(loadSiteReportDraft(scope)?.form.note).toBe('mine');
  });

  it('restores a copy on the next visit and flags it stale only when the server report changed', () => {
    const base = JSON.stringify({ ...EMPTY_SITE_REPORT_FORM });
    saveSiteReportDraft(scope, { form: { ...EMPTY_SITE_REPORT_FORM, note: 'kept' }, baseSig: base });
    const same = mount(detail(null));
    expect(same.result.current.form.note).toBe('kept');
    expect(same.result.current.dirty).toBe(true);
    expect(same.result.current.restored).toEqual({ stale: false });
    same.unmount();
    expect(mount(detail('someone else changed it')).result.current.restored).toEqual({ stale: true });
  });

  it('restores nothing into a report the person cannot edit', () => {
    saveSiteReportDraft(scope, { form: { ...EMPTY_SITE_REPORT_FORM, note: 'kept' }, baseSig: '{}' });
    const { result } = mount(detail(null), false);
    expect(result.current.dirty).toBe(false);
    expect(result.current.form.note).toBe('');
  });

  it('markSaved and discard remove the copy; discard returns the server values', () => {
    const { result } = mount(detail('server'));
    act(() => result.current.update({ note: 'a' }));
    act(() => result.current.markSaved());
    expect(loadSiteReportDraft(scope)).toBeNull();
    expect(result.current.dirty).toBe(false);
    act(() => result.current.update({ note: 'b' }));
    act(() => result.current.discard());
    expect(result.current.form.note).toBe('server');
    expect(loadSiteReportDraft(scope)).toBeNull();
    clearSiteReportDraft(scope);
  });
});
