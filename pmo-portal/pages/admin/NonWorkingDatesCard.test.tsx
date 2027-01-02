import { MemoryRouter } from 'react-router';
import { SettingsSaveAction, SettingsSaveProvider } from '@/src/components/admin/SettingsSave';
import React from 'react';
import { afterEach, beforeAll, describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { setActiveLocale } from '@/src/lib/locale/activeLocale';
import i18next from 'i18next';
import dailyProfitEn from '@/public/locales/en/dailyProfit.json';
import refusalsEn from '@/public/locales/en/refusals.json';
import NonWorkingDatesCard from './NonWorkingDatesCard';

beforeAll(() => { i18next.addResourceBundle('en', 'dailyProfit', dailyProfitEn, true, true); i18next.addResourceBundle('en', 'refusals', refusalsEn, true, true); });

const s = vi.hoisted(() => ({ canManage: true, settings: { enabled: true, workingWeekdays: [1, 2, 3, 4, 5] } as { enabled: boolean; workingWeekdays: number[] } | undefined, settingsError: false, hours: 8 as number | undefined, hoursError: false, saveWeekdays: vi.fn(), weekdaysError: null as unknown, resetWeekdays: vi.fn(), saveHours: vi.fn(), refreshReads: vi.fn(), retry: vi.fn(), add: vi.fn(), remove: vi.fn(), replace: vi.fn(), refetch: vi.fn(), list: [] as { date: string; label: string | null; createdAt: string }[] }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => s.canManage }));
vi.mock('@/src/components/blocks/Toast', async () => ({ ...(await vi.importActual<object>('@/src/components/blocks/Toast')), useToast: () => ({ toast: vi.fn() }) }));
vi.mock('@/src/hooks/useWorkOrderRevenuePlan', () => ({
  useRevenuePlanSettings: () => ({ data: s.settings, isError: s.settingsError, refetch: s.retry }),
  useSetWorkWeekdays: () => ({ mutateAsync: s.saveWeekdays, isPending: false, error: s.weekdaysError, reset: s.resetWeekdays }),
  useHoursOfWorkingDay: () => ({ data: s.hours, isError: s.hoursError, refetch: s.retry }),
  useRefreshCalendarReads: () => s.refreshReads,
}));
vi.mock('@/src/hooks/useEquipmentAvailability', () => ({ useEquipmentWorkingHours: () => ({ mutateAsync: s.saveHours, isPending: false }) }));
vi.mock('@/src/hooks/useWorkOrderDailyTarget', () => ({
  useNonWorkingDates: () => ({ data: s.list, isPending: false, isError: false, refetch: s.refetch }),
  useNonWorkingDateMutations: () => ({ add: { mutateAsync: s.add, isPending: false }, remove: { mutateAsync: s.remove, isPending: false }, replace: { mutateAsync: s.replace, isPending: false } }),
}));
beforeEach(() => {
  setActiveLocale({ locale: 'en', numberLocale: 'en-US', timezone: 'UTC' });
  s.canManage = true; s.list = [];
  s.settings = { enabled: true, workingWeekdays: [1, 2, 3, 4, 5] }; s.settingsError = false; s.hours = 8; s.hoursError = false; s.weekdaysError = null;
  s.saveWeekdays.mockReset().mockResolvedValue(undefined); s.saveHours.mockReset().mockResolvedValue(undefined); s.refreshReads.mockReset().mockResolvedValue(undefined); s.retry.mockReset(); s.resetWeekdays.mockReset();
  s.refetch.mockReset().mockImplementation(async () => ({ data: s.list }));
  s.add.mockReset().mockResolvedValue(undefined); s.remove.mockReset().mockResolvedValue(undefined); s.replace.mockReset().mockResolvedValue(undefined);
});

describe('NonWorkingDatesCard (#2672)', () => {
  it('REQ-10 shows the whole calendar while the revenue plan is off', () => {
    s.settings = { enabled: false, workingWeekdays: [1, 2, 3, 4, 5] };
    render(<NonWorkingDatesCard />);
    expect(screen.getByRole('heading', { name: 'Working-day calendar' })).toBeTruthy();
    expect(screen.getByText(/Applies also when the revenue plan is off/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Mon' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('nwd-empty')).toBeTruthy();
    expect(screen.getByLabelText('Hours in one day of a record')).toHaveValue('8');
  });
  it('renders nothing for a non-Admin role', () => {
    s.canManage = false;
    expect(render(<NonWorkingDatesCard />).container.firstChild).toBeNull();
  });
  it('shows an empty state when the list is empty (the default)', () => {
    render(<NonWorkingDatesCard />);
    expect(screen.getByTestId('nwd-empty')).toBeTruthy();
  });
  it('lists existing dates with their labels', () => {
    s.list = [{ date: '2026-12-25', label: 'Holiday', createdAt: '2026-01-01T00:00:00Z' }];
    render(<NonWorkingDatesCard />);
    expect(screen.getByTestId('nwd-2026-12-25').textContent).toContain('Holiday');
  });
  it('asks for a date before adding', async () => {
    render(<NonWorkingDatesCard />);
    await userEvent.click(screen.getByRole('button', { name: 'Add date' }));
    expect(screen.getByText('Enter a date.')).toBeTruthy();
    expect(s.add).not.toHaveBeenCalled();
  });
  it('adds a date with a label', async () => {
    render(<NonWorkingDatesCard />);
    await userEvent.type(screen.getByLabelText('Date'), '2026-12-25');
    await userEvent.type(screen.getByLabelText('Label (optional)'), 'Holiday');
    await userEvent.click(screen.getByRole('button', { name: 'Add date' }));
    await waitFor(() => expect(s.add).toHaveBeenCalledWith({ date: '2026-12-25', label: 'Holiday' }));
  });
  it('confirms before removing a date', async () => {
    s.list = [{ date: '2026-12-25', label: null, createdAt: '2026-01-01T00:00:00Z' }];
    render(<NonWorkingDatesCard />);
    await userEvent.click(screen.getByRole('button', { name: 'Remove' }));
    expect(s.remove).not.toHaveBeenCalled();
    const dialog = await screen.findByRole('alertdialog').catch(() => screen.getByRole('dialog'));
    await userEvent.click(dialog.querySelector('button:last-of-type') as HTMLElement);
    await waitFor(() => expect(s.remove).toHaveBeenCalledWith({ date: '2026-12-25', oldLabel: null, createdAt: '2026-01-01T00:00:00Z' }));
  });
});

describe('Administration non-working date drafts', () => {
  function mount() {
    return render(<MemoryRouter><SettingsSaveProvider administration><NonWorkingDatesCard /><SettingsSaveAction /></SettingsSaveProvider></MemoryRouter>);
  }
  async function stage(date: string) {
    await userEvent.type(screen.getByLabelText('Date'), date);
    await userEvent.click(screen.getByRole('button', { name: 'Add date' }));
  }
  it('discards typed and staged dates without writing', async () => {
    mount();
    await stage('2026-12-24');
    expect(s.add).not.toHaveBeenCalled();
    expect(screen.getByTestId('nwd-2026-12-24')).toBeVisible();
    await userEvent.type(screen.getByLabelText('Label (optional)'), 'Holiday');
    await userEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect(screen.getByTestId('nwd-empty')).toBeVisible();
    expect(screen.getByLabelText('Label (optional)')).toHaveValue('');
    expect(s.remove).not.toHaveBeenCalled();
  });

  it('marks typed date fields and clears the marks on Reset without writing', async () => {
    mount();
    await userEvent.type(screen.getByLabelText('Date'), '2026-12-24');
    await userEvent.type(screen.getByLabelText('Label (optional)'), 'Holiday');
    expect(screen.getAllByText('Changed')).toHaveLength(2);
    expect(s.add).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect(screen.queryByText('Changed')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Date')).toHaveValue('');
    expect(screen.getByLabelText('Label (optional)')).toHaveValue('');
    expect(s.add).not.toHaveBeenCalled();
  });
  it('preserves a duplicate draft for correction and blocks saving it', async () => {
    s.list = [{ date: '2026-12-24', label: 'Closure', createdAt: '2026-01-01T00:00:00Z' }];
    mount();
    await stage('2026-12-24');
    expect(screen.getByRole('alert')).toHaveTextContent('This date is already on the list.');
    expect(screen.getByLabelText('Date')).toHaveValue('24 Dec 2026');
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
    expect(s.add).not.toHaveBeenCalled();
  });
  it('keeps only failed writes for retry after a successful addition', async () => {
    s.list = [{ date: '2026-12-25', label: null, createdAt: '2026-01-01T00:00:00Z' }];
    s.remove.mockRejectedValueOnce(new Error('offline'));
    mount();
    await userEvent.click(screen.getByRole('button', { name: 'Remove' }));
    const dialog = await screen.findByRole('alertdialog').catch(() => screen.getByRole('dialog'));
    await userEvent.click(dialog.querySelector('button:last-of-type') as HTMLElement);
    expect(s.remove).not.toHaveBeenCalled();
    await stage('2026-12-24');
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(s.remove).toHaveBeenCalledTimes(1));
    expect(s.add).toHaveBeenCalledTimes(1);
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(s.remove).toHaveBeenCalledTimes(2));
    expect(s.add).toHaveBeenCalledTimes(1);
  });
});

function dateSection() {
  return <MemoryRouter><SettingsSaveProvider administration><NonWorkingDatesCard /><SettingsSaveAction /></SettingsSaveProvider></MemoryRouter>;
}

it('retains a protected draft when the right is taken away', async () => {
  const { rerender } = render(dateSection());
  await userEvent.type(screen.getByLabelText('Date'), '2026-12-25');
  await userEvent.click(screen.getByRole('button', { name: 'Add date' }));
  s.canManage = false;
  rerender(dateSection());
  expect(screen.queryByTestId('nwd-2026-12-25')).toBeNull();
  expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
  await userEvent.click(screen.getByRole('button', { name: 'Reset' }));
  s.canManage = true;
  rerender(dateSection());
  expect(screen.getByTestId('nwd-empty')).toBeVisible();
  expect(s.add).not.toHaveBeenCalled();
});

it('keeps the original date when a replacement fails and Reset is used', async () => {
  s.list = [{ date: '2026-12-25', label: 'Old', createdAt: '2026-01-01T00:00:00Z' }];
  s.replace.mockRejectedValueOnce(new Error('offline'));
  s.add.mockRejectedValueOnce(new Error('offline'));
  render(dateSection());
  await userEvent.click(screen.getByRole('button', { name: 'Remove' }));
  const dialog = await screen.findByRole('alertdialog').catch(() => screen.getByRole('dialog'));
  await userEvent.click(dialog.querySelector('button:last-of-type') as HTMLElement);
  await userEvent.type(screen.getByLabelText('Date'), '2026-12-25');
  await userEvent.type(screen.getByLabelText('Label (optional)'), 'New');
  await userEvent.click(screen.getByRole('button', { name: 'Add date' }));
  await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(s.replace).toHaveBeenCalledWith({ date: '2026-12-25', oldLabel: 'Old', createdAt: '2026-01-01T00:00:00Z', label: 'New' }));
  expect(s.remove).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole('button', { name: 'Reset' }));
  expect(screen.getByTestId('nwd-2026-12-25')).toHaveTextContent('Old');
});

it('retries a failed relabel using the preimage captured when removal was staged', async () => {
  s.list = [{ date: '2026-12-25', label: 'Old', createdAt: '2026-01-01T00:00:00Z' }];
  s.replace.mockRejectedValueOnce(new Error('offline'));
  const { rerender } = render(dateSection());
  await userEvent.click(screen.getByRole('button', { name: 'Remove' }));
  const dialog = await screen.findByRole('alertdialog').catch(() => screen.getByRole('dialog'));
  await userEvent.click(dialog.querySelector('button:last-of-type') as HTMLElement);
  s.list = [{ date: '2026-12-25', label: 'Changed elsewhere', createdAt: '2026-01-01T00:00:00Z' }];
  rerender(dateSection());
  await userEvent.type(screen.getByLabelText('Date'), '2026-12-25');
  await userEvent.type(screen.getByLabelText('Label (optional)'), 'New');
  await userEvent.click(screen.getByRole('button', { name: 'Add date' }));
  await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  expect(s.replace).toHaveBeenCalledTimes(2);
  expect(s.replace).toHaveBeenLastCalledWith({ date: '2026-12-25', oldLabel: 'Old', createdAt: '2026-01-01T00:00:00Z', label: 'New' });
  expect(s.remove).not.toHaveBeenCalled();
  expect(s.add).not.toHaveBeenCalled();
});

it('reconciles a relabel committed before its response was lost', async () => {
  s.list = [{ date: '2026-12-25', label: 'Old', createdAt: '2026-01-01T00:00:00Z' }];
  s.replace.mockImplementationOnce(async () => { s.list = [{ ...s.list[0], label: 'New' }]; throw new TypeError('Failed to fetch'); });
  render(dateSection());
  await userEvent.click(screen.getByRole('button', { name: 'Remove' }));
  const dialog = await screen.findByRole('alertdialog').catch(() => screen.getByRole('dialog'));
  await userEvent.click(dialog.querySelector('button:last-of-type') as HTMLElement);
  await userEvent.type(screen.getByLabelText('Date'), '2026-12-25');
  await userEvent.type(screen.getByLabelText('Label (optional)'), 'New');
  await userEvent.click(screen.getByRole('button', { name: 'Add date' }));
  await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(s.refetch).toHaveBeenCalled());
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument());
  expect(screen.getByTestId('nwd-2026-12-25')).toHaveTextContent('New');
});

it('sends the staged preimage when removing a date changed elsewhere', async () => {
  s.list = [{ date: '2026-12-25', label: 'Old', createdAt: '2026-01-01T00:00:00Z' }];
  const { rerender } = render(dateSection());
  await userEvent.click(screen.getByRole('button', { name: 'Remove' }));
  const dialog = await screen.findByRole('alertdialog').catch(() => screen.getByRole('dialog'));
  await userEvent.click(dialog.querySelector('button:last-of-type') as HTMLElement);
  s.list = [{ date: '2026-12-25', label: 'Other', createdAt: '2026-02-01T00:00:00Z' }];
  rerender(dateSection());
  await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(s.remove).toHaveBeenCalledWith({ date: '2026-12-25', oldLabel: 'Old', createdAt: '2026-01-01T00:00:00Z' }));
});

it('keeps a conflicting relabel draft until reset reveals the refreshed row', async () => {
  s.list = [{ date: '2026-12-25', label: 'Old', createdAt: '2026-01-01T00:00:00Z' }];
  s.replace.mockImplementationOnce(async () => { s.list = [{ ...s.list[0], label: 'Other' }]; throw new TypeError('Failed to fetch'); });
  render(dateSection());
  await userEvent.click(screen.getByRole('button', { name: 'Remove' }));
  const dialog = await screen.findByRole('alertdialog').catch(() => screen.getByRole('dialog'));
  await userEvent.click(dialog.querySelector('button:last-of-type') as HTMLElement);
  await userEvent.type(screen.getByLabelText('Date'), '2026-12-25');
  await userEvent.type(screen.getByLabelText('Label (optional)'), 'New');
  await userEvent.click(screen.getByRole('button', { name: 'Add date' }));
  await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(s.refetch).toHaveBeenCalled());
  await waitFor(() => expect(screen.getByText('Some changes were not saved. Try again.')).toBeVisible());
  expect(screen.getByTestId('nwd-2026-12-25')).toHaveTextContent('New');
  await userEvent.click(screen.getByRole('button', { name: 'Reset' }));
  expect(screen.getByTestId('nwd-2026-12-25')).toHaveTextContent('Other');
});


it.each(['WDT_ROLE', 'WDT_OFF', 'WDT_LABEL', 'WDT_DATE', 'WDT_STALE'])('keeps a refused replacement draft for %s even when the target exists', async code => {
  s.list = [{ date: '2026-12-25', label: 'Old', createdAt: '2026-01-01T00:00:00Z' }];
  s.replace.mockImplementationOnce(async () => { s.list = [{ ...s.list[0], label: 'New' }]; throw Object.assign(new Error(code), { code: 'P0001' }); });
  render(dateSection());
  await userEvent.click(screen.getByRole('button', { name: 'Remove' }));
  await userEvent.click((await screen.findByRole('dialog')).querySelector('button:last-of-type') as HTMLElement);
  await userEvent.type(screen.getByLabelText('Date'), '2026-12-25');
  await userEvent.type(screen.getByLabelText('Label (optional)'), 'New');
  await userEvent.click(screen.getByRole('button', { name: 'Add date' }));
  await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(screen.getByText('Some changes were not saved. Try again.')).toBeVisible());
  expect(s.refetch).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: 'Save changes' })).toBeVisible();
});

it('reconciles a standalone removal whose response was lost', async () => {
  s.list = [{ date: '2026-12-25', label: 'Old', createdAt: '2026-01-01T00:00:00Z' }];
  s.remove.mockImplementationOnce(async () => { s.list = []; throw new TypeError('Failed to fetch'); });
  render(<NonWorkingDatesCard />);
  await userEvent.click(screen.getByRole('button', { name: 'Remove' }));
  await userEvent.click((await screen.findByRole('dialog')).querySelector('button:last-of-type') as HTMLElement);
  await waitFor(() => expect(s.refetch).toHaveBeenCalled());
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});

it('reports when a date disappears before shared removal is confirmed', async () => {
  s.list = [{ date: '2026-12-25', label: 'Old', createdAt: '2026-01-01T00:00:00Z' }];
  const { rerender } = render(dateSection());
  await userEvent.click(screen.getByRole('button', { name: 'Remove' }));
  s.list = [];
  rerender(dateSection());
  await userEvent.click((await screen.findByRole('dialog')).querySelector('button:last-of-type') as HTMLElement);
  expect(screen.getByRole('alert')).toHaveTextContent('changed');
});

it('reports a changed row after an ambiguous standalone removal', async () => {
  s.list = [{ date: '2026-12-25', label: 'Old', createdAt: '2026-01-01T00:00:00Z' }];
  s.remove.mockImplementationOnce(async () => { s.list = [{ ...s.list[0], label: 'Other' }]; throw new TypeError('Failed to fetch'); });
  render(<NonWorkingDatesCard />);
  await userEvent.click(screen.getByRole('button', { name: 'Remove' }));
  await userEvent.click((await screen.findByRole('dialog')).querySelector('button:last-of-type') as HTMLElement);
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('changed'));
});

it('reconciles a staged removal whose response was lost', async () => {
  s.list = [{ date: '2026-12-25', label: 'Old', createdAt: '2026-01-01T00:00:00Z' }];
  s.remove.mockImplementationOnce(async () => { s.list = []; throw new TypeError('Failed to fetch'); });
  render(dateSection());
  await userEvent.click(screen.getByRole('button', { name: 'Remove' }));
  await userEvent.click((await screen.findByRole('dialog')).querySelector('button:last-of-type') as HTMLElement);
  await userEvent.click(screen.getByRole('button', { name: 'Save changes' }));
  await waitFor(() => expect(s.refetch).toHaveBeenCalled());
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument());
});

describe('the weekdays and the hours of the working-day calendar (REQ-10, REQ-15)', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-10-15T05:00:00Z') }); });
  afterEach(() => { vi.useRealTimers(); });
  const count = () => screen.getByTestId('working-days-of-month').textContent;
  const saveBar = () => screen.getByRole('button', { name: 'Save changes' });

  it('counts the working days of this month from the weekdays and the dates on screen', async () => {
    render(dateSection());
    expect(count()).toBe('22 working days in October 2026');
    await userEvent.click(screen.getByRole('button', { name: 'Sat' }));
    expect(count()).toBe('27 working days in October 2026');
    await userEvent.type(screen.getByLabelText('Date'), '2026-10-14');
    await userEvent.click(screen.getByRole('button', { name: 'Add date' }));
    expect(count()).toBe('26 working days in October 2026');
  });
  it('a listed Sunday or a date of another month changes no count', () => {
    s.list = ['2026-10-04', '2026-11-02'].map((date) => ({ date, label: null, createdAt: '2026-01-01T00:00:00Z' }));
    render(dateSection());
    expect(count()).toBe('22 working days in October 2026');
  });
  it('holds the weekdays until the page saves, and keeps them from the switch of the revenue plan', async () => {
    s.settings = { enabled: false, workingWeekdays: [1, 2, 3, 4, 5] };
    render(dateSection());
    await userEvent.click(screen.getByRole('button', { name: 'Sat' }));
    expect(screen.getByRole('button', { name: 'Sat' })).toHaveAttribute('aria-pressed', 'true');
    expect(s.saveWeekdays).not.toHaveBeenCalled();
    await userEvent.click(saveBar());
    await waitFor(() => expect(s.saveWeekdays).toHaveBeenCalledWith([1, 2, 3, 4, 5, 6]));
  });
  it('a toggle that is set back leaves nothing to save', async () => {
    render(dateSection());
    await userEvent.click(screen.getByRole('button', { name: 'Sat' }));
    expect(saveBar()).toBeEnabled();
    await userEvent.click(screen.getByRole('button', { name: 'Sat' }));
    expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull();
  });
  it('keeps the last working day on', async () => {
    s.settings = { enabled: true, workingWeekdays: [1, 2] };
    render(dateSection());
    await userEvent.click(screen.getByRole('button', { name: 'Tue' }));
    expect(screen.getByRole('button', { name: 'Mon' })).toBeDisabled();
    expect(screen.getByText('At least one working day stays on.')).toBeTruthy();
  });
  it('shows a refused save of the weekdays as an alert in the words of the app', () => {
    s.weekdaysError = Object.assign(new Error('WRP_SETTINGS: choose one to seven different weekdays'), { code: '23514' });
    render(dateSection());
    expect(screen.getByRole('alert').textContent).toBe('Choose one to seven different weekdays, 1 for Monday to 7 for Sunday.');
  });
  it('saves the hours of a day with the page, in the number format of the reader', async () => {
    setActiveLocale({ locale: 'en', numberLocale: 'id-ID', timezone: 'UTC' });
    render(dateSection());
    const field = screen.getByLabelText('Hours in one day of a record');
    await userEvent.clear(field); await userEvent.type(field, '7,5');
    expect(s.saveHours).not.toHaveBeenCalled();
    await userEvent.click(saveBar());
    await waitFor(() => expect(s.saveHours).toHaveBeenCalledWith('7.5'));
    expect(s.refreshReads).toHaveBeenCalled();
  });
  it.each(['0', '25', '7.123', 'eight', ''])('holds the save while the hours read "%s"', async (text) => {
    render(dateSection());
    const field = screen.getByLabelText('Hours in one day of a record');
    await userEvent.clear(field); if (text) await userEvent.type(field, text);
    expect(screen.getByText('Enter more than 0 and at most 24 hours, with at most 2 decimals.')).toBeTruthy();
    expect(saveBar()).toBeDisabled();
  });
  it('keeps the typed hours and says why when the save is refused', async () => {
    s.saveHours.mockRejectedValue(Object.assign(new Error('not authorized'), { code: '42501' }));
    render(dateSection());
    const field = screen.getByLabelText('Hours in one day of a record');
    await userEvent.clear(field); await userEvent.type(field, '7');
    await userEvent.click(saveBar());
    await waitFor(() => expect(document.querySelector('#non-working-dates [role="alert"]')).not.toBeNull());
    expect(field).toHaveValue('7');
  });
  it('shows no weekday and no count as a guess while a read failed', async () => {
    s.settings = undefined; s.settingsError = true; s.hours = undefined; s.hoursError = true;
    render(dateSection());
    expect(screen.queryByRole('button', { name: 'Mon' })).toBeNull();
    expect(screen.queryByLabelText('Hours in one day of a record')).toBeNull();
    expect(screen.getByText('The working days could not be loaded.')).toBeTruthy();
    expect(screen.getByText('The hours could not be loaded.')).toBeTruthy();
  });
});
