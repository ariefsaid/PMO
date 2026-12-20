import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useUploadDestination, useUploadFailureText } from './useUploadDestination';

const h = vi.hoisted(() => ({ feature: true, status: vi.fn(), defaultLibrary: vi.fn() }));
vi.mock('@/src/auth/useFeature', () => ({ useFeature: () => h.feature }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'user-a', org_id: 'org-a' } }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: null, effectiveRole: null }) }));
vi.mock('@/src/lib/m365/connectClient', () => ({ getM365ConnectionStatus: () => h.status() }));
vi.mock('@/src/lib/repositories', () => ({
  repositories: { m365DocumentSettings: { getDefaultLibrary: () => h.defaultLibrary() } },
}));

const render = () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return renderHook(() => useUploadDestination(), {
    wrapper: ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });
};

beforeEach(() => {
  h.feature = true;
  h.status.mockReset().mockResolvedValue({ connected: true, status: 'active' });
  h.defaultLibrary.mockReset().mockResolvedValue(null);
});

describe('document-preview AC-008 useUploadDestination', () => {
  it('uses SharePoint when the org has a default library', async () => {
    h.defaultLibrary.mockResolvedValue({ drive_id: 'd', site_id: 's' });
    const { result } = render();
    await waitFor(() => expect(result.current).toEqual({ kind: 'microsoft' }));
  });

  it('uses private storage when there is no default library or the module is off', async () => {
    const { result } = render();
    await waitFor(() => expect(result.current).toEqual({ kind: 'private' }));
    h.feature = false;
    h.defaultLibrary.mockResolvedValue({ drive_id: 'd' });
    expect(render().result.current).toEqual({ kind: 'private' });
  });

  it('is unknown while settings load and when the settings read fails: never "no library"', async () => {
    h.defaultLibrary.mockReturnValue(new Promise(() => {}));
    expect(render().result.current).toEqual({ kind: 'unknown' });
    h.defaultLibrary.mockRejectedValue(new Error('boom'));
    const { result } = render();
    await new Promise((r) => setTimeout(r, 0));
    expect(result.current).toEqual({ kind: 'unknown' });
  });

  it('#3617 opening a record page makes no Microsoft connection-check call', async () => {
    h.defaultLibrary.mockResolvedValue({ drive_id: 'd', site_id: 's' });
    const { result } = render();
    await waitFor(() => expect(result.current).toEqual({ kind: 'microsoft' }));
    expect(h.status).not.toHaveBeenCalled();
  });

  it('#3617 an org without Microsoft 365 makes no Microsoft read at all', async () => {
    h.feature = false;
    expect(render().result.current).toEqual({ kind: 'private' });
    await new Promise((r) => setTimeout(r, 0));
    expect(h.status).not.toHaveBeenCalled();
    expect(h.defaultLibrary).not.toHaveBeenCalled();
  });
});

describe('document-preview AC-008 recovery copy', () => {
  it.each([
    ['folder', /no SharePoint folder yet.*Nothing was saved/],
    ['consent', /one more permission.*Nothing was saved/],
    ['connection', /Connect your Microsoft account.*Nothing was saved/],
    ['access', /refused the upload.*Nothing was saved/],
    ['entitlement', /isn't set up for Microsoft documents.*Nothing was saved/],
    ['unavailable', /could not store the file.*Nothing was saved/],
    ['invalid', /too large or.*type.*Nothing was saved/],
  ] as const)('%s says nothing was saved', (kind, pattern) => {
    expect(renderHook(() => useUploadFailureText()).result.current(kind)).toMatch(pattern);
  });

  it('an attach failure on a purchase file does not point at a picker that purchase files do not have', () => {
    const text = renderHook(() => useUploadFailureText()).result.current;
    expect(text('attach')).toMatch(/Microsoft picker/);
    const purchase = text('attach', { purchase: true });
    expect(purchase).toMatch(/in SharePoint but was not recorded here/);
    expect(purchase).not.toMatch(/picker/);
  });
});
