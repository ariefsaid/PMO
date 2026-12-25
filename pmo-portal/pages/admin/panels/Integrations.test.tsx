import React from 'react';
import { MemoryRouter } from 'react-router';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => false }));
vi.mock('@/src/components/integrations/IntegrationsView', () => ({ IntegrationsView: () => <p>Connections</p> }));
vi.mock('@/src/components/feedback/FeedbackSurveysSetting', () => ({ FeedbackSurveysSetting: () => <p>Feedback</p> }));
vi.mock('@/src/components/emailNotifications/ScheduledReportsSetting', () => ({ ScheduledReportsSetting: () => <p>Scheduled reports</p> }));

import IntegrationsPanel from './Integrations';

describe('integration settings', () => {
  it('opens the settings card for a scheduled reports link', () => {
    render(<MemoryRouter initialEntries={['/administration/integrations#scheduled-reports-title']}>
      <IntegrationsPanel label={(name) => name} isOperator={false} orgId="org" />
    </MemoryRouter>);
    expect(screen.getByText('Scheduled reports')).toBeVisible();
    expect(screen.getByText('Connections')).not.toBeVisible();
  });

  it('starts the settings view when it is first shown, and keeps it after (#3757)', async () => {
    render(<MemoryRouter><IntegrationsPanel label={(name) => name} isOperator={false} orgId="org" /></MemoryRouter>);
    expect(screen.queryByText('Scheduled reports')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Organization settings' }));
    expect(screen.getByText('Scheduled reports')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Organization integrations' }));
    expect(screen.getByText('Scheduled reports')).not.toBeVisible();
  });

  it('puts one read-only note inside the settings card', async () => {
    render(<MemoryRouter><IntegrationsPanel label={(name) => name} isOperator={false} orgId="org" /></MemoryRouter>);
    await userEvent.click(screen.getByRole('button', { name: 'Organization settings' }));
    const section = screen.getByRole('region', { name: 'Organization settings' });
    const note = await within(section).findByText('Only an Admin can change this.');
    expect(note).toHaveAttribute('data-slot', 'settings-readonly-notice');
    expect(note.closest('[data-slot=settings-page-notice]')).toBeInTheDocument();
  });
});
