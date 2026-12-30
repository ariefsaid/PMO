import type { StepInput } from '@/src/lib/db/billingSteps';
import {
  addWorkOrderStep, applyStepTemplateToWorkOrder, assignWorkOrderStep, attachWorkOrderStepDocument, completeWorkOrderStep,
  getWorkOrderChecklistEnabled, listBoardWorkOrderSteps, listDashboardOpenSteps, listWorkOrderSteps, saveWorkOrderChecklistAsTemplate,
  setWorkOrderChecklistEnabled, setWorkOrderStepClaimEvidence, skipWorkOrderStep, type BoardWorkOrderStep, type DashboardOpenStep,
  type WorkOrderStep,
} from '@/src/lib/db/workOrderBillingSteps';
import { wrap } from './repositoryErrors';

export interface WorkOrderBillingStepsRepository {
  /** A work order's billing step list (advisory; migrations 1770-1774). */
  workOrderSteps(workOrderId: string): Promise<WorkOrderStep[]>;
  boardWorkOrderSteps(projectId?: string): Promise<BoardWorkOrderStep[]>;
  /** The open steps of every issued work order in view, only what the work-order dashboard counts. */
  dashboardOpenSteps(projectId?: string): Promise<DashboardOpenStep[]>;
  completeWorkOrderStep(stepId: string, doneOn: string): Promise<void>;
  skipWorkOrderStep(stepId: string, reason: string): Promise<void>;
  assignWorkOrderStep(stepId: string, personId: string | null): Promise<void>;
  setWorkOrderStepClaimEvidence(stepId: string, enabled: boolean): Promise<void>;
  /** Adds a step to one work order's own checklist after the given position (null = database-resolved end); migration 2181. */
  addWorkOrderStep(workOrderId: string, afterPosition: number | null, step: StepInput): Promise<string>;
  saveWorkOrderChecklistAsTemplate(workOrderId: string, name: string): Promise<string>;
  /** Copies a template onto an issued work order that has no steps; migration 3145. */
  applyStepTemplateToWorkOrder(workOrderId: string, templateId: string): Promise<number>;
  workOrderChecklistEnabled(): Promise<boolean>;
  setWorkOrderChecklistEnabled(enabled: boolean): Promise<void>;
  attachWorkOrderStepDocument(stepId: string, slotId: string | null, documentId: string): Promise<void>;
}

/** A work order's own billing step list (advisory; migrations 1770-1774). */
export const workOrderBillingStepsRepository: WorkOrderBillingStepsRepository = {
  workOrderSteps: (workOrderId) => wrap(() => listWorkOrderSteps(workOrderId)),
  boardWorkOrderSteps: (projectId) => wrap(() => listBoardWorkOrderSteps(projectId)),
  dashboardOpenSteps: (projectId) => wrap(() => listDashboardOpenSteps(projectId)),
  completeWorkOrderStep: (stepId, doneOn) => wrap(() => completeWorkOrderStep(stepId, doneOn)),
  skipWorkOrderStep: (stepId, reason) => wrap(() => skipWorkOrderStep(stepId, reason)),
  assignWorkOrderStep: (stepId, personId) => wrap(() => assignWorkOrderStep(stepId, personId)),
  setWorkOrderStepClaimEvidence: (stepId, enabled) => wrap(() => setWorkOrderStepClaimEvidence(stepId, enabled)),
  addWorkOrderStep: (workOrderId, afterPosition, step) => wrap(() => addWorkOrderStep(workOrderId, afterPosition, step)),
  saveWorkOrderChecklistAsTemplate: (workOrderId, name) => wrap(() => saveWorkOrderChecklistAsTemplate(workOrderId, name)),
  applyStepTemplateToWorkOrder: (workOrderId, templateId) => wrap(() => applyStepTemplateToWorkOrder(workOrderId, templateId)),
  workOrderChecklistEnabled: () => wrap(() => getWorkOrderChecklistEnabled()),
  setWorkOrderChecklistEnabled: (enabled) => wrap(() => setWorkOrderChecklistEnabled(enabled)),
  attachWorkOrderStepDocument: (stepId, slotId, documentId) => wrap(() => attachWorkOrderStepDocument(stepId, slotId, documentId)),
};
