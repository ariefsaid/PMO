import React from 'react';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import { AdminReadOnlyScope } from '@/src/components/admin/AdminReadOnlyScope';
import OrgOrderNeededBy from './OrgOrderNeededBy';
import { SettingsSection } from '@/src/components/blocks/SettingsSection';

vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { org_id: 'o1' } }) }));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => false }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { procurement: { setPoNeededByRequired: vi.fn() } } }));
vi.mock('@/src/lib/db/orgSettingsBatch', async (original) => ({ ...(await original<typeof import('@/src/lib/db/orgSettingsBatch')>()),
  readOrgColumnsStrict: async () => ({ data: { po_needed_by_required_from: null }, error: null }) }));

describe('read-only settings page', () => {
  it('places the shared note at the top of the first settings card', async () => {
    render(<AdminReadOnlyScope readOnly><SettingsSection title="Setup"><p>Setting</p></SettingsSection></AdminReadOnlyScope>);
    const note = await screen.findByText('Only an Admin can change this.');
    expect(note.closest('[data-slot=settings-page-notice]')).toBeInTheDocument();
    expect(note).toHaveAttribute('data-slot', 'settings-readonly-notice');
  });
  it('explains the shared restriction once before the controls', async () => {
    render(<QueryClientProvider client={new QueryClient()}><AdminReadOnlyScope readOnly><OrgOrderNeededBy /><OrgOrderNeededBy /></AdminReadOnlyScope></QueryClientProvider>);
    const switches = await screen.findAllByRole('switch', { name: /Require a needed-by date/ });
    expect(switches).toHaveLength(2);
    expect(switches[0]).toBeDisabled();
    expect(screen.getAllByText('Only an Admin can change this.')).toHaveLength(1);
  });

  it('keeps an individual restriction when the page has no shared notice', async () => {
    render(<QueryClientProvider client={new QueryClient()}><AdminReadOnlyScope readOnly={false}><OrgOrderNeededBy /></AdminReadOnlyScope></QueryClientProvider>);
    await screen.findByRole('switch', { name: /Require a needed-by date/ });
    expect(screen.getByText('Only an Admin can change this.')).toBeVisible();
  });
});
