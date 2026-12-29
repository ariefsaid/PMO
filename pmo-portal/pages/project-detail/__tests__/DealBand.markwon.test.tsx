import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { QueryClient } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { ImpersonationProvider } from '@/src/auth/impersonation';
import { formatCurrency } from '@/src/lib/format';
import type { ProjectWithRefs } from '@/src/lib/db/projects';

const { probabilityToast } = vi.hoisted(() => ({ probabilityToast: vi.fn() }));

vi.mock('@/src/components/ui', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/src/components/ui')>();
  const ButtonWithVariant = (props: React.ComponentProps<typeof actual.Button>) => {
    const buttonProps = { ...props, 'data-variant': props.variant ?? 'primary' } as React.ComponentProps<typeof actual.Button>;
    return React.createElement(actual.Button, buttonProps);
  };
  return { ...actual, Button: ButtonWithVariant, useToast: () => ({ toast: probabilityToast }) };
});
vi.mock('@/src/components/blocks/ActionButton', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/src/components/blocks/ActionButton')>();
  const ButtonWithVariant = (props: React.ComponentProps<typeof actual.Button>) => {
    const buttonProps = { ...props, 'data-variant': props.variant ?? 'primary' } as React.ComponentProps<typeof actual.Button>;
    return React.createElement(actual.Button, buttonProps);
  };
  return { ...actual, Button: ButtonWithVariant };
});
vi.mock('@/src/components/blocks/Toast', async (original) => ({ ...await original<typeof import('@/src/components/blocks/Toast')>(), useToast: () => ({ toast: probabilityToast }) }));

/**
 * AC-IXD-DASH-005 (Area 4, plan task 21): confirm against the money. The mark-won capture panel
 * shows the value being booked ("Booking $X to contract value on win") above the contract-ref /
 * date inputs, so the user confirms against the actual figure before committing the win.
 */

const { transitionProject, repositoryTransition, repositoryUpdateGetProbability, repositoryUpdateGoProbability, invalidateQueries } = vi.hoisted(() => ({
  transitionProject: vi.fn().mockResolvedValue(undefined),
  repositoryTransition: vi.fn().mockResolvedValue(undefined),
  repositoryUpdateGetProbability: vi.fn().mockResolvedValue(undefined),
  repositoryUpdateGoProbability: vi.fn().mockResolvedValue(undefined),
  invalidateQueries: vi.fn().mockResolvedValue(undefined),
}));
// FR-L10N-020: this component reads useOrgCurrency for its ACROSS-record aggregates. Pinned here
// rather than left to a real query. ⚑ At LINE-START on purpose — inserted inside a neighbouring
// vi.mock call it parses as a syntax error and hides every real error beneath it.
vi.mock('@/src/hooks/useProjectStageEntries', () => ({
  useProjectStageEntries: () => ({ data: [], isLoading: false, error: null }),
  useStageEntryMutations: () => ({ redate: { mutateAsync: vi.fn() }, addSkipped: { mutateAsync: vi.fn() } }),
}));
vi.mock('@/src/hooks/useOrgCurrency', () => ({ useOrgCurrency: () => 'USD' }));
vi.mock('@/src/lib/db/projectTransitions', async (orig) => {
  const actual = await (orig() as Promise<Record<string, unknown>>);
  return { ...actual, transitionProject };
});

const winEligibility = vi.hoisted(() => ({ data: 'allowed' as string | undefined, isFetching: false, isError: false }));
vi.mock('@/src/hooks/useProjectTransitions', () => ({ useProjectWinEligibility: () => winEligibility }));

vi.mock('@/src/lib/repositories', async (orig) => {
  const actual = await orig() as typeof import('@/src/lib/repositories');
  return { ...actual, repositories: { ...actual.repositories, project: {
    ...actual.repositories.project,
    transition: repositoryTransition,
    updateGetProbability: repositoryUpdateGetProbability,
    updateGoProbability: repositoryUpdateGoProbability,
  } } };
});

const CONTRACT_VALUE = 1200000;

const pipelineState = {
  refetch: vi.fn().mockResolvedValue(undefined),
  data: {
    stages: [],
    projects: [
      {
        id: 'd1',
        name: 'Acme Tender Bid',
        status: 'Tender Submitted',
        contract_value: CONTRACT_VALUE, currency: 'USD',
        go_probability: 0.8,
        get_probability: 0.25,
        win_probability: 0.5,
      },
    ] as Array<Record<string, unknown>>,
  },
};
vi.mock('@/src/auth/useFeature', () => ({
  // AC-3023: the sales-pipeline entitlement feeding the move list; these tests cover the
  // feature-on shapes, so the default ON is the contract under test here.
  useFeature: vi.fn(() => true),
}));

vi.mock('@/src/hooks/useDashboard', () => ({ useSalesPipeline: () => pipelineState }));
vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: 'u-alice', org_id: 'org-1' }, role: 'Project Manager' }),
}));
vi.mock('@tanstack/react-query', async (orig) => {
  const actual = await (orig() as Promise<Record<string, unknown>>);
  return { ...actual, useQueryClient: () => ({ invalidateQueries }) };
});

import DealBand from '../../sales/DealBand';

const dealRow = {
  id: 'd1',
  name: 'Acme Tender Bid',
  code: 'OPP-0042',
  status: 'Tender Submitted',
  client_id: 'c1',
  project_manager_id: 'u-alice',
  contract_value: CONTRACT_VALUE, currency: 'USD',
  budget: 0,
  spent: 0,
  start_date: null,
  end_date: null,
  contract_date: null,
  decided_at: null,
  customer_contract_ref: null,
  client: { name: 'Acme' },
  pm: { full_name: 'Alice Manager' },
} as unknown as ProjectWithRefs;

const renderLens = (project: ProjectWithRefs = dealRow) =>
  render(
    <MemoryRouter>
      <ImpersonationProvider realRole="Project Manager">
        <ToastProvider>
          <DealBand project={project} />
        </ToastProvider>
      </ImpersonationProvider>
    </MemoryRouter>,
  );

beforeEach(() => {
  winEligibility.data = 'allowed';
  winEligibility.isFetching = false;
  winEligibility.isError = false;
  transitionProject.mockClear();
  repositoryTransition.mockClear();
  repositoryUpdateGetProbability.mockClear();
  repositoryUpdateGoProbability.mockClear();
  invalidateQueries.mockReset().mockResolvedValue(undefined);
  probabilityToast.mockClear();
  pipelineState.data = {
    stages: [],
    projects: [{
      id: 'd1', name: 'Acme Tender Bid', status: 'Tender Submitted',
      contract_value: CONTRACT_VALUE, currency: 'USD', go_probability: 0.8,
      get_probability: 0.25, win_probability: 0.5,
    }],
  };
});

describe('DealBand — mark-won shows the booked value (AC-IXD-DASH-005)', () => {
  it('C21: leaving each probability field sends only its estimate through its existing save path', async () => {
    const user = userEvent.setup();
    renderLens();
    const goInput = screen.getByLabelText('Chance the project proceeds (%)');
    const getInput = screen.getByLabelText('Chance we win if the client proceeds (%)');
    await user.clear(goInput);
    await user.type(goInput, '65');
    await user.tab();
    await vi.waitFor(() => expect(repositoryUpdateGoProbability).toHaveBeenCalledWith('d1', 0.65));
    await vi.waitFor(() => expect(probabilityToast).toHaveBeenCalledTimes(1));
    expect(repositoryUpdateGetProbability).not.toHaveBeenCalled();
    expect(probabilityToast).toHaveBeenLastCalledWith('Opportunity estimate updated', '% Go: 65%', 'success');

    await user.clear(getInput);
    await user.type(getInput, '40');
    await user.tab();
    await vi.waitFor(() => expect(repositoryUpdateGetProbability).toHaveBeenCalledWith('d1', 0.4));
    await vi.waitFor(() => expect(probabilityToast).toHaveBeenCalledTimes(2));
    expect(repositoryUpdateGoProbability).toHaveBeenCalledTimes(1);
    expect(probabilityToast).toHaveBeenLastCalledWith('Opportunity estimate updated', '% Get: 40%', 'success');
    expect(invalidateQueries).toHaveBeenCalledTimes(2);
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ['sales-pipeline', 'org-1'] });
  });

  it('a chance that is not a whole number from 0 to 100 is refused at the field on Enter: message there, focus there, nothing sent', async () => {
    const user = userEvent.setup();
    repositoryUpdateGoProbability.mockClear();
    renderLens();
    const goInput = screen.getByLabelText('Chance the project proceeds (%)');
    await user.clear(goInput);
    await user.type(goInput, '150');
    fireEvent.submit(goInput.closest('form')!);
    expect(repositoryUpdateGoProbability).not.toHaveBeenCalled();
    expect(await within(goInput.closest('form')!).findByRole('alert')).toHaveTextContent('Enter a whole number from 0 to 100.');
    expect(goInput).toHaveAttribute('aria-invalid', 'true');
    await vi.waitFor(() => expect(goInput).toHaveFocus());
  });

  it.each([
    ['Chance the project proceeds (%)', repositoryUpdateGoProbability],
    ['Chance we win if the client proceeds (%)', repositoryUpdateGetProbability],
  ] as const)('shows a failed blur save for %s and lets the person retry', async (label, save) => {
    const user = userEvent.setup();
    save.mockRejectedValueOnce(new Error('Save unavailable'));
    renderLens();
    const input = screen.getByLabelText(label);
    const probabilityForm = within(input.closest('form')!);
    await user.clear(input);
    await user.type(input, '65');
    await user.tab();
    expect(await probabilityForm.findByRole('alert')).toHaveTextContent("Couldn't save this probability. Check your access and retry.");
    expect(save).toHaveBeenCalledWith('d1', 0.65);
    expect(probabilityToast).not.toHaveBeenCalled();
    expect(invalidateQueries).not.toHaveBeenCalled();
    expect(input).toBeEnabled();
    await user.click(input);
    await user.tab();
    await vi.waitFor(() => expect(probabilityToast).toHaveBeenCalledWith('Opportunity estimate updated', expect.any(String), 'success'));
    expect(probabilityForm.queryByRole('alert')).not.toBeInTheDocument();
    expect(save).toHaveBeenCalledTimes(2);
    expect(save).toHaveBeenLastCalledWith('d1', 0.65);
  });

  it('AC-1796: terminal opportunities do not expose editable probability controls', () => {
    pipelineState.data.projects = [{
      id: 'd1', name: 'Acme Tender Bid', status: 'Won, Pending KoM',
      contract_value: CONTRACT_VALUE, currency: 'USD', go_probability: 1,
      get_probability: 1, win_probability: 1,
    }];
    renderLens({ ...dealRow, status: 'Won, Pending KoM' } as ProjectWithRefs);
    expect(screen.queryByLabelText('Chance the project proceeds (%)')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Chance we win if the client proceeds (%)')).not.toBeInTheDocument();
  });

  it('withdraws the open win action until the current decision allows it', async () => {
    const user = userEvent.setup();
    const view = renderLens();
    await user.click(screen.getByRole('button', { name: /Mark won/i }));
    const refresh = () => view.rerender(<MemoryRouter><ImpersonationProvider realRole="Project Manager"><ToastProvider><DealBand project={dealRow} /></ToastProvider></ImpersonationProvider></MemoryRouter>);
    winEligibility.isFetching = true; refresh();
    expect(screen.queryByLabelText(/Customer contract reference/i)).not.toBeInTheDocument();
    expect(screen.getAllByText('Checking win eligibility…').length).toBeGreaterThan(0);
    winEligibility.isFetching = false; winEligibility.isError = true; refresh();
    expect(screen.queryByRole('button', { name: /Mark won/i })).not.toBeInTheDocument();
    expect(screen.getAllByText('Win eligibility is unavailable. Refresh this page and try again.').length).toBeGreaterThan(0);
    winEligibility.isError = false; winEligibility.data = 'reviewer_required'; refresh();
    expect(screen.queryByRole('button', { name: /Mark won/i })).not.toBeInTheDocument();
    expect(repositoryTransition).not.toHaveBeenCalled();
    expect(transitionProject).not.toHaveBeenCalled();
    winEligibility.data = 'allowed'; refresh();
    await user.type(screen.getByLabelText(/Customer contract reference/i), 'CPO-RECOVERED');
    await user.type(screen.getByLabelText(/Contract date/i), '2026-03-15');
    await user.click(screen.getByRole('button', { name: /Confirm won/i }));
    expect(repositoryTransition).toHaveBeenCalledWith('d1', 'Won, Pending KoM', { customerContractRef: 'CPO-RECOVERED', contractDate: '2026-03-15' });
  });

  /**
   * #2092 (WIG, Forms) AC1: the contract reference is a CODE (e.g. `CPO-2026-0042`), so no spellcheck
   * squiggle, no iOS autocorrect/autocapitalisation rewriting it, and no browser saved-value dropdown.
   */
  it('#2092 AC1: the won-panel contract reference is a code field, not prose', async () => {
    renderLens();
    await userEvent.click(screen.getByRole('button', { name: /Mark won/i }));

    const refInput = screen.getByLabelText(/Customer contract reference/i);
    expect(refInput).toHaveAttribute('spellcheck', 'false');
    expect(refInput).toHaveAttribute('autocorrect', 'off');
    expect(refInput).toHaveAttribute('autocapitalize', 'off');
    expect(refInput).toHaveAttribute('autocomplete', 'off');
  });

  it('asks for a refresh when win eligibility is unavailable', () => {
    winEligibility.data = 'unavailable';
    renderLens();
    expect(screen.queryByRole('button', { name: /Mark won/i })).not.toBeInTheDocument();
    expect(screen.getByText('Win eligibility is unavailable. Refresh this page and try again.')).toBeInTheDocument();
  });

  it('shows review guidance instead of an ineligible win action', () => {
    winEligibility.data = 'reviewer_required';
    renderLens();
    expect(screen.queryByRole('button', { name: /Mark won/i })).not.toBeInTheDocument();
    expect(screen.getByText(/Ask your supervisor or a more senior reviewer/)).toBeInTheDocument();
  });

  it('AC-IXD-DASH-005: the won-capture panel states the value being booked to contract value', async () => {
    renderLens();
    const markWon = screen.getByRole('button', { name: 'Mark won' });
    expect(markWon).toHaveAttribute('data-variant', 'outline');
    await userEvent.click(markWon);

    expect(screen.getByRole('button', { name: 'Mark won' })).toHaveAttribute('data-variant', 'outline');
    expect(screen.getByRole('button', { name: 'Confirm won' })).toHaveAttribute('data-variant', 'primary');

    // The capture panel restates the figure the user is committing against.
    const refInput = screen.getByLabelText(/Customer contract reference/i);
    expect(refInput).toBeInTheDocument();
    // "Booking $1,200,000 to contract value on win" — the money is shown before confirming.
    // The phrase spans inline elements (the amount is bolded), so assert the wrapper carries the
    // full sentence (textContent stitches the inline <strong>) and that the amount is the bolded run.
    const formatted = formatCurrency(CONTRACT_VALUE, 'USD');
    const bookingLine = screen.getByText(
      (content) => /^Booking\b/.test(content.trim()),
      { selector: 'div' },
    );
    expect(bookingLine).toHaveTextContent(
      new RegExp(`Booking\\s*${formatted.replace(/[$,]/g, '\\$&')}\\s*to contract value on win`, 'i'),
    );
  });
});

describe('DealBand — a transition refreshes the detail page (AC-OVERFETCH-001)', () => {
  it('AC-OVERFETCH-001: Advance invalidates the project detail key the page reads', async () => {
    const client = new QueryClient();
    client.setQueryData(['won-deals', 'org-1'], 'old');
    client.setQueryData(['win-rate', 'org-1', 'year'], 'old');
    client.setQueryData(['won-deals', 'org-2'], 'other');
    invalidateQueries.mockImplementation((options) => client.invalidateQueries(options));
    renderLens();
    await userEvent.click(screen.getByRole('button', { name: /Advance/i }));
    await vi.waitFor(() => expect(repositoryTransition).toHaveBeenCalledWith('d1', expect.any(String)));
    await vi.waitFor(() =>
      expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ['project', 'org-1', 'd1'] }),
    );
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ['won-deals', 'org-1'] });
    expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ['win-rate', 'org-1'] });
    expect(client.getQueryState(['won-deals', 'org-1'])?.isInvalidated).toBe(true);
    expect(client.getQueryState(['win-rate', 'org-1', 'year'])?.isInvalidated).toBe(true);
    expect(client.getQueryState(['won-deals', 'org-2'])?.isInvalidated).toBe(false);
  });
});

describe('DealBand — Confirm won moves focus to the first wrong field (#2082)', () => {
  it('no reference: the reference is focused, tied to its message and announced', async () => {
    renderLens();
    await userEvent.click(screen.getByRole('button', { name: /Mark won/i }));
    await userEvent.click(screen.getByRole('button', { name: /Confirm won/i }));
    const ref = screen.getByLabelText(/Customer contract reference/i);
    await vi.waitFor(() => expect(ref).toHaveFocus());
    expect(ref).toHaveAccessibleDescription('Customer contract reference is required');
    expect(screen.getAllByRole('alert').map((el) => el.textContent)).toContain('Customer contract reference is required');
    expect(repositoryTransition).not.toHaveBeenCalled();
  });

  it('only the date missing: the date is focused', async () => {
    renderLens();
    await userEvent.click(screen.getByRole('button', { name: /Mark won/i }));
    await userEvent.type(screen.getByLabelText(/Customer contract reference/i), 'CPO-1');
    await userEvent.click(screen.getByRole('button', { name: /Confirm won/i }));
    await vi.waitFor(() => expect(screen.getByLabelText(/Contract date/i)).toHaveFocus());
  });

  it('a wrong chance elsewhere on the page does not take the focus', async () => {
    renderLens();
    const go = screen.getByLabelText('Chance the project proceeds (%)');
    await userEvent.clear(go);
    await userEvent.type(go, '150');
    await userEvent.click(screen.getByRole('button', { name: /Mark won/i }));
    expect(go).toHaveAttribute('aria-invalid', 'true');
    await userEvent.click(screen.getByRole('button', { name: /Confirm won/i }));
    await vi.waitFor(() => expect(screen.getByLabelText(/Customer contract reference/i)).toHaveFocus());
  });
});
