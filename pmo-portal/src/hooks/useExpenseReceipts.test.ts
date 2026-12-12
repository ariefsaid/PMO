import { it, expect, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';

const repo = vi.hoisted(() => ({
  list: vi.fn().mockResolvedValue([]),
  prepareUpload: vi.fn().mockResolvedValue({ signedUrl: 'https://example.test/upload', path: 'org/claim/file/receipt.pdf' }),
  confirmUpload: vi.fn(),
  cleanupObject: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('@/src/lib/repositories', () => ({ repositories: { expenseReceipts: repo } }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { org_id: 'org' } }) }));
vi.mock('@/src/lib/uploadTransport', () => ({
  uploadWithProgress: vi.fn().mockResolvedValue(undefined),
  classifyUploadError: () => ({ type: 'server', message: 'Upload failed' }),
}));

import { useExpenseReceipts } from './useExpenseReceipts';

it('removes an uploaded receipt if its record is refused', async () => {
  const refusal = new Error('record refused');
  repo.confirmUpload.mockRejectedValueOnce(refusal);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const wrapper = ({ children }: { children: React.ReactNode }) => React.createElement(QueryClientProvider, { client }, children);
  const { result } = renderHook(() => useExpenseReceipts('claim'), { wrapper });

  await expect(act(async () => result.current.upload.mutateAsync(new File(['x'], 'receipt.pdf', { type: 'application/pdf' })))).rejects.toBe(refusal);
  expect(repo.cleanupObject).toHaveBeenCalledWith('org/claim/file/receipt.pdf');
});
