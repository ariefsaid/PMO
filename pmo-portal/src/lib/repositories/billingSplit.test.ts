import { beforeEach, expect, it, vi } from 'vitest';

/**
 * #2993: `repositories.billingStages` is one namespace over small modules, one for each billing concern. A call loads
 * the module of its own concern and no other, so a screen that needs one concern does not download the rest.
 */
const CONCERNS: Record<string, readonly string[]> = {
  billingOverview: ['readBoard', 'readEntryLinks', 'waitingSteps', 'waitingWorkOrderSteps'],
  billingPlan: ['readPlanCandidates', 'readUnacceptedProgress', 'getPlanSettings', 'savePlanSettings', 'savePlanReminder', 'saveMonthTarget'],
  claimBilling: ['getTemplate', 'setTemplate', 'setTerms', 'getTerms', 'setInvoiceDeadline', 'setRetention', 'trace', 'attachDocument', 'completeStage', 'noteStage', 'skipStage', 'listReleases', 'scheduleRelease', 'release', 'cancelRelease'],
  billingReconciliation: ['reconciliation', 'reconciliationPage'],
  billingSteps: ['listStepTemplates', 'saveStepTemplate', 'archiveStepTemplate', 'loadTemplateOntoProject', 'loadTemplateOntoClaim', 'updateStep', 'addStep', 'removeStep', 'moveStep', 'overdueStepsByClaim', 'defaultStepTemplateId', 'setDefaultStepTemplate'],
  workOrderBillingSteps: ['workOrderSteps', 'boardWorkOrderSteps', 'dashboardOpenSteps', 'completeWorkOrderStep', 'skipWorkOrderStep', 'assignWorkOrderStep', 'setWorkOrderStepClaimEvidence', 'addWorkOrderStep', 'saveWorkOrderChecklistAsTemplate', 'applyStepTemplateToWorkOrder', 'workOrderChecklistEnabled', 'setWorkOrderChecklistEnabled', 'attachWorkOrderStepDocument'],
};
const loaded: string[] = [];

beforeEach(() => {
  loaded.length = 0;
  vi.resetModules();
  for (const [module, names] of Object.entries(CONCERNS)) {
    vi.doMock(`./${module}`, () => {
      loaded.push(module);
      return { [`${module}Repository`]: Object.fromEntries(names.map((name) => [name, async () => `${module}.${name}`])) };
    });
  }
});

it('keeps every billing method on the one namespace', async () => {
  const { repositories } = await import('./index');
  expect(Object.keys(repositories.billingStages).sort()).toEqual(Object.values(CONCERNS).flat().sort());
  expect(loaded).toEqual([]);
});

it.each(Object.keys(CONCERNS))('a call for %s loads that module and no other billing module', async (module) => {
  const { repositories } = await import('./index');
  const billing = repositories.billingStages as unknown as Record<string, () => Promise<string>>;
  for (const name of CONCERNS[module]) await expect(billing[name]()).resolves.toBe(`${module}.${name}`);
  expect(loaded).toEqual([module]);
});
