import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const h = vi.hoisted(() => ({ repo: { state: vi.fn(), effect: vi.fn(), doubleCheck: vi.fn(), apply: vi.fn() } }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'org1', role: 'Finance' } }) }));
vi.mock('@/src/lib/repositories/labourInProjectCost', () => ({ labourInProjectCostRepository: h.repo }));
import CountLabourEffect from './CountLabourEffect';
import { COUNTED, OFF, PROJECTS, RECORDS, expectAddress, findNotice, renderAt, resetRepo } from './countLabour.test-helpers';

beforeEach(() => resetRepo(h.repo));
const START = '?tab=settings&count=change&count-from=2026-10-01';
const setup = (search = START, { canManage = true, locale = 'en' as 'en' | 'id' } = {}) => { renderAt(search, <CountLabourEffect canManage={canManage} />, locale); return userEvent.setup(); };
const projects = () => screen.getByRole('table', { name: 'Effect on each project' });
const rowOf = (name: string) => within(projects()).getByText(name).closest('tr')!;
const figures = () => screen.getByTestId('list-figure-band');
const stopNumbers = PROJECTS.map((p) => ({ ...p, labour: p.labour && `-${p.labour}` }));
const never = () => new Promise<never>(() => {});

describe('the effect page before somebody starts counting (REQ-16)', () => {
  it('shows totals in one currency, and leaves a project in another currency out of them', async () => {
    setup();
    await screen.findByRole('button', { name: 'Count labour in 4 projects' });
    expect(h.repo.effect).toHaveBeenCalledWith({ mode: 'on', from: '2026-10-01', moneyOff: false });
    expect(figures()).toHaveTextContent(/5,298,350,000/); // 2,486.3 + 742.1 + 864.2 + 1,205.75 million
    expect(figures()).toHaveTextContent(/\+IDR\s652,670,000/);
    expect(figures()).toHaveTextContent(/5,951,020,000/);
    expect(figures()).toHaveTextContent('4 projects in IDR');
    expect(figures()).toHaveTextContent('1 project over budget');
    expect(rowOf('Fasilitas Ekspor')).toHaveTextContent(/USD\s48,200/);
    expect(rowOf('Fasilitas Ekspor')).toHaveTextContent('Unknown');
  });

  it('puts projects over budget first, then the largest change, then the unknown ones', async () => {
    setup();
    await screen.findByRole('button', { name: 'Count labour in 4 projects' });
    const names = within(projects()).getAllByRole('row').slice(1).map((row) => PROJECTS.find((p) => row.textContent!.includes(p.name))?.name);
    expect(names).toEqual(['Bengkel Barat', 'Pabrik Timur', 'Gudang Selatan', 'Tangki Air', 'Fasilitas Ekspor']);
  });

  it('shows cost now and after, budget left, hours without a rate and the closed mark of each project', async () => {
    setup();
    await screen.findByRole('button', { name: 'Count labour in 4 projects' });
    const row = rowOf('Bengkel Barat');
    for (const amount of [/864,200,000/, /\+IDR\s131,480,000/, /995,680,000/, /−IDR\s15,680,000/]) expect(row).toHaveTextContent(amount);
    expect(row).toHaveTextContent('24 hours');
    expect(rowOf('Tangki Air')).toHaveTextContent('Closed');
    expect(row).not.toHaveTextContent('Closed');
  });

  it('marks an archived project, and says "No budget" where there is none', async () => {
    h.repo.effect.mockResolvedValue({ currency: 'IDR', fingerprint: 'f1', projects: [{ ...PROJECTS[0], archived: true, leftAfter: null }] });
    setup();
    expect(await screen.findByRole('button', { name: 'Count labour in 1 project' })).toBeEnabled();
    expect(rowOf('Pabrik Timur')).toHaveTextContent('Archived');
    expect(rowOf('Pabrik Timur')).toHaveTextContent('No budget');
    expect(rowOf('Pabrik Timur')).toHaveTextContent(/2,898,950,000/);
  });

  it('a total with an unknown part is unknown, never a smaller figure', async () => {
    h.repo.effect.mockResolvedValue({ currency: 'IDR', fingerprint: 'f1', projects: [PROJECTS[0], { ...PROJECTS[1], costNow: null, costAfter: null, leftAfter: null }] });
    setup();
    await screen.findByRole('button', { name: 'Count labour in 2 projects' });
    expect(within(figures()).getAllByText('Unknown')).toHaveLength(2);
    expect(figures()).not.toHaveTextContent(/2,486,300,000/);
  });

  it('says once that less budget is left and that a higher approver may be needed', async () => {
    setup();
    expect(await screen.findAllByText('Less budget is left')).toHaveLength(1);
    expect(screen.getByText('The next purchase may need a higher approver.')).toBeVisible();
  });
});

describe('records that may be the same salaries (REQ-17)', () => {
  it('lists each record with a link, and does not block the save', async () => {
    setup();
    const table = await screen.findByRole('table', { name: 'Check: maybe the same salaries' });
    expect(within(table).getByText(/CV Karya Abadi · Purchase paid 24 Oct/)).toBeVisible();
    expect(within(table).getByText(/Claim paid 7 Nov/)).toBeVisible();
    expect(within(table).getByRole('link', { name: 'Open Upah borongan' })).toHaveAttribute('href', '/procurement/b1');
    expect(within(table).getByRole('link', { name: 'Open Upah harian' })).toHaveAttribute('href', '/expenses/c1');
    expect(screen.getByText(/2 records, IDR\s42,700,000/)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Count labour in 4 projects' })).toBeEnabled();
  });

  it.each([['en', 'Counted with its purchase'], ['id', 'Dihitung bersama pembeliannya']] as const)('says why a claim adds nothing beside its purchase (%s)', async (locale, words) => {
    h.repo.doubleCheck.mockResolvedValue({ ...RECORDS, rows: [RECORDS.rows[0], { ...RECORDS.rows[1], amount: '0.00', countedWithPurchase: true }] });
    setup(undefined, { locale });
    const claim = (await screen.findByRole('link', { name: /Upah harian/ })).closest('tr')!;
    expect(claim).toHaveTextContent(words);
    expect(claim).toHaveTextContent('—');
    expect(claim).not.toHaveTextContent(/IDR\s0/);
    expect(screen.getByRole('link', { name: /Upah borongan/ }).closest('tr')).not.toHaveTextContent(words);
  });

  it('says how many records the list leaves out', async () => {
    h.repo.doubleCheck.mockResolvedValue({ ...RECORDS, count: 250 });
    setup();
    expect(await screen.findByText('250 records, IDR 42,700,000', { normalizer: (text) => text.replace(/\s/g, ' ') })).toBeVisible();
    expect(screen.getByText('The list shows the first 2 of 250 records.')).toBeVisible();
  });

  it('says in one line that there is nothing to check', async () => {
    h.repo.doubleCheck.mockResolvedValue({ count: 0, total: '0.00', rows: [] });
    setup();
    expect(await screen.findByText(/^No paid purchases or claims in Labor since 1 Oct/)).toBeVisible();
    expect(screen.queryByRole('table', { name: 'Check: maybe the same salaries' })).toBeNull();
  });
});

describe('the start date on the effect page (REQ-14)', () => {
  it('a new date gives new figures, and the new totals are announced once', async () => {
    const user = setup();
    await screen.findByRole('button', { name: 'Count labour in 4 projects' });
    const live = screen.getByTestId('count-labour-announcement');
    expect(live).toHaveAttribute('role', 'status');
    expect(live).toBeEmptyDOMElement();
    h.repo.effect.mockResolvedValue({ currency: 'IDR', fingerprint: 'f2', projects: [PROJECTS[1]] });
    const date = screen.getByLabelText(/Count hours from/);
    await user.clear(date);
    await user.type(date, '1 Nov 2026{Enter}');
    expect(await screen.findByRole('button', { name: 'Count labour in 1 project' })).toBeEnabled();
    expect(h.repo.effect).toHaveBeenLastCalledWith({ mode: 'on', from: '2026-11-01', moneyOff: false });
    expectAddress('/administration/labour-cost?tab=settings&count=change&count-from=2026-11-01');
    expect(live).toHaveTextContent(/Project cost after: IDR\s754,400,000\. Labour: \+IDR\s12,300,000\./);
  });

  it('without a date the confirm button is inactive and the bar says why', async () => {
    setup('?count=change');
    const confirm = await screen.findByRole('button', { name: 'Count labour in project cost' });
    await waitFor(() => expect(confirm).toHaveAccessibleDescription('Choose a start date'));
    expect(confirm).toBeDisabled();
    expect(h.repo.effect).not.toHaveBeenCalled();
  });

  it('moving the date asks for a date that is different', async () => {
    h.repo.state.mockResolvedValue(COUNTED);
    setup();
    const confirm = await screen.findByRole('button', { name: /^Change the date/ });
    await waitFor(() => expect(confirm).toHaveAccessibleDescription('Choose a different start date'));
    expect(confirm).toBeDisabled();
  });

  it('moving the date to a later day shows the smaller cost, without the notice about less budget', async () => {
    h.repo.state.mockResolvedValue(COUNTED);
    h.repo.effect.mockResolvedValue({ currency: 'IDR', fingerprint: 'f1', projects: stopNumbers });
    setup('?count=change&count-from=2026-11-01');
    expect(await screen.findByRole('button', { name: 'Change the date in 4 projects' })).toBeEnabled();
    expect(h.repo.effect).toHaveBeenCalledWith({ mode: 'move', from: '2026-11-01', moneyOff: false });
    expect(figures()).toHaveTextContent(/−IDR\s652,670,000/);
    expect(screen.queryByText('Less budget is left')).toBeNull();
  });
});

describe('states of the page', () => {
  it('loading: the frame stands with grey shapes, and the inactive button has its reason', async () => {
    h.repo.effect.mockImplementation(never);
    setup();
    await waitFor(() => expect(h.repo.effect).toHaveBeenCalled());
    expect(within(figures()).getAllByTestId('stat-skeleton')).toHaveLength(3);
    const confirm = screen.getByRole('button', { name: 'Count labour in project cost' });
    expect(confirm).toBeDisabled();
    expect(confirm).toHaveAccessibleDescription('The figures are being calculated');
  });

  it('no priced hours: says so, and the confirm button stays active', async () => {
    h.repo.effect.mockResolvedValue({ currency: 'IDR', fingerprint: 'f1', projects: [] });
    setup();
    expect(await screen.findByText(/^No hours with a price since 1 Oct/)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Count labour in project cost' })).toBeEnabled();
  });

  it('does not say that there are no priced hours when a project in another currency has some', async () => {
    h.repo.effect.mockResolvedValue({ currency: 'IDR', fingerprint: 'f1', projects: PROJECTS.filter((p) => p.labour === null) });
    setup();
    expect(await screen.findByText('Fasilitas Ekspor')).toBeVisible();
    expect(screen.queryByText(/^No hours with a price/)).toBeNull();
  });

  it('read failed: shows no figure at all, and can be tried again', async () => {
    h.repo.effect.mockRejectedValueOnce(new Error('down'));
    const user = setup();
    const retry = await screen.findByRole('button', { name: 'Try again' });
    expect(screen.queryByTestId('list-figure-band')).toBeNull();
    expect(screen.getByRole('button', { name: 'Count labour in project cost' })).toHaveAccessibleDescription('The figures could not be read');
    await user.click(retry);
    expect(await screen.findByRole('button', { name: 'Count labour in 4 projects' })).toBeEnabled();
  });

  it('records that cannot be read fail the page too, so nobody confirms without them', async () => {
    h.repo.doubleCheck.mockRejectedValue(new Error('down'));
    setup();
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Count labour in project cost' })).toBeDisabled();
  });

  it.each([['ledger', /Salaries already come from the accounting system/], ['money_off', 'Turn on cost in money first.']])('%s: shows the state and the reason, and reads no figures', async (state, reason) => {
    h.repo.state.mockResolvedValue({ ...OFF, state });
    setup();
    expect(await screen.findByText(reason)).toBeVisible();
    expect(screen.queryByTestId('form-bar')).toBeNull();
    expect(h.repo.effect).not.toHaveBeenCalled();
  });

  it('an Executive with a direct link reads the state only', async () => {
    setup(START, { canManage: false });
    expect(await screen.findByText('Not counted yet')).toBeVisible();
    expect(screen.queryByTestId('form-bar')).toBeNull();
    expect(h.repo.effect).not.toHaveBeenCalled();
  });
});

describe('confirm', () => {
  it('saves the figures that were shown and goes back to the setting', async () => {
    const user = setup();
    await user.click(await screen.findByRole('button', { name: 'Count labour in 4 projects' }));
    await waitFor(() => expectAddress('/administration/labour-cost?tab=settings'));
    expect(h.repo.apply).toHaveBeenCalledWith({ mode: 'on', from: '2026-10-01', moneyOff: false, fingerprint: 'f1' });
    expect(h.repo.effect).toHaveBeenCalledTimes(1);
  });

  it('Cancel and the breadcrumb go back without a save', async () => {
    const user = setup();
    await user.click(await screen.findByRole('button', { name: 'Cancel' }));
    expectAddress('/administration/labour-cost?tab=settings');
    expect(screen.getByRole('button', { name: 'Labour cost' })).toBeVisible();
    expect(h.repo.apply).not.toHaveBeenCalled();
  });

  it('the figures changed: nothing is saved, and a new look comes first', async () => {
    h.repo.apply.mockRejectedValueOnce({ code: '40001', message: 'LCM_EFFECT_CHANGED: changed' });
    const user = setup();
    await user.click(await screen.findByRole('button', { name: 'Count labour in 4 projects' }));
    const notice = await findNotice('Not saved. The figures changed');
    expect(notice).toHaveFocus();
    expect(screen.getByRole('button', { name: /^Count labour in/ })).toHaveAccessibleDescription('Calculate the figures again first');
    h.repo.effect.mockResolvedValue({ currency: 'IDR', fingerprint: 'f2', projects: [PROJECTS[0]] });
    await user.click(within(notice).getByRole('button', { name: 'Calculate again' }));
    await user.click(await screen.findByRole('button', { name: 'Count labour in 1 project' }));
    await waitFor(() => expect(h.repo.apply).toHaveBeenLastCalledWith(expect.objectContaining({ fingerprint: 'f2' })));
  });

  it('connection lost: the save is not confirmed, and "Save again" sends the same figures', async () => {
    h.repo.apply.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    const user = setup();
    await user.click(await screen.findByRole('button', { name: 'Count labour in 4 projects' }));
    const notice = await findNotice('The save is not confirmed');
    expect(notice).toHaveFocus();
    await user.click(within(notice).getByRole('button', { name: 'Save again' }));
    await waitFor(() => expectAddress('/administration/labour-cost?tab=settings'));
    expect(h.repo.apply).toHaveBeenCalledTimes(2);
    expect(h.repo.apply).toHaveBeenLastCalledWith({ mode: 'on', from: '2026-10-01', moneyOff: false, fingerprint: 'f1' });
  });

  it('another refusal shows its reason', async () => {
    h.repo.apply.mockRejectedValueOnce({ code: '42501', message: 'permission denied for function labour_count_apply' });
    const user = setup();
    await user.click(await screen.findByRole('button', { name: 'Count labour in 4 projects' }));
    expect(await findNotice('The setting is not saved')).not.toHaveTextContent('permission denied');
  });
});

describe('stop counting', () => {
  beforeEach(() => {
    h.repo.state.mockResolvedValue(COUNTED);
    h.repo.effect.mockResolvedValue({ currency: 'IDR', fingerprint: 'f1', projects: stopNumbers });
  });

  it('shows the same page without a date, without records to check and without the notice about less budget', async () => {
    const user = setup('?count=stop');
    const confirm = await screen.findByRole('button', { name: 'Stop counting in 4 projects' });
    expect(screen.queryByLabelText(/Count hours from/)).toBeNull();
    expect(screen.queryByText('Less budget is left')).toBeNull();
    expect(screen.queryByText(/maybe the same salaries/)).toBeNull();
    expect(h.repo.doubleCheck).not.toHaveBeenCalled();
    await user.click(confirm);
    await waitFor(() => expect(h.repo.apply).toHaveBeenCalledWith({ mode: 'off', from: '2026-10-01', moneyOff: false, fingerprint: 'f1' }));
  });

  it('turning cost in money off says so and saves both together', async () => {
    const user = setup('?count=stop&count-money=off');
    const confirm = await screen.findByRole('button', { name: 'Stop counting in 4 projects' });
    expect(screen.getByText('Cost in money is turned off too')).toBeVisible();
    await user.click(confirm);
    await waitFor(() => expect(h.repo.apply).toHaveBeenCalledWith({ mode: 'off', from: '2026-10-01', moneyOff: true, fingerprint: 'f1' }));
  });

  it('shows the state when somebody else already stopped', async () => {
    h.repo.state.mockResolvedValue(OFF);
    setup('?count=stop');
    expect(await screen.findByText('Not counted yet')).toBeVisible();
    expect(h.repo.effect).not.toHaveBeenCalled();
  });
});

it('reads in Indonesian', async () => {
  setup(START, { locale: 'id' });
  expect(await screen.findByRole('button', { name: 'Hitung tenaga kerja di 4 proyek' })).toBeEnabled();
  for (const text of ['Sisa anggaran berkurang', 'Periksa: mungkin gaji yang sama', 'Pengaruh ke setiap proyek', 'Belum ada yang berubah']) expect(screen.getByText(text)).toBeVisible();
  expect(screen.getByRole('columnheader', { name: 'Sisa anggaran sesudah' })).toBeVisible();
});
