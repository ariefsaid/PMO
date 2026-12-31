import { siteReportsListQuery } from '@/src/lib/routeQueries/listFirstReads';
import { siteReportQuery } from '@/src/lib/routeQueries/recordDetails';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useOrgId } from '@/src/hooks/useOrgId';
import { useOrgQuery } from '@/src/hooks/useOrgQuery';
import { lineColumnRepository } from '@/src/lib/repositories/dsrLineColumns';
import { useAuth } from '@/src/auth/useAuth';
import { repositories } from '@/src/lib/repositories';
import type { DsrDraftInput, DsrListFilter, DsrPhoto, DsrReport, DsrStatus } from '@/src/lib/db/dailySiteReports';
import type { DsrCheckLine, DsrStepsInput } from '@/src/lib/db/dsrCheckStep';
import { safeTrack, trackJobDone } from '@/src/lib/analytics';

/** #1522 daily site report hooks. Keys are org-scoped (FR-QRY-002); every mutation refreshes the report family. */
const root = (orgId: string | undefined) => ['daily-site-reports', orgId] as const;
export const dsrKeys = {
  root,
  list: (orgId: string | undefined, filter: DsrListFilter, page: number) => [...root(orgId), 'list', filter, page] as const,
  detail: (orgId: string | undefined, id: string | undefined) => [...root(orgId), 'detail', id] as const,
  revenue: (orgId: string | undefined, id: string | undefined) => [...root(orgId), 'revenue', id] as const,
  lineChanges: (orgId: string | undefined, id: string | undefined) => [...root(orgId), 'line-changes', id] as const,
  queue: (orgId: string | undefined) => [...root(orgId), 'queue'] as const,
  lookups: (orgId: string | undefined, name: string, ...rest: (string | null | undefined)[]) => [...root(orgId), 'lookup', name, ...rest] as const,
};

function useOrg() {
  return useAuth().currentUser?.org_id;
}
const repo = () => repositories.dailySiteReport;

export function useDailySiteReports(filter: DsrListFilter, page: number) {
  const orgId = useOrg();
  return useQuery({ ...siteReportsListQuery(orgId, filter, page), enabled: Boolean(orgId) });
}

/** Only a complete first page across every status can answer all four tabs for this crew. */
export function useDailySiteReportStatusCounts(
  crewId: string, page: number, status: DsrStatus | undefined,
  list: { rows: readonly { status: DsrStatus }[]; hasMore: boolean } | undefined,
) {
  const orgId = useOrg();
  const partial = page > 0 || status !== undefined || list?.hasMore;
  const remote = useQuery({
    queryKey: [...root(orgId), 'status-counts', crewId] as const,
    queryFn: () => repo().countByStatus(crewId ? { crewId } : {}),
    enabled: Boolean(orgId && partial),
  });
  if (!orgId || !list) return { data: undefined };
  if (partial) return { data: remote.data };
  const data = { draft: 0, waiting_check: 0, submitted: 0, returned: 0, validated: 0 };
  for (const row of list.rows) data[row.status]++;
  return { data };
}

export function useDailySiteReport(id: string | undefined) {
  const orgId = useOrg();
  return useQuery({ ...siteReportQuery(orgId, id), enabled: Boolean(orgId && id) });
}

/** The history of the report's lines. Asked for only when a line of the report was sent before. */
export function useDsrLineChanges(id: string | undefined, enabled: boolean) {
  const orgId = useOrg();
  return useQuery({ queryKey: dsrKeys.lineChanges(orgId, id), queryFn: () => repo().lineChanges(id as string), enabled: Boolean(orgId && id) && enabled });
}

/** Rates and amounts: only asked for when the viewer may see them (the RPC refuses the rest). */
export function useDailySiteReportRevenue(id: string | undefined, enabled: boolean) {
  const orgId = useOrg();
  return useQuery({ queryKey: dsrKeys.revenue(orgId, id), queryFn: () => repo().revenue(id as string), enabled: Boolean(orgId && id) && enabled });
}

export function useWorkOrderValidatedRevenue(workOrderId: string | undefined, enabled: boolean) {
  const orgId = useOrg();
  return useQuery({
    queryKey: dsrKeys.lookups(orgId, 'wo-revenue', workOrderId),
    queryFn: () => repo().workOrderRevenue(workOrderId as string),
    enabled: Boolean(orgId && workOrderId) && enabled,
  });
}

/** 2886: the work orders the signed-in site supervisor supervises today (only asked for a site supervisor). */
export function useMySupervisedWorkOrders(enabled: boolean) {
  const orgId = useOrg();
  return useQuery({ queryKey: [...dsrKeys.queue(orgId), 'supervised'], queryFn: () => repo().mySupervisedWorkOrders(), enabled: Boolean(orgId) && enabled });
}

export function useDsrValidationQueue(enabled: boolean) {
  const orgId = useOrg();
  return useQuery({ queryKey: dsrKeys.queue(orgId), queryFn: () => repo().queue(), enabled: Boolean(orgId) && enabled });
}

/** `need` says which lists the screen shows (a read-only report with no idle time, weather or lines shows none of them). */
export function useDsrLookups(workOrderId: string | undefined, reportId: string | undefined, need: { idle: boolean; weather: boolean; items: boolean } = { idle: true, weather: true, items: true }) {
  const orgId = useOrg();
  const on = Boolean(orgId);
  const idle = useQuery({ queryKey: dsrKeys.lookups(orgId, 'idle'), queryFn: () => repo().listIdleReasons(), enabled: on && need.idle, staleTime: 300_000 });
  const weather = useQuery({ queryKey: dsrKeys.lookups(orgId, 'weather'), queryFn: () => repo().listWeatherConditions(), enabled: on && need.weather, staleTime: 300_000 });
  const items = useQuery({ queryKey: dsrKeys.lookups(orgId, 'items', workOrderId), queryFn: () => repo().listContractItems(workOrderId as string), enabled: on && Boolean(workOrderId) && need.items });
  const hours = useQuery({
    queryKey: dsrKeys.lookups(orgId, 'hours', reportId),
    queryFn: () => repo().reportHours(reportId as string),
    enabled: on && Boolean(reportId),
  });
  return { idle, weather, items, hours };
}

export function useDailySiteReportMutations(projectId?: string) {
  const orgId = useOrg();
  const qc = useQueryClient();
  const refreshReports = () => qc.invalidateQueries({ queryKey: dsrKeys.root(orgId) });
  const refreshProgress = () => {
    void refreshReports();
    void qc.invalidateQueries({ queryKey: projectId
      ? ['billing-reconciliation', orgId, projectId]
      : ['billing-reconciliation', orgId] });
  };
  const progressOpts = { onSuccess: refreshProgress };
  return {
    save: useMutation({ mutationFn: (input: DsrDraftInput) => repo().saveDraft(input), ...progressOpts }),
    submit: useMutation({ mutationFn: (id: string) => repo().submit(id), ...progressOpts }),
    withdraw: useMutation({ mutationFn: (id: string) => repo().withdraw(id), ...progressOpts }),
    validate: useMutation({
      mutationFn: (id: string) => repo().validate(id),
      onSuccess: () => {
        refreshProgress();
        safeTrack(() => trackJobDone('CF-AP-5'));
      },
    }),
    returnReport: useMutation({ mutationFn: (v: { id: string; reason: string }) => repo().returnReport(v.id, v.reason), ...progressOpts }),
    correct: useMutation({ mutationFn: (v: { id: string; reason: string }) => repo().correct(v.id, v.reason), ...progressOpts }),
    /** The checker's changes. The reply is the new revision, which the mark that follows is based on. */
    saveCheck: useMutation({ mutationFn: (v: { id: string; revision: string; lines: DsrCheckLine[] }) => repo().saveCheck(v.id, v.revision, v.lines) }),
    markChecked: useMutation({ mutationFn: (v: { id: string; revision: string; reason: string | null }) => repo().markChecked(v.id, v.revision, v.reason), ...progressOpts }),
    uploadPhoto: useMutation({
      mutationFn: (v: { report: Pick<DsrReport, 'id' | 'org_id'>; file: File; kind?: DsrPhoto['kind'] }) => repo().uploadPhoto(v.report, v.file, v.kind),
      onSuccess: refreshReports,
    }),
    removePhoto: useMutation({
      mutationFn: (photo: Pick<DsrPhoto, 'id' | 'file_path'>) => repo().removePhoto(photo),
      onSuccess: refreshReports,
    }),
  };
}

// The check step settings and the line columns sit here, in the one file every site report screen already loads (fewer script files on a cold open).
export const DAILY_REPORT_STEPS_KEY = 'daily-report-steps';

/**
 * The check step settings (migration 3186): whether the step is on, who enters and checks, and whether checkers see revenue.
 * While the read has not answered, the step counts as off and the screens show no word of it.
 */
export function useDailyReportSteps() {
  return useOrgQuery([DAILY_REPORT_STEPS_KEY], () => repositories.dailySiteReport.steps(), { staleness: 'live' });
}

/** Admin only. The reports that wait move with the setting, so every report read and the queues are refreshed. */
export function useSaveDailyReportSteps() {
  const qc = useQueryClient();
  const orgId = useOrgId();
  return useMutation({
    mutationFn: (v: { input: DsrStepsInput; builtInRolesEnabled: boolean }) => repositories.dailySiteReport.setSteps(v.input, v.builtInRolesEnabled),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: [DAILY_REPORT_STEPS_KEY, orgId] });
      void qc.invalidateQueries({ queryKey: ['daily-site-reports'] });
      void qc.invalidateQueries({ queryKey: ['dsr-validation-route', orgId] });
    },
  });
}

export const LINE_COLUMNS_KEY = 'dsr-line-columns';

/** #3952: the organisation's extra line columns, live and archived. */
export function useLineColumns() {
  return useOrgQuery([LINE_COLUMNS_KEY], () => lineColumnRepository.list(), { staleness: 'live' });
}

export function useLineColumnMutations() {
  const qc = useQueryClient();
  const onSettled = () => qc.invalidateQueries({ queryKey: [LINE_COLUMNS_KEY] });
  return {
    create: useMutation({ mutationFn: (input: Parameters<typeof lineColumnRepository.create>[0]) => lineColumnRepository.create(input), onSettled }),
    update: useMutation({ mutationFn: ({ id, patch }: { id: string; patch: Parameters<typeof lineColumnRepository.update>[1] }) => lineColumnRepository.update(id, patch), onSettled }),
    setArchived: useMutation({ mutationFn: ({ id, archived }: { id: string; archived: boolean }) => lineColumnRepository.setArchived(id, archived), onSettled }),
  };
}

export const DAILY_REPORT_VALIDATE_ROLES_KEY = 'daily-report-validate-roles';

/** 2290: built-in job role keys whose active holders may validate daily site reports in this organisation. */
export function useDailyReportValidateRoles() {
  return useOrgQuery(
    [DAILY_REPORT_VALIDATE_ROLES_KEY],
    () => repositories.dailySiteReport.validateRoles(),
    { staleness: 'session' },
  );
}

export function useSaveDailyReportValidateRoles() {
  const qc = useQueryClient();
  const orgId = useOrgId();
  return useMutation({
    mutationFn: (roles: string[]) => repositories.dailySiteReport.setValidateRoles(roles),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: [DAILY_REPORT_VALIDATE_ROLES_KEY, orgId] });
      void qc.invalidateQueries({ queryKey: ['daily-site-reports'] });
      void qc.invalidateQueries({ queryKey: ['dsr-validation-route', orgId] });
    },
  });
}
