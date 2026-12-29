import React from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { axe, toHaveNoViolations } from 'jest-axe';
import 'jest-axe/extend-expect'; // global registration moved out of test/setup.ts (unit-speed #1584)
expect.extend(toHaveNoViolations);
const h = vi.hoisted(() => ({ read: null as null | Record<string, unknown> }));
vi.mock('@/src/hooks/useOrgTaxDefault', () => ({ useOrgTaxDefault: () => undefined, useTaxTreatmentPreselect: () => undefined }));
vi.mock('@/src/hooks/useOrgFxContext', () => ({ useOrgFxContext: () => ({ data: { currency: 'USD', timezone: 'UTC' } }) }));
vi.mock('@/src/hooks/useCompanies', () => ({ useCompanyOptions: () => ({ data: [], isError: false }) }));
vi.mock('@/src/hooks/useProjects', () => ({
  useClientCompanies: () => ({ data: [{ id: 'c1', name: 'Synthetic Client', type: 'Client' }], isError: false }),
  useProjectManagers: () => ({ data: [], isError: false }),
}));
vi.mock('@/src/hooks/useProjectClassificationOptions', () => ({ useProjectClassificationOptions: () => h.read ?? ({
  data: { serviceLines: ['Engineering'], sectors: ['Energy'] }, isPending: false, isError: false,
}) }));
vi.mock('@/src/hooks/useProjectNumberProposal', () => ({
  useProjectNumberProposal: () => ({ status: 'success', number: 'PMO-TEST-0001', error: null }),
}));
import ProjectFormModal from './ProjectFormModal';
afterEach(() => { cleanup(); h.read = null; });
it('AC-TAG-002 project creation states all five optional classifications through existing form controls', async () => {
  const user = userEvent.setup(); const onSubmit = vi.fn().mockResolvedValue(undefined);
  render(<ToastProvider><ProjectFormModal onClose={vi.fn()} onSubmit={onSubmit} onError={vi.fn()} /></ToastProvider>);
  await user.type(screen.getByLabelText(/^Project name/), 'Classified project');
  await user.click(screen.getByRole('combobox', { name: /Client company/ }));
  await user.click(await screen.findByRole('option', { name: /Synthetic Client/ }));
  await user.selectOptions(screen.getByLabelText('Service line'), 'Engineering');
  await user.selectOptions(screen.getByLabelText('Sector'), 'Energy');
  await user.type(screen.getByLabelText('Location'), 'West Java');
  await user.selectOptions(screen.getByLabelText('Award type'), 'tender');
  await user.selectOptions(screen.getByLabelText('Bidding entity'), 'consortium');
  await user.click(screen.getByRole('button', { name: 'Create project' }));
  await waitFor(() => expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({
    service_line: 'Engineering', sector: 'Energy', location: 'West Java', award_type: 'tender', bidding_entity: 'consortium',
  })));
});
it('AC-TAG-002 header editing retains a retired org option and allows explicit clearing', async () => {
  const user = userEvent.setup(); const onSave = vi.fn().mockResolvedValue(undefined);
  const initial = { id: 'p1', name: 'Classified project', code: null, client_id: 'c1', project_manager_id: null,
    service_line: 'Retired practice', sector: 'Energy', location: 'West Java', award_type: 'tender', bidding_entity: 'consortium' };
  const { container } = render(<ToastProvider><ProjectFormModal mode="editHeader" initial={initial} onClose={vi.fn()} onSave={onSave} onError={vi.fn()} /></ToastProvider>);
  expect(screen.getByLabelText('Service line')).toHaveValue('Retired practice');
  expect(screen.getByLabelText('Location')).toHaveValue('West Java');
  await user.selectOptions(screen.getByLabelText('Sector'), '');
  await user.click(screen.getByRole('button', { name: 'Save project' }));
  await waitFor(() => expect(onSave).toHaveBeenCalledWith('p1', expect.objectContaining({ service_line: 'Retired practice', sector: null }), expect.objectContaining({ id: 'p1' })));
  expect(await axe(container)).toHaveNoViolations();
});
it('AC-TAG-002 a location over 140 characters is refused inline and not submitted', async () => {
  const user = userEvent.setup(); const onSubmit = vi.fn().mockResolvedValue(undefined);
  render(<ToastProvider><ProjectFormModal onClose={vi.fn()} onSubmit={onSubmit} onError={vi.fn()} /></ToastProvider>);
  await user.type(screen.getByLabelText(/^Project name/), 'Long location');
  await user.click(screen.getByRole('combobox', { name: /Client company/ }));
  await user.click(await screen.findByRole('option', { name: /Synthetic Client/ }));
  await user.click(screen.getByLabelText('Location'));
  await user.paste('x'.repeat(141));
  await user.click(screen.getByRole('button', { name: 'Create project' }));
  expect(await screen.findByText('Use 140 characters or fewer.')).toBeVisible();
  expect(onSubmit).not.toHaveBeenCalled();
});
it("AC-WHA-007: editing a project's header sets its default receipt withholding article", async () => {
  const user = userEvent.setup(); const onSave = vi.fn().mockResolvedValue(undefined);
  const initial = { id: 'p1', name: 'Classified project', code: null, client_id: 'c1', project_manager_id: null, receipt_withholding_article: null };
  render(<ToastProvider><ProjectFormModal mode="editHeader" initial={initial} onClose={vi.fn()} onSave={onSave} onError={vi.fn()} /></ToastProvider>);
  await user.selectOptions(screen.getByLabelText('Client withholding article'), 'pph4_2');
  await user.click(screen.getByRole('button', { name: 'Save project' }));
  await waitFor(() => expect(onSave).toHaveBeenCalledWith('p1', expect.objectContaining({ receipt_withholding_article: 'pph4_2' }), expect.objectContaining({ id: 'p1' })));
});
it('AC-WHA-007: a host that does not supply the default article neither shows nor writes it', async () => {
  const user = userEvent.setup(); const onSave = vi.fn().mockResolvedValue(undefined);
  const initial = { id: 'p1', name: 'Classified project', code: null, client_id: 'c1', project_manager_id: null };
  render(<ToastProvider><ProjectFormModal mode="editHeader" initial={initial} onClose={vi.fn()} onSave={onSave} onError={vi.fn()} /></ToastProvider>);
  expect(screen.queryByLabelText('Client withholding article')).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Save project' }));
  await waitFor(() => expect(onSave).toHaveBeenCalled());
  expect(onSave.mock.calls[0][1]).not.toHaveProperty('receipt_withholding_article');
});
it('#3546 a failed read of the service lines and sectors offers Retry in the form, for that read only', async () => {
  const user = userEvent.setup(); const refetch = vi.fn(); const onClose = vi.fn();
  h.read = { data: undefined, isPending: false, isError: true, isFetching: false, refetch };
  const form = () => <ToastProvider><ProjectFormModal onClose={onClose} onSubmit={vi.fn()} onError={vi.fn()} /></ToastProvider>;
  const { rerender } = render(form());
  await user.type(screen.getByLabelText(/^Project name/), 'Kept text');
  expect(screen.getAllByText(/Options could not be loaded\./)).toHaveLength(2);
  expect(screen.queryByText(/Reopen this form/)).not.toBeInTheDocument();
  await user.click(screen.getAllByRole('button', { name: 'Retry' })[0]);
  expect(refetch).toHaveBeenCalledOnce();
  // The read runs again: the message and its button stay in place, and a second press does nothing.
  h.read = { data: undefined, isPending: true, isError: false, isFetching: true, refetch };
  rerender(form());
  const busy = screen.getAllByRole('button', { name: 'Retry' })[0];
  expect(busy).toHaveAttribute('aria-disabled', 'true');
  await user.click(busy);
  expect(refetch).toHaveBeenCalledOnce();
  h.read = null;
  rerender(form());
  expect(screen.queryByText(/Options could not be loaded/)).not.toBeInTheDocument();
  await user.selectOptions(screen.getByLabelText('Service line'), 'Engineering');
  expect(screen.getByLabelText(/^Project name/)).toHaveValue('Kept text');
  expect(onClose).not.toHaveBeenCalled();
});
it('#3546 while the service lines and sectors are read the fields say so, never that there are none', () => {
  h.read = { data: undefined, isPending: true, isError: false, isFetching: true, refetch: vi.fn() };
  render(<ToastProvider><ProjectFormModal onClose={vi.fn()} onSubmit={vi.fn()} onError={vi.fn()} /></ToastProvider>);
  expect(screen.getByLabelText('Service line')).toBeDisabled();
  expect(screen.getByLabelText('Service line')).toHaveAccessibleDescription(/Loading/);
  expect(screen.getByLabelText('Sector')).toHaveAccessibleDescription(/Loading/);
});
