/* eslint-disable @typescript-eslint/no-explicit-any */
/**
 * #3833: when the ClickUp members could not be read, the link is saved with `member_map_unavailable`. The person who linked
 * the project is told, on the project and on the organization's link table, until the next successful read clears the flag.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, screen, within } from '@testing-library/react';
import i18next from 'i18next';
import React from 'react';
import enAdministration from '../../../public/locales/en/administration.json';
import idAdministration from '../../../public/locales/id/administration.json';

vi.mock('@/src/hooks/useIntegrations', () => ({
  useIntegrations: vi.fn(),
  integrationHealthQueryKey: (orgId: string | undefined, tier: string) => ['integrations', 'health', orgId, tier],
}));
vi.mock('@/src/hooks/useTasks', () => ({ useAssignableProfiles: vi.fn() }));

import { useIntegrations } from '@/src/hooks/useIntegrations';
import type { ProjectBinding } from '@/src/lib/repositories/types';
import { ProjectIntegrationsCard } from '@/src/components/projects/ProjectIntegrationsCard';
import { ClickUpBindingMap } from './ClickUpBindingMap';
import { bindingMapIntegrations, project, wrapWithRole } from './IntegrationsView.test-helpers';

const EN = 'Task owners could not be matched because the ClickUp members could not be read. The app tries again automatically.';
const ID = 'Pemilik tugas belum bisa dicocokkan karena anggota ClickUp tidak dapat dibaca. Aplikasi akan mencoba lagi secara otomatis.';

const link = (projectId: string, config: Record<string, unknown>): ProjectBinding => ({
  id: `b-${projectId}`, org_id: 'org-1', project_id: projectId, external_tier: 'clickup', external_container_id: `list-${projectId}`,
  config, linked_by: 'u1', linked_at: '2026-01-02T00:00:00Z', disconnected_at: null,
});

const showCard = (config: Record<string, unknown>) => {
  vi.mocked(useIntegrations).mockReturnValue(bindingMapIntegrations({
    projectBindings: [link('p1', config)],
    linkProject: { mutateAsync: vi.fn(), isPending: false },
    unlinkProject: { mutateAsync: vi.fn(), isPending: false },
    refetchBindings: vi.fn(),
  }) as any);
  return wrapWithRole('Project Manager', <ProjectIntegrationsCard projectId="p1" projectName="Harbor Upgrade" />);
};

const showMap = (bindings: ProjectBinding[]) =>
  wrapWithRole('Admin', (
    <ClickUpBindingMap
      projects={[project('p1', 'Harbor Upgrade'), project('p2', 'Office Fitout')] as any}
      projectsPending={false} projectsError={false} onRetryProjects={vi.fn()}
      clickupLists={[]} isListsPending={false} isListsError={false} onRetryLists={vi.fn()}
      projectBindings={bindings} isBindingsPending={false} isBindingsError={false} onRetryBindings={vi.fn()}
      canManageIntegrations linkPending={false} taskListReview={null} taskListReviewError={null}
      onStartReview={vi.fn()} onLinkConfirm={vi.fn()} onCloseReview={vi.fn()}
    />
  ));

async function useLanguage(lng: 'en' | 'id') {
  i18next.addResourceBundle('en', 'administration', enAdministration, true, true);
  i18next.addResourceBundle('id', 'administration', idAdministration, true, true);
  await act(async () => { await i18next.changeLanguage(lng); });
}

afterEach(async () => {
  await act(async () => { await i18next.changeLanguage('en'); });
});

describe('#3833: ClickUp members could not be read', () => {
  it.each([['en', EN], ['id', ID]] as const)('the linked project says so in %s', async (lng, sentence) => {
    await useLanguage(lng);
    showCard({ member_map_unavailable: true });
    expect(screen.getByTestId('member-map-notice')).toHaveTextContent(sentence);
  });

  it.each([['en', EN], ['id', ID]] as const)('the organization link table names the project in %s', async (lng, sentence) => {
    await useLanguage(lng);
    showMap([link('p1', { member_map_unavailable: true }), link('p2', {})]);
    const notice = within(screen.getByTestId('clickup-binding-map')).getByTestId('member-map-notice');
    expect(notice).toHaveTextContent(`Harbor Upgrade: ${sentence}`);
    expect(notice).not.toHaveTextContent('Office Fitout');
  });

  it.each([{}, { member_map_unavailable: false }])('nothing is shown once the members were read (%o)', (config) => {
    const card = showCard(config);
    expect(screen.queryByTestId('member-map-notice')).not.toBeInTheDocument();
    card.unmount();
    showMap([link('p1', config)]);
    expect(screen.queryByTestId('member-map-notice')).not.toBeInTheDocument();
  });
});
