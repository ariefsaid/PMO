import { billingReconciliationPageQuery, billingReconciliationQuery, claimBillingTraceQuery, claimBillingTraceKey } from '@/src/lib/routeQueries/useBillingStages';
export { billingReconciliationQuery, claimBillingTraceQuery } from '@/src/lib/routeQueries/useBillingStages';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { repositories } from '@/src/lib/repositories';
import { useAuth } from '@/src/auth/useAuth';
import { useTranslation } from 'react-i18next';
import { stagesBlockingInvoice } from '@/src/lib/billingStages';
import type { CompleteStageInput, RetentionReleaseInput, StageTemplateInput } from '@/src/lib/db/billingStages';
import { safeTrack, trackJobDone } from '@/src/lib/analytics';

/** One claim's billing stages, retention and the project's invoice deadline (#2522). Keys carry org_id. */

export function useClaimBillingTrace(claimId: string, projectId: string) {
  return useQuery(claimBillingTraceQuery(useAuth().currentUser?.org_id, claimId, projectId));
}

/** Per-item reconciliation of progress, measured and billed quantities (the server's one derivation). */

export function useBillingReconciliation(projectId: string, workOrderId: string | null, page?: number, includeSharedProgress = true) {
  const orgId = useAuth().currentUser?.org_id;
  const fullOptions = billingReconciliationQuery(orgId, projectId, workOrderId);
  const pageOptions = billingReconciliationPageQuery(orgId, projectId, page ?? 0, workOrderId, includeSharedProgress);
  const usePaged = page !== undefined;
  const full = useQuery({ ...fullOptions, enabled: fullOptions.enabled && !usePaged });
  const paged = useQuery({ ...pageOptions, enabled: pageOptions.enabled && usePaged });
  return !usePaged
    ? { ...full, total: undefined, hasMore: undefined, hasSharedProgress: undefined }
    : { ...paged, data: paged.data?.rows, total: paged.data?.total, hasMore: paged.data?.hasMore, hasSharedProgress: paged.data?.hasSharedProgress };
}

/**
 * A stage write refreshes the claim's trace, and the project's claims (an attached document becomes the claim's evidence,
 * and completing the last stage is what lets the invoice be raised).
 */
export function useBillingStageMutations(claimId: string, projectId: string) {
  const qc = useQueryClient();
  const orgId = useAuth().currentUser?.org_id;
  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: claimBillingTraceKey(orgId, claimId, projectId) });
    void qc.invalidateQueries({ queryKey: ['progress-claims', orgId, projectId] });
  };
  const attachDocument = useMutation({
    mutationFn: ({ itemId, documentId }: { itemId: string; documentId: string }) => repositories.billingStages.attachDocument(itemId, documentId),
    onSuccess: invalidate,
  });
  const completeStage = useMutation({
    mutationFn: (input: CompleteStageInput) => repositories.billingStages.completeStage(input),
    onSuccess: () => {
      invalidate();
      safeTrack(() => trackJobDone('CF-PM-5'));
    },
  });
  const skipStage = useMutation({
    mutationFn: ({ stageId, reason }: { stageId: string; reason: string }) => repositories.billingStages.skipStage(stageId, reason),
    onSuccess: invalidate,
  });
  return { attachDocument, completeStage, skipStage };
}

/** The project's billing terms: its stage list, monthly invoice deadline and retention percentage. */
export function useProjectBillingTerms(projectId: string, enabled = true) {
  const orgId = useAuth().currentUser?.org_id;
  return useQuery({
    queryKey: ['project-billing-terms', orgId, projectId],
    queryFn: async () => {
      const [stages, terms] = await Promise.all([repositories.billingStages.getTemplate(projectId), repositories.billingStages.getTerms(projectId)]);
      return { stages, terms };
    },
    enabled: enabled && Boolean(orgId) && Boolean(projectId),
  });
}

export interface SaveBillingTermsInput {
  stages: StageTemplateInput[];
  deadlineDay: number | null;
  warnDays: number;
  retentionPct: number;
  /** The stage ids the form opened (#3797): the database refuses an older copy. */
  openedStageIds?: readonly string[];
}

/** Saves all terms in one transaction; new claims take the new stage list. */
export function useSaveBillingTerms(projectId: string) {
  const qc = useQueryClient();
  const orgId = useAuth().currentUser?.org_id;
  return useMutation({
    mutationFn: (input: SaveBillingTermsInput) => repositories.billingStages.setTerms(projectId, input.stages, input.deadlineDay, input.warnDays, input.retentionPct, input.openedStageIds),
    onSettled: () => { void qc.invalidateQueries({ queryKey: ['project-billing-terms', orgId, projectId] }); },
  });
}

/** Retention releases share the claim's totals and refresh after every write. */
export function useRetentionReleases(claimId: string, projectId: string) {
  const qc = useQueryClient();
  const orgId = useAuth().currentUser?.org_id;
  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ['retention-releases', orgId, claimId] });
    void qc.invalidateQueries({ queryKey: claimBillingTraceKey(orgId, claimId, projectId) });
    void qc.invalidateQueries({ queryKey: ['progress-claims', orgId, projectId] });
  };
  const releases = useQuery({ queryKey: ['retention-releases', orgId, claimId], queryFn: () => repositories.billingStages.listReleases(claimId), enabled: Boolean(orgId && claimId) });
  const schedule = useMutation({ mutationFn: (input: RetentionReleaseInput) => repositories.billingStages.scheduleRelease(input), onSuccess: invalidate });
  const release = useMutation({ mutationFn: (input: { releaseId: string; releasedOn: string; reference: string | null; documentId: string | null }) => repositories.billingStages.release(input.releaseId, input.releasedOn, input.reference, input.documentId), onSuccess: invalidate });
  const cancel = useMutation({ mutationFn: (releaseId: string) => repositories.billingStages.cancelRelease(releaseId), onSuccess: invalidate });
  return { releases, schedule, release, cancel };
}

/**
 * #3854: an invoiced claim is no longer on the billing board. While it still has open steps, this says where they are.
 * Undefined when the invoice is not a claim's (a claim's invoice carries the claim's id), no step is open, or the steps cannot be read.
 */
export function useClaimMovedNote() {
  const qc = useQueryClient();
  const orgId = useAuth().currentUser?.org_id;
  const { t } = useTranslation('finance');
  return async (invoice: { id: string; project_id: string | null } | undefined): Promise<string | undefined> => {
    if (!invoice?.project_id) return undefined;
    const trace = await qc.fetchQuery({ ...claimBillingTraceQuery(orgId, invoice.id, invoice.project_id), staleTime: 0 }).catch(() => null);
    const open = trace?.stages.filter((s) => !s.completedOn && !s.skippedOn).length ?? 0;
    return open > 0
      ? t('finance:receipts.claimMoved', { count: open, defaultValue_one: "The claim is no longer on the billing board. Its open step is on the claim, in the project's Contract tab.",
        defaultValue_other: "The claim is no longer on the billing board. Its {{count}} open steps are on the claim, in the project's Contract tab." })
      : undefined;
  };
}

/**
 * #3151: the raise refusal names the stages the invoice still waits for, read fresh when the database refuses (it decides).
 * Falls back to the general sentence when the stages cannot be read.
 */
export function useStagesIncompleteReason(projectId: string) {
  const qc = useQueryClient();
  const orgId = useAuth().currentUser?.org_id;
  const { t } = useTranslation('project');
  return async (claimId: string): Promise<string> => {
    const general = t('projectDetail.billing.claims.errors.stagesIncomplete', 'Complete every billing stage of this claim before raising its invoice.');
    const trace = await qc.fetchQuery({ ...claimBillingTraceQuery(orgId, claimId, projectId), staleTime: 0 }).catch(() => null);
    const names = trace ? stagesBlockingInvoice(trace.stages).map((s) => s.name) : [];
    return names.length > 0
      ? t('projectDetail.billing.claims.errors.stagesIncompleteNamed', 'Complete these billing stages before raising the invoice: {{stages}}.', { stages: names.join(', ') })
      : general;
  };
}
