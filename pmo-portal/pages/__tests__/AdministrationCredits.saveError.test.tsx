/**
 * AC-ERR-001 (#559): a REJECTED save leaves persistent evidence inside the dialog.
 *
 * ⛔ WHY THIS TEST REJECTS THE MUTATION INSTEAD OF JUST RENDERING THE FORM. The issue's own
 * warning: "a test that renders the dialog and asserts the region exists will pass on a form that
 * never populates it." The region lives in the shared `EntityFormModal`, so it is present for
 * every consumer whether or not that consumer ever passes `submitError`. Only a real rejection
 * distinguishes a wired form from an unwired one.
 *
 * ⚑ AND IT ASSERTS SURVIVAL PAST THE TOAST. The defect being fixed is not "no feedback" — it is
 * feedback that EVAPORATES: the toast auto-dismisses after 4s, ~700px from where the user is
 * looking, after which the modal is indistinguishable from a pristine form with data in it, so
 * the user believes the save succeeded. A test that only checks the message appears would pass
 * against the old behaviour too.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { resetActiveLocale, setActiveLocale } from '@/src/lib/locale/activeLocale';

const { grant } = vi.hoisted(() => ({ grant: vi.fn() }));

vi.mock('@/src/lib/repositories', () => ({
  repositories: {
    credits: { getOrgBalance: vi.fn().mockResolvedValue(100), grant },
  },
}));

import AdministrationCredits from '../AdministrationCredits';

const renderSection = () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <ToastProvider>
          <AdministrationCredits isOperator orgId="org-1" />
        </ToastProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
};

describe('AC-ERR-001: AdministrationCredits keeps a rejected save on screen', () => {
  beforeEach(() => {
    grant.mockReset();
    grant.mockRejectedValue(Object.assign(new Error('boom'), { code: '23514' }));
    setActiveLocale({ locale: 'en', numberLocale: 'en-US', timezone: 'UTC' });
  });
  afterEach(() => {
    vi.useRealTimers();
    resetActiveLocale();
  });

  it('AC-ERR-001: the rejection is shown IN the dialog and is still there after the toast has gone', async () => {
    const user = userEvent.setup();
    renderSection();

    await user.click(await screen.findByRole('button', { name: /Grant credits/i }));
    const amount = await screen.findByLabelText(/amount/i);
    await user.type(amount, '10');
    // Two controls share the label — the page's trigger and the dialog's submit. Scope to the
    // dialog, which is the one that submits.
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: /^Grant credits$/i }));

    const region = await screen.findByTestId('entity-modal-save-error');
    expect(region).toBeInTheDocument();
    // The server's own remedy, not a generic sentence — 23514 is mapped by the call site.
    expect(region.textContent).toMatch(/positive/i);

    // ⚑ The toast's 4s lifetime is the whole point: outlive it and the region must remain.
    await new Promise((r) => setTimeout(r, 4500));
    await waitFor(() => {
      expect(screen.getByTestId('entity-modal-save-error')).toBeInTheDocument();
    });
  }, 15000);

  it('a rejected save does not leak into the next time the dialog opens', async () => {
    const user = userEvent.setup();
    renderSection();
    await user.click(await screen.findByRole('button', { name: /Grant credits/i }));
    let dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText(/amount/i), '10');
    await user.click(within(dialog).getByRole('button', { name: /^Grant credits$/i }));
    expect(await screen.findByTestId('entity-modal-save-error')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Close' }));
    await user.click(await screen.findByRole('button', { name: /^discard/i }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: /Grant credits/i }));
    dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByTestId('entity-modal-save-error')).not.toBeInTheDocument();
  });

  it('AC-PLC-009: preserves unrestricted en-US credit precision when granting', async () => {
    grant.mockResolvedValue(undefined);
    const user = userEvent.setup();
    renderSection();
    await user.click(await screen.findByRole('button', { name: /Grant credits/i }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText(/amount/i), '1.234');
    await user.click(within(dialog).getByRole('button', { name: /^Grant credits$/i }));

    await waitFor(() => expect(grant).toHaveBeenCalledWith({ orgId: 'org-1', amount: 1.234, note: '' }));
  });

  it('AC-PLC-009: persists an id-ID grouped credit amount as 1234', async () => {
    setActiveLocale({ locale: 'id', numberLocale: 'id-ID', timezone: 'Asia/Jakarta' });
    grant.mockResolvedValue(undefined);
    const user = userEvent.setup();
    renderSection();
    await user.click(await screen.findByRole('button', { name: /Grant credits/i }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText(/amount/i), '1.234');
    await user.click(within(dialog).getByRole('button', { name: /^Grant credits$/i }));

    await waitFor(() => expect(grant).toHaveBeenCalledWith({ orgId: 'org-1', amount: 1234, note: '' }));
  });

  it('AC-PLC-009: rejects a non-positive credit amount before granting', async () => {
    const user = userEvent.setup();
    renderSection();
    await user.click(await screen.findByRole('button', { name: /Grant credits/i }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText(/amount/i), '0');
    await user.click(within(dialog).getByRole('button', { name: /^Grant credits$/i }));

    // The shared dialog renders BOTH a summary alert and the field's own alert; target the field's.
    expect(await within(dialog).findByText(/positive/i, { selector: 'span[role="alert"]' })).toBeInTheDocument();
    expect(grant).not.toHaveBeenCalled();
  });
});
