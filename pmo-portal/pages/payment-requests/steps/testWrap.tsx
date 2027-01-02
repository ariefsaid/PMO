import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { StepEntryProvider } from './stepEntry';

/** Draws one part of the steps with a query client and a router of its own. */
export const draw = (ui: React.ReactElement) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(ui, { wrapper: ({ children }) => <QueryClientProvider client={client}><MemoryRouter><StepEntryProvider>{children}</StepEntryProvider></MemoryRouter></QueryClientProvider> });
};
