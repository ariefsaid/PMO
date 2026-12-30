import { repositories } from '../repositories';
import { SESSION_QUERY_OPTIONS } from '../queryPolicies';
import type { ExternalTier } from '../repositories/types';
import type { UserRole } from '../db/adminUsers';
import { paymentChannelRepository } from '../repositories/paymentChannels';
import type { IssueClosingTimeReportFilter } from '../db/issueClosingReport';
import type { PeopleListStatus } from '../db/people';

/** The administration pages' first reads, shared by the pages' hooks and the early route read. */
export const ISSUE_CLOSING_SETTINGS_KEY = ['issue-closing-report-settings'] as const;
export const ISSUE_CLOSING_REPORT_KEY = ['issue-closing-time-report'] as const;

export const integrationBindingsQuery = (orgId: string | undefined) => ({
  queryKey: ['integrations', 'bindings', orgId] as const,
  queryFn: () => repositories.integrations.listBindings(orgId!),
});
export const erpSetupQuery = (orgId: string | undefined) => ({
  queryKey: ['integrations', 'setup', orgId] as const,
  queryFn: () => repositories.integrations.getErpSetup(),
});
/** The single constructor for the org health cache family (AC-IRUX-009). */
export const integrationHealthKey = (orgId: string | undefined, tier: ExternalTier): readonly ['integrations', 'health', string | undefined, ExternalTier] =>
  ['integrations', 'health', orgId, tier];
export const integrationHealthQuery = (orgId: string | undefined, tier: ExternalTier) => ({
  queryKey: integrationHealthKey(orgId, tier),
  queryFn: () => repositories.integrations.getIntegrationHealth(orgId!, tier),
});

/** The accounting setup page's first reads (#3392). */
export const ORG_TAX_DEFAULT_KEY = 'org-tax-default';
export const orgTaxDefaultQuery = (orgId: string | undefined) => ({
  queryKey: [ORG_TAX_DEFAULT_KEY, orgId] as const,
  queryFn: () => repositories.orgSettings.getTaxDefault(),
  ...SESSION_QUERY_OPTIONS,
});
export const PAYMENT_CHANNELS_KEY = 'payment-channels';
/** A failed read counts as off. */
export const paymentChannelsOnQuery = (orgId: string | undefined) => ({
  queryKey: [PAYMENT_CHANNELS_KEY, 'enabled', orgId] as const,
  queryFn: async () => { try { return await paymentChannelRepository.enabled(); } catch { return false; } },
  staleTime: 5 * 60 * 1000,
});
export const paymentChannelListQuery = (orgId: string | undefined) => ({
  queryKey: [PAYMENT_CHANNELS_KEY, 'list', orgId] as const,
  queryFn: () => paymentChannelRepository.list(),
});

export const issueClosingSettingsQuery = () => ({
  queryKey: ISSUE_CLOSING_SETTINGS_KEY,
  queryFn: () => repositories.issueClosingReport.getSettings(),
});
export const issueClosingReportQuery = (filter?: IssueClosingTimeReportFilter) => ({
  queryKey: [...ISSUE_CLOSING_REPORT_KEY, filter?.dateFrom, filter?.dateTo, filter?.groupingMode] as const,
  queryFn: () => repositories.issueClosingReport.getReport(filter),
});

export const usersPageQuery = (orgId: string | undefined, input: { page: number; pageSize: number; search?: string; roles?: UserRole[]; status?: 'active' | 'disabled' }) => ({
  queryKey: ['users', orgId, 'page', input.page, input.pageSize, input.search ?? '', ...(input.roles?.length || input.status ? [(input.roles ?? []).join(','), input.status ?? ''] : [])],
  queryFn: () => repositories.profile.listUsersPage(input),
});
/** Keyed by the sorted org set. A value of `null` means the count could not be resolved (never "zero admins"). */
export const activeAdminCountsQuery = (orgId: string | undefined, orgIds: readonly string[]) => {
  const key = [...new Set(orgIds.filter(Boolean))].sort();
  return {
    queryKey: ['users', orgId, 'active-admin-counts', key] as const,
    queryFn: () => repositories.profile.countActiveAdminsByOrg(key),
  };
};

export const peopleListQuery = (orgId: string | undefined, status: PeopleListStatus = 'active') => ({
  queryKey: ['people', orgId, 'list', status] as const,
  queryFn: () => repositories.people.list(status),
});

export const userViewsQuery = (orgId: string | undefined) => ({
  queryKey: ['user_views', orgId] as const,
  queryFn: () => repositories.userView.list(),
  ...SESSION_QUERY_OPTIONS,
});
