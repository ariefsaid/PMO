/**
 * Issue #3709 (REQ-06..REQ-08): the project page's labelled Customer and End customer rows open
 * the company page for a person who may open companies (the list already links the client), and
 * stay plain text for a person who may not.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import React from 'react';
import { MemoryRouter } from 'react-router';
import { AuthContext } from '@/src/auth/AuthContext';
import { ToastProvider } from '@/src/components/blocks/Toast';
import ProjectDetailRail from '../ProjectDetailRail';
// ProjectErpLink reads the org's ERP binding through react-query; it has its own test (AC-SETUP-001).
vi.mock('@/pages/project-detail/ProjectErpLink', () => ({ ProjectErpLink: () => null }));
vi.mock('@/pages/project-detail/ProjectApprovalPins', () => ({ ProjectApprovalPins: () => null }));
vi.mock('../../components/ProjectStatusControl', () => ({
  default: () => <div data-testid="status-control" />,
}));

const baseProject = {
  id: 'p1', name: 'X', code: 'OPP-1', status: 'Ongoing Project' as const,
  client_id: 'c1', client: { name: 'Main Contractor' }, project_manager_id: null, pm: null,
  customer_contract_ref: null,
  end_client_id: 'c9', end_client: { name: 'Asset Owner PT' },
};

const renderRail = (project: Record<string, unknown>, role: string | null) =>
  render(
    <MemoryRouter>
      <AuthContext.Provider value={{ role, currentUser: { id: 'u1', org_id: 'o1' } } as never}>
        <ToastProvider>
          <ProjectDetailRail project={project as never} showActionSection={false} />
        </ToastProvider>
      </AuthContext.Provider>
    </MemoryRouter>,
  );

describe('#3709 — company links on the project page rail', () => {
  it('REQ-06/REQ-07: a person who may open companies gets both names as links to their company pages', () => {
    renderRail(baseProject, 'Project Manager');
    const clientLink = screen.getByRole('link', { name: 'Open Main Contractor' });
    expect(clientLink).toHaveAttribute('href', '/companies/c1');
    const endCustomerLink = screen.getByRole('link', { name: 'Open Asset Owner PT' });
    expect(endCustomerLink).toHaveAttribute('href', '/companies/c9');
  });

  it('REQ-08: a person who may not open companies sees both names as plain text', () => {
    renderRail(baseProject, 'Engineer');
    expect(screen.queryByRole('link', { name: 'Open Main Contractor' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Open Asset Owner PT' })).toBeNull();
    expect(screen.getByText('Main Contractor')).toBeInTheDocument();
    expect(screen.getByText('Asset Owner PT')).toBeInTheDocument();
  });
});
