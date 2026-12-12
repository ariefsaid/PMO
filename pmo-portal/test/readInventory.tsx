import React from 'react';
import { type QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router';
import { AuthContext, type Role } from '@/src/auth/AuthContext';
import { ImpersonationProvider } from '@/src/auth/impersonation';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { queryClient } from '@/src/lib/queryClient';
import { signedOutAuth } from './signedOutTestAuth';

export function ReadsHarness({ role, path, route, children, onClient }: { role: Role; path: string; route: string; children: React.ReactNode; onClient?: (client: QueryClient) => void }) {
  // The app's own singleton client (ADR-0005): hooks that name it directly (useErpItemOptions) share its cache with the provider.
  const client = queryClient;
  onClient?.(client);
  const auth = React.useMemo(() => ({
    ...signedOutAuth(),
    session: { access_token: 't' } as never,
    role,
    currentUser: { id: 'u-1', org_id: 'org-1', role, full_name: 'Test User', email: 't@example.test' } as never,
  }), [role]);
  return (
    <AuthContext.Provider value={auth}>
      <ImpersonationProvider realRole={role}>
        <QueryClientProvider client={client}>
          <ToastProvider>
            <MemoryRouter initialEntries={[path]}>
              <Routes><Route path={route} element={children} /></Routes>
            </MemoryRouter>
          </ToastProvider>
        </QueryClientProvider>
      </ImpersonationProvider>
    </AuthContext.Provider>
  );
}
