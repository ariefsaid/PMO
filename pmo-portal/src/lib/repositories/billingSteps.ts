import {
  addClaimStep, archiveStepTemplate, getDefaultStepTemplateId, getOverdueStepsByClaim, listStepTemplates, loadStepTemplateOntoClaim,
  loadStepTemplateOntoProject, moveClaimStep, removeClaimStep, saveStepTemplate, setDefaultStepTemplate, updateClaimStep,
  type OverdueClaimStep, type StepInput, type StepPatch, type StepTemplate,
} from '@/src/lib/db/billingSteps';
import { wrap } from './repositoryErrors';

export interface BillingStepsRepository {
  listStepTemplates(): Promise<StepTemplate[]>;
  saveStepTemplate(templateId: string | null, name: string, steps: StepInput[], openedStepIds?: readonly string[]): Promise<string>;
  archiveStepTemplate(templateId: string): Promise<void>;
  loadTemplateOntoProject(projectId: string, templateId: string): Promise<number>;
  loadTemplateOntoClaim(claimId: string, templateId: string): Promise<number>;
  updateStep(stageId: string, patch: StepPatch): Promise<void>;
  addStep(claimId: string, afterPosition: number, step: StepInput): Promise<string>;
  removeStep(stageId: string, reason: string): Promise<void>;
  moveStep(stageId: string, newPosition: number): Promise<void>;
  overdueStepsByClaim(projectId: string): Promise<OverdueClaimStep[]>;
  defaultStepTemplateId(): Promise<string | null>;
  setDefaultStepTemplate(templateId: string | null): Promise<void>;
}

/** Step templates and the step list of one claim (#2680). */
export const billingStepsRepository: BillingStepsRepository = {
  listStepTemplates: () => wrap(() => listStepTemplates()),
  saveStepTemplate: (templateId, name, steps, openedStepIds) => wrap(() => saveStepTemplate(templateId, name, steps, openedStepIds)),
  archiveStepTemplate: (templateId) => wrap(() => archiveStepTemplate(templateId)),
  loadTemplateOntoProject: (projectId, templateId) => wrap(() => loadStepTemplateOntoProject(projectId, templateId)),
  loadTemplateOntoClaim: (claimId, templateId) => wrap(() => loadStepTemplateOntoClaim(claimId, templateId)),
  updateStep: (stageId, patch) => wrap(() => updateClaimStep(stageId, patch)),
  addStep: (claimId, afterPosition, step) => wrap(() => addClaimStep(claimId, afterPosition, step)),
  removeStep: (stageId, reason) => wrap(() => removeClaimStep(stageId, reason)),
  moveStep: (stageId, newPosition) => wrap(() => moveClaimStep(stageId, newPosition)),
  overdueStepsByClaim: (projectId) => wrap(() => getOverdueStepsByClaim(projectId)),
  defaultStepTemplateId: () => wrap(() => getDefaultStepTemplateId()),
  setDefaultStepTemplate: (templateId) => wrap(() => setDefaultStepTemplate(templateId)),
};
