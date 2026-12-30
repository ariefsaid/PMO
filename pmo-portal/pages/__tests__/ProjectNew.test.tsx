/**
 * One-step project create (#806): `/projects/new` is a full page with the whole header editable
 * inline. Nothing is written until Save; Save replaces the URL with the saved record; leaving a
 * dirty page asks first; the page is gated exactly like the old create action.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/src/hooks/useProjectClassificationOptions', () => ({
  useProjectClassificationOptions: () => ({ data: { serviceLines: [], sectors: [] }, isPending: false, isError: false }),
}));
vi.mock('@/src/hooks/useOrgTaxDefault', async (orig) => {
  const actual = (await orig()) as Record<string, unknown>;
  return { ...actual, useOrgTaxDefault: () => 'exclusive' };
});
vi.mock('@/src/hooks/useProjectNumberProposal', () => ({
  useProjectNumberProposal: (clientId: string | null) => clientId
    ? { status: 'success', number: 'PMO-2026-TEST-0001', error: null }
    : { status: 'idle', number: null, error: null },
}));

import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import React from 'react';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { findToastAnnouncement } from '@/src/components/ui/__tests__/toastTestQueries';
import { AppError } from '@/src/lib/appError';
import { expectCreateShell, parentCrumb, renderTopBar } from '@/src/test/createShell';
import { AuthContext, type AuthContextValue, type Role } from '@/src/auth/AuthContext';

const feature = vi.hoisted(() => ({ salesPipeline: true }));
vi.mock('@/src/auth/useFeature', () => ({ useFeature: () => feature.salesPipeline }));
const { roleBox, createMutation, navigate, returnToList } = vi.hoisted(() => ({
  roleBox: { value: 'Project Manager' },
  createMutation: vi.fn(),
  navigate: vi.fn(),
  returnToList: vi.fn(),
}));
vi.mock('@/src/hooks/useOrgFxContext', () => ({ useOrgFxContext: () => ({ data: { currency: 'USD', timezone: 'UTC' } }) }));
vi.mock('@/src/hooks/useCompanies', () => ({ useCompanyOptions: () => ({ data: [], isError: false }) }));
vi.mock('@/src/hooks/useProjects', () => ({
  useClientCompanies: () => ({ data: [{ id: 'c2', name: 'Innovate Corp', type: 'Client' }] }),
  useProjectManagers: () => ({ data: [{ id: 'u-alice', full_name: 'Alice Manager' }] }),
  useProjectMutations: () => ({ create: { mutateAsync: createMutation, isPending: false } }),
}));
vi.mock('@/src/auth/impersonation', () => ({
  useEffectiveRole: () => ({ effectiveRole: roleBox.value, realRole: roleBox.value, canImpersonate: false, viewAs: vi.fn() }),
}));
vi.mock('@/src/hooks/useListReturn', () => ({ useListReturn: () => ({ openRecord: vi.fn(), returnToList }) }));
vi.mock('react-router', async (orig) => {
  const actual = await (orig() as Promise<Record<string, unknown>>);
  return { ...actual, useNavigate: () => navigate };
});

import ProjectNew from '../ProjectNew';

const renderPage = (role = 'Project Manager', signedInRole?: Role) => {
  roleBox.value = role;
  return render(<AuthContext.Provider value={signedInRole ? { role: signedInRole } as AuthContextValue : undefined as never}>
    <MemoryRouter initialEntries={[{ pathname: '/projects/new', state: { pmoListReturn: { list: 'projects' } } }]}>
      <ToastProvider>
        <ProjectNew />
      </ToastProvider>
    </MemoryRouter></AuthContext.Provider>,
  );
};

async function fillValid(name = 'Harborside Terminal') {
  await userEvent.type(screen.getByLabelText(/project name/i), name);
  await userEvent.click(screen.getByRole('combobox', { name: /client company/i }));
  const listbox = await screen.findByRole('listbox', { name: /compan/i });
  await userEvent.click(screen.getByRole('option', { name: /Innovate Corp/i }));
  expect(listbox).toBeTruthy();
}

describe('ProjectNew — one-step create page (#806)', () => {
  beforeEach(() => {
    feature.salesPipeline = true;
    navigate.mockClear();
    returnToList.mockClear();
    createMutation.mockReset();
  });

  it('renders the whole header as a page (no dialog) with FormBar on first paint and writes nothing on arrival', () => {
    renderPage();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /new project/i })).toBeInTheDocument();
    expect(screen.getByLabelText(/project name/i)).toBeInTheDocument();
    const bar = screen.getByTestId('form-bar');
    const primary = within(bar).getByRole('button', { name: /^Create project$/i });
    const cancel = within(bar).getByRole('button', { name: /^Cancel$/i });
    expect(primary).toBeDisabled();
    expect(cancel).toBeEnabled();
    expect(cancel.className).toContain('hover:bg-muted');
    expect(within(bar).getByTestId('form-bar-reason')).toHaveTextContent('Enter a project name first');
    expect(primary).toHaveAccessibleDescription('Enter a project name first');
    expect(createMutation).not.toHaveBeenCalled();
  });

  it('QA PMO-010: says where a new lead is listed, on the form and after saving', async () => {
    createMutation.mockResolvedValueOnce({ id: 'project-new', erpSetup: 'ready' });
    renderPage();
    expect(screen.getByLabelText(/origination stage/i)).toHaveAccessibleDescription(/A lead is listed in Sales Pipeline/);
    await fillValid('AJO Lead');
    await userEvent.click(screen.getByRole('button', { name: /^Create project$/i }));
    expect(await findToastAnnouncement('status', /AJO Lead is listed in Sales Pipeline until it is won/)).toBeTruthy();
  });

  it('QA PMO-010: never names Sales Pipeline when the organisation has it off', () => {
    feature.salesPipeline = false;
    renderPage();
    expect(screen.queryByText(/Sales Pipeline/)).toBeNull();
  });

  it('moves the FormBar reason through missing required fields and clears it once ready', async () => {
    renderPage();
    const bar = screen.getByTestId('form-bar');
    const primary = within(bar).getByRole('button', { name: /^Create project$/i });
    expect(within(bar).getByTestId('form-bar-reason')).toHaveTextContent('Enter a project name first');

    await userEvent.type(screen.getByLabelText(/project name/i), 'Harborside Terminal');
    expect(primary).toBeDisabled();
    expect(within(bar).getByTestId('form-bar-reason')).toHaveTextContent('Choose a client company first');
    expect(primary).toHaveAccessibleDescription('Choose a client company first');

    await userEvent.click(screen.getByRole('combobox', { name: /client company/i }));
    await userEvent.click(await screen.findByRole('option', { name: /Innovate Corp/i }));
    await waitFor(() => expect(primary).toBeEnabled());
    expect(screen.queryByTestId('form-bar-reason')).not.toBeInTheDocument();

    await userEvent.type(screen.getByLabelText(/estimated value/i), '1000');
    await waitFor(() => expect(primary).toBeDisabled());
    expect(within(bar).getByTestId('form-bar-reason')).toHaveTextContent('Choose tax treatment and amount first');
    expect(primary).toHaveAccessibleDescription('Choose tax treatment and amount first');
  });

  it('keeps Create project enabled on a bad estimated-value format and disables Cancel while saving', async () => {
    let resolveCreate!: (value: { id: string; erpSetup: string }) => void;
    createMutation.mockImplementationOnce(() => new Promise((resolve) => { resolveCreate = resolve; }));
    renderPage();
    await fillValid();
    const bar = screen.getByTestId('form-bar');
    const primary = within(bar).getByRole('button', { name: /^Create project$/i });

    const valueInput = screen.getByLabelText(/estimated value/i);
    await userEvent.type(valueInput, 'abc');
    expect(primary).toBeEnabled();
    expect(screen.queryByTestId('form-bar-reason')).not.toBeInTheDocument();

    await userEvent.clear(valueInput);
    await userEvent.click(primary);
    await waitFor(() => expect(within(bar).getByTestId('button-spinner')).toBeInTheDocument());
    expect(primary).toBeDisabled();
    expect(within(bar).getByRole('button', { name: /^Cancel$/i })).toBeDisabled();
    expect(screen.queryByTestId('form-bar-reason')).not.toBeInTheDocument();

    resolveCreate({ id: 'project-new', erpSetup: 'ready' });
    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/projects/project-new', {
      replace: true,
      state: { pmoListReturn: { list: 'projects' } },
    }));
  });

  it('AC-PRJ-003, #3708: the origination select offers Leads, Internal Project and Already won, and starts at Leads', () => {
    renderPage();
    const select = screen.getByLabelText(/origination stage/i) as HTMLSelectElement;
    expect(Array.from(select.options).map((o) => o.value)).toEqual(['Leads', 'Internal Project', 'won']);
    expect(select).toHaveValue('Leads');
    expect(screen.queryByLabelText(/customer contract ref/i)).toBeNull();
  });

  it('gates the page like the old create action: Finance sees no form', () => {
    renderPage('Finance');
    expect(screen.queryByLabelText(/project name/i)).not.toBeInTheDocument();
  });

  it('Save creates the project once and REPLACES the URL with its record, keeping list context', async () => {
    createMutation.mockResolvedValue({ id: 'project-new', erpSetup: 'ready' });
    renderPage();
    await fillValid();
    await userEvent.click(screen.getByRole('button', { name: /^Create project$/i }));
    await waitFor(() =>
      expect(createMutation).toHaveBeenCalledWith(expect.objectContaining({ name: 'Harborside Terminal', client_id: 'c2', status: 'Leads' })),
    );
    expect(createMutation).toHaveBeenCalledTimes(1);
    await waitFor(() =>
      expect(navigate).toHaveBeenCalledWith('/projects/project-new', {
        replace: true,
        state: { pmoListReturn: { list: 'projects' } },
      }),
    );
  });

  it('AC-RAM-006: a successful Save names the project; an ERP-pending result warns and still names it', async () => {
    createMutation.mockResolvedValue({ id: 'project-new', erpSetup: 'pending' });
    renderPage();
    await fillValid('Harborside Annex');
    await userEvent.click(screen.getByRole('button', { name: /^Create project$/i }));
    const toast = await findToastAnnouncement('alert', /ERP linking needs attention/);
    expect(toast).toHaveTextContent(/Harborside Annex/);
  });

  it('a project saved while ERP sync runs shows the background state and navigates immediately', async () => {
    createMutation.mockResolvedValue({ id: 'project-new', erpSetup: 'syncing' });
    renderPage();
    await fillValid('Background Sync Project');
    await userEvent.click(screen.getByRole('button', { name: /^Create project$/i }));

    expect(await findToastAnnouncement('status', /ERP linking is running in the background/i)).toHaveTextContent('Background Sync Project');
    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/projects/project-new', {
      replace: true,
      state: { pmoListReturn: { list: 'projects' } },
    }));
  });

  it('a failed Save stays on the page with the entries and a classified warning', async () => {
    createMutation.mockRejectedValue(new AppError('denied', '42501'));
    renderPage();
    await fillValid('Blocked Project');
    await userEvent.click(screen.getByRole('button', { name: /^Create project$/i }));
    // The reason stays on the form beside the entries (#3708); a toast would leave before the person has corrected it.
    expect(await screen.findByTestId('project-create-refused')).toHaveTextContent(/not created.*entries are still here.*don't have permission/i);
    expect(navigate).not.toHaveBeenCalled();
    expect(screen.getByLabelText(/project name/i)).toHaveValue('Blocked Project');
  });

  it('AC-PLN-010: a plan active-project refusal (PL002) names the limit and creates nothing', async () => {
    createMutation.mockRejectedValue(
      new AppError('project_limit_reached: the starter plan allows 25 active projects', 'PL002'),
    );
    renderPage();
    await fillValid('One Too Many');
    await userEvent.click(screen.getByRole('button', { name: /^Create project$/i }));
    const toast = await screen.findByTestId('project-create-refused');
    expect(toast).toHaveTextContent(/active-project limit/i);
    // Reviewed copy, never the backend's machine sentence.
    expect(toast).toHaveTextContent(/nothing was created/i);
    expect(toast).not.toHaveTextContent(/project_limit_reached/);
    expect(navigate).not.toHaveBeenCalled();
  });

  describe('already won (#3708)', () => {
    const chooseWon = async () => {
      await fillValid('Gudang Logistik Cikarang');
      await userEvent.selectOptions(screen.getByLabelText(/origination stage/i), 'won');
    };
    const fillContract = async (date = '18 Nov 2020') => {
      await userEvent.type(screen.getByLabelText(/customer contract ref/i), 'KBS/CPO-2026-0412');
      await userEvent.type(screen.getByRole('textbox', { name: /contract date/i }), date);
      await userEvent.tab();
    };
    const fillValue = async () => {
      await userEvent.type(screen.getByLabelText(/^contract value/i), '4850000000');
      await userEvent.type(await screen.findByLabelText(/tax amount/i), '0');
    };
    const save = () => userEvent.click(screen.getByRole('button', { name: /^Create project$/i }));

    it('replaces the estimate with the contract section and says where the project is listed', async () => {
      renderPage();
      await chooseWon();
      expect(screen.queryByLabelText(/estimated value/i)).toBeNull();
      expect(screen.getByLabelText(/origination stage/i)).toHaveAccessibleDescription(/appears in Projects, not in Sales Pipeline, and stays out of the win rate/);
      const first = screen.getByLabelText(/first status/i) as HTMLSelectElement;
      expect(Array.from(first.options).map((o) => o.value)).toEqual(['Won, Pending KoM', 'Ongoing Project']);
      expect(first).toHaveValue('Won, Pending KoM');
      expect(screen.getByLabelText(/^contract value/i)).toHaveAccessibleDescription(/can enter it later/);
      expect(screen.queryByTestId('project-value-needs-second')).toBeNull();
    });

    it('asks for the reference and the date on the press, and refuses a date after today', async () => {
      renderPage();
      await chooseWon();
      // The browser's own check would stop the press on a phone before these messages show.
      expect(screen.getByLabelText(/project name/i).closest('form')).toHaveAttribute('novalidate');
      await save();
      expect((await screen.findAllByText('Customer contract reference is required')).length).toBeGreaterThan(0);
      expect(screen.getAllByText('Contract date is required').length).toBeGreaterThan(0);
      await fillContract('18 Nov 2090');
      await save();
      expect((await screen.findAllByText(/Choose a date on or before/)).length).toBeGreaterThan(0);
      expect(createMutation).not.toHaveBeenCalled();
    });

    it('sends the contract facts with the first status', async () => {
      createMutation.mockResolvedValue({ id: 'project-won', erpSetup: 'ready' });
      renderPage();
      await chooseWon();
      await fillContract();
      await userEvent.selectOptions(screen.getByLabelText(/first status/i), 'Ongoing Project');
      await save();
      await waitFor(() => expect(createMutation).toHaveBeenCalledWith(expect.objectContaining({
        status: 'Ongoing Project', won: { customer_contract_ref: 'KBS/CPO-2026-0412', contract_date: '2020-11-18' },
      })));
    });

    it('tells a Project Manager before saving that the value needs a second person, and again after', async () => {
      createMutation.mockResolvedValue({ id: 'project-won', erpSetup: 'ready', contract_value_awaiting: true });
      renderPage();
      await chooseWon();
      await fillContract();
      await fillValue();
      expect(screen.getByTestId('project-value-needs-second')).toHaveTextContent(/until an Admin, Executive or Finance confirms it/);
      await save();
      expect(await findToastAnnouncement('alert', /contract value is awaiting confirmation/)).toBeTruthy();
    });

    it('tells an Executive that the value takes effect at once', async () => {
      renderPage('Executive', 'Executive');
      await chooseWon();
      await fillValue();
      expect(screen.getByText(/takes effect at once/)).toBeInTheDocument();
      expect(screen.queryByTestId('project-value-needs-second')).toBeNull();
    });

    it('keeps every entry when the save is refused, and marks the field the reason names', async () => {
      createMutation.mockRejectedValue(new AppError('AWP_DATE_FUTURE: the contract date of an already won project cannot be in the future', 'PW003'));
      renderPage();
      await chooseWon();
      await fillContract();
      await save();
      const refused = await screen.findByTestId('project-create-refused');
      expect(refused).toHaveTextContent(/entries are still here/);
      expect(refused).not.toHaveTextContent(/AWP_|PW003/);
      await waitFor(() => expect(refused).toHaveFocus());
      expect(screen.getByLabelText(/customer contract ref/i)).toHaveValue('KBS/CPO-2026-0412');
      expect(screen.getByRole('textbox', { name: /contract date/i })).toHaveAttribute('aria-invalid', 'true');
      expect(navigate).not.toHaveBeenCalled();
    });
  });

  it('Cancel on a pristine page returns to the list at once; nothing is created', async () => {
    renderPage();
    await userEvent.click(screen.getByRole('button', { name: /^Cancel$/i }));
    expect(returnToList).toHaveBeenCalledTimes(1);
    expect(createMutation).not.toHaveBeenCalled();
  });

  it('Cancel on a dirty page asks first: Stay keeps it, Leave returns to the list', async () => {
    renderPage();
    await userEvent.type(screen.getByLabelText(/project name/i), 'Half typed');
    await userEvent.click(screen.getByRole('button', { name: /^Cancel$/i }));
    expect(returnToList).not.toHaveBeenCalled();
    // Shared UnsavedChangesDialog (F3a, 444d4ce88): destructive tone → alertdialog; keeping the
    // edits is the default, leaving is the explicit discard.
    const dialog = await screen.findByRole('alertdialog', { name: 'Discard your changes?' });
    expect(dialog).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /^Keep editing$/i }));
    expect(returnToList).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: /^Cancel$/i }));
    await userEvent.click(await screen.findByRole('button', { name: /^Discard$/i }));
    expect(returnToList).toHaveBeenCalledTimes(1);
    expect(createMutation).not.toHaveBeenCalled();
  });
});

describe('ProjectNew in the create shell (#2447)', () => {
  beforeEach(() => { feature.salesPipeline = true; navigate.mockClear(); returnToList.mockClear(); createMutation.mockReset(); });

  it('has one title above the panel, one phone back link and the bar at the window foot', () => {
    renderPage();
    expectCreateShell('New project', 'Back to Projects');
  });

  it('the back link asks before it drops a dirty form, and leaves for the list', async () => {
    renderPage();
    await userEvent.type(screen.getByLabelText(/project name/i), 'Half typed');
    await userEvent.click(screen.getByRole('button', { name: 'Back to Projects' }));
    expect(returnToList).not.toHaveBeenCalled();
    await userEvent.click(await screen.findByRole('button', { name: /^Discard$/i }));
    expect(returnToList).toHaveBeenCalledTimes(1);
  });

  it('the top-bar parent link asks before it drops a dirty form', async () => {
    const toParent = vi.fn();
    renderTopBar('/projects/new', toParent);
    renderPage();
    await userEvent.type(screen.getByLabelText(/project name/i), 'Half typed');
    await userEvent.click(parentCrumb());
    expect(await screen.findByRole('alertdialog', { name: 'Discard your changes?' })).toBeInTheDocument();
    expect(toParent).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: /^Discard$/i }));
    expect(toParent).toHaveBeenCalledWith('/projects');
  });
});
