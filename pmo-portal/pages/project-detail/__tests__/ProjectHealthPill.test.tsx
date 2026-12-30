import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AfterFirstData } from '@/src/components/shell/AfterFirstData';
import { useAfterFirstData } from '@/src/components/shell/afterFirstDataContext';
import type { ProjectWithRefs } from '@/src/lib/db/projects';
import type { HealthSources } from '@/src/lib/projectHealth';
import { ProjectMoneyScopeContext } from '@/src/hooks/useProjectMoneyScope';
import { ToastProvider } from '@/src/components/blocks/Toast';
import ProjectDetailHeader from '../ProjectDetailHeader';

const known: HealthSources = {
  spending: { read: 'known', missing: 'spending' }, phases: { read: 'known', missing: 'phases' }, receivables: { read: 'known', missing: 'receivables' },
};
const h = vi.hoisted(() => ({ role: 'Project Manager', phone: false, calls: [] as unknown[][], attention: {} as { items: unknown[]; health?: unknown } }));
vi.mock('@/src/hooks/useProjectPosition', () => ({ useProjectAttention: (...args: unknown[]) => { h.calls.push(args); return h.attention; } }));
vi.mock('@/src/hooks/useIsDesktop', () => ({ useIsDesktop: () => !h.phone }));
vi.mock('@/src/hooks/useProjectVatEditability', () => ({ useProjectVatEditability: () => ({ data: { eligible: true }, isPending: false, isFetching: false, isError: false, refetch: vi.fn() }) }));
vi.mock('@/src/hooks/useProjects', () => {
  const m = { mutateAsync: vi.fn(), isPending: false };
  return { useProjectMutations: () => ({ archive: m, remove: m, setContractValue: m, updateHeader: m, create: m }) };
});
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'org-1' }, role: h.role }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ effectiveRole: h.role, realRole: h.role, canImpersonate: false, viewAs: vi.fn() }) }));

const over = { key: 'budget', what: 'Project over on spending', size: '$30 over' };
const late = { key: 'phases', what: 'Structure is late', size: '12 days late' };
const invoice = { key: 'ar', what: 'Customer invoice overdue', size: '9 days past due' };
const project = (status = 'Ongoing Project') => ({ id: 'p1', name: 'Hall', code: 'P-1', status, currency: 'USD', project_manager_id: 'u1', client: { name: 'Client' }, contract_value: 10 }) as unknown as ProjectWithRefs;
const Where = () => { const { pathname, hash } = useLocation(); return <output data-testid="where">{pathname + hash}</output>; };
const show = ({ status, scope = true, reads = 'settled' }: { status?: string; scope?: boolean; reads?: 'opening' | 'settled' } = {}) => render(
  <MemoryRouter initialEntries={['/projects/p1/tasks']}><ToastProvider><ProjectMoneyScopeContext.Provider value={scope}>
    <ProjectDetailHeader project={project(status)} compact healthReads={reads} /><Where />
  </ProjectMoneyScopeContext.Provider></ToastProvider></MemoryRouter>,
);

beforeEach(() => { h.role = 'Project Manager'; h.phone = false; h.calls = []; h.attention = { items: [], health: known }; });
afterEach(() => vi.clearAllMocks());

describe('the project header health pill (#2133)', () => {
  it('shows the worst fact and the number of others beside the lifecycle pill', () => {
    h.attention = { items: [invoice, late, over], health: known };
    show();
    expect(screen.getByRole('button', { name: 'Over budget +2' })).toBeVisible();
    expect(screen.getByText('Ongoing')).toBeVisible();
  });

  it('asks only for what the page already holds', () => {
    show();
    expect(h.calls.every((call) => (call[2] as { passive?: boolean }).passive === true)).toBe(true);
    expect(h.calls.length).toBeGreaterThan(0);
  });

  it.each([[late, 'Behind schedule'], [invoice, 'Invoice overdue']])('names a single fact without a count %#', (item, label) => {
    h.attention = { items: [item], health: known };
    show();
    expect(screen.getByRole('button', { name: label })).toBeVisible();
  });

  it('says on track when every check ran and found nothing', async () => {
    show();
    expect(await screen.findByText('On track')).toBeVisible();
  });

  it('lists every fact and what is missing, and opens Needs attention', async () => {
    h.attention = { items: [late, invoice], health: { ...known, spending: { read: 'failed', missing: 'spending' } } };
    show();
    await userEvent.click(screen.getByRole('button', { name: 'Behind schedule +1' }));
    const panel = await screen.findByTestId('project-health-panel');
    expect(panel).toHaveTextContent('Structure is late');
    expect(panel).toHaveTextContent('9 days past due');
    expect(panel).toHaveTextContent('Not known yet: spending');
    await userEvent.click(within(panel).getByRole('link', { name: 'Needs attention' }));
    expect(screen.getByTestId('where')).toHaveTextContent('/projects/p1#pd-attention');
  });

  it('opens the list on keyboard focus and closes it on Escape', async () => {
    h.attention = { items: [late], health: known };
    show();
    const pill = screen.getByRole('button', { name: 'Behind schedule' });
    for (let i = 0; i < 12 && document.activeElement !== pill; i += 1) await userEvent.tab();
    expect(await screen.findByTestId('project-health-panel')).toHaveTextContent('Structure is late');
    expect(pill).toHaveFocus();
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByTestId('project-health-panel')).not.toBeInTheDocument());
  });

  it('cannot judge while a check was not made, once the page has done its opening reads', async () => {
    h.attention = { items: [], health: { ...known, receivables: { read: 'unread', missing: 'receivables' } } };
    show();
    expect(screen.queryByText('Cannot judge yet')).not.toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Cannot judge yet' })).toBeVisible();
    expect(screen.queryByText('On track')).not.toBeInTheDocument();
  });

  // #3733: the page's first content waited for every element named "loading", and this pill waits for the first content.
  // Each waited for the other until the one-second quiet rule ended it, so the page's other reads started two seconds late.
  it('does not hold back the first content that it waits for itself', async () => {
    h.attention = { items: [], health: { ...known, spending: { read: 'unread', missing: 'spending' } } };
    const Page = () => <main><ProjectDetailHeader project={project()} compact healthReads={useAfterFirstData() ? 'settled' : 'opening'} /></main>;
    render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><ToastProvider><AfterFirstData><Page /></AfterFirstData></ToastProvider></MemoryRouter></QueryClientProvider>);
    // Inside the one second after which a stuck screen counts as settled by itself.
    await waitFor(() => expect(screen.getByRole('button', { name: 'Cannot judge yet' })).toBeVisible(), { timeout: 900 });
  });

  it.each([
    ['a check is loading', { items: [over], health: { ...known, phases: { read: 'loading', missing: 'phases' } } }, 'settled'],
    ['the page is still opening', { items: [], health: { ...known, phases: { read: 'unread', missing: 'phases' } } }, 'opening'],
  ] as const)('holds the width and shows no pill while %s', async (_name, attention, reads) => {
    h.attention = attention as unknown as typeof h.attention;
    show({ reads });
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(screen.getByTestId('project-health-pending')).toBeEmptyDOMElement();
    expect(screen.getByTestId('project-health-pending').className).toMatch(/\bw-/);
    expect(screen.queryByText('Cannot judge yet')).not.toBeInTheDocument();
  });

  it.each([
    ['a deal not yet won', { status: 'Leads' }, 'Project Manager'],
    ['a lost deal', { status: 'Loss Tender' }, 'Project Manager'],
    ['a role without project money', {}, 'Engineer'],
    ['a project outside the money scope', { scope: false }, 'Project Manager'],
  ])('shows nothing for %s', (_name, options, role) => {
    h.role = role;
    h.attention = { items: [over], health: known };
    show(options);
    expect(screen.queryByTestId('project-health')).not.toBeInTheDocument();
    expect(screen.queryByText('Over budget')).not.toBeInTheDocument();
    expect(h.calls).toEqual([]);
  });

  it('follows the lifecycle pill on a phone', () => {
    h.phone = true;
    h.attention = { items: [over], health: known };
    show();
    const row = screen.getByTestId('project-health').parentElement!;
    expect(row).toHaveTextContent('Ongoing');
    expect(row.className).toContain('flex-wrap');
  });
});
