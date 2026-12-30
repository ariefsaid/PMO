import {
  attachBillingStageDocument, cancelRetentionRelease, completeBillingStage, getBillingStageTemplate, getClaimBillingTrace,
  getProjectBillingTerms, listRetentionReleases, noteBillingStage, releaseRetention, scheduleRetentionRelease, setBillingStageTemplate,
  setProjectBillingTerms, setProjectInvoiceDeadline, setProjectRetention, skipBillingStage, type ClaimBillingTrace, type CompleteStageInput,
  type ProjectBillingTerms, type RetentionReleaseInput, type RetentionReleaseRow, type StageTemplateInput,
} from '@/src/lib/db/claimBilling';
import { wrap } from './repositoryErrors';

export interface ClaimBillingRepository {
  getTemplate(projectId: string): Promise<StageTemplateInput[]>;
  setTemplate(projectId: string, stages: StageTemplateInput[], openedStageIds?: readonly string[]): Promise<number>;
  setTerms(projectId: string, stages: StageTemplateInput[], day: number | null, warnDays: number, pct: number, openedStageIds?: readonly string[]): Promise<void>;
  getTerms(projectId: string): Promise<ProjectBillingTerms | null>;
  setInvoiceDeadline(projectId: string, day: number | null, warnDays: number): Promise<void>;
  setRetention(projectId: string, pct: number): Promise<void>;
  trace(claimId: string, projectId: string): Promise<ClaimBillingTrace>;
  attachDocument(itemId: string, documentId: string): Promise<void>;
  completeStage(input: CompleteStageInput): Promise<void>;
  noteStage(stageId: string, note: string): Promise<void>;
  skipStage(stageId: string, reason: string): Promise<void>;
  listReleases(claimId: string): Promise<RetentionReleaseRow[]>;
  scheduleRelease(input: RetentionReleaseInput): Promise<string>;
  release(releaseId: string, releasedOn: string, reference: string | null, documentId: string | null): Promise<void>;
  cancelRelease(releaseId: string): Promise<void>;
}

/**
 * Measurement to invoice (#2522, #1572): a project's billing terms, a claim's stages and its retention. Every rule that gates invoicing
 * lives in the database (0960-0962); this seam only carries what a person decides. Nothing here dispatches to an ERP: the claim's invoice
 * is raised by progressBilling.
 */
export const claimBillingRepository: ClaimBillingRepository = {
  getTemplate: (projectId) => wrap(() => getBillingStageTemplate(projectId)),
  setTemplate: (projectId, stages, openedStageIds) => wrap(() => setBillingStageTemplate(projectId, stages, openedStageIds)),
  setTerms: (projectId, stages, day, warnDays, pct, openedStageIds) => wrap(() => setProjectBillingTerms(projectId, stages, day, warnDays, pct, openedStageIds)),
  getTerms: (projectId) => wrap(() => getProjectBillingTerms(projectId)),
  setInvoiceDeadline: (projectId, day, warnDays) => wrap(() => setProjectInvoiceDeadline(projectId, day, warnDays)),
  setRetention: (projectId, pct) => wrap(() => setProjectRetention(projectId, pct)),
  trace: (claimId, projectId) => wrap(() => getClaimBillingTrace(claimId, projectId)),
  attachDocument: (itemId, documentId) => wrap(() => attachBillingStageDocument(itemId, documentId)),
  completeStage: (input) => wrap(() => completeBillingStage(input)),
  noteStage: (stageId, note) => wrap(() => noteBillingStage(stageId, note)),
  skipStage: (stageId, reason) => wrap(() => skipBillingStage(stageId, reason)),
  listReleases: (claimId) => wrap(() => listRetentionReleases(claimId)),
  scheduleRelease: (input) => wrap(() => scheduleRetentionRelease(input)),
  release: (releaseId, releasedOn, reference, documentId) => wrap(() => releaseRetention(releaseId, releasedOn, reference, documentId)),
  cancelRelease: (releaseId) => wrap(() => cancelRetentionRelease(releaseId)),
};
