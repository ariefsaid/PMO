import React, { useContext } from 'react';
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { SettingsSaveProvider } from '@/src/components/admin/SettingsSave';
import { SettingsSaveContext } from '@/src/components/admin/settingsSaveContext';
import { useSettingsListDrafts } from './useSettingsListDrafts';

type Row = { id: string; code: string; name: string };
const initial: Row[] = [{ id: '1', code: 'A', name: 'One' }, { id: '2', code: 'B', name: 'Two' }];
const wrapper = ({ children }: { children: React.ReactNode }) => <SettingsSaveProvider>{children}</SettingsSaveProvider>;

describe('settings list draft readiness', () => {
  it('stops queued writes when permission is revoked and keeps the remaining draft', async () => {
    let finish!: () => void;
    const write = vi.fn().mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve; })).mockResolvedValue(undefined);
    let allowed = true;
    const { result, rerender } = renderHook(() => {
      const drafts = useSettingsListDrafts(initial, { canCreate: allowed, canEdit: allowed, canArchive: allowed, loading: false, busy: false, conflict: 'Conflict', unavailable: 'Unavailable', refusals: {}, makeRow: (id, input) => ({ id, ...input }), write, archive: vi.fn() });
      return { drafts, context: useContext(SettingsSaveContext)! };
    }, { wrapper });
    act(() => { result.current.drafts.edit({ mode: 'edit', row: initial[0] }, { code: 'A', name: 'First' }); result.current.drafts.edit({ mode: 'edit', row: initial[1] }, { code: 'B', name: 'Second' }); });
    let saving!: Promise<unknown>;
    act(() => { saving = result.current.context.saveAll(); });
    allowed = false;
    rerender();
    await act(async () => { finish(); await saving; });
    expect(write).toHaveBeenCalledTimes(1);
    expect(result.current.drafts.changes.has('2')).toBe(true);
  });

  it('refuses a changed second row observed during the first write', async () => {
    let finish!: () => void;
    const write = vi.fn().mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve; })).mockResolvedValue(undefined);
    let rows = initial;
    const { result, rerender } = renderHook(() => {
      const drafts = useSettingsListDrafts(rows, { canCreate: true, canEdit: true, canArchive: true, loading: false, busy: false, conflict: 'Conflict', unavailable: 'Unavailable', refusals: {}, makeRow: (id, input) => ({ id, ...input }), write, archive: vi.fn() });
      return { drafts, context: useContext(SettingsSaveContext)! };
    }, { wrapper });
    act(() => { result.current.drafts.edit({ mode: 'edit', row: initial[0] }, { code: 'A', name: 'First' }); result.current.drafts.edit({ mode: 'edit', row: initial[1] }, { code: 'B', name: 'Second' }); });
    let saving!: Promise<unknown>;
    act(() => { saving = result.current.context.saveAll(); });
    rows = [initial[0], { ...initial[1], name: 'Remote' }];
    rerender();
    await act(async () => { finish(); await saving; });
    expect(write).toHaveBeenCalledTimes(1);
    expect(result.current.drafts.changes.get('2')?.error).toBe('Conflict');
  });

  it('keeps a draft visible and blocks a write when its source disappears', async () => {
    let rows = initial;
    const write = vi.fn().mockResolvedValue(undefined);
    const { result, rerender } = renderHook(() => {
      const drafts = useSettingsListDrafts(rows, { canCreate: true, canEdit: true, canArchive: true, loading: false, busy: false, conflict: 'Conflict', unavailable: 'Unavailable', refusals: {}, makeRow: (id, input) => ({ id, ...input }), write, archive: vi.fn() });
      return { drafts, context: useContext(SettingsSaveContext)! };
    }, { wrapper });
    act(() => result.current.drafts.edit({ mode: 'edit', row: initial[0] }, { code: 'A', name: 'Draft' }));
    rows = [initial[1]];
    rerender();
    expect(result.current.drafts.rows.some(row => row.name === 'Draft')).toBe(true);
    await act(async () => { await result.current.context.saveAll(); });
    expect(write).not.toHaveBeenCalled();
    expect(result.current.drafts.changes.has('1')).toBe(true);
  });

  it('stops after loading fails and does not replay the successful row on retry', async () => {
    let finish!: () => void;
    const write = vi.fn().mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve; })).mockResolvedValue(undefined);
    let loading = false;
    const { result, rerender } = renderHook(() => {
      const drafts = useSettingsListDrafts(initial, { canCreate: true, canEdit: true, canArchive: true, loading, busy: false, conflict: 'Conflict', unavailable: 'Unavailable', refusals: {}, makeRow: (id, input) => ({ id, ...input }), write, archive: vi.fn() });
      return { drafts, context: useContext(SettingsSaveContext)! };
    }, { wrapper });
    act(() => { result.current.drafts.edit({ mode: 'edit', row: initial[0] }, { code: 'A', name: 'First' }); result.current.drafts.edit({ mode: 'edit', row: initial[1] }, { code: 'B', name: 'Second' }); });
    let saving!: Promise<unknown>;
    act(() => { saving = result.current.context.saveAll(); });
    loading = true;
    rerender();
    await act(async () => { finish(); await saving; });
    expect(write).toHaveBeenCalledTimes(1);
    expect(result.current.drafts.changes.get('2')?.error).toBe('Unavailable');
    loading = false;
    rerender();
    await act(async () => { await result.current.context.saveAll(); });
    expect(write).toHaveBeenCalledTimes(2);
    expect(result.current.drafts.changes.size).toBe(0);
  });

  it('detects a changed source and keeps the draft instead of overwriting it', async () => {
    let rows = initial;
    const write = vi.fn();
    const { result, rerender } = renderHook(() => {
      const drafts = useSettingsListDrafts(rows, { canCreate: true, canEdit: true, canArchive: true, loading: false, busy: false, conflict: 'Conflict', unavailable: 'Unavailable', refusals: {}, makeRow: (id, input) => ({ id, ...input }), write, archive: vi.fn() });
      return { drafts, context: useContext(SettingsSaveContext)! };
    }, { wrapper });
    act(() => result.current.drafts.edit({ mode: 'edit', row: initial[0] }, { code: 'A', name: 'Draft' }));
    rows = [{ ...initial[0], name: 'Remote' }, initial[1]];
    rerender();
    expect(result.current.drafts.conflict('1')).toBe(true);
    expect([...result.current.context.entries.values()][0].invalid).toBe(true);
    await act(async () => { await result.current.context.saveAll(); });
    expect(write).not.toHaveBeenCalled();
    expect(result.current.drafts.changes.get('1')?.row.name).toBe('Draft');
  });

});
