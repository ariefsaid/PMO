import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { optionNames, pickOption } from '@/src/test/pickCombobox';
import { axe } from 'jest-axe';
import { AppError } from '@/src/lib/appError';

const PROJECT = 'p-1';
const h = vi.hoisted(() => ({
  links: { data: undefined as unknown, isPending: false, isError: false, refetch: vi.fn() },
  link: { mutateAsync: vi.fn(), isPending: false },
  unlink: { mutateAsync: vi.fn(), isPending: false },
  plan: { mutateAsync: vi.fn(), isPending: false },
  conn: { data: undefined as unknown },
  search: vi.fn(),
  accountById: vi.fn(),
  me: { id: 'u-pm', role: 'Project Manager' as string },
  role: { realRole: 'Project Manager' as string, effectiveRole: 'Project Manager' as string },
}));
vi.mock('@/src/lib/repositories/projectOdooChoices', () => ({ searchProjectOdooChoices: h.search, getProjectOdooAccountById: h.accountById }));
vi.mock('@/src/hooks/useOdoo', () => ({
  useOdooProjectLinks: () => h.links,
  useOdooSetup: (verb: string) => ({ 'link-project': h.link, 'unlink-project': h.unlink, 'set-analytic-plan': h.plan }[verb]),
  useOdooConnection: () => h.conn,
}));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { ...h.me, org_id: 'org-1' } }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => h.role }));
import { ProjectOdooLink } from './ProjectOdooLink';

const ACCOUNTS = [{ id: '101', code: 'PRJ-1', name: 'Bridge One' }, { id: '102', code: 'PRJ-2', name: 'Bridge Two' }, { id: '103', code: 'PRJ-3', name: 'Bridge Three' }];
beforeEach(() => {
  vi.clearAllMocks();
  h.links.data = { planId: 7, accounts: ACCOUNTS, linked: [] };
  h.links.isPending = false; h.links.isError = false;
  h.conn.data = undefined;
  h.me = { id: 'u-pm', role: 'Project Manager' };
  h.role = { realRole: 'Project Manager', effectiveRole: 'Project Manager' };
  h.search.mockImplementation(async (scope, query, offset) => {
    const { plans = [], accounts, linked } = h.links.data as {
      plans?: typeof ACCOUNTS; accounts: typeof ACCOUNTS; linked: Array<{ accountId: string }>;
    };
    const choices = scope === 'plans' ? plans : accounts.filter((row) => !linked.some((link) => link.accountId === row.id));
    const matches = choices.filter((row) => [row.code, row.name].some((value) => value?.toLowerCase().includes(query.toLowerCase())));
    return { rows: matches.slice(offset, offset + 25), hasMore: matches.length > offset + 25 };
  });
  h.accountById.mockResolvedValue(null);
  for (const m of [h.link, h.unlink, h.plan]) m.mutateAsync.mockResolvedValue({});
});
afterEach(cleanup);
const mount = (managerId: string | null = 'u-pm') => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const ui = <ProjectOdooLink projectId={PROJECT} managerId={managerId} />;
  return render(ui, { wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> });
};

it('the cost account field fills the width of its row', () => {
  mount();
  expect(screen.getByRole('combobox', { name: 'Cost account' }).closest('div.flex-col')).toHaveClass('w-full');
});

it('AC-ODC-050 the project\'s own manager picks a cost account from the plan and links it', async () => {
  mount();
  await pickOption(screen.getByRole('combobox', { name: 'Cost account' }), 'PRJ-2 Bridge Two');
  fireEvent.click(screen.getByRole('button', { name: 'Link' }));
  await waitFor(() => expect(h.link.mutateAsync).toHaveBeenCalledWith({ projectId: PROJECT, accountId: '102' }));
});

it('AC-ODC-050 accounts already held by another project are not offered', async () => {
  h.links.data = { planId: 7, accounts: ACCOUNTS, linked: [{ projectId: 'p-other', accountId: '101', attention: null }] };
  mount();
  expect(await optionNames(screen.getByRole('combobox', { name: 'Cost account' }))).toEqual(['PRJ-2 Bridge Two', 'PRJ-3 Bridge Three']);
});

it('searches cost accounts in the chosen plan beyond the first page and keeps the chosen label', async () => {
  h.links.data = {
    planId: 7,
    accounts: Array.from({ length: 30 }, (_, index) => ({ id: String(index), name: `Project ${index}`, code: `AC-${index}` })),
    linked: [],
  };
  mount();
  const picker = screen.getByRole('combobox', { name: 'Cost account' });
  await userEvent.click(picker);
  expect(await screen.findByRole('button', { name: 'Show more cost accounts' })).toBeInTheDocument();
  expect(screen.queryByRole('option', { name: 'AC-29 Project 29' })).toBeNull();
  await userEvent.type(screen.getByRole('combobox', { name: /^search/i }), 'AC-29');
  await userEvent.click(await screen.findByRole('option', { name: 'AC-29 Project 29' }));
  expect(h.search).toHaveBeenCalledWith(7, 'AC-29', 0);
  expect(picker).toHaveTextContent('AC-29 Project 29');
});

it('keeps a picked account while the project stays in the same plan and clears it when the plan changes', async () => {
  const view = mount();
  await pickOption(screen.getByRole('combobox', { name: 'Cost account' }), 'PRJ-2 Bridge Two');
  view.rerender(<ProjectOdooLink projectId="p-2" managerId="u-pm" />);
  expect(screen.getByRole('combobox', { name: 'Cost account' })).toHaveTextContent('PRJ-2 Bridge Two');

  h.links.data = { planId: 8, accounts: [], linked: [] };
  view.rerender(<ProjectOdooLink projectId="p-2" managerId="u-pm" />);
  expect(screen.getByRole('combobox', { name: 'Cost account' })).toHaveTextContent('Choose…');
  expect(screen.getByRole('button', { name: 'Link' })).toBeDisabled();
});

it('looks up a saved account by id when it is outside the link snapshot', async () => {
  h.links.data = { planId: 7, accounts: [], linked: [{ projectId: PROJECT, accountId: '900', attention: 'archived' }] };
  h.accountById.mockResolvedValue({ id: '900', code: 'PRJ-900', name: 'Bridge Outside the Snapshot' });
  mount('u-someone-else');
  expect(await screen.findByText('PRJ-900 Bridge Outside the Snapshot')).toBeInTheDocument();
  expect(h.accountById).toHaveBeenCalledWith('900');
});

it('a linked project shows its cost account and can be unlinked', async () => {
  h.links.data = { planId: 7, accounts: ACCOUNTS, linked: [{ projectId: PROJECT, accountId: '101', attention: null }] };
  mount();
  expect(screen.getByText('PRJ-1 Bridge One')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Unlink' }));
  await waitFor(() => expect(h.unlink.mutateAsync).toHaveBeenCalledWith({ projectId: PROJECT }));
});

it('AC-ODC-054 a link that needs attention says why', () => {
  h.links.data = { planId: 7, accounts: ACCOUNTS, linked: [{ projectId: PROJECT, accountId: '101', attention: 'archived' }] };
  mount();
  expect(screen.getByText(/Needs attention/)).toBeInTheDocument();
  expect(screen.getByText(/archived in Odoo/)).toBeInTheDocument();
});

it('AC-ODC-050 a PM of another project sees the link but no controls', () => {
  h.links.data = { planId: 7, accounts: ACCOUNTS, linked: [{ projectId: PROJECT, accountId: '101', attention: null }] };
  mount('u-someone-else');
  expect(screen.getByText('PRJ-1 Bridge One')).toBeInTheDocument();
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
  cleanup();
  h.links.data = { planId: 7, accounts: ACCOUNTS, linked: [] };
  mount('u-someone-else');
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
  expect(screen.queryByLabelText('Cost account')).not.toBeInTheDocument();
});

it('an Engineer, Finance user, or an admin viewing as another role gets no controls; an Admin does', () => {
  for (const role of ['Engineer', 'Finance']) { h.role = { realRole: role, effectiveRole: role }; mount(); expect(screen.queryByRole('button')).not.toBeInTheDocument(); cleanup(); }
  h.role = { realRole: 'Admin', effectiveRole: 'Engineer' }; mount(); expect(screen.queryByRole('button')).not.toBeInTheDocument(); cleanup();
  h.role = { realRole: 'Admin', effectiveRole: 'Admin' }; mount('u-other'); expect(screen.getByRole('button', { name: 'Link' })).toBeInTheDocument();
});

it('a refused link is explained in plain words and keeps the pick', async () => {
  h.link.mutateAsync.mockRejectedValue(new AppError('cost account already linked to PRJ-26-0001', 'REFUSED'));
  mount();
  await pickOption(screen.getByRole('combobox', { name: 'Cost account' }), 'PRJ-2 Bridge Two');
  fireEvent.click(screen.getByRole('button', { name: 'Link' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(/already linked to another project/i);
  expect(screen.getByRole('combobox', { name: 'Cost account' })).toHaveTextContent('PRJ-2 Bridge Two');
});

it('with no plan chosen an Admin chooses one; a project manager is told to ask', async () => {
  h.links.data = { planId: null, plans: [{ id: '7', name: 'Projects' }], accounts: [], linked: [] };
  h.role = { realRole: 'Admin', effectiveRole: 'Admin' };
  mount();
  await pickOption(screen.getByRole('combobox', { name: 'Analytic plan' }), 'Projects');
  fireEvent.click(screen.getByRole('button', { name: 'Use this plan' }));
  await waitFor(() => expect(h.plan.mutateAsync).toHaveBeenCalledWith({ planId: '7' }));
  cleanup();
  h.role = { realRole: 'Project Manager', effectiveRole: 'Project Manager' };
  mount();
  expect(screen.getByText(/ask an administrator/i)).toBeInTheDocument();
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
});

it('AC-ODC-014 while Odoo is unreachable the screen still shows the mirror controls and the unavailable notice with its age', () => {
  h.conn.data = { status: 'active', activated: true, connection: { state: 'unreachable', failures: 3, last_ok_at: '2026-11-01T14:05:00Z', last_checked_at: '2026-11-01T14:05:00Z', error_class: 'unreachable', missing: [] } };
  mount();
  const note = screen.getByRole('status');
  expect(note).toHaveTextContent('Odoo cannot be reached');
  expect(note).toHaveTextContent(/as of \d{1,2}[:.]\d{2}/);
  expect(screen.getByLabelText('Cost account')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Link' })).toBeInTheDocument();
});

it('AC-ODC-014 a healthy connection shows no notice, only the controls', () => {
  const fresh = new Date(Date.now() - 30_000).toISOString();
  h.conn.data = { status: 'active', activated: true, connection: { state: 'healthy', failures: 0, last_ok_at: fresh, last_checked_at: fresh, error_class: null, missing: [] } };
  mount();
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
  expect(screen.getByLabelText('Cost account')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Link' })).toBeInTheDocument();
});

it('a failed read offers a retry', () => {
  h.links.data = undefined; h.links.isError = true;
  mount();
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(h.links.refetch).toHaveBeenCalled();
});

it('AC-ODC-084 has no axe violations', async () => {
  const { container } = mount();
  expect((await axe(container, { rules: { region: { enabled: false } } })).violations).toEqual([]);
});
