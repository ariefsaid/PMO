/** #3563: a billing target keeps its own currency exactly through any edit; a first target takes the organisation's once resolved. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const h = vi.hoisted(() => ({
  mutate: vi.fn(),
  org: { data: { currency: 'IDR', timezone: 'UTC' } as { currency: string; timezone: string } | undefined, isPlaceholderData: false, isError: false, refetch: vi.fn() },
}));
vi.mock('@/src/hooks/useOrgFxContext', () => ({ useOrgFxContext: () => h.org }));
vi.mock('@/src/hooks/useBillingPlan', () => ({ useSaveBillingPlanSettings: () => ({ mutate: h.mutate, isPending: false }) }));
import { BillingPlanSettingsModal } from '../BillingPlanSettingsModal';
import type { PlanSettings } from '@/src/lib/db/billingPlan';

const base: PlanSettings = { monthlyTarget: null, targetCurrency: null, reminderOn: false, monthTargets: [], doneNotClaimedAfterDays: null } as PlanSettings;
const open = (settings: PlanSettings) => render(<BillingPlanSettingsModal settings={settings} month="2026-12" onClose={vi.fn()} />);
const save = () => fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Save settings' }));

beforeEach(() => { h.mutate.mockReset(); h.org = { data: { currency: 'IDR', timezone: 'UTC' }, isPlaceholderData: false, isError: false, refetch: vi.fn() }; });

describe('billing target currency', () => {
  it('a reminder-only edit of a foreign target sends the exact amount and currency back, not the organisation default', () => {
    open({ ...base, monthlyTarget: 1250.125, targetCurrency: 'KWD' });
    expect(screen.queryByRole('textbox', { name: 'Currency' })).not.toBeInTheDocument();
    expect(screen.getAllByText('KWD')).toHaveLength(2); // beside the default target and the month target
    fireEvent.click(screen.getByRole('switch'));
    save();
    expect(h.mutate.mock.calls[0][0]).toMatchObject({ monthlyTarget: 1250.125, targetCurrency: 'KWD', reminderOn: true });
  });
  it('an organisation target with no project takes the resolved organisation currency', async () => {
    open(base);
    await userEvent.type(screen.getByRole('textbox', { name: /Default monthly target/ }), '5000000');
    save();
    expect(h.mutate.mock.calls[0][0]).toMatchObject({ monthlyTarget: 5000000, targetCurrency: 'IDR' });
  });
  it('while the organisation currency is unresolved a new target is not saved, and a reminder change still is', async () => {
    h.org = { ...h.org, data: undefined };
    open(base);
    await userEvent.type(screen.getByRole('textbox', { name: /Default monthly target/ }), '5000000');
    save();
    expect(h.mutate).not.toHaveBeenCalled();
    expect(await screen.findByText(/not loaded yet/)).toBeInTheDocument();
    await userEvent.clear(screen.getByRole('textbox', { name: /Default monthly target/ }));
    fireEvent.click(screen.getByRole('switch'));
    save();
    expect(h.mutate.mock.calls[0][0]).toMatchObject({ monthlyTarget: null, targetCurrency: null, reminderOn: true });
  });
  it('an invalid amount is refused and nothing is sent', async () => {
    open(base);
    await userEvent.type(screen.getByRole('textbox', { name: /Default monthly target/ }), '-5');
    save();
    expect(h.mutate).not.toHaveBeenCalled();
  });
});
