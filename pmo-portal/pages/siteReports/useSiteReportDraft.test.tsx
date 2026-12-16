import { beforeEach, describe, expect, it } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { DsrReportDetail } from '@/src/lib/db/dailySiteReports';
import { clearSiteReportDraft, loadSiteReportDraft, saveSiteReportDraft } from './siteReportDraftStore';
import { EMPTY_SITE_REPORT_FORM } from './siteReportForm';
import { useSiteReportDraft } from './useSiteReportDraft';

const detail = (note: string | null): DsrReportDetail => ({
  report: { updated_at: 'rev-1', start_time: null, end_time: null, weather_id: null, weather_note: null, note, crew_id: null, person_id: null, area_id: null },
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
    saveSiteReportDraft(scope, { form: { ...EMPTY_SITE_REPORT_FORM, note: 'kept' }, baseSig: base, baseRevision: 'rev-1' });
    const same = mount(detail(null));
    expect(same.result.current.form.note).toBe('kept');
    expect(same.result.current.dirty).toBe(true);
    expect(same.result.current.restored).toEqual({ stale: false });
    same.unmount();
    expect(mount(detail('someone else changed it')).result.current.restored).toEqual({ stale: true });
  });

  it('restores nothing into a report the person cannot edit', () => {
    saveSiteReportDraft(scope, { form: { ...EMPTY_SITE_REPORT_FORM, note: 'kept' }, baseSig: '{}', baseRevision: null });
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

  it('switching report, org or user on one mounted hook rebuilds the state and never saves the old form under the new scope', () => {
    const stable = detail('server');
    const view = renderHook((p: { orgId: string; userId: string; reportId: string }) =>
      useSiteReportDraft({ ...p, editable: true, detail: stable }), { initialProps: { orgId: 'o1', userId: 'u1', reportId: 'r1' } });
    act(() => view.result.current.update({ note: 'typed in r1' }));
    for (const next of [{ orgId: 'o1', userId: 'u1', reportId: 'r2' }, { orgId: 'o2', userId: 'u1', reportId: 'r1' }, { orgId: 'o1', userId: 'u2', reportId: 'r1' }]) {
      view.rerender(next);
      expect(view.result.current.form.note).toBe('server');
      expect(view.result.current.dirty).toBe(false);
      expect(loadSiteReportDraft(next)).toBeNull();
    }
    view.rerender({ orgId: 'o1', userId: 'u1', reportId: 'r1' });
    expect(view.result.current.form.note).toBe('typed in r1');
    expect(loadSiteReportDraft({ orgId: 'o1', userId: 'u1', reportId: 'r1' })?.form.note).toBe('typed in r1');
  });

  it('carries the report revision the edit began from, flags a moved revision stale, and rebase keeps the text', () => {
    const at = (rev: string): DsrReportDetail => ({ ...detail('server'), report: { ...detail('server').report, updated_at: rev } } as DsrReportDetail);
    const d1 = at('rev-1'); const d2 = at('rev-2');
    const { result, unmount } = renderHook(() => useSiteReportDraft({ ...scope, editable: true, detail: d1 }));
    expect(result.current.revision).toBe('rev-1');
    act(() => result.current.update({ note: 'mine' }));
    expect(loadSiteReportDraft(scope)?.baseRevision).toBe('rev-1');
    unmount();
    const later = renderHook(() => useSiteReportDraft({ ...scope, editable: true, detail: d2 }));
    expect(later.result.current.restored).toEqual({ stale: true });
    expect(later.result.current.revision).toBe('rev-1');
    act(() => later.result.current.rebase('rev-2'));
    expect(later.result.current.revision).toBe('rev-2');
    expect(later.result.current.form.note).toBe('mine');
    act(() => later.result.current.markSaved('rev-3'));
    // Not editing any more: the revision follows the server's report again.
    expect(later.result.current.dirty).toBe(false);
    expect(later.result.current.revision).toBe('rev-2');
    expect(loadSiteReportDraft(scope)).toBeNull();
  });

  it('a draft saved with no known revision is restored with no revision, so the next save must first read the report', () => {
    saveSiteReportDraft(scope, { form: { ...EMPTY_SITE_REPORT_FORM, note: 'kept' }, baseSig: JSON.stringify({ ...EMPTY_SITE_REPORT_FORM }), baseRevision: null });
    const { result } = mount(detail(null));
    expect(result.current.revision).toBeNull();
    expect(result.current.restored).toEqual({ stale: true });
    expect(result.current.form.note).toBe('kept');
  });
});
