import { procurementsKey } from '@/src/hooks/approvalsQueryKeys';
import { repositories } from '../repositories';
import type { ManagementPackRange } from '../db/managementPack';

/** The finance pages' first reads, shared by the pages' hooks and the early route read. */
export const WORK_IN_HAND_KEY = 'work-in-hand';

export const workInHandQuery = (orgId: string | undefined) => ({
  queryKey: [WORK_IN_HAND_KEY, orgId] as const,
  queryFn: ({ signal }: { signal: AbortSignal }) => repositories.workInHand.get(undefined, signal),
  staleTime: 60_000,
});

export const managementPackQuery = (orgId: string | undefined, range: ManagementPackRange) => ({
  queryKey: ['managementPack', orgId, range.from ?? 'default', range.to ?? 'default'] as const,
  queryFn: () => repositories.reports.managementPack(range),
});

/** Payables: the lean rows of vendor-invoiced purchases only, the one status a payable can have. */
export const vendorInvoicedProcurementsQuery = (orgId: string | undefined) => ({
  queryKey: [...procurementsKey(orgId, false, false, true), 'Vendor Invoiced'],
  queryFn: ({ signal }: { signal?: AbortSignal }) => repositories.procurement.list({ signal, lean: true, status: 'Vendor Invoiced' }),
});

export const journalsQuery = (orgId: string | undefined, from: string, to: string) => ({
  queryKey: ['journals', orgId, from, to] as const,
  queryFn: () => repositories.journal.list(from, to),
});
export const journalLedgerSetupQuery = (orgId: string | undefined) => ({
  queryKey: ['journal-ledger-setup', orgId] as const,
  queryFn: () => repositories.journal.ledgerSetup(),
});

/** `projectId` null = every project the viewer can see. */
export const billingBoardQuery = (orgId: string | undefined, projectId: string | null) => ({
  queryKey: ['billing-board', orgId, projectId] as const,
  queryFn: () => repositories.billingStages.readBoard(projectId),
});
export const billingPlanCandidatesQuery = (orgId: string | undefined, projectId: string | null, workOrderId?: string) => ({
  queryKey: ['billing-plan-candidates', orgId, projectId, workOrderId ?? null] as const,
  queryFn: () => repositories.billingStages.readPlanCandidates(projectId, workOrderId),
});
export const billingPlanSettingsQuery = (orgId: string | undefined) => ({
  queryKey: ['billing-plan-settings', orgId] as const,
  queryFn: () => repositories.billingStages.getPlanSettings(),
});
