import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import { getDashboardHarness, renderCompanyDashboard, resetCompanyDashboardHarness } from '../../test/companyDashboardHarness';
import { pinHomeLayout } from '@/test/homeLayout';

pinHomeLayout('focused');

const dashboardHarness = getDashboardHarness();

beforeEach(resetCompanyDashboardHarness);

describe('AC-UXA-003 redesigned company dashboard Bahasa coverage', () => {
  it('localizes pipeline loading, error and empty states', () => {
    dashboardHarness.pipelinePending = true;
    const { unmount } = renderCompanyDashboard('id');
    expect(screen.getByTestId('liststate-loading')).toHaveAttribute('aria-busy', 'true');
    unmount();

    dashboardHarness.pipelinePending = false;
    dashboardHarness.pipelineError = true;
    const errorRender = renderCompanyDashboard('id');
    expect(screen.getByText('Tahap pipeline tidak dapat dimuat.')).toBeInTheDocument();
    errorRender.unmount();

    dashboardHarness.pipelineError = false;
    dashboardHarness.pipeline = { stages: [], projects: [] };
    renderCompanyDashboard('id');
    expect(screen.getByText('Belum ada tahap pipeline terbuka')).toBeInTheDocument();
  });

  it('localizes win-rate controls, chart names and the approval link', async () => {
    dashboardHarness.pipeline = {
      stages: [{ status: 'Leads', count: 1, weighted_value: 500, total_value: 1_000 }],
      projects: [{ status: 'Leads', currency: 'USD', contract_value: 1_000 }],
    };
    dashboardHarness.needsItems = [{ id: 'approvals', count: 2, label: 'Persetujuan menunggu Anda', href: '/approvals', tone: 'warn' }];
    renderCompanyDashboard('id');
    fireEvent.click(screen.getByText('Analisis'));

    expect(await screen.findByRole('button', { name: 'Menurut jumlah' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Prospek/ })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /2\s*Persetujuan/ })).toHaveAttribute('href', '/approvals');
  });
});

vi.mock('@/src/hooks/useOrgSwitch', async (original) => ({ ...(await original<typeof import('@/src/hooks/useOrgSwitch')>()), useOrgSwitch: () => ({ data: false }) }));
