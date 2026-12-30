import { renderHook } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  roles: { data: undefined as string[] | null | undefined },
  builtIn: { data: undefined as boolean | undefined },
  rolesEnabled: vi.fn(),
  builtInEnabled: vi.fn(),
}));
vi.mock('./useOrderJobRoles', () => ({ useOrderJobRoles: (enabled?: boolean) => { state.rolesEnabled(enabled); return state.roles; } }));
vi.mock('./useOrgSwitch', () => ({ useStoredOrgSwitch: (key: string, enabled?: boolean) => { state.builtInEnabled(key, enabled); return state.builtIn; } }));

import { useOrderRoleNames } from './useOrderRoleNames';

const names = (enabled = true) => renderHook(() => useOrderRoleNames(enabled)).result.current;

beforeEach(() => { state.roles = { data: undefined }; state.builtIn = { data: undefined }; vi.clearAllMocks(); });

it('#3568 names the roles the organisation chose', () => {
  state.roles = { data: ['buyer', 'procurement_manager'] };
  expect(names()).toEqual(['Buyer', 'Procurement Manager']);
});

it('#3568 uses the default role Buyer when no list is stored and built-in roles are on', () => {
  state.roles = { data: null }; state.builtIn = { data: true };
  expect(names()).toEqual(['Buyer']);
});

it('#3568 returns no role when built-in roles are off or the stored list is empty', () => {
  state.roles = { data: null }; state.builtIn = { data: false };
  expect(names()).toEqual([]);
  state.roles = { data: [] }; state.builtIn = { data: true };
  expect(names()).toEqual([]);
});

it('#3568 stays unknown while either answer is missing', () => {
  expect(names()).toBeUndefined();
  state.roles = { data: null };
  expect(names()).toBeUndefined();
});

it('#3568 asks for nothing when the queue holds no purchase', () => {
  expect(names(false)).toBeUndefined();
  expect(state.rolesEnabled).toHaveBeenCalledWith(false);
  expect(state.builtInEnabled).toHaveBeenCalledWith('builtInRoles', false);
});
