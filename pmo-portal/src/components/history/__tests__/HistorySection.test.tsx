import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const { repo } = vi.hoisted(() => ({
  repo: {
    recordHistory: { list: vi.fn() },
    profile: { listOrgProfiles: vi.fn() },
    company: { list: vi.fn(), getMany: vi.fn() },
  },
}));
vi.mock('@/src/lib/repositories', () => ({ repositories: repo }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'org-1' } }) }));

import { HistorySection } from '../HistorySection';

beforeEach(() => {
  vi.resetAllMocks();
  repo.recordHistory.list.mockResolvedValue({ events: [], nextCursor: null });
  repo.profile.listOrgProfiles.mockResolvedValue([]);
  repo.company.list.mockResolvedValue([]);
});

describe('HistorySection — collapsed card for company / contact pages (AC-CHG-018)', () => {
  it.each(['click', 'Enter', 'Space'] as const)('opens the contact history with %s', async (action) => {
    const user = userEvent.setup();
    render(<QueryClientProvider client={new QueryClient()}><HistorySection entityType="contact" entityId="ct1" /></QueryClientProvider>);
    const toggle = screen.getByRole('button', { name: /History/ });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    if (action === 'click') await user.click(toggle);
    else {
      toggle.focus();
      await user.keyboard(action === 'Enter' ? '{Enter}' : ' ');
    }
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(await screen.findByText('No changes recorded yet')).toBeVisible();
    expect(repo.recordHistory.list).toHaveBeenCalledWith(expect.objectContaining({ entityType: 'contact', entityId: 'ct1' }));
  });
  it('AC-CHG-018: starts collapsed with no fetch; opening it loads that record\'s history', async () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <HistorySection entityType="company" entityId="c1" />
      </QueryClientProvider>,
    );
    const toggle = screen.getByRole('button', { name: /History/ });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(repo.recordHistory.list).not.toHaveBeenCalled();
    // collapsed: no padded body under the heading, and the toggle carries the chevron icon
    const region = document.getElementById(toggle.getAttribute('aria-controls')!)!;
    expect(region).toBeEmptyDOMElement();
    expect(toggle.querySelector('svg')).not.toBeNull();
    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(await screen.findByText('No changes recorded yet')).toBeInTheDocument();
    expect(repo.recordHistory.list).toHaveBeenCalledWith(
      expect.objectContaining({ entityType: 'company', entityId: 'c1', includeChildren: false }),
    );
    expect(document.getElementById(toggle.getAttribute('aria-controls')!)).not.toBeEmptyDOMElement();
  });
});
