import { expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
const h = vi.hoisted(() => ({ scope: vi.fn().mockResolvedValue([]), target: vi.fn().mockResolvedValue(80) }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { org_id: 'org' } }) }));
vi.mock('@/src/lib/repositories/crews', () => ({ crewLoanRepository: { supervisorCrews: h.scope }, attendanceRateRepository: { target: h.target } }));
import { useSupervisorLoanCrews } from './useCrewLoans';
import { useAttendanceTarget } from './useAttendanceRate';
it('starts no hidden crew reads, then reads each once when applicable', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const { rerender, result } = renderHook(({ enabled }) => ({ scope: useSupervisorLoanCrews(enabled), target: useAttendanceTarget(enabled) }), { wrapper, initialProps: { enabled: false } });
  expect(h.scope).toHaveBeenCalledTimes(0);
  expect(h.target).toHaveBeenCalledTimes(0);
  rerender({ enabled: true });
  await waitFor(() => expect(result.current.target.data).toBe(80));
  expect(h.scope).toHaveBeenCalledTimes(1);
  expect(h.target).toHaveBeenCalledTimes(1);
});
