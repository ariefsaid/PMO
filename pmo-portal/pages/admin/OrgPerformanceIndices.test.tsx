import { SettingsSaveAction, SettingsSaveProvider } from '@/src/components/admin/SettingsSave';
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthContext } from '@/src/auth/AuthContext';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { bandsValid } from '@/src/lib/workOrderPerformance';

const h = vi.hoisted(() => ({ settings: { data: undefined as unknown, isError: false, refetch: vi.fn() }, save: vi.fn(), canManage: true }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => (a: string, e: string) => h.canManage && a === 'manage' && e === 'orgPerformanceIndices' }));
vi.mock('@/src/hooks/useWorkOrderPerformance', () => ({
  usePerformanceSettings: () => h.settings,
  useSavePerformanceSettings: () => ({ mutateAsync: h.save, isPending: false }),
}));
import OrgPerformanceIndices from './OrgPerformanceIndices';
import { resetActiveLocale, setActiveLocale } from '@/src/lib/locale/activeLocale';

const renderCard = () => render(
  <QueryClientProvider client={new QueryClient()}><AuthContext.Provider value={{ currentUser: { org_id: 'org-1' } } as never}><ToastProvider><OrgPerformanceIndices /></ToastProvider></AuthContext.Provider></QueryClientProvider>,
);

beforeEach(() => {
  h.settings = { data: { enabled: true, bands: { low: '0.90', high: '1.10' } }, isError: false, refetch: vi.fn() };
  h.save.mockReset(); h.save.mockResolvedValue(undefined); h.canManage = true;
});
afterEach(cleanup);

describe('AC-CSP-020 band validation', () => {
  it('accepts 0 < low < 1 < high only', () => {
    expect(bandsValid(0.9, 1.1)).toBe(true);
    expect(bandsValid(1, 1.1)).toBe(false);
    expect(bandsValid(0, 1.1)).toBe(false);
    expect(bandsValid(0.9, 1)).toBe(false);
    expect(bandsValid(null, 1.1)).toBe(false);
  });
});

describe('OrgPerformanceIndices', () => {
  it('shows the defaults, offers no switch (the panels are on for everyone, #2746), and saves the bands', async () => {
    renderCard();
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect((screen.getByLabelText(/Lower limit/) as HTMLInputElement).value).toBe('0.90');
    expect((screen.getByLabelText(/Upper limit/) as HTMLInputElement).value).toBe('1.10');
    const save = screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(/Lower limit/), { target: { value: '0.8' } });
    fireEvent.change(screen.getByLabelText(/Upper limit/), { target: { value: '1.25' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(h.save).toHaveBeenCalledWith({ low: 0.8, high: 1.25 }));
  });
  describe('in the viewer number convention', () => {
    afterEach(() => resetActiveLocale());
    it.each([['id-ID', '0,8', '1,25'], ['en-US', '0.8', '1.25']])('%s: limits typed "%s" and "%s" are saved as 0.8 and 1.25', async (numberLocale, low, high) => {
      setActiveLocale({ locale: numberLocale.slice(0, 2), numberLocale, timezone: 'Asia/Jakarta' });
      renderCard();
      fireEvent.change(screen.getByLabelText(/Lower limit/), { target: { value: low } });
      fireEvent.change(screen.getByLabelText(/Upper limit/), { target: { value: high } });
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      await waitFor(() => expect(h.save).toHaveBeenCalledWith({ low: 0.8, high: 1.25 }));
    });
    it.each([['id-ID', '0.8'], ['en-US', '0,8']])('%s: a limit typed in the other convention ("%s") is not saved', (numberLocale, low) => {
      setActiveLocale({ locale: numberLocale.slice(0, 2), numberLocale, timezone: 'Asia/Jakarta' });
      renderCard();
      fireEvent.change(screen.getByLabelText(/Lower limit/), { target: { value: low } });
      expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);
      expect(h.save).not.toHaveBeenCalled();
    });
    it.each([['id-ID', '0,90', '1,10'], ['en-US', '0.90', '1.10']])('%s: stored limits 0.90 and 1.10 are shown as "%s" and "%s" and an untouched edit keeps them', async (numberLocale, low, high) => {
      setActiveLocale({ locale: numberLocale.slice(0, 2), numberLocale, timezone: 'Asia/Jakarta' });
      renderCard();
      expect((screen.getByLabelText(/Lower limit/) as HTMLInputElement).value).toBe(low);
      expect((screen.getByLabelText(/Upper limit/) as HTMLInputElement).value).toBe(high);
      fireEvent.change(screen.getByLabelText(/Upper limit/), { target: { value: high.replace('10', '2') } });
      fireEvent.click(screen.getByRole('button', { name: 'Save' }));
      await waitFor(() => expect(h.save).toHaveBeenCalledWith({ low: 0.9, high: 1.2 }));
    });
  });
  it('will not save an invalid band', () => {
    renderCard();
    fireEvent.change(screen.getByLabelText(/Lower limit/), { target: { value: '1.2' } });
    expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);
  });
  it('is read-only for a role that cannot manage it', () => {
    h.canManage = false;
    renderCard();
    const setting = screen.getByRole('region', { name: 'Cost and schedule performance' });
    expect(setting.children[0]).toContainElement(screen.getByText('Cost and schedule performance'));
    expect(setting.children[1]).toContainElement(screen.getByTestId('org-performance-indices-readonly'));
    expect(screen.getByTestId('org-performance-indices-readonly').textContent).toContain('Only an Admin can change this.');
    expect(screen.queryByRole('checkbox')).toBeNull();
  });
});

it('renders configured bands without silently hiding behind provider presence', () => {
  render(<ToastProvider><OrgPerformanceIndices /></ToastProvider>);
  expect(screen.getByLabelText(/Lower limit/)).toHaveValue('0.90');
});
it('saves only edited bands without writing the unreviewed enable flag', async () => {
  renderCard();
  fireEvent.change(screen.getByLabelText(/Lower limit/), { target: { value: '0.8' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(h.save).toHaveBeenCalledWith({ low: 0.8, high: 1.1 }));
});

describe('shared performance settings', () => {
  const card = (org = 'one') => (
    <AuthContext.Provider value={{ currentUser: { org_id: org } } as never}>
      <ToastProvider><SettingsSaveProvider><OrgPerformanceIndices /><SettingsSaveAction /></SettingsSaveProvider></ToastProvider>
    </AuthContext.Provider>
  );

  it('keeps a rejected draft through refresh and retries only the edited limit', async () => {
    const view = render(card());
    fireEvent.change(screen.getByLabelText(/Lower limit/), { target: { value: '0.8' } });
    h.settings.isError = true;
    view.rerender(card());
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Reset' })).toBeEnabled();
    h.settings.isError = false;
    h.settings.data = { enabled: true, bands: { low: '0.90', high: '1.35' } };
    view.rerender(card());
    expect(screen.getByLabelText(/Lower limit/)).toHaveValue('0.8');
    expect(screen.getByLabelText(/Upper limit/)).toHaveValue('1.35');
    h.save.mockRejectedValueOnce(new Error('Limit refused'));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Limit refused')).toBeInTheDocument();
    expect(screen.getByLabelText(/Lower limit/)).toHaveValue('0.8');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled());
    expect(h.save.mock.calls).toEqual([[{ low: 0.8 }], [{ low: 0.8 }]]);
  });

  it('blocks malformed limits and clears pending changes on reset and organisation switch', () => {
    const view = render(card());
    fireEvent.change(screen.getByLabelText(/Upper limit/), { target: { value: '' } });
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect(screen.getByLabelText(/Upper limit/)).toHaveValue('1.10');
    fireEvent.change(screen.getByLabelText(/Lower limit/), { target: { value: '0.75' } });
    view.rerender(card('two'));
    expect(screen.getByLabelText(/Lower limit/)).toHaveValue('0.90');
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(h.save).not.toHaveBeenCalled();
  });
});
