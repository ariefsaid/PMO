import { MemoryRouter } from 'react-router';
import { SettingsSaveProvider, SettingsSaveAction } from '@/src/components/admin/SettingsSave';
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ToastProvider } from '@/src/components/blocks/Toast';

/** AC-IWR-012: the "Idle cost covers" choice lives in Administration › Modules › Billing extras (#2746 moved it there). */
const h = vi.hoisted(() => ({ failed: false, retry: vi.fn(), role: 'Admin' as string, on: true, scope: 'labour_average' as string, setScope: vi.fn() }));
vi.mock('@/src/hooks/useIdleCost', () => ({
  useIdleCostEnabled: () => ({ data: h.on, isError: false, refetch: vi.fn() }),
  useIdleCostScope: () => ({ data: h.scope, isError: h.failed, refetch: h.retry }),
  useSetIdleCostScope: () => ({ isPending: false, mutate: h.setScope, mutateAsync: h.setScope, reset: vi.fn() }),
}));
vi.mock('@/src/auth/usePermission', async () => {
  const { can } = await vi.importActual<typeof import('@/src/auth/policy')>('@/src/auth/policy');
  return { usePermission: () => (action: never, entity: never) => can(action, entity, { realRole: h.role } as never) };
});
import IdleCostScopeField from './IdleCostScopeField';

const setup = () => { render(<ToastProvider><IdleCostScopeField /></ToastProvider>); return userEvent.setup(); };
beforeEach(() => { h.failed = false; h.role = 'Admin'; h.on = true; h.setScope.mockReset(); h.scope = 'labour_average'; });

describe('idle cost covers field (AC-IWR-012)', () => {
  it('AC-IWR-012 Admin widens idle cost to people and equipment', async () => {
    const user = setup();
    expect(screen.getByRole('combobox', { name: 'Idle cost covers' })).toHaveValue('labour_average');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Idle cost covers' }), 'people_and_equipment');
    await waitFor(() => expect(h.setScope).toHaveBeenCalledWith('people_and_equipment', expect.anything()));
  });
  it('AC-IWR-012 a scope refusal shows its reason', async () => {
    h.setScope.mockImplementation((_v: string, o: { onError: (e: unknown) => void }) => o.onError({ code: '42501', message: 'not authorized' }));
    const user = setup();
    await user.selectOptions(screen.getByRole('combobox', { name: 'Idle cost covers' }), 'people_and_equipment');
    // the toast also mirrors its text into a screen-reader live region, so more than one node carries it
    expect((await screen.findAllByText('Only an Admin or Finance can change this setting.')).length).toBeGreaterThan(0);
  });
  it('AC-IWR-012 Executive sees the scope but cannot change it', () => {
    h.role = 'Executive';
    setup();
    expect(screen.getByRole('combobox', { name: 'Idle cost covers' })).toBeDisabled();
  });
  it('AC-IWR-012 the scope is hidden while idle cost is off (nothing to cover yet)', () => {
    h.on = false;
    const { container } = render(<ToastProvider><IdleCostScopeField /></ToastProvider>);
    expect(container.querySelector('#idle-cost-scope')).toBeNull();
  });
  it('viewers who may not read the labour-cost settings see nothing', () => {
    h.role = 'Engineer';
    const { container } = render(<ToastProvider><IdleCostScopeField /></ToastProvider>);
    expect(container.querySelector('#idle-cost-scope')).toBeNull();
  });
});

it('stages the scope for Finance and preserves a failed draft', async () => {
  h.role = 'Finance';
  h.setScope.mockRejectedValueOnce(new Error('failed'));
  render(<MemoryRouter><ToastProvider>
    <SettingsSaveProvider administration><IdleCostScopeField /><SettingsSaveAction /></SettingsSaveProvider>
  </ToastProvider></MemoryRouter>);
  const field = screen.getByRole('combobox');
  await userEvent.selectOptions(field, 'people_and_equipment');
  expect(h.setScope).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  await screen.findByText('Some changes were not saved. Try again.');
  expect(field).toHaveValue('people_and_equipment');
  await userEvent.click(screen.getByRole('button', { name: 'Reset' }));
  expect(field).toHaveValue('labour_average');
});

it('blocks stale changes and offers retry when scope refresh fails', async () => {
  h.failed = true;
  const user = setup();
  expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: /retry/i }));
  expect(h.retry).toHaveBeenCalledTimes(1);
  expect(h.setScope).not.toHaveBeenCalled();
});

it('shows the live saved scope and a held-draft notice when manage permission is lost', async () => {
  const Panel = ({ tick }: { tick: number }) => (
    <MemoryRouter><ToastProvider>
      <div data-tick={tick}><SettingsSaveProvider administration><IdleCostScopeField /><SettingsSaveAction /></SettingsSaveProvider></div>
    </ToastProvider></MemoryRouter>
  );
  const view = render(<Panel tick={0} />);
  const field = screen.getByRole('combobox');
  await userEvent.selectOptions(field, 'people_and_equipment');
  expect(field).toHaveValue('people_and_equipment');
  h.role = 'Executive';
  view.rerender(<Panel tick={1} />);
  expect(field).toHaveValue('labour_average');
  expect(field).toBeDisabled();
  expect(screen.getByText(/unsaved change is kept/i)).toHaveAttribute('role', 'status');
  expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Reset' })).toBeEnabled();
});

it('shows a held-draft notice instead of hiding silently when view permission or idle-cost flag is lost', async () => {
  const Panel = ({ tick }: { tick: number }) => (
    <MemoryRouter><ToastProvider>
      <div data-tick={tick}><SettingsSaveProvider administration><IdleCostScopeField /><SettingsSaveAction /></SettingsSaveProvider></div>
    </ToastProvider></MemoryRouter>
  );
  const view = render(<Panel tick={0} />);
  await userEvent.selectOptions(screen.getByRole('combobox'), 'people_and_equipment');
  h.role = 'Engineer';
  view.rerender(<Panel tick={1} />);
  expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
  expect(screen.getByText(/unsaved change is kept/i)).toHaveAttribute('role', 'status');
  expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Reset' })).toBeEnabled();
  h.role = 'Finance';
  h.on = false;
  view.rerender(<Panel tick={2} />);
  expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
  expect(screen.getByText(/unsaved change is kept/i)).toHaveAttribute('role', 'status');
  expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Reset' })).toBeEnabled();
});

it('exposes a remote conflict with Reset when the saved scope changes under a dirty draft', async () => {
  const Panel = ({ tick }: { tick: number }) => (
    <MemoryRouter><ToastProvider>
      <div data-tick={tick}><SettingsSaveProvider administration><IdleCostScopeField /><SettingsSaveAction /></SettingsSaveProvider></div>
    </ToastProvider></MemoryRouter>
  );
  const view = render(<Panel tick={0} />);
  const field = screen.getByRole('combobox');
  await userEvent.selectOptions(field, 'people_and_equipment');
  h.scope = 'people_and_equipment';
  view.rerender(<Panel tick={1} />);
  expect(screen.getByText(/saved setting changed/i).closest('[role="status"]')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
  await userEvent.click(screen.getAllByRole('button', { name: 'Reset' })[0]);
  expect(field).toHaveValue('people_and_equipment');
  expect(screen.queryByText(/saved setting changed/i)).not.toBeInTheDocument();
  expect(h.setScope).not.toHaveBeenCalled();
});
