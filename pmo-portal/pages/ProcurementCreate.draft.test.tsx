// #3570: an unsaved purchase request survives an interruption and never reaches another person. Mocks follow ProcurementCreate.purchaseType.test.tsx.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createBrowserRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthContext, type AuthContextValue } from '@/src/auth/AuthContext';
import ProcurementCreate from './ProcurementCreate';

const mocks = vi.hoisted(() => ({
  createAtomic: vi.fn(),
  projectQuery: { data: [{ value: 'p1', label: 'Project One' }], isPending: false, isError: false, refetch: vi.fn() },
  vendorQuery: { data: [{ value: 'v1', label: 'Supplier One' }], isPending: false, isError: false, refetch: vi.fn() },
}));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => (_action: never, entity: string) => entity === 'procurement' }));
vi.mock('@/src/auth/impersonation', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/src/auth/impersonation')>(), useOptionalRealRole: () => 'Engineer',
}));
vi.mock('@/src/hooks/usePurchaseTypes', () => ({ usePurchaseTypesEnabled: () => ({ data: false }), usePurchaseTypes: () => ({ data: [] }) }));
vi.mock('@/src/hooks/useOrgCurrency', () => ({ useOrgCurrency: () => 'USD', useOrgCurrencyState: () => ({ currency: 'USD', isResolved: true, isError: false }) }));
vi.mock('@/src/hooks/useFkOptions', () => ({ useProjectOptions: () => mocks.projectQuery, useVendorOptions: () => mocks.vendorQuery }));
vi.mock('@/src/hooks/useProcurementCrud', () => ({ useCreateProcurementWithItems: () => ({ mutateAsync: mocks.createAtomic, isPending: false }) }));
vi.mock('@/src/components/blocks/Toast', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/src/components/blocks/Toast')>(), useToast: () => ({ toast: vi.fn() }),
}));

const open = async (userId = 'ana', orgId = 'org-1', url = '/procurement/new') => {
  window.history.replaceState(null, '', '/somewhere');
  const router = createBrowserRouter([
    { path: '/somewhere', element: <div>start</div> },
    { path: '/procurement', element: <div>list</div> },
    { path: '/procurement/new', element: <ProcurementCreate /> },
    { path: '/procurement/:id', element: <div>saved</div> },
  ]);
  const who = { currentUser: { id: userId, org_id: orgId }, session: { user: { id: userId, last_sign_in_at: 't1' } } } as unknown as AuthContextValue;
  const view = render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <AuthContext.Provider value={who}><RouterProvider router={router} /></AuthContext.Provider>
    </QueryClientProvider>,
  );
  await act(async () => { await router.navigate(url); });
  return view;
};
const type = (label: RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
/** A title, one added line and a second line still in the entry row, as a phone call finds them. */
const startRequest = async () => {
  type(/^Title/, 'Cable for level 2');
  type(/^New item description/, 'Cable'); type(/^New item quantity/, '10'); type(/^New item unit price/, '5');
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: /^Add/ })); });
  type(/^New item description/, 'Clips'); type(/^New item quantity/, '40');
};

describe('an unsaved purchase request', () => {
  beforeEach(() => { localStorage.clear(); vi.clearAllMocks(); mocks.createAtomic.mockResolvedValue({ id: 'new1' }); });
  afterEach(() => { cleanup(); localStorage.clear(); });

  it('comes back with its added line and the line still being typed, and says so', async () => {
    const first = await open();
    await startRequest();
    first.unmount();
    await open();
    expect(screen.getByTestId('draft-restored')).toHaveTextContent(/unsaved request from .* is back/i);
    expect(screen.getByLabelText(/^Title/)).toHaveValue('Cable for level 2');
    expect(screen.getByText('Cable')).toBeInTheDocument();
    expect(screen.getByLabelText(/^New item description/)).toHaveValue('Clips');
    expect(screen.getByLabelText(/^New item quantity/)).toHaveValue('40');
  });

  it.each([['person', 'budi', 'org-1'], ['organisation', 'ana', 'org-2']])('is never offered to another %s', async (_what, user, org) => {
    const first = await open();
    await startRequest();
    first.unmount();
    await open(user, org);
    expect(screen.queryByTestId('draft-restored')).toBeNull();
    expect(screen.getByLabelText(/^Title/)).toHaveValue('');
  });

  it('is not put over a form that a link started for a project', async () => {
    const first = await open();
    await startRequest();
    first.unmount();
    await open('ana', 'org-1', '/procurement/new?project=p1');
    expect(screen.queryByTestId('draft-restored')).toBeNull();
    expect(screen.getByLabelText(/^Title/)).toHaveValue('');
  });

  it('goes away when the request is saved, on Start over and on a deliberate discard', async () => {
    await open();
    await startRequest();
    expect(localStorage).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    expect(await screen.findByText('saved')).toBeInTheDocument();
    expect(localStorage).toHaveLength(0);
    cleanup();

    const first = await open();
    await startRequest();
    first.unmount();
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'Start over' }));
    expect(screen.getByLabelText(/^Title/)).toHaveValue('');
    expect(screen.getByLabelText(/^New item description/)).toHaveValue('');
    expect(screen.queryByText('Cable')).toBeNull();
    expect(localStorage).toHaveLength(0);

    await startRequest();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Discard' }));
    expect(await screen.findByText('list')).toBeInTheDocument();
    expect(localStorage).toHaveLength(0);
  });

  it('a save whose answer was lost is retried as the same request after a reload, so one request is stored', async () => {
    mocks.createAtomic.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    const first = await open();
    await startRequest();
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    expect(await screen.findByRole('button', { name: 'Check request status' })).toBeInTheDocument();
    first.unmount();
    await open();
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(mocks.createAtomic).toHaveBeenCalledTimes(2));
    expect(mocks.createAtomic.mock.calls[1][0]).toEqual(mocks.createAtomic.mock.calls[0][0]);
  });
});
