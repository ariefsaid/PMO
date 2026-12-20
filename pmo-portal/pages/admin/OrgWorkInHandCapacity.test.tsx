import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ToastProvider } from '@/src/components/blocks/Toast';

/**
 * M8 — Admin monthly work capacity setting (AC-M8-004). Empty (null) is a valid default;
 * only an Admin sees and edits the control (database enforces via policy + column grant).
 */
const h = vi.hoisted(() => ({
  canManage: true,
  capacity: 2500000 as number | null,
  currency: 'IDR',
  mutateAsync: vi.fn(),
}));

vi.mock('@/src/hooks/useWorkInHand', () => ({
  useWorkInHandCapacity: () => ({ data: h.capacity, isSuccess: true, isError: false, refetch: vi.fn() }),
  useSetWorkInHandCapacity: () => ({ mutateAsync: h.mutateAsync, isPending: false }),
}));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => h.canManage }));
vi.mock('@/src/hooks/useOrgCurrency', () => ({ useOrgCurrency: () => h.currency }));

import OrgWorkInHandCapacity from './OrgWorkInHandCapacity';

const renderPanel = () => render(<ToastProvider><OrgWorkInHandCapacity /></ToastProvider>);

beforeEach(() => {
  vi.clearAllMocks();
  h.canManage = true;
  h.capacity = 2500000;
  h.currency = 'IDR';
  h.mutateAsync.mockImplementation(async (value: number | null) => { h.capacity = value; });
});

describe('monthly work capacity setting (M8)', () => {
  it('AC-M8-004 shows the saved capacity in org currency and saves a new value', async () => {
    const user = userEvent.setup();
    renderPanel();
    const field = screen.getByLabelText('Monthly capacity (IDR)');
    expect(field).toHaveValue('2500000');
    await user.clear(field);
    await user.type(field, '3000000');
    await user.click(screen.getByRole('button', { name: 'Save capacity' }));
    expect(h.mutateAsync).toHaveBeenCalledWith(3000000);
  });

  it('AC-M8-004 shows the sensible empty state when unset and hides Clear capacity', () => {
    h.capacity = null;
    renderPanel();
    expect(screen.getByLabelText('Monthly capacity (IDR)')).toHaveValue('');
    expect(screen.getByText('Not set: months of work in hand is not calculated until a monthly capacity is entered.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Clear capacity' })).toBeNull();
  });

  it('AC-M8-004 clears monthly capacity back to null', async () => {
    const user = userEvent.setup();
    renderPanel();
    await user.click(screen.getByRole('button', { name: 'Clear capacity' }));
    expect(h.mutateAsync).toHaveBeenCalledWith(null);
  });

  it('refuses malformed text without writing; zero and extra decimals reach the server', async () => {
    const user = userEvent.setup();
    renderPanel();
    const field = screen.getByLabelText('Monthly capacity (IDR)');
    await user.clear(field);
    await user.type(field, '10.123');
    await user.click(screen.getByRole('button', { name: 'Save capacity' }));
    expect(h.mutateAsync).toHaveBeenLastCalledWith(10.123);
    h.mutateAsync.mockClear();

    await user.clear(field);
    await user.type(field, '2,50,000');
    await user.click(screen.getByRole('button', { name: 'Save capacity' }));
    expect(h.mutateAsync).not.toHaveBeenCalled();
    expect(screen.getByText('Enter a valid amount.')).toBeInTheDocument();
  });

  it('accepts valid two-decimal values including 0.29 and 1000.29', async () => {
    const user = userEvent.setup();
    renderPanel();
    const field = screen.getByLabelText('Monthly capacity (IDR)');

    await user.clear(field);
    await user.type(field, '0.29');
    await user.click(screen.getByRole('button', { name: 'Save capacity' }));
    expect(h.mutateAsync).toHaveBeenLastCalledWith(0.29);

    await user.clear(field);
    await user.type(field, '1000.29');
    await user.click(screen.getByRole('button', { name: 'Save capacity' }));
    expect(h.mutateAsync).toHaveBeenLastCalledWith(1000.29);
  });

  it('shows nothing to anyone who may not manage monthly capacity', () => {
    h.canManage = false;
    renderPanel();
    expect(screen.queryByText('Monthly work capacity')).toBeNull();
  });
});

it('accepts decimal comma monthly capacity in the organisation number locale', async () => {
  const { setActiveLocale } = await import('@/src/lib/locale/activeLocale');
  setActiveLocale({ locale: 'id', numberLocale: 'id-ID', timezone: 'Asia/Jakarta' });
  renderPanel();
  const field = screen.getByLabelText('Monthly capacity (IDR)');
  await userEvent.clear(field); await userEvent.type(field, '1.234,56');
  await userEvent.click(screen.getByRole('button', { name: 'Save capacity' }));
  expect(h.mutateAsync).toHaveBeenCalledWith(1234.56);
});

it.each([['en', 'en-US', '2,500,000'], ['id', 'id-ID', '2.500.000']])('accepts grouped monthly capacity in %s', async (locale, numberLocale, input) => {
  const { setActiveLocale } = await import('@/src/lib/locale/activeLocale');
  setActiveLocale({ locale: locale as 'en' | 'id', numberLocale, timezone: 'Asia/Jakarta' });
  h.capacity = 100;
  renderPanel();
  const field = screen.getByLabelText('Monthly capacity (IDR)');
  await userEvent.clear(field); await userEvent.type(field, input);
  await userEvent.click(screen.getByRole('button', { name: 'Save capacity' }));
  expect(h.mutateAsync).toHaveBeenCalledWith(2500000);
});

it('explains malformed input when monthly capacity has not been set', async () => {
  const { setActiveLocale } = await import('@/src/lib/locale/activeLocale');
  setActiveLocale({ locale: 'en', numberLocale: 'en-US', timezone: 'Asia/Jakarta' });
  h.capacity = null;
  renderPanel();
  await userEvent.type(screen.getByLabelText('Monthly capacity (IDR)'), '2,50,000');
  await userEvent.click(screen.getByRole('button', { name: 'Save capacity' }));
  expect(screen.getByText('Enter a valid amount.')).toBeInTheDocument();
  expect(h.mutateAsync).not.toHaveBeenCalled();
});

it('sends 1234.56 and leaves the capacity rule to the server', async () => {
  const { setActiveLocale } = await import('@/src/lib/locale/activeLocale');
  setActiveLocale({ locale: 'en', numberLocale: 'en-US', timezone: 'Asia/Jakarta' });
  renderPanel();
  const field = screen.getByLabelText('Monthly capacity (IDR)');
  await userEvent.clear(field); await userEvent.type(field, '1234.56');
  await userEvent.click(screen.getByRole('button', { name: 'Save capacity' }));
  expect(h.mutateAsync).toHaveBeenCalledWith(1234.56);
});

it('passes zero to the server and shows its refusal', async () => {
  const { setActiveLocale } = await import('@/src/lib/locale/activeLocale');
  setActiveLocale({ locale: 'en', numberLocale: 'en-US', timezone: 'Asia/Jakarta' });
  const { AppError } = await import('@/src/lib/appError');
  h.mutateAsync.mockRejectedValue(new AppError('Monthly capacity must be greater than zero.', '22023'));
  renderPanel();
  const field = screen.getByLabelText('Monthly capacity (IDR)');
  await userEvent.clear(field); await userEvent.type(field, '0');
  await userEvent.click(screen.getByRole('button', { name: 'Save capacity' }));
  expect(h.mutateAsync).toHaveBeenCalledWith(0);
  expect(await screen.findByText('Monthly capacity must be greater than zero.')).toBeInTheDocument();
});

it('stages clearing and typed amounts, and preserves a failed change for retry', async () => {
  const { SettingsSaveProvider, SettingsSaveAction } = await import('@/src/components/admin/SettingsSave');
  const user = userEvent.setup();
  render(<ToastProvider><SettingsSaveProvider><OrgWorkInHandCapacity /><SettingsSaveAction /></SettingsSaveProvider></ToastProvider>);
  const input = screen.getByLabelText('Monthly capacity (IDR)');
  await user.click(screen.getByRole('button', { name: 'Clear capacity' }));
  expect(h.mutateAsync).not.toHaveBeenCalled();
  await user.click(screen.getByRole('button', { name: 'Reset' }));
  expect(input).toHaveValue('2500000');
  await user.clear(input);
  await user.type(input, '3000000{Enter}');
  expect(h.mutateAsync).not.toHaveBeenCalled();
  h.mutateAsync.mockRejectedValueOnce(new Error('Capacity refused'));
  await user.click(screen.getByRole('button', { name: 'Save' }));
  expect(await screen.findByText('Capacity refused')).toBeInTheDocument();
  expect(input).toHaveValue('3000000');
  await user.click(screen.getByRole('button', { name: 'Save' }));
  expect(h.mutateAsync).toHaveBeenCalledTimes(2);
  expect(h.mutateAsync).toHaveBeenLastCalledWith(3000000);
});

it('keeps a dirty entry protected when management permission is lost', async () => {
  const { SettingsSaveProvider, SettingsSaveAction } = await import('@/src/components/admin/SettingsSave');
  const Panel = ({ tick = 0 }: { tick?: number }) => <ToastProvider><SettingsSaveProvider><OrgWorkInHandCapacity /><SettingsSaveAction /><span>{tick}</span></SettingsSaveProvider></ToastProvider>;
  const view = render(<Panel />);
  const input = screen.getByLabelText('Monthly capacity (IDR)');
  await userEvent.clear(input); await userEvent.type(input, '3000000');
  h.canManage = false;
  view.rerender(<Panel tick={1} />);
  expect(screen.getByText(/monthly capacity draft is kept/i)).toBeVisible();
  expect(screen.queryByLabelText('Monthly capacity (IDR)')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Reset' })).toBeEnabled();
  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  h.canManage = true; view.rerender(<Panel tick={2} />);
  expect(screen.getByLabelText('Monthly capacity (IDR)')).toHaveValue('3000000');
  await userEvent.click(screen.getByRole('button', { name: 'Reset' }));
  expect(screen.getByLabelText('Monthly capacity (IDR)')).toHaveValue('2500000');
});

it('blocks a stale capacity draft after an observed refresh', async () => {
  const { SettingsSaveProvider, SettingsSaveAction } = await import('@/src/components/admin/SettingsSave');
  const Panel = ({ tick = 0 }: { tick?: number }) => <ToastProvider><SettingsSaveProvider><OrgWorkInHandCapacity /><SettingsSaveAction /><span>{tick}</span></SettingsSaveProvider></ToastProvider>;
  const view = render(<Panel />);
  const input = screen.getByLabelText('Monthly capacity (IDR)');
  await userEvent.clear(input); await userEvent.type(input, '3000000');
  h.capacity = 4000000;
  view.rerender(<Panel tick={1} />);
  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  expect(input).toHaveValue('3000000');
  await userEvent.click(screen.getByRole('button', { name: /Reload saved/ }));
  expect(input).toHaveValue('4000000');
  expect(h.mutateAsync).not.toHaveBeenCalled();
});

it.each(['3,000,000', '3000000.00', ' 3000000 ', '   '])('clears the shared dirty state after saving "%s"', async (text) => {
  const { SettingsSaveProvider, SettingsSaveAction } = await import('@/src/components/admin/SettingsSave');
  render(<ToastProvider><SettingsSaveProvider><OrgWorkInHandCapacity /><SettingsSaveAction /></SettingsSaveProvider></ToastProvider>);
  const input = screen.getByLabelText('Monthly capacity (IDR)');
  await userEvent.clear(input);
  await userEvent.type(input, text);
  await userEvent.click(screen.getByRole('button', { name: 'Save' }));
  expect(h.mutateAsync).toHaveBeenCalledWith(text.trim() ? 3000000 : null);
  expect(screen.getByRole('button', { name: 'Reset' })).toBeDisabled();
  expect(input).toHaveValue(text.trim() ? '3000000' : '');
});
