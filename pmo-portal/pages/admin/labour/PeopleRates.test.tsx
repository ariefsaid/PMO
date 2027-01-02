import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { BahasaProvider } from '@/test/bahasa';
import type { LabourPersonRate, LabourPersonRates, LabourRatePerson } from '@/src/lib/db/labourCost';

const repo = vi.hoisted(() => ({
  enabled: vi.fn(), classes: vi.fn(), rates: vi.fn(), assignments: vi.fn(), people: vi.fn(), personRates: vi.fn(),
  setEnabled: vi.fn(), savePersonRate: vi.fn(), applyInterval: vi.fn(), saveRate: vi.fn(),
}));
const h = vi.hoisted(() => ({ role: 'Finance' }));
vi.mock('@/src/lib/repositories/labourCost', () => ({ labourCostRepository: repo }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { org_id: 'org-1' } }) }));
vi.mock('@/src/hooks/useOrgId', () => ({ useOrgId: () => 'org-1' }));
vi.mock('@/src/auth/usePermission', async () => {
  const { can } = await vi.importActual<typeof import('@/src/auth/policy')>('@/src/auth/policy');
  const may = (action: never, entity: never) => can(action, entity, { realRole: h.role } as never);
  return { usePermission: () => may, CanWrite: ({ action, entity, children }: { action: never; entity: never; children: React.ReactNode }) => (may(action, entity) ? <>{children}</> : null) };
});
vi.mock('@/src/hooks/useUsers', () => ({ useUsers: () => ({ data: [{ id: 'u9', full_name: 'Lena Login', email: 'lena@example.test', role: 'Engineer' }], isError: false, refetch: vi.fn() }) }));
vi.mock('@/src/hooks/useOrgToday', () => ({ useOrgToday: () => '2026-12-01' }));
vi.mock('@/src/hooks/useOrgCurrency', () => ({ useOrgCurrencyState: () => ({ currency: 'IDR', isResolved: true, isError: false }) }));
import LabourCost from './LabourCost';

const person = (id: string, name: string, over: Partial<LabourRatePerson> = {}): LabourRatePerson => ({
  workerId: id, profileId: null, name, code: `K-${id}`, hasLogin: false, active: true, classId: 'c1', version: `v-${id}`, rate: null,
  unpricedHours: '0.00', unpricedFrom: null, unpricedTo: null, unpricedUntil: null, ...over,
});
const own = { id: 'r1', source: 'own' as const, amount: '38000.00', basis: 'hourly' as const, classId: 'c1', roleKey: null, effectiveFrom: '2026-12-01' };
const adi = person('w1', 'Adi', { rate: own });
const sari = person('w2', 'Sari', { classId: null, unpricedHours: '40.00', unpricedFrom: '2026-11-10', unpricedTo: '2026-11-20' });
const budi = person('w3', 'Budi', { unpricedHours: '56.00', unpricedFrom: '2026-11-03', unpricedTo: '2026-11-25' });
const citra = person('w4', 'Citra', { hasLogin: true, profileId: 'u4', rate: { ...own, id: 'r2', source: 'class' } });
const rateOf = (over: Partial<LabourPersonRate>): LabourPersonRate => ({
  id: 'r1', source: 'own', subjectKind: 'person', personId: null, workerId: 'w1', roleKey: null, classId: 'c1', basis: 'hourly', amount: '38000.00',
  overtimeMultiplier: '1.50', dayHours: '8.00', monthHours: '173.00', effectiveFrom: '2026-12-01', effectiveTo: null, pricedHours: '0', pricedUntil: null, ...over,
});
const panel = (who: LabourRatePerson, rates: LabourPersonRate[] = []): LabourPersonRates => ({ person: { ...who, email: null }, rates, changes: [] });
const list = (people: LabourRatePerson[]) => {
  const waiting = people.filter((p) => Number(p.unpricedHours) > 0);
  return { asOf: '2026-12-01', unpricedPeople: waiting.length, unpricedHours: String(waiting.reduce((n, p) => n + Number(p.unpricedHours), 0)), people };
};
const refusal = (code: string, details: Record<string, string> = {}, sqlstate = '23514') => Object.assign(new Error(`${code}: refused`), { code: sqlstate, details: JSON.stringify(details) });

const open = (entry = '/', locale?: 'id') => {
  const page = <ToastProvider><LabourCost /></ToastProvider>;
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter initialEntries={[entry]}>
    {locale ? <BahasaProvider locale={locale} namespaces={['labourCost', 'administration']}>{page}</BahasaProvider> : page}</MemoryRouter></QueryClientProvider>);
  return userEvent.setup();
};
const names = () => screen.getAllByRole('rowheader').map((x) => x.textContent?.match(/Adi|Budi|Citra|Sari/)?.[0]).filter(Boolean);
const setRate = (name: string) => screen.findByRole('button', { name: `Set rate for ${name}` });

beforeEach(() => {
  vi.clearAllMocks();
  h.role = 'Finance';
  repo.enabled.mockResolvedValue(true);
  repo.classes.mockResolvedValue([{ id: 'c1', code: 'direct', name: 'Direct', archivedAt: null }]);
  repo.rates.mockResolvedValue([]);
  repo.assignments.mockResolvedValue([]);
  repo.people.mockResolvedValue(list([adi, sari, budi, citra]));
  repo.personRates.mockImplementation(async ({ workerId }: { workerId: string }) => panel([adi, sari, budi, citra].find((p) => p.workerId === workerId)!));
});
afterEach(cleanup);

describe("Labour cost: people's rates", () => {
  it('puts the longest hours without a rate first, then everybody else by name, and reads only the people, the switch and the classes', async () => {
    open();
    await setRate('Budi');
    expect(names()).toEqual(['Budi', 'Sari', 'Adi', 'Citra']);
    expect(screen.getByText('56 hours not priced yet')).toBeVisible();
    expect(screen.getByText('Class rate Direct')).toBeVisible();
    expect(screen.queryByText(/^Own rate$/)).toBeNull();
    expect(repo.rates).not.toHaveBeenCalled();
    expect(repo.assignments).not.toHaveBeenCalled();
    expect(repo.personRates).not.toHaveBeenCalled();
  });

  it('marks a person without a login in words and says nothing for a person with one', async () => {
    open();
    await setRate('Budi');
    expect(screen.getByText('K-w1 · No login')).toBeVisible();
    expect(screen.getByText('K-w4')).toBeVisible();
  });

  it('the finding line counts people and hours and sets the filter; a zero is not shown', async () => {
    const user = open();
    await user.click(await screen.findByRole('button', { name: '2 people have 96 hours without a rate' }));
    await waitFor(() => expect(names()).toHaveLength(2));
    cleanup();
    repo.people.mockResolvedValue(list([adi]));
    open();
    await screen.findByText('Adi');
    expect(screen.queryByText(/hours without a rate$/)).toBeNull();
  });

  it('a filter with no match offers Clear filters, and that brings everybody back', async () => {
    const user = open('/?q=nobody');
    await user.click(await screen.findByRole('button', { name: 'Clear filters' }));
    await waitFor(() => expect(names()).toHaveLength(4));
  });

  it('an empty list says so with the action, and a failed read offers another try', async () => {
    repo.people.mockResolvedValue(list([]));
    open();
    expect(await screen.findByText('No rates yet')).toBeVisible();
    expect(screen.getAllByRole('button', { name: 'Add rate' })).toHaveLength(1);
    cleanup();
    repo.people.mockRejectedValueOnce(new Error('offline')).mockResolvedValue(list([adi]));
    const user = open();
    expect(await screen.findByText('Rates could not be loaded')).toBeVisible();
    await user.click(screen.getByRole('button', { name: /Retry|Try again/ }));
    expect(await screen.findByText('Adi')).toBeVisible();
  });

  it('an Executive reads the rates, sees who can change them and gets no action', async () => {
    h.role = 'Executive';
    open();
    expect(await screen.findByText('Adi')).toBeVisible();
    expect(screen.getByText('Only Admin or Finance can change rates.')).toBeVisible();
    expect(screen.queryByRole('button', { name: /Set rate|Add rate/ })).toBeNull();
    expect(screen.queryByRole('columnheader', { name: 'Class' })).toBeNull();
  });

  it('stays on Settings after labour cost is turned on there; the other tabs then appear', async () => {
    repo.enabled.mockResolvedValue(false);
    repo.setEnabled.mockImplementation(async () => { repo.enabled.mockResolvedValue(true); });
    const user = open();
    await user.click(await screen.findByRole('checkbox', { name: 'Cost approved hours in money' }));
    await waitFor(() => expect(screen.getAllByRole('tab')).toHaveLength(4));
    expect(screen.getByRole('tab', { name: 'Settings' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('checkbox', { name: 'Cost approved hours in money' })).toBeChecked();
  });

  it('speaks Indonesian with the agreed words', async () => {
    open('/', 'id');
    expect(await screen.findByRole('button', { name: '2 orang punya 96 jam tanpa tarif' })).toBeVisible();
    expect(screen.getAllByRole('tab').map((x) => x.textContent)).toEqual(['Tarif orang', 'Tarif kelas dan peran', 'Daftar kelas', 'Pengaturan']);
    expect(screen.getByText('Sudah bertarif')).toBeVisible();
    expect(screen.getAllByText('Isi tarif')).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'Tambah tarif' })).toBeVisible();
  });
});

describe('Labour cost: the rate of one person', () => {
  it('fills in the first day without a rate, names the hours it covers, saves at once and moves focus to the next Set rate', async () => {
    repo.savePersonRate.mockImplementation(async () => { repo.people.mockResolvedValue(list([adi, sari, { ...budi, unpricedHours: '0', rate: own }, citra])); return { version: 'v2' }; });
    const user = open();
    await user.click(await setRate('Budi'));
    const form = within(await screen.findByRole('dialog', { name: 'New rate' }));
    expect(form.getByLabelText(/^Applies from/)).toHaveValue('3 Nov 2026');
    expect(form.getByText('Covers 56 hours without a rate')).toBeVisible();
    expect(form.getByText('No end date · Overtime ×1 · 8 hours a day')).toBeVisible();
    expect(form.queryByLabelText(/Overtime multiplier/)).toBeNull();
    await user.selectOptions(form.getByLabelText(/^Rate is/), 'monthly');
    expect(form.getByText(/173 hours a month/)).toBeVisible();
    await user.selectOptions(form.getByLabelText(/^Rate is/), 'hourly');
    await user.type(form.getByLabelText(/^Amount/), '38000');
    await user.click(form.getByRole('button', { name: 'Save rate' }));
    await waitFor(() => expect(repo.savePersonRate).toHaveBeenCalledTimes(1));
    expect(repo.savePersonRate.mock.calls[0].slice(0, 2)).toEqual([expect.objectContaining({ workerId: 'w3', personId: null, amount: '38000', basis: 'hourly', classId: 'c1', effectiveFrom: '2026-11-03', effectiveTo: null }), 'v-w3']);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.queryByRole('button', { name: 'Set rate for Budi' })).toBeNull();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Set rate for Sari' })).toHaveFocus());
  });

  it('ends a new rate before later hours that already have a price, and shows a fault in the end date', async () => {
    repo.people.mockResolvedValue(list([{ ...budi, unpricedUntil: '2026-11-15' }]));
    repo.savePersonRate.mockResolvedValue({ version: 'v2' });
    const user = open();
    await user.click(await setRate('Budi'));
    const form = within(await screen.findByRole('dialog', { name: 'New rate' }));
    expect(form.getByText(/^Until 15 Nov/)).toBeVisible();
    expect(form.queryByText(/^Covers/)).toBeNull();
    // A later start is another rate: it has no end date of its own.
    const from = form.getByLabelText(/^Applies from/);
    await user.clear(from); await user.type(from, '2026-11-16'); await user.tab();
    expect(form.getByText(/^No end date/)).toBeVisible();
    await user.click(form.getByRole('button', { name: 'Change' }));
    const to = form.getByLabelText(/^To/);
    await user.type(to, '2026-11-20'); await user.tab();
    await user.clear(from); await user.type(from, '2026-11-25'); await user.tab();
    await user.type(form.getByLabelText(/^Amount/), '38000');
    await user.click(form.getByRole('button', { name: 'Save rate' }));
    expect(to).toHaveAccessibleDescription(/.+/);
    expect(repo.savePersonRate).not.toHaveBeenCalled();
  });

  it('a refused date takes focus, names the first allowed date and takes it with one tap; the other fields stay', async () => {
    repo.savePersonRate.mockRejectedValueOnce(refusal('LCM_RATE_LOCKED', { priced_until: '2026-11-23', first_allowed: '2026-11-24' })).mockResolvedValue({ version: 'v2' });
    const user = open();
    await user.click(await setRate('Budi'));
    const form = within(await screen.findByRole('dialog', { name: 'New rate' }));
    await user.type(form.getByLabelText(/^Amount/), '41000');
    await user.click(form.getByRole('button', { name: 'Save rate' }));
    const from = form.getByLabelText(/^Applies from/);
    await waitFor(() => expect(from).toHaveAccessibleDescription(/already have a price\. Earliest .*24/));
    await waitFor(() => expect(from).toHaveFocus());
    await user.click(form.getByRole('button', { name: /^Use .*24/ }));
    expect(from).toHaveValue('24 Nov 2026');
    expect(form.getByLabelText(/^Amount/)).toHaveValue('41,000');
    expect(form.queryByText(/already have a price/)).toBeNull();
    await user.click(form.getByRole('button', { name: 'Save rate' }));
    await waitFor(() => expect(repo.savePersonRate).toHaveBeenLastCalledWith(expect.objectContaining({ effectiveFrom: '2026-11-24', amount: '41000' }), 'v-w3', undefined));
  });

  it('keeps the fields when somebody else changed the rates, and comes back to them from the newest rate', async () => {
    repo.savePersonRate.mockImplementationOnce(async () => {
      repo.people.mockResolvedValue(list([adi, sari, { ...budi, version: 'v-new' }, citra]));
      throw refusal('LCM_RATES_CHANGED', {}, '40001');
    }).mockResolvedValue({ version: 'v3' });
    const user = open();
    await user.click(await setRate('Budi'));
    const form = within(await screen.findByRole('dialog', { name: 'New rate' }));
    await user.type(form.getByLabelText(/^Amount/), '41000');
    await user.click(form.getByRole('button', { name: 'Save rate' }));
    await user.click(await form.findByRole('button', { name: 'See the newest rate' }));
    const drawer = await screen.findByRole('dialog', { name: /Budi/ });
    expect(screen.queryByRole('dialog', { name: 'New rate' })).toBeNull();
    await user.click(await within(drawer).findByRole('button', { name: 'New rate' }));
    const again = within(await screen.findByRole('dialog', { name: 'New rate' }));
    expect(again.getByLabelText(/^Amount/)).toHaveValue('41,000');
    await user.click(again.getByRole('button', { name: 'Save rate' }));
    await waitFor(() => expect(repo.savePersonRate).toHaveBeenLastCalledWith(expect.anything(), 'v-new', undefined));
  });

  it("Add rate asks first for a person, a class or a role, and offers the people of the list and logins outside it", async () => {
    const user = open();
    await setRate('Budi');
    await user.click(screen.getByRole('button', { name: 'Add rate' }));
    const form = within(await screen.findByRole('dialog', { name: 'Add rate' }));
    expect(form.queryByLabelText(/^Amount/)).toBeNull();
    await user.selectOptions(form.getByLabelText(/^Applies to/), 'person');
    await user.click(form.getByRole('combobox', { name: /Person/ }));
    const budiOption = await screen.findByRole('option', { name: /Budi/ });
    expect(budiOption).toHaveTextContent('No login');
    expect(screen.getByRole('option', { name: /Lena Login/ })).toHaveTextContent('lena@example.test');
    await user.click(budiOption);
    expect(form.getByLabelText(/^Applies from/)).toHaveValue('3 Nov 2026');
  });
});

describe('Labour cost: the panel of one person', () => {
  const rates = [rateOf({ id: 'r3', effectiveFrom: '2026-12-01' }), rateOf({ id: 'r2', effectiveFrom: '2026-03-01', effectiveTo: '2026-11-30', pricedHours: '1284', pricedUntil: '2026-11-23' }),
    rateOf({ id: 'r1', source: 'class', subjectKind: 'class', workerId: null, effectiveFrom: '2026-01-01', effectiveTo: '2026-02-28', pricedHours: '304' })];
  const show = async () => {
    repo.personRates.mockResolvedValue({ ...panel({ ...adi, rate: { ...own, id: 'r3' } }, rates), changes: [{ at: '2026-11-27T07:05:00Z', actor: 'Tono', kind: 'rate_imported', effectiveFrom: '2026-12-01', effectiveTo: null }] });
    const user = open('/?person=w1');
    const history = await screen.findByTestId('labour-rate-history');
    return { user, rows: within(history).getAllByRole('listitem') };
  };

  it('shows the rate of today, the hours each rate priced, the named class rate and who changed them without an amount', async () => {
    const { rows } = await show();
    expect(screen.getByText('×1.5 after 8 hours a day')).toBeVisible();
    expect(within(rows[0]).getByText('Not used yet')).toBeVisible();
    expect(within(rows[1]).getByText('Used for 1,284 hours')).toBeVisible();
    expect(within(rows[2]).getByText('Class rate Direct, 304 hours')).toBeVisible();
    expect(within(rows[2]).queryByRole('button')).toBeNull();
    const change = within(screen.getByTestId('labour-rate-changes')).getByRole('listitem');
    expect(change).toHaveTextContent('Tono added a rate by import');
    expect(change).not.toHaveTextContent('38');
  });

  it('a rate without priced hours can be edited, ended and archived; one with priced hours can only be ended, with the reason', async () => {
    const { user, rows } = await show();
    await user.click(within(rows[0]).getByRole('button'));
    expect((await screen.findAllByRole('menuitem')).map((x) => x.textContent)).toEqual(['Edit', 'End', 'Archive']);
    await user.keyboard('{Escape}');
    await user.click(within(rows[1]).getByRole('button'));
    await waitFor(() => expect(screen.getAllByRole('menuitem').map((x) => x.textContent)).toEqual(['End']));
    expect(screen.getByText('Edit and archive are not possible. This rate already priced 1,284 hours.')).toBeVisible();
  });

  it('refuses an end date before the last priced hour and sends nothing', async () => {
    const { user, rows } = await show();
    await user.click(within(rows[1]).getByRole('button'));
    await user.click(await screen.findByRole('menuitem', { name: 'End' }));
    const day = await screen.findByLabelText(/Last day of this rate/);
    await user.type(day, '2026-11-22');
    await user.click(within(screen.getByRole('dialog', { name: 'End this rate' })).getByRole('button', { name: 'End' }));
    expect(day).toHaveAccessibleDescription(/Choose a date on or after/);
    expect(repo.applyInterval).not.toHaveBeenCalled();
  });

  it('edits a rate in the same form with its values and sends which rate it is', async () => {
    repo.savePersonRate.mockResolvedValue({ version: 'v2' });
    const { user, rows } = await show();
    await user.click(within(rows[0]).getByRole('button'));
    await user.click(await screen.findByRole('menuitem', { name: 'Edit' }));
    const form = within(await screen.findByRole('dialog', { name: 'Edit rate' }));
    expect(form.getByText('No end date · Overtime ×1.5 · 8 hours a day')).toBeVisible();
    await user.clear(form.getByLabelText(/^Amount/));
    await user.type(form.getByLabelText(/^Amount/), '39000');
    await user.click(form.getByRole('button', { name: 'Save rate' }));
    await waitFor(() => expect(repo.savePersonRate).toHaveBeenCalledWith(expect.objectContaining({ amount: '39000', overtimeMultiplier: '1.5' }), 'v-w1', 'r3'));
  });

  it('a person who got a login reads that the same rate stays', async () => {
    repo.personRates.mockResolvedValue({ ...panel({ ...adi, hasLogin: true, profileId: 'u1' }, [rateOf({})]), person: { ...adi, hasLogin: true, profileId: 'u1', email: 'adi@example.test' } });
    open('/?person=w1');
    expect(await screen.findByText('Attendance and timesheets both use this rate.')).toBeVisible();
    expect(screen.getByText(/adi@example\.test/)).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Change class' })).toBeNull();
  });
});
