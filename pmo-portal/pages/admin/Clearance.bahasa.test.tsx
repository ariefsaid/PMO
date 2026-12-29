/** AC-CLR-010 — the clearance screens read as Bahasa Indonesia under the real `id` catalogue. */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { BahasaProvider } from '@/test/bahasa';
import { AfterFirstDataContext } from '@/src/components/shell/afterFirstDataContext';
import { repositories } from '@/src/lib/repositories';

vi.mock('@/src/lib/repositories/clearance', () => ({
  clearanceRepository: {
    enabled: vi.fn().mockResolvedValue(true), items: vi.fn().mockResolvedValue([]), summary: vi.fn().mockResolvedValue([]),
    due: vi.fn().mockResolvedValue([]),
    checklist: vi.fn().mockResolvedValue([{ item_id: 'i1', name: 'X', is_required: true, sort_order: 1, done_on: null, expires_on: null, note: null, state: 'missing' }]),
  },
}));
vi.mock('@/src/lib/repositories/orgSwitches', async (orig) => ({ ...(await orig<typeof import('@/src/lib/repositories/orgSwitches')>()), orgSwitchRepository: { read: () => Promise.resolve(true), write: vi.fn() } }));
vi.mock('@/src/lib/repositories', () => ({
  repositories: {
    people: { listPage: vi.fn().mockResolvedValue({ rows: [], total: 0 }) },
    documentExpiry: { getPerson: vi.fn().mockResolvedValue({ id: 'p1', name: 'Test Person', code: 'P-1' }) },
  },
}));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => true, CanWrite: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Admin', effectiveRole: 'Admin' }) }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { org_id: 'o' } }) }));

import { clearanceRepository } from '@/src/lib/repositories/clearance';
import ClearancePage from '../people/Clearance';
import PersonClearance from './PersonClearance';

const wrap = (ui: React.ReactNode, path = '/') => render(
  <BahasaProvider><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <ToastProvider><MemoryRouter initialEntries={[path]}><Routes><Route path="/administration/clearance/:personId" element={ui} /><Route path="*" element={ui} /></Routes></MemoryRouter></ToastProvider></QueryClientProvider></BahasaProvider>,
);

describe('Clearance in Bahasa', () => {
  it('#3856 loads the people first and the checklist items after them', async () => {
    vi.mocked(clearanceRepository.items).mockClear();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const page = (ready: boolean) => <BahasaProvider><QueryClientProvider client={client}><ToastProvider><MemoryRouter>
      <AfterFirstDataContext.Provider value={ready}><ClearancePage /></AfterFirstDataContext.Provider>
    </MemoryRouter></ToastProvider></QueryClientProvider></BahasaProvider>;
    const view = render(page(false));
    expect(await screen.findByText('Belum ada orang di daftar')).toBeInTheDocument();
    expect(repositories.people.listPage).toHaveBeenCalled();
    expect(clearanceRepository.items).not.toHaveBeenCalled();
    view.rerender(page(true));
    expect(await screen.findByRole('button', { name: 'Butir daftar periksa (0)' })).toBeInTheDocument();
    expect(clearanceRepository.items).toHaveBeenCalled();
  });
  it('translates the section', async () => {
    wrap(<ClearancePage />);
    expect(await screen.findByText('Tambahkan orang di Personel terlebih dahulu. Daftar periksanya lalu muncul di sini.')).toBeInTheDocument();
    await userEvent.click(await screen.findByRole('button', { name: /Butir daftar periksa/ }));
    expect(await screen.findByText('Belum ada butir daftar periksa')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Atur butir daftar periksa' })).toHaveAttribute('href', '/administration/site-clearance');
    expect(screen.queryByText('Tambah butir')).not.toBeInTheDocument();
  });
  it('translates the person checklist', async () => {
    wrap(<PersonClearance />, '/administration/clearance/p1');
    expect(await screen.findByText('Belum selesai')).toBeInTheDocument();
  });
  it('F6: the way back says “Kembali ke Izin ke lokasi” once', async () => {
    wrap(<PersonClearance />, '/administration/clearance/p1');
    await screen.findByText('Belum selesai');
    expect(screen.getByRole('button', { name: 'Kembali ke Izin ke lokasi', hidden: true })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Kembali ke Kembali ke/ })).toBeNull();
  });
});
