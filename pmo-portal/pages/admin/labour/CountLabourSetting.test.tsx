import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const h = vi.hoisted(() => ({ repo: { state: vi.fn(), effect: vi.fn(), doubleCheck: vi.fn(), apply: vi.fn() } }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'org1', role: 'Finance' } }) }));
vi.mock('@/src/lib/repositories/labourInProjectCost', () => ({ labourInProjectCostRepository: h.repo }));
import CountLabourSetting from './CountLabourSetting';
import { COUNTED, OFF, expectAddress, renderAt, resetRepo } from './countLabour.test-helpers';

beforeEach(() => resetRepo(h.repo));
const setup = (canManage = true, locale: 'en' | 'id' = 'en') => { renderAt('?tab=settings', <CountLabourSetting canManage={canManage} />, locale); return userEvent.setup(); };

describe('the setting "Count labour in project cost" (REQ-13 to REQ-16)', () => {
  it('not counted: says so in a word, without a switch, and opens the effect page with the start date', async () => {
    const user = setup();
    expect(await screen.findByText('Not counted yet')).toBeVisible();
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.queryByRole('checkbox')).toBeNull();
    await user.type(screen.getByLabelText(/Count hours from/), '1 Oct 2026');
    await user.click(screen.getByRole('button', { name: 'See the effect on projects' }));
    expectAddress('/administration/labour-cost?tab=settings&count=change&count-from=2026-10-01');
    expect(h.repo.apply).not.toHaveBeenCalled();
  });

  it('asks for the start date before it opens the effect page', async () => {
    const user = setup();
    await user.click(await screen.findByRole('button', { name: 'See the effect on projects' }));
    expect(screen.getByLabelText(/Count hours from/)).toBeInvalid();
    expect(screen.getByText('Choose a start date')).toBeVisible();
    expectAddress('/administration/labour-cost?tab=settings');
  });

  it('counted: shows since when, who set it, and the two next steps', async () => {
    h.repo.state.mockResolvedValue(COUNTED);
    const user = setup();
    expect(await screen.findByText(/^Counted since 1 Oct/)).toBeVisible();
    expect(screen.getByText(/^Dewi Lestari, 2 Dec/)).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Change date' }));
    expectAddress('/administration/labour-cost?tab=settings&count=change&count-from=2026-10-01');
    await user.click(screen.getByRole('button', { name: 'Stop counting' }));
    expectAddress('/administration/labour-cost?tab=settings&count=stop');
  });

  it.each([
    ['ledger', /Salaries already come from the accounting system/],
    ['money_off', 'Turn on cost in money first.'],
  ])('%s: says "Not counted" and why, without a date or a button', async (state, reason) => {
    h.repo.state.mockResolvedValue({ ...OFF, state });
    setup();
    expect(await screen.findByText('Not counted')).toBeVisible();
    expect(screen.getByText(reason)).toBeVisible();
    expect(screen.queryByLabelText(/Count hours from/)).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it.each([['off', OFF, 'Not counted yet'], ['counted', COUNTED, /^Counted since 1 Oct/]])('an Executive reads the state %s without a date or a button', async (_state, answer, word) => {
    h.repo.state.mockResolvedValue(answer);
    setup(false);
    expect(await screen.findByText(word)).toBeVisible();
    expect(screen.queryByLabelText(/Count hours from/)).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('a failed read says so and can be tried again. It never reads as "not counted"', async () => {
    h.repo.state.mockRejectedValueOnce(new Error('down'));
    const user = setup();
    const retry = await screen.findByRole('button', { name: 'Try again' });
    expect(screen.queryByText(/Not counted/)).toBeNull();
    await user.click(retry);
    expect(await screen.findByText('Not counted yet')).toBeVisible();
  });

  it('reads in Indonesian', async () => {
    setup(true, 'id');
    expect(await screen.findByText('Belum dihitung')).toBeVisible();
    expect(screen.getByText('Hitung tenaga kerja dalam biaya proyek')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Lihat pengaruh ke proyek' })).toBeVisible();
  });
});
