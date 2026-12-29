import { describe, it, expect, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import React from 'react';
import { recordContractualNameForPath, recordLabelForPath } from '@/src/components/shell/routeMatch';

const { dal } = vi.hoisted(() => ({
  dal: {
    listProjects: vi.fn(async () => []),
    listProcurements: vi.fn(async () => []),
    getSalesPipeline: vi.fn(async () => ({ projects: [] })),
    list: vi.fn(async () => []),
  },
}));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { org_id: 'org-1' } }) }));
vi.mock('@/src/lib/db/projects', () => ({ listProjects: dal.listProjects }));
vi.mock('@/src/lib/db/procurements', () => ({ listProcurements: dal.listProcurements }));
vi.mock('@/src/lib/db/dashboard', () => ({ getSalesPipeline: dal.getSalesPipeline }));
vi.mock('@/src/lib/repositories', () => ({
  repositories: { company: dal, contact: dal, incident: dal, meeting: dal, project: dal },
}));

import { useCachedRecordLists } from './useCachedRecordLists';

function setup(path: string, search = '') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
  return { qc, ...renderHook(() => useCachedRecordLists(path, search), { wrapper }) };
}

describe('AC-OVERFETCH-001 shell breadcrumb reads the cache and never triggers a list fetch', () => {
  it('names a material request from its detail query', async () => {
    const { qc, result } = setup('/material-requests/r1/edit');
    act(() => { qc.setQueryData(['material-requests', 'org-1', 'one', 'r1'], { id: 'r1', number: 'MRQ-1' }); });
    await waitFor(() => expect(recordLabelForPath('/material-requests/r1/edit', result.current.lists)).toBe('MRQ-1'));
    expect(result.current.resolved).toBe(true);
    expect(qc.isFetching()).toBe(0);
  });
  it.each(['/projects/p1', '/procurement/pr1', '/companies/c1', '/contacts/k1', '/incidents/i1', '/meetings/m1', '/views/v1'])(
    'mounting on %s with an empty cache fires no list query',
    (path) => {
      const { qc } = setup(path);
      expect(qc.isFetching()).toBe(0);
      for (const fn of Object.values(dal)) expect(fn).not.toHaveBeenCalled();
    },
  );

  it('names a contact from the palette\'s name list, which has its own key apart from full contact rows', async () => {
    const { qc, result } = setup('/contacts/k1');
    act(() => { qc.setQueryData(['contacts', 'org-1', 'names'], [{ id: 'k1', full_name: 'Sari Dewi' }]); });
    await waitFor(() => expect(recordLabelForPath('/contacts/k1', result.current.lists)).toBe('Sari Dewi'));
    expect(qc.getQueryData(['contacts', 'org-1'])).toBeUndefined();
  });

  it('#3093 names a safety day by its work order once the day and the work order are cached', async () => {
    const { qc, result } = setup('/safety-days/sd1');
    expect(result.current.resolved).toBe(false);
    act(() => {
      qc.setQueryData(['safety-days', 'org-1', 'detail', 'sd1'], { day: { id: 'sd1', work_order_id: 'wo1' } });
      qc.setQueryData(['work-order', 'org-1', 'wo1'], { id: 'wo1', wo_number: 'WO-0007', title: 'Pump', project_id: 'p1' });
    });
    await waitFor(() => expect(result.current.lists.workOrders?.[0]?.wo_number).toBe('WO-0007'));
    expect(result.current.lists.safetyDays).toEqual([{ id: 'sd1', work_order_id: 'wo1' }]);
    expect(result.current.resolved).toBe(true);
    expect(qc.isFetching()).toBe(0);
  });

  it('#3858 names a safety day that is not started by the work order in its address', async () => {
    const { qc, result } = setup('/safety-days/new', '?workOrder=wo1&date=2026-03-10');
    act(() => { qc.setQueryData(['work-order', 'org-1', 'wo1'], { id: 'wo1', wo_number: 'WO-0142', title: 'Trays', project_id: 'p1' }); });
    await waitFor(() => expect(result.current.lists.workOrders?.[0]?.wo_number).toBe('WO-0142'));
    expect(result.current.lists.safetyDays).toEqual([{ id: 'new', work_order_id: 'wo1' }]);
  });

  it('shows an unresolved crumb on a cold deep link, then the name once the page\'s own detail query lands', async () => {
    const { qc, result } = setup('/projects/p1');
    expect(recordLabelForPath('/projects/p1', result.current.lists)).toBeUndefined();
    expect(result.current.resolved).toBe(false);
    act(() => {
      qc.setQueryData(['project', 'org-1', 'p1'], { id: 'p1', name: 'Contractual Harbour Fit-Out', short_name: 'North Terminal', status: 'Ongoing Project' });
    });
    await waitFor(() =>
      expect(recordLabelForPath('/projects/p1', result.current.lists)).toBe('North Terminal'),
    );
    expect(recordContractualNameForPath('/projects/p1', result.current.lists)).toBe('Contractual Harbour Fit-Out');
    expect(result.current.resolved).toBe(true);
  });

  it('AC-002 #1325: cached project list keeps the alias and does not issue another list read', () => {
    const qc = new QueryClient();
    qc.setQueryData(['projects', 'org-1'], [{ id: 'p1', name: 'Contractual Harbour Fit-Out', short_name: 'North Terminal' }]);
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(() => useCachedRecordLists('/projects/p1'), { wrapper });
    expect(recordLabelForPath('/projects/p1', result.current.lists)).toBe('North Terminal');
    expect(recordContractualNameForPath('/projects/p1', result.current.lists)).toBe('Contractual Harbour Fit-Out');
    expect(result.current.lists.projects?.[0].short_name).toBe('North Terminal');
    expect(qc.isFetching()).toBe(0);
  });

  it('resolves the work order project from the existing project detail query', async () => {
    const { qc, result } = setup('/work-orders/w1');
    act(() => {
      qc.setQueryData(['work-order', 'org-1', 'w1'], { id: 'w1', wo_number: 'WO-1', title: 'Install', project_id: 'p1' });
      qc.setQueryData(['project', 'org-1', 'p1'], { id: 'p1', name: 'Harbour Fit-Out', short_name: 'Harbour' });
    });
    await waitFor(() => expect(result.current.lists.projects?.find((p) => p.id === 'p1')?.name).toBe('Harbour Fit-Out'));
    expect(qc.isFetching()).toBe(0);
  });
  it('resolves a work order breadcrumb from the page query without an extra fetch', async () => {
    const { qc, result } = setup('/work-orders/w1');
    expect(result.current.resolved).toBe(false);
    act(() => { qc.setQueryData(['work-order', 'org-1', 'w1'], { id: 'w1', wo_number: 'WO-1', title: 'Install' }); });
    await waitFor(() => expect(result.current.resolved).toBe(true));
    expect(recordLabelForPath('/work-orders/w1', result.current.lists)).toBe('WO-1');
    expect(qc.isFetching()).toBe(0);
  });
  it('UXS-038: resolves a cold expense detail from its own cached record query', async () => {
    const { qc, result } = setup('/expenses/claim-1');
    expect(result.current.resolved).toBe(false);
    act(() => {
      qc.setQueryData(['expense-claim', 'org-1', 'claim-1'], {
        id: 'claim-1', claim_number: 'EXP-2048', title: 'Site travel',
      });
    });
    await waitFor(() => expect(result.current.resolved).toBe(true));
    expect(recordLabelForPath('/expenses/claim-1', result.current.lists)).toBe('EXP-2048');
    expect(qc.isFetching()).toBe(0);
  });

  it('#1512 a stock document detail (and its /edit route) resolves its number from the page\'s own query', async () => {
    const { qc, result } = setup('/stock/documents/d1/edit');
    expect(result.current.resolved).toBe(false);
    act(() => { qc.setQueryData(['stock-document', 'org-1', 'd1'], { id: 'd1', number: 'CNT-000007' }); });
    await waitFor(() => expect(result.current.resolved).toBe(true));
    expect(recordLabelForPath('/stock/documents/d1/edit', result.current.lists)).toBe('CNT-000007');
    expect(qc.isFetching()).toBe(0);
  });

  it('AC-EQU-017 an equipment asset detail resolves its name from the paged asset list the page reads', async () => {
    const { qc, result } = setup('/equipment/assets/a1');
    expect(result.current.resolved).toBe(false);
    // The same key and shape `useEquipmentAssetPages` writes: a breadcrumb bound to another key stays on "Loading…".
    act(() => { qc.setQueryData(['equipment-assets', 'org-1', 'pages'], { pages: [{ rows: [{ id: 'a0', name: 'Other' }] }, { rows: [{ id: 'a1', name: 'Loader 1' }] }], pageParams: [0, 1] }); });
    await waitFor(() => expect(result.current.resolved).toBe(true));
    expect(recordLabelForPath('/equipment/assets/a1', result.current.lists)).toBe('Loader 1');
    expect(qc.isFetching()).toBe(0);
  });

  it('a person record resolves its name from the page\'s own by-id read', async () => {
    const { qc, result } = setup('/equipment/people/p1');
    expect(result.current.resolved).toBe(false);
    act(() => { qc.setQueryData(['people', 'org-1', 'p1'], { id: 'p1', code: 'P-1', name: 'Rigger One', org_id: 'org-1' }); });
    await waitFor(() => expect(result.current.resolved).toBe(true));
    expect(recordLabelForPath('/equipment/people/p1', result.current.lists)).toBe('Rigger One');
    expect(qc.isFetching()).toBe(0);
  });

  it('FR-IMP-074 a site float detail resolves its project name from the cached float list', async () => {
    const { qc, result } = setup('/imprest/f1');
    expect(result.current.resolved).toBe(false);
    act(() => { qc.setQueryData(['imprest-floats', 'org-1'], { rows: [{ id: 'f1', project: { name: 'Site Alpha' } }], truncated: false }); });
    await waitFor(() => expect(result.current.resolved).toBe(true));
    expect(recordLabelForPath('/imprest/f1', result.current.lists)).toBe('Site Alpha');
    expect(qc.isFetching()).toBe(0);
  });

  it('FR-IMP-074 a cold deep link to a site float names its crumb from the page\'s own by-id read', async () => {
    const { qc, result } = setup('/imprest/f1');
    expect(result.current.resolved).toBe(false);
    act(() => { qc.setQueryData(['imprest-float', 'org-1', 'f1'], { id: 'f1', project: { name: 'Site Alpha' } }); });
    await waitFor(() => expect(result.current.resolved).toBe(true));
    expect(recordLabelForPath('/imprest/f1', result.current.lists)).toBe('Site Alpha');
    expect(qc.isFetching()).toBe(0);
  });

  it('resolves a not-found detail (settled with no record) so the crumb stops saying Loading', async () => {
    const { qc, result } = setup('/projects/p2');
    act(() => {
      qc.setQueryData(['project', 'org-1', 'p2'], null);
    });
    await waitFor(() => expect(result.current.resolved).toBe(true));
    expect(recordLabelForPath('/projects/p2', result.current.lists)).toBeUndefined();
  });

  it('uses an already-cached index list without fetching', () => {
    const qc = new QueryClient();
    qc.setQueryData(['companies', 'org-1', 'all'], [{ id: 'c1', name: 'Acme' }]);
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(() => useCachedRecordLists('/companies/c1'), { wrapper });
    expect(recordLabelForPath('/companies/c1', result.current.lists)).toBe('Acme');
    expect(result.current.resolved).toBe(true);
    expect(dal.list).not.toHaveBeenCalled();
  });
});

describe("#891 the shell cache subscription never updates the shell during another component's render", () => {
  /** A page-shaped consumer of the queries the shell reads passively (#840/#891). */
  const PageQueries = () => {
    const pipeline = useQuery({ queryKey: ['sales-pipeline', 'org-1'], queryFn: async () => ({ projects: [{ id: 'd1', name: 'Deal 1' }] }) });
    const procurements = useQuery({ queryKey: ['procurements', 'org-1'], queryFn: async () => [{ id: 'pr1' }] });
    const projects = useQuery({ queryKey: ['projects', 'org-1'], queryFn: async () => [{ id: 'p1' }] });
    return <div data-testid="page-status">{pipeline.status}:{procurements.status}:{projects.status}</div>;
  };

  const ShellCrumb = () => {
    const { lists } = useCachedRecordLists('/sales');
    return <div data-testid="shell-projects">{lists.projects?.length ?? 0}</div>;
  };

  it('a page mounted AFTER the shell (lazy chunk) logs NO React "Cannot update a component" warning, and the shell still reads the page\'s data', async () => {
    const { act, render, waitFor } = await import('@testing-library/react');
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    function App({ children }: { children: React.ReactNode }) {
      const [pageMounted, setPageMounted] = React.useState(false);
      return (
        <QueryClientProvider client={qc}>
          <ShellCrumb />
          {pageMounted ? children : null}
          <button onClick={() => setPageMounted(true)}>mount-page</button>
        </QueryClientProvider>
      );
    }
    const user = (await import('@testing-library/user-event')).default.setup();
    const { getByText } = render(
      <App>
        <PageQueries />
      </App>,
    );
    await act(async () => { await new Promise((r) => setTimeout(r, 10)); });
    await user.click(getByText('mount-page'));
    // The page's queries settle AND the shell picked their data up — the subscription still works.
    await waitFor(() => expect(document.querySelector('[data-testid="page-status"]')?.textContent).toBe('success:success:success'));
    await waitFor(() => expect(document.querySelector('[data-testid="shell-projects"]')?.textContent).toBe('1'));
    // React logs this warning with a format string + substitutions — join before asserting.
    const logged = consoleError.mock.calls.map((call) => call.map(String).join(' ')).join('\n');
    expect(logged).not.toContain('Cannot update a component');
    consoleError.mockRestore();
  });
});

describe('AC-OVERFETCH-001 the passive cache read never poisons the page\'s own query', () => {
  it('a page observer on the same key still refetches successfully after invalidation while the shell reader is mounted', async () => {
    const { useQuery } = await import('@tanstack/react-query');
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    );
    const pageFn = vi.fn(async () => [{ id: 'p1' }]);
    const { result } = renderHook(
      () => ({
        shell: useCachedRecordLists('/projects/p1'),
        page: useQuery({ queryKey: ['projects', 'org-1'], queryFn: pageFn }),
      }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.page.status).toBe('success'));
    expect(pageFn).toHaveBeenCalledTimes(1);
    await act(async () => {
      await qc.invalidateQueries({ queryKey: ['projects', 'org-1'] });
    });
    expect(pageFn).toHaveBeenCalledTimes(2);
    expect(result.current.page.status).toBe('success');
    expect(result.current.page.error).toBeNull();
    expect(result.current.shell.lists.projects).toEqual([{ id: 'p1' }]);
  });
});

describe('shell perf: the record-list hook watches the query cache through one subscription', () => {
  it('subscribes once to the query cache, not once per watched list', () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const subscribe = vi.spyOn(qc.getQueryCache(), 'subscribe');
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    );
    renderHook(() => useCachedRecordLists('/projects/p1'), { wrapper });
    expect(subscribe).toHaveBeenCalledTimes(1);
  });

  it('does not re-render when an unrelated query changes', async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    );
    let renders = 0;
    renderHook(() => { renders += 1; return useCachedRecordLists('/projects/p1'); }, { wrapper });
    const before = renders;
    act(() => {
      qc.setQueryData(['something-else', 'org-1'], { a: 1 });
      qc.setQueryData(['another-unrelated-query', 'org-1'], { b: 2 });
    });
    await act(async () => { await Promise.resolve(); });
    expect(renders).toBe(before);
  });
});
