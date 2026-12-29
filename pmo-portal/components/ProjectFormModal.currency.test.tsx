vi.mock('@/src/hooks/useProjectClassificationOptions', () => ({ useProjectClassificationOptions: () => ({ data: { serviceLines: [], sectors: [] }, isPending: false, isError: false }) }));
/**
 * #694 — the create-project form's money inputs carried a literal `$` adornment, so an Admin in an
 * IDR organization typed an amount beside a dollar sign. The adornment is the ORG's currency (a new
 * project takes the org default, migration 0187), through the shared `currencySymbol` helper.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { currencySymbol } from '@/src/lib/format';

const org = vi.hoisted(() => ({ currency: 'IDR' as string, status: 'ready' as 'ready' | 'loading' | 'error', refetch: () => undefined as unknown }));
vi.mock('@/src/hooks/useOrgFxContext', () => ({ useOrgFxContext: () => ({ data: org.status === 'ready' ? { currency: org.currency, timezone: 'UTC' } : undefined, isError: org.status === 'error', refetch: org.refetch }) }));
vi.mock('@/src/hooks/useOrgTaxDefault', async (orig) => {
  const actual = (await orig()) as Record<string, unknown>;
  return { ...actual, useOrgTaxDefault: () => 'exclusive' };
});
vi.mock('@/src/hooks/useCompanies', () => ({
  useCompanyOptions: () => ({ data: [{ id: 'c9', name: 'Asset Owner', type: 'Client' }], isError: false }),
}));
vi.mock('@/src/hooks/useProjects', () => ({
  useClientCompanies: () => ({ data: [{ id: 'c9', name: 'Asset Owner', type: 'Client' }], isError: false }),
  useProjectManagers: () => ({ data: [], isError: false }),
}));

vi.mock('@/src/hooks/useProjectNumberProposal', () => ({
  useProjectNumberProposal: () => ({ status: 'success', number: 'PMO-TEST-0001', error: null }),
}));

import ProjectFormModal from './ProjectFormModal';

function renderModal(onSubmit = vi.fn(async () => undefined)) {
  render(
    <ToastProvider>
      <ProjectFormModal mode="create" onClose={vi.fn()} onSubmit={onSubmit} onError={vi.fn()} />
    </ToastProvider>,
  );
  return onSubmit;
}

const adornmentOf = (label: RegExp) => screen.getByLabelText(label).parentElement!.textContent;

beforeEach(() => {
  org.currency = 'IDR';
  org.status = 'ready';
});

describe('#694 ProjectFormModal — money adornment is the org currency', () => {
  it('#694: an IDR org sees the IDR glyph beside Estimated value, never a dollar sign', () => {
    renderModal();
    expect(adornmentOf(/estimated value/i)).toBe(currencySymbol('IDR'));
    expect(adornmentOf(/estimated value/i)).not.toContain('$');
  });

  it('#694: the tax amount adornment (asked once a value is entered) is the org currency too', async () => {
    renderModal();
    await userEvent.type(screen.getByLabelText(/estimated value/i), '1000');
    expect(adornmentOf(/tax amount/i)).toBe(currencySymbol('IDR'));
  });

  it('#694: a USD org still shows $', () => {
    org.currency = 'USD';
    renderModal();
    expect(adornmentOf(/estimated value/i)).toBe('$');
  });
});

/** #1794: a bid quoted in another currency is recorded in that currency when the project is created. */
describe('#1794 ProjectFormModal — the currency of a new project', () => {
  const create = () => screen.getByRole('button', { name: /^Create project$/i });
  const fillIdentity = async () => {
    await userEvent.type(screen.getByLabelText(/project name/i), 'Overseas bid');
    await userEvent.click(screen.getByRole('combobox', { name: /client company/i }));
    await userEvent.click(await screen.findByRole('option', { name: /Asset Owner/ }));
  };
  const chooseUsd = async () => {
    await userEvent.click(screen.getByRole('button', { name: 'Use another currency' }));
    await userEvent.selectOptions(screen.getByLabelText('Currency'), 'USD');
  };

  it('saves the chosen currency, and shows it beside the value and the tax amount', async () => {
    const onSubmit = renderModal();
    await fillIdentity();
    await chooseUsd();
    await userEvent.type(screen.getByLabelText(/estimated value/i), '12440');
    expect(adornmentOf(/estimated value/i)).toBe(currencySymbol('USD'));
    expect(adornmentOf(/tax amount/i)).toBe(currencySymbol('USD'));
    await userEvent.type(screen.getByLabelText(/tax amount/i), '0');
    await userEvent.click(create());
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ currency: 'USD', contract_value: 12440 })));
  });

  it('starts on the organisation currency and leaves it to the database when none is chosen', async () => {
    const onSubmit = renderModal();
    await fillIdentity();
    expect(screen.queryByLabelText('Currency')).not.toBeInTheDocument();
    await userEvent.click(create());
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect((onSubmit.mock.calls as unknown[][])[0][0]).not.toHaveProperty('currency');
  });

  it('waits while a choice is open, and returns to the organisation currency', async () => {
    renderModal();
    await fillIdentity();
    await userEvent.click(screen.getByRole('button', { name: 'Use another currency' }));
    expect(create()).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Use the organisation currency' }));
    expect(create()).toBeEnabled();
    expect(adornmentOf(/estimated value/i)).toBe(currencySymbol('IDR'));
  });

  it.each(['loading', 'error'] as const)('never saves a value whose currency is not known (%s)', async (status) => {
    org.status = status;
    renderModal();
    await fillIdentity();
    expect(create()).toBeEnabled();
    await userEvent.type(screen.getByLabelText(/estimated value/i), '1000');
    await userEvent.type(screen.getByLabelText(/tax amount/i), '0');
    expect(create()).toBeDisabled();
  });

  it('offers the same choice at the contract value of a project already won', async () => {
    renderModal();
    await userEvent.selectOptions(screen.getByLabelText(/origination stage/i), 'won');
    await chooseUsd();
    expect(adornmentOf(/contract value/i)).toBe(currencySymbol('USD'));
  });

  it('an edited project offers no currency choice', () => {
    render(<ToastProvider><ProjectFormModal mode="editHeader" initial={{ id: 'p', name: 'P', code: null, client_id: 'c9', project_manager_id: null }} onClose={vi.fn()} onSave={vi.fn()} onError={vi.fn()} /></ToastProvider>);
    expect(screen.queryByRole('button', { name: 'Use another currency' })).not.toBeInTheDocument();
  });
});
