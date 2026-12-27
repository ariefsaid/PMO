/** Budget repository implementation. */
import {
  deriveProjectBudget,
  getBudgetActivationMode,
  precheckBudgetActivation,
  listBudgetArchiveLiveTargets,
  listLegacyBudgetArchiveLiveTargets,
  listBudgetArchiveTargets,
  importBudgetLine,
  listBudgetVersions,
  createLineItem,
  updateLineItem,
  deleteLineItem,
  createBudgetVersion,
  cloneVersion,
  activateVersion,
  archiveVersion,
  deleteDraftVersion,
  listBudgetDocumentLinks,
  addBudgetDocumentLink,
  listOrgDraftBudgets,
  removeBudgetDocumentLink,
  getBudgetDistribution,
  saveBudgetDistribution,
  switchBudgetDraftMode,
  returnVersion,
  resubmitVersion,
} from '@/src/lib/db/budgets';
import { findImportTargetDraft, findImportedLine } from '@/src/lib/db/budgetImportSkip';
import { wrap } from './repositoryErrors';
import type { BudgetRepository } from './contracts/budget';

export const budgetRepository: BudgetRepository = {
  importLine: (request) => wrap(() => importBudgetLine(request)),
  deriveProjectBudget: (projectId) => wrap(() => deriveProjectBudget(projectId)),
  getActivationMode: (versionId) => wrap(() => getBudgetActivationMode(versionId)),
  precheckActivation: (versionId) => wrap(() => precheckBudgetActivation(versionId)),
  listArchiveLiveTargets: (versionIds) => wrap(() => listBudgetArchiveLiveTargets(versionIds)),
  listLegacyArchiveLiveTargets: (versionIds) => wrap(() => listLegacyBudgetArchiveLiveTargets(versionIds)),
  listArchiveTargets: (versionId) => wrap(() => listBudgetArchiveTargets(versionId)),
  listOrgDrafts: () => wrap(() => listOrgDraftBudgets()),
  listVersions: (projectId) => wrap(() => listBudgetVersions(projectId)),
  createLineItem: (versionId, item, provenance) =>
    wrap(() => createLineItem(versionId, item, provenance)),
  updateLineItem: (id, patch) => wrap(() => updateLineItem(id, patch)),
  deleteLineItem: (id) => wrap(() => deleteLineItem(id)),
  createVersion: (projectId, name, provenance, budgetMode) =>
    wrap(() => createBudgetVersion(projectId, name, provenance, budgetMode)),
  getDistribution: (versionId) => wrap(() => getBudgetDistribution(versionId)),
  saveDistribution: (versionId, plan, openedUpdatedAt) => wrap(() => saveBudgetDistribution(versionId, plan, openedUpdatedAt)),
  switchDraftMode: (versionId, targetMode, expectedLines, assignments) =>
    wrap(() => switchBudgetDraftMode(versionId, targetMode, expectedLines, assignments)),
  findImportTargetDraft: (projectId) => wrap(() => findImportTargetDraft(projectId)),
  findImportedLine: (versionId, importKey) => wrap(() => findImportedLine(versionId, importKey)),
  cloneVersion: (versionId) => wrap(() => cloneVersion(versionId)),
  activateVersion: (versionId, onPushSettled) => wrap(() => activateVersion(versionId, onPushSettled)),
  returnVersion: (versionId, reason) => wrap(() => returnVersion(versionId, reason)),
  resubmitVersion: (versionId) => wrap(() => resubmitVersion(versionId)),
  archiveVersion: (versionId, cancelErp) => wrap(() => archiveVersion(versionId, cancelErp)),
  deleteDraftVersion: (versionId) => wrap(() => deleteDraftVersion(versionId)),
  listDocumentLinks: (versionId) => wrap(() => listBudgetDocumentLinks(versionId)),
  addDocumentLink: (versionId, reference) => wrap(() => addBudgetDocumentLink(versionId, reference)),
  removeDocumentLink: (id) => wrap(() => removeBudgetDocumentLink(id)),
};
