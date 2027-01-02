import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/src/lib/supabase/client', () => ({ supabase: {} }));

// ---------------------------------------------------------------------------
// Mock the entire DAL surface the seam delegates to. Each repository method is a
// thin wrapper, so the contract under test is: (a) the method exists, (b) it calls
// the matching DAL fn with the same args, (c) it returns the DAL result, and
// (d) a thrown DAL error is normalized to an AppError (code preserved).
// ---------------------------------------------------------------------------

vi.mock('@/src/lib/db/financialStatements', () => ({
  getFinancialStatement: vi.fn(),
  getFinancialStatementCatalogue: vi.fn(),
}));
vi.mock('@/src/lib/db/companyCollections', () => ({
  listCompanyPartyRefs: vi.fn(),
  listCompanyCustomerRefs: vi.fn(),
  listCompanyCustomerRefsByErpCustomerIds: vi.fn(),
}));
vi.mock('@/src/lib/db/projects', () => ({
  listProjects: vi.fn(),
  listProjectsByClient: vi.fn(),
  getProject: vi.fn(),
  createProject: vi.fn(),
  updateProjectHeader: vi.fn(),
  updateProjectGetProbability: vi.fn(),
  updateProjectGoProbability: vi.fn(),
  archiveProject: vi.fn(),
  deleteProject: vi.fn(),
  setProjectContractValue: vi.fn(),
  listProjectNumbers: vi.fn(),
}));
vi.mock('@/src/lib/db/opportunity', () => ({ getOpportunity: vi.fn(), getOpportunitiesByIds: vi.fn() }));
vi.mock('@/src/lib/db/projectTransitions', () => ({ transitionProject: vi.fn(), getProjectWinEligibility: vi.fn(), listPipelineStageConfig: vi.fn() }));
vi.mock('@/src/lib/db/companies', () => ({
  listClientCompanies: vi.fn(),
  listCompanies: vi.fn(),
  getCompany: vi.fn(),
  getCompaniesByIds: vi.fn(),
  createCompany: vi.fn(),
  updateCompany: vi.fn(),
  archiveCompany: vi.fn(),
  deleteCompany: vi.fn(),
}));
vi.mock('@/src/lib/db/documents', () => ({
  listProjectDocuments: vi.fn(),
  getProjectDocument: vi.fn(),
  createProjectDocument: vi.fn(),
  updateProjectDocument: vi.fn(),
  transitionProjectDocument: vi.fn(),
  deleteProjectDocument: vi.fn(),
  discardEmptyDraftDocument: vi.fn(),
}));
vi.mock('@/src/lib/db/profiles', () => ({ listProjectManagers: vi.fn(), listOrgProfiles: vi.fn() }));
vi.mock('@/src/lib/db/adminUsers', () => ({
  listUsers: vi.fn(),
  listUsersPage: vi.fn(),
  listManagerChoices: vi.fn(),
  countActiveAdminsByOrg: vi.fn(),
  findUserPage: vi.fn(),
  updateUserRole: vi.fn(),
  assignUserManager: vi.fn(),
  inviteUser: vi.fn(),
  setUserStatus: vi.fn(),
}));
vi.mock('@/src/lib/db/operators', () => ({ isOperator: vi.fn() }));
vi.mock('@/src/lib/db/usage', () => ({
  getOrgUsageSummary: vi.fn(),
  getOperatorUsageSummary: vi.fn(),
  listOperatorOrgs: vi.fn(),
}));
vi.mock('@/src/lib/db/tasks', () => ({
  listTasks: vi.fn(),
  listMyTasks: vi.fn(),
  getTask: vi.fn(),
  createTask: vi.fn(),
  createTaskTree: vi.fn(),
  updateTask: vi.fn(),
  updateTaskStatus: vi.fn(),
  deleteTask: vi.fn(),
  addDependency: vi.fn(),
  removeDependency: vi.fn(),
  archiveTask: vi.fn(),
  unarchiveTask: vi.fn(),
  taskLinkedRecords: vi.fn(),
  findOpenTaskForRecord: vi.fn(),
}));
vi.mock('@/src/lib/db/purchaseOrderSettings', () => ({
  getPurchaseOrderSettings: vi.fn(),
  setPurchaseOrderSettings: vi.fn(),
}));
vi.mock('@/src/lib/db/procurements', () => ({ listProcurements: vi.fn() }));
vi.mock('@/src/lib/db/procurementLifecycle', () => ({
  getProcurementDetail: vi.fn(),
  transitionProcurement: vi.fn(),
  createQuotation: vi.fn(),
  createReceipt: vi.fn(),
  createInvoice: vi.fn(),
}));
vi.mock('@/src/lib/db/procurementPaymentCeiling', () => ({ approveProcurementAmount: vi.fn() }));
vi.mock('@/src/lib/db/procurementCrud', () => ({
  procurementItemValuesEditable: vi.fn(),
  createProcurement: vi.fn(),
  createProcurementWithItems: vi.fn(),
  updateProcurementHeader: vi.fn(),
  updateProcurementVendor: vi.fn(),
  createProcurementItem: vi.fn(),
  updateProcurementItem: vi.fn(),
  deleteProcurementItem: vi.fn(),
  selectProcurementQuote: vi.fn(),
  listProcurementDocuments: vi.fn(),
  createProcurementDocument: vi.fn(),
  deleteProcurementDocument: vi.fn(),
}));
vi.mock('@/src/lib/db/procurementRecords', () => ({
  createPurchaseRequest: vi.fn(),
  createRfq: vi.fn(),
  createPurchaseOrder: vi.fn(),
  createPayment: vi.fn(),
}));
vi.mock('@/src/lib/db/timesheets', () => ({
  listTimesheets: vi.fn(),
  saveTimesheetWeek: vi.fn(),
  createDraftTimesheet: vi.fn(),
  upsertTimesheetEntries: vi.fn(),
  deleteTimesheetEntry: vi.fn(),
}));
vi.mock('@/src/lib/db/timesheetTransition', () => ({
  submitTimesheet: vi.fn(),
  approveTimesheet: vi.fn(),
  rejectTimesheet: vi.fn(),
  listTimesheetsAwaitingApproval: vi.fn(),
  reopenTimesheet: vi.fn(),
  attestTimesheetNoErpDocument: vi.fn(),
  listReopenableApprovedTimesheets: vi.fn(),
  hasTimesheetApprovalWork: vi.fn(),
}));
vi.mock('@/src/lib/db/timesheetPush', () => ({
  approvedTimesheetForPush: vi.fn(), listPushesNeedingAttention: vi.fn(),
  confirmEmployeeLink: vi.fn(), getPushState: vi.fn(),
}));
vi.mock('@/src/lib/db/budgets', () => ({
  deriveProjectBudget: vi.fn(),
  importBudgetLine: vi.fn(),
  listBudgetVersions: vi.fn(),
  createLineItem: vi.fn(),
  updateLineItem: vi.fn(),
  deleteLineItem: vi.fn(),
  createBudgetVersion: vi.fn(),
  cloneVersion: vi.fn(),
  activateVersion: vi.fn(),
  returnVersion: vi.fn(),
  resubmitVersion: vi.fn(),
  archiveVersion: vi.fn(),
  deleteDraftVersion: vi.fn(),
  getBudgetDistribution: vi.fn(),
  saveBudgetDistribution: vi.fn(),
}));
vi.mock('@/src/lib/db/budgetImportSkip', () => ({
  findImportTargetDraft: vi.fn(),
  findImportedLine: vi.fn(),
  listImportedDraftLines: vi.fn(),
}));
vi.mock('@/src/lib/db/incidents', () => ({
  listIncidents: vi.fn(),
  listIncidentsPage: vi.fn(),
  countIncidents: vi.fn(),
  getIncident: vi.fn(),
  createIncident: vi.fn(),
  updateIncident: vi.fn(),
  transitionIncident: vi.fn(),
  deleteIncident: vi.fn(),
  listIncidentFiles: vi.fn(),
  uploadIncidentFile: vi.fn(),
  getIncidentFileUrl: vi.fn(),
  createTaskFromIncident: vi.fn(),
  addTaskToIncident: vi.fn(),
  setIncidentRootCause: vi.fn(),
  mayTaskIncident: vi.fn(),
}));
vi.mock('@/src/lib/db/milestones', () => ({
  listMilestones: vi.fn(),
  getProjectsDelivery: vi.fn(),
  getProjectsDeliverySummary: vi.fn(),
  createMilestone: vi.fn(),
  updateMilestone: vi.fn(),
  deleteMilestone: vi.fn(),
  updateTaskMilestone: vi.fn(),
}));
vi.mock('@/src/lib/db/procurementFiles', () => ({
  listProcurementFiles: vi.fn(),
  prepareUpload: vi.fn(),
  confirmUpload: vi.fn(),
  archiveProcurementFile: vi.fn(),
  getSignedDownloadUrl: vi.fn(),
  cleanupStorageObject: vi.fn(),
}));
vi.mock('@/src/lib/db/procurementNeededBy', () => ({
  getPoNeededByRequired: vi.fn(),
  setPoNeededByRequired: vi.fn(),
  getProcurementNeededBy: vi.fn(),
  setProcurementNeededBy: vi.fn(),
}));

import { repositories } from './index';
import { AppError } from '@/src/lib/appError';
import * as projectsDal from '@/src/lib/db/projects';
import * as financialStatementsDal from '@/src/lib/db/financialStatements';
import * as opportunityDal from '@/src/lib/db/opportunity';
import * as projectTransitionsDal from '@/src/lib/db/projectTransitions';
import * as companiesDal from '@/src/lib/db/companies';
import * as companyCollectionsDal from '@/src/lib/db/companyCollections';
import * as documentsDal from '@/src/lib/db/documents';
import * as profilesDal from '@/src/lib/db/profiles';
import * as adminUsersDal from '@/src/lib/db/adminUsers';
import * as operatorsDal from '@/src/lib/db/operators';
import * as usageDal from '@/src/lib/db/usage';
import * as procurementsDal from '@/src/lib/db/procurements';
import * as poSettingsDal from '@/src/lib/db/purchaseOrderSettings';
import * as procLifecycleDal from '@/src/lib/db/procurementLifecycle';
import * as procCrudDal from '@/src/lib/db/procurementCrud';
import * as procNeededByDal from '@/src/lib/db/procurementNeededBy';
import * as procCeilingDal from '@/src/lib/db/procurementPaymentCeiling';
import * as procRecordsDal from '@/src/lib/db/procurementRecords';
import * as timesheetsDal from '@/src/lib/db/timesheets';
import * as tsTransitionDal from '@/src/lib/db/timesheetTransition';
import * as tsPushDal from '@/src/lib/db/timesheetPush';
import * as budgetsDal from '@/src/lib/db/budgets';
import * as budgetImportSkipDal from '@/src/lib/db/budgetImportSkip';
import * as tasksDal from '@/src/lib/db/tasks';
import * as incidentsDal from '@/src/lib/db/incidents';
import * as milestonesDal from '@/src/lib/db/milestones';

beforeEach(() => vi.clearAllMocks());

describe('repositories object shape (ADR-0017 API seam)', () => {
  it('exposes one repository per entity', () => {
    expect(Object.keys(repositories).sort()).toEqual(
      // Three entities landed within days, each a DELIBERATE extension of the seam — which is what
      // this assertion exists to force, and it did: the branches conflicted here rather than
      // silently co-existing. 'meeting' from #526 (migrations 0205/0206); 'workOrder' from #566;
      // 'orgSettings' from #548 (migration 0207), the org-wide tax-treatment default.
      // ⚑ CORRECTED after the security review joined `role_column_grants`: an earlier version of
      // this comment claimed `authenticated` holds SELECT only on work_orders, so every write is an
      // RPC. FALSE — it holds COLUMN-level INSERT on 16 columns and UPDATE on 8, so create and
      // body-edit are ordinary table writes; `order_value`, `tax_treatment`, `tax_amount`, `status`
      // and every witness column are absent from UPDATE, which is what forces the MONEY and
      // 'expenseClaim' + 'expenseReceipts' from #775 (migration 0247); 'expensePostings' from #775 phase B (0270).
      // 'rateCatalogue' from #2520 (0955); 'dailySiteReport' from #1522 (1004/1005).
      // LIFECYCLE moves through set_work_order_value / transition_work_order. Believing the insert
      // path impossible invites "fixing" a non-insertable column with a TABLE-level grant — the
      // silent no-op trap 0193 §5 exists to prevent.
      // 'workOrderAcceptance' from contract quantities (migration 0337, ADR-0091): allocations + BAST RPCs.
      // 'imprest' from site cash (#1515 S4+S5).
      // 'journal' from manual journals (#895): the draft, second-approver and reversal RPCs.
      // 'equipment' from equipment usage and allocation (#1519 S5, plan S5.2): assets, usage, costing and allocations.
      // 'equipmentAvailability' from equipment availability, ownership and rental downtime (#2526, migrations 0985-0986).
      // 'stock' from inventory master data (#1512 S1, migration 0412); S2a+ add documents and reports to it.
      // 'subcontracts' from subcontract acceptance, caps and variations (#1513 S6).
      // 'subcontractCertificates' from the subcontractor progress certificate (#2584).
      // 'projectStage' from stage history (#1638).
      // 'timeAndMaterials' from time-and-materials claims (#1514 T7): rate card, assembly, sign-off and the reads.
      // 'stockOpening' from the opening-stock history load (ADR-0017): preview and load over the movement history.
      ['agentAttachment', 'agentRun', 'billingStages', 'budget', 'closeoutChecklist', 'comment', 'company', 'companyCollections', 'contact', 'credits', 'dailySiteReport', 'dashboard', 'document', 'documentCategory', 'documentExpiry', 'equipment', 'equipmentAvailability', 'erpJournalLines', 'erpPurchases', 'erpSnapshots', 'expenseClaim', 'expensePostings', 'expenseReceipts', 'externalDomainOwnership', 'financialStatements', 'fxRates', 'imprest', 'incident', 'incidentType', 'integrations', 'issueClosingReport', 'journal', 'm365DocumentSettings', 'm365RecordFolders', 'meeting', 'milestone', 'notification', 'odoo', 'odooLedger', 'openingBalances', 'operator', 'orgDefaults', 'orgFeature', 'orgSettings', 'people', 'procurement', 'procurementFiles', 'profile', 'progressBilling', 'project', 'projectMoney', 'projectOverview', 'projectStage', 'projectTabs', 'quantityChange', 'rateCatalogue', 'recordHistory', 'reports', 'revenue', 'safetyDay', 'savedListView', 'stock', 'stockOpening', 'subcontractCertificates', 'subcontracts', 'supplyRisk', 'surveyRecord', 'task', 'taskProof', 'taskTemplate', 'thirdPartyInspection', 'timeAndMaterials', 'timesheet', 'usage', 'userView', 'vendorWithholdingSlips', 'workInHand', 'workOrder', 'workOrderAcceptance'].sort(),
    );
  });

  it('financialStatements exposes catalogue, get and refreshNow through the public API seam', async () => {
    const catalogue = { state: 'unavailable', companyLabel: null, generation: null, periods: [], scopes: [] };
    vi.mocked(financialStatementsDal.getFinancialStatementCatalogue).mockResolvedValue(catalogue as never);
    await expect(repositories.financialStatements.catalogue()).resolves.toBe(catalogue);
    expect(financialStatementsDal.getFinancialStatementCatalogue).toHaveBeenCalledWith({});
    expect(Object.keys(repositories.financialStatements).sort()).toEqual(['catalogue', 'get', 'refreshNow']);
  });

  it('companyCollections exposes both canonical-reference batch reads', () => {
    expect(Object.keys(repositories.companyCollections).sort()).toEqual(['listForCompanies', 'listForErpCustomerIds', 'listPartyIds']);
  });

  it('m365DocumentSettings exposes the default-library repository methods', () => {
    expect(Object.keys(repositories.m365DocumentSettings).sort()).toEqual(['getDefaultLibrary', 'setDefaultLibrary']);
  });

  it('m365RecordFolders exposes ensure and linkExisting (#1020)', () => {
    expect(Object.keys(repositories.m365RecordFolders).sort()).toEqual(['ensure', 'linkExisting']);
  });

  it('expensePostings exposes the two read methods (#775 phase B, ADR-0017)', () => {
    expect(Object.keys(repositories.expensePostings).sort()).toEqual(['listAccountMap', 'listForClaim']);
  });

  it('exposes the equipment repository (#1519 S5, #3097): assets, usage, costing, allocations and the work order assignment', () => {
    // #1511 F5: register and maintenance reads, picker and pending-change reads, asset matching
    // (list and accept), and outbox commands deliberately extend this repository seam.
    // #3097: the machines on a work order (list, assign, take off).
    // ux3551: the server-searched asset picker (searched options, and the by-id naming read).
    // Daily profit: the home project and the monthly cost of a machine, the home project import, and the count of machines left out.
    expect(Object.keys(repositories.equipment).sort()).toEqual(
      ['acceptAssetMatches', 'approveWeek', 'archiveUsage', 'assignEquipmentToWorkOrder', 'countAssets', 'createAsset', 'deleteAsset', 'endCosting', 'getAsset', 'identitiesByIds', 'listAllocations', 'listAssetMatches', 'listAssets', 'listCosting',
        'listMaintenance', 'listPendingChanges', 'listPickers', 'listRegister', 'listUsage', 'listUsageTotals', 'listWorkOrderEquipment', 'previewCosting', 'saveCosting', 'saveUsage', 'searchAssetPickerOptions', 'sendEquipmentCommand', 'transitionUsage', 'unassignEquipmentFromWorkOrder', 'updateAsset',
        'applyHomeProjects', 'cancelHomeProject', 'checkHomeProjects', 'leftOut', 'listHomeProjects', 'listMonthlyCosts', 'saveHomeProject', 'saveMonthlyCost'].sort(),
    );
  });

  it('contact exposes its expected methods (W3-CRM)', () => {
    // G3c: updateActivity + deleteActivity added (CD-1/CT-1 editable activity rows)
    // C3: listActivitiesForContacts batch method added (N+1 fix for useCompanyActivities)
    // #1989: listPage/count/listAll — the server-paged directory read, its head count, and the
    // full-set export read.
    expect(Object.keys(repositories.contact).sort()).toEqual(
      ['archive', 'count', 'create', 'createActivity', 'delete', 'deleteActivity', 'get', 'list', 'listAll', 'listActivities', 'listActivitiesForContacts', 'listActivitiesForCompanyPage', 'listActivitiesForContactsPage', 'listActivitiesPage', 'listByCompany', 'listNames', 'listPage', 'update', 'updateActivity'].sort(),
    );
  });

  it('orgSettings exposes its expected methods (OD-TAX-1 0207; #762 withholding; #803 spend approvers 0243; #2329 fiscal year 1018; setup workflows)', () => {
    expect(Object.keys(repositories.orgSettings).sort()).toEqual(['addSpendApprover', 'getDefaultCurrency', 'getFiscalYearSetting', 'setFiscalYearStartMonth', 'getLifecycleState', 'getLocaleDefaults', 'getProjectClassificationOptions', 'getDownPaymentItem', 'getProcurementGates', 'getProjectNumberPattern', 'getProjectNumberTimezone', 'getSetupWorkflowsEnabled', 'setSetupWorkflowsEnabled', 'getTaxDefault', 'getVendorTaxAccounts', 'getWithholdingAccounts', 'listSpendApprovers', 'removeSpendApprover', 'setProjectClassificationOptions', 'setDownPaymentItem', 'setProcurementGates', 'setProjectNumberPattern', 'setTaxDefault', 'setVendorTaxAccounts', 'setWithholdingAccounts'].sort());
  });

  it('procurementFiles exposes its expected methods', () => {
    expect(Object.keys(repositories.procurementFiles).sort()).toEqual(
      ['archive', 'cleanupObject', 'confirmMicrosoftUpload', 'confirmUpload', 'getSignedUrl', 'list', 'listForParents', 'prepareUpload'].sort(),
    );
  });

  it('each repository exposes its expected methods', () => {
    expect(Object.keys(repositories.project).sort()).toEqual(
      // 'getWithRefs'/'listByClient'/'listPipelineStageConfig' added with 2d97e91d5 (project &
      // task projection refresh). 'listNumbers' added deliberately with the PM dashboard batched
      // project-number read (#1890): one narrow request for the visible cards instead of one
      // full project read per card. Exhaustive API-seam contract — extend only deliberately.
      ['archive', 'confirmContractValue', 'create', 'delete', 'get', 'getMany', 'getVatEditability', 'getWithRefs', 'identitiesByIds', 'list', 'listByClient', 'listIdentity', 'listNumbers', 'listPickerOptions', 'listPipelineStageConfig', 'proposeNumber', 'searchPickerOptions', 'setContractValue', 'transition', 'updateGetProbability', 'updateGoProbability', 'updateHeader', 'winEligibility'].sort(),
    );
    expect(Object.keys(repositories.company).sort()).toEqual(
      // #1989: count/listAll/listOptions/listPage — the server-paged directory read, its head
      // count, the whole-directory picker rows, and the full-set export read.
      ['archive', 'count', 'create', 'delete', 'directoryDetails', 'get', 'getMany', 'getTaxNumber', 'list', 'listAll', 'listClients', 'listOptions', 'listPage', 'setProjectNumberSegment', 'setTaxDefaults', 'setTaxNumber', 'update'].sort(),
    );
    expect(Object.keys(repositories.document).sort()).toEqual(
      [
        'attachMicrosoftUpload',
        'cleanupObject',
        'confirmUpload',
        'create',
        'createRevision',
        'delete',
        'discardEmptyDraft',
        'get',
        'getChild',
        'getSignedUrl',
        'listForWorkOrder',
        'listRegisterPage',
        'linkMicrosoftDocument',
        'list',
        'prepareUpload',
        'transition',
        'unlinkMicrosoftDocument',
        'update',
      ].sort(),
    );
    expect(Object.keys(repositories.profile).sort()).toEqual(
      // 'listUsersPage'/'listManagerChoices'/'countActiveAdminsByOrg'/'findUserPage' added
      // deliberately with the Administration › Users server-side page: the directory reads one
      // projected page, the manager picker reads its own complete lazy list, and the sole-Admin
      // predicate plus the manager jump are server counts. Exhaustive API-seam contract — extend
      // only deliberately.
      ['assignUserManager', 'countActiveAdminsByOrg', 'findUserPage', 'inviteUser', 'listManagerChoices', 'listOrgProfiles', 'listProjectManagers', 'listUsers', 'listUsersPage', 'setUserStatus', 'updateUserRole'].sort(),
    );
    expect(Object.keys(repositories.task).sort()).toEqual(
      // 'archive'/'unarchive' added deliberately with the PMO task-archive affordance (ADR-0018
      // soft-archive). 'listByMeeting' added deliberately with #526 (the /action seam, migration
      // 0206 — the meeting detail lists its minuted tasks). 'listByAssignee' added with 2d97e91d5
      // (My Tasks projection). 'listMyPage' added with #2970 (one page of My Tasks), and 'myHome' (the task counts and first rows of a home). 'listDueRows' added with #1741 (one batched read for the PM dashboard
      // overdue count). 'listByIds' added with #2106 (the minutes' action items in one read instead of
      // one per block). 'findOpenForRecord' and 'linkedRecords' added deliberately with #2587 (record-linked tasks:
      // create-from-record opens the open task, and one batched read gives a page its linked status).
      // 'sourceIssues' added deliberately with JOB-F17 (a task made from an issue links back to it:
      // one batched read of the incident_tasks join gives a page its source-issue links). This list is an exhaustive API-seam contract (ADR-0017) — extending
      // the repository surface must be an explicit change here, never an accident.
      ['addDependency', 'archive', 'create', 'createTree', 'delete', 'findOpenForRecord', 'get', 'linkedRecords', 'list', 'listByIds', 'listByAssignee', 'listMyPage', 'myHome', 'listByMeeting', 'listCalendar', 'countByWorkOrder', 'listDueRows', 'listOpenByWorkOrder', 'listTab', 'removeDependency', 'sourceIssues', 'unarchive', 'update', 'reorder', 'moveBranch', 'setBaseline', 'clearBaseline', 'updateStatus'].sort(),
    );
    expect(Object.keys(repositories.meeting).sort()).toEqual(
      // #526 (OD-MTG-1/2): grants are add/revoke ONLY — no update method on purpose (a grant is
      // created and revoked, never edited; 0205 ships no UPDATE grant and no UPDATE policy).
      // 'listForContact' added with the I7 review round — the DD-MTG-6 contact-timeline union.
      // 'restore' added with the author/Admin archived-meeting restore flow (#1542); repository delegation,
      // mutation, and visible UI behavior are covered by focused meeting tests.
      // 'listPage' added with C8 so meeting index callers can continue through bounded pages.
      ['addAttendee', 'addGrant', 'archive', 'count', 'create', 'delete', 'get', 'list', 'listAttendees', 'listForContact', 'listGrants', 'listPage', 'removeAttendee', 'restore', 'revokeGrant', 'update'].sort(),
    );
    expect(Object.keys(repositories.procurement).sort()).toEqual(
      // 'setEfaktur' added deliberately with #893 (DD-EFK-1): the PMO-only vendor e-Faktur setter.
      // needed-by accessors added with 1124d so purchasing pages stay behind this seam.
      [
        'approveAmount',
        // The days that a rental or fuel bill covers (daily profit, REQ-26).
        'billCovers',
        'fuelItemIds',
        'removeBillCover',
        'saveBillCover',
        'captureVendorInvoice',
        'create',
        'createDocument',
        'createInvoice',
        'createItem',
        'createMicrosoftDocument',
        'createPayment',
        'createPurchaseOrder',
        'createPurchaseRequest',
        'createQuotation',
        'createReceipt',
        'clearDocumentLink',
        'createRfq',
        'createWithItems',
        'deleteDocument',
        'deleteItem',
        'get',
        'getNeededBy',
        'getPoNeededByRequired',
        'getProjectCommittedSpend',
        'getProjectReservedSpend',
        'getSupplierPayablesTotals',
        'itemValuesEditable',
        'linkMicrosoftDocument',
        'list',
        'listByProject',
        'listByVendor',
        'listDocuments',
        'mayOrderPurchases',
        'mayReadPurchaseCases',
        'orderJobRoles',
        'purchaseOrderSettings',
        'scopedPage',
        'scopedRemainder',
        'scopedRest',
        'selectQuote',
        'setEfaktur',
        'setNeededBy',
        'setOrderJobRoles',
        'setPoNeededByRequired',
        'setPurchaseOrderSettings',
        'transition',
        'unlinkMicrosoftDocument',
        'updateHeader',
        'updateItem',
        'updateVendor',
      ].sort(),
    );
    expect(Object.keys(repositories.timesheet).sort()).toEqual(
      ['approve', 'createDraft', 'deleteEntry', 'list', 'listAwaitingApproval', 'listForReview', 'listReviewPage', 'pushApproved', 'reject', 'submit', 'upsertEntries', 'saveWeek', 'reopen', 'attestNoErpDocument', 'listReopenableApproved', 'hasApprovalWork', 'getApprovalRoute', 'listPushesNeedingAttention', 'confirmEmployeeLink', 'getPushState'].sort(),
    );
    expect(Object.keys(repositories.budget).sort()).toEqual(
      ['activateVersion', 'addDocumentLink', 'archiveVersion', 'cloneVersion', 'createLineItem', 'createVersion', 'deriveProjectBudget', 'deleteDraftVersion', 'deleteLineItem', 'findImportTargetDraft', 'findImportedLine', 'getActivationMode', 'getDistribution', 'importLine', 'listArchiveLiveTargets', 'listImportedDraftLines', 'listArchiveTargets', 'listDocumentLinks', 'listLegacyArchiveLiveTargets', 'listOrgDrafts', 'listVersions', 'precheckActivation', 'removeDocumentLink', 'resubmitVersion', 'returnVersion', 'saveDistribution', 'switchDraftMode', 'updateLineItem'].sort(),
    );
    expect(Object.keys(repositories.incident).sort()).toEqual(
      ['addTask', 'count', 'create', 'createTask', 'delete', 'fileUrl', 'get', 'list', 'listFiles', 'listForSearch', 'listPage', 'mayTaskIncident', 'setRootCause', 'transition', 'update', 'uploadFile'].sort(),
    );
    expect(Object.keys(repositories.subcontractCertificates).sort()).toEqual(
      ['approve', 'bill', 'cancel', 'getSubcontractPoById', 'list', 'openBackcharges', 'prepare', 'prepareAcceptance', 'rateLines', 'recordBackcharge', 'returnToPreparer', 'searchSubcontractPos', 'setBackcharge', 'setDeselection', 'setRate', 'submit', 'subcontractPos', 'view'].sort(),
    );
    expect(Object.keys(repositories.comment).sort()).toEqual(['archive', 'create', 'list']);
  });
});

describe('delegation — methods pass args through and return the DAL result', () => {
  it('company party mapping delegates its IDs and returns the result', async () => {
    const ids = ['company-a', 'company-b'];
    const mapped = ['company-a'];
    vi.mocked(companyCollectionsDal.listCompanyPartyRefs).mockResolvedValue(mapped);
    await expect(repositories.companyCollections.listPartyIds(ids)).resolves.toBe(mapped);
    expect(companyCollectionsDal.listCompanyPartyRefs).toHaveBeenCalledWith(ids);
  });

  it('procurement line eligibility delegates the case and returns the decision', async () => {
    vi.mocked(procCrudDal.procurementItemValuesEditable).mockResolvedValue(true);
    await expect(repositories.procurement.itemValuesEditable('case-1')).resolves.toBe(true);
    expect(procCrudDal.procurementItemValuesEditable).toHaveBeenCalledWith('case-1');
  });

  it('project.list delegates to listProjects', async () => {
    const rows = [{ id: 'p1' }];
    vi.mocked(projectsDal.listProjects).mockResolvedValue(rows as never);
    const params = { status: 'Leads' as never };
    const result = await repositories.project.list(params);
    expect(projectsDal.listProjects).toHaveBeenCalledWith(params);
    expect(result).toBe(rows);
  });

  it('project.getMany delegates to getOpportunitiesByIds', async () => {
    vi.mocked(opportunityDal.getOpportunitiesByIds).mockResolvedValue([]);
    await repositories.project.getMany(['o1', 'o2']);
    expect(opportunityDal.getOpportunitiesByIds).toHaveBeenCalledWith(['o1', 'o2']);
  });

  it('project.get delegates to getOpportunity', async () => {
    vi.mocked(opportunityDal.getOpportunity).mockResolvedValue({ id: 'o1' } as never);
    await repositories.project.get('o1');
    expect(opportunityDal.getOpportunity).toHaveBeenCalledWith('o1');
  });

  it('retains the project and task read projections', async () => {
    vi.mocked(projectsDal.listProjectsByClient).mockResolvedValue([]);
    vi.mocked(projectsDal.getProject).mockResolvedValue(null);
    vi.mocked(projectTransitionsDal.listPipelineStageConfig).mockResolvedValue([]);
    vi.mocked(tasksDal.listMyTasks).mockResolvedValue([]);
    await repositories.project.listByClient('client-1');
    await repositories.project.getWithRefs('project-1');
    await repositories.project.listPipelineStageConfig();
    await repositories.task.listByAssignee('user-1');
    expect(projectsDal.listProjectsByClient).toHaveBeenCalledWith('client-1');
    expect(projectsDal.getProject).toHaveBeenCalledWith('project-1');
    expect(projectTransitionsDal.listPipelineStageConfig).toHaveBeenCalledOnce();
    expect(tasksDal.listMyTasks).toHaveBeenCalledWith('user-1');
  });

  it('#1890: project.listNumbers delegates the dashboard card ids and returns their numbers', async () => {
    const rows = [{ id: 'p1', pmo_project_number: 'PRJ-26-0001' }];
    vi.mocked(projectsDal.listProjectNumbers).mockResolvedValue(rows);
    await expect(repositories.project.listNumbers(['p1', 'p2'])).resolves.toBe(rows);
    expect(projectsDal.listProjectNumbers).toHaveBeenCalledWith(['p1', 'p2']);
  });

  it('project.winEligibility reads the decision for the selected project', async () => {
    vi.mocked(projectTransitionsDal.getProjectWinEligibility).mockResolvedValue('allowed');
    await expect(repositories.project.winEligibility('p1')).resolves.toBe('allowed');
    expect(projectTransitionsDal.getProjectWinEligibility).toHaveBeenCalledWith('p1');
  });

  it('project.transition delegates to transitionProject with opts', async () => {
    vi.mocked(projectTransitionsDal.transitionProject).mockResolvedValue(undefined);
    const opts = { customerContractRef: 'PO-9' };
    await repositories.project.transition('p1', 'Won, Pending KoM' as never, opts);
    expect(projectTransitionsDal.transitionProject).toHaveBeenCalledWith('p1', 'Won, Pending KoM', opts);
  });

  it('project.create delegates to createProject', async () => {
    const input = { name: 'New', status: 'Leads' } as never;
    vi.mocked(projectsDal.createProject).mockResolvedValue({ id: 'p9' } as never);
    const result = await repositories.project.create(input);
    expect(projectsDal.createProject).toHaveBeenCalledWith(input);
    expect((result as { id: string }).id).toBe('p9');
  });

  it('project.updateHeader delegates to updateProjectHeader', async () => {
    const input = { name: 'Renamed' } as never;
    vi.mocked(projectsDal.updateProjectHeader).mockResolvedValue(undefined);
    await repositories.project.updateHeader('p1', input);
    expect(projectsDal.updateProjectHeader).toHaveBeenCalledWith('p1', input, undefined);
  });

  it('AC-1796: project.updateGetProbability delegates the per-opportunity Get estimate', async () => {
    vi.mocked(projectsDal.updateProjectGetProbability).mockResolvedValue(undefined);
    await repositories.project.updateGetProbability('p1', 0.45);
    expect(projectsDal.updateProjectGetProbability).toHaveBeenCalledWith('p1', 0.45);
  });

  it('AC-1796: project.updateGoProbability delegates the per-opportunity Go override', async () => {
    vi.mocked(projectsDal.updateProjectGoProbability).mockResolvedValue(undefined);
    await repositories.project.updateGoProbability('p1', 0.35);
    expect(projectsDal.updateProjectGoProbability).toHaveBeenCalledWith('p1', 0.35);
  });

  it('project.archive delegates to archiveProject', async () => {
    vi.mocked(projectsDal.archiveProject).mockResolvedValue(undefined);
    await repositories.project.archive('p1');
    expect(projectsDal.archiveProject).toHaveBeenCalledWith('p1');
  });

  it('AC-PRJ-007: project.delete delegates to deleteProject and normalizes the error to AppError', async () => {
    vi.mocked(projectsDal.deleteProject).mockResolvedValue(undefined);
    await repositories.project.delete('p1');
    expect(projectsDal.deleteProject).toHaveBeenCalledWith('p1');

    const fk = Object.assign(new Error('referenced'), { code: '23503' });
    vi.mocked(projectsDal.deleteProject).mockRejectedValue(fk);
    await expect(repositories.project.delete('p1')).rejects.toMatchObject({ code: '23503' });
    await expect(repositories.project.delete('p1')).rejects.toBeInstanceOf(AppError);
  });

  it('project.setContractValue delegates to setProjectContractValue (SoD RPC)', async () => {
    vi.mocked(projectsDal.setProjectContractValue).mockResolvedValue(undefined);
    await repositories.project.setContractValue({
      id: 'p1',
      value: 5140000,
      taxTreatment: 'exclusive',
      taxAmount: 565400,
    });
    expect(projectsDal.setProjectContractValue).toHaveBeenCalledWith({
      id: 'p1',
      value: 5140000,
      taxTreatment: 'exclusive',
      taxAmount: 565400,
    });
  });

  // #513: the seam must carry the basis THROUGH, not just the value — a repository that dropped
  // `taxTreatment`/`taxAmount` would leave the RPC to reject the write with P0001 in front of a user.
  it('#513: project.setContractValue threads all four tax params to the DAL unchanged', async () => {
    vi.mocked(projectsDal.setProjectContractValue).mockResolvedValue(undefined);
    const input = {
      id: 'p1',
      value: 5140000,
      taxTreatment: 'inclusive' as const,
      taxAmount: 509_000,
      taxRate: 11,
      taxTemplate: 'PPN 11% - RIS',
    };
    await repositories.project.setContractValue(input);
    expect(projectsDal.setProjectContractValue).toHaveBeenCalledWith(input);
  });

  it('#513: project.create threads the contract-value tax columns to the DAL unchanged', async () => {
    vi.mocked(projectsDal.createProject).mockResolvedValue({ id: 'new' } as never);
    const input = {
      name: 'Harborside Terminal',
      status: 'Leads' as const,
      client_id: 'c2',
      project_manager_id: null,
      contract_value: 4820000,
      tax_treatment: 'exclusive' as const,
      tax_amount: 530200,
      start_date: null,
      end_date: null,
    };
    await repositories.project.create(input);
    expect(projectsDal.createProject).toHaveBeenCalledWith(input);
  });

  it('company.listClients delegates to listClientCompanies', async () => {
    vi.mocked(companiesDal.listClientCompanies).mockResolvedValue([] as never);
    await repositories.company.listClients();
    expect(companiesDal.listClientCompanies).toHaveBeenCalledTimes(1);
  });

  it('AC-CO-001..006: company CRUD methods delegate to the companies DAL fns', async () => {
    vi.mocked(companiesDal.listCompanies).mockResolvedValue([] as never);
    vi.mocked(companiesDal.getCompany).mockResolvedValue({ id: 'c1' } as never);
    vi.mocked(companiesDal.createCompany).mockResolvedValue({ id: 'new' } as never);
    vi.mocked(companiesDal.updateCompany).mockResolvedValue(undefined);
    vi.mocked(companiesDal.archiveCompany).mockResolvedValue(undefined);
    vi.mocked(companiesDal.deleteCompany).mockResolvedValue(undefined);

    const params = { type: 'Vendor' as never };
    await repositories.company.list(params);
    expect(companiesDal.listCompanies).toHaveBeenCalledWith(params);

    await repositories.company.list();
    expect(companiesDal.listCompanies).toHaveBeenLastCalledWith(undefined);

    await repositories.company.get('c1');
    expect(companiesDal.getCompany).toHaveBeenCalledWith('c1');

    const input = { name: 'Globex', type: 'Vendor' as never };
    await repositories.company.create(input);
    expect(companiesDal.createCompany).toHaveBeenCalledWith(input);

    await repositories.company.update('c1', input);
    expect(companiesDal.updateCompany).toHaveBeenCalledWith('c1', input, undefined);

    await repositories.company.archive('c1');
    expect(companiesDal.archiveCompany).toHaveBeenCalledWith('c1');

    await repositories.company.delete('c1');
    expect(companiesDal.deleteCompany).toHaveBeenCalledWith('c1');
  });

  it('AC-CO-006: company.delete normalizes a 23503 FK violation to AppError preserving the code', async () => {
    const fk = Object.assign(new Error('violates foreign key constraint'), { code: '23503' });
    vi.mocked(companiesDal.deleteCompany).mockRejectedValue(fk);
    await expect(repositories.company.delete('c1')).rejects.toMatchObject({
      name: 'AppError',
      code: '23503',
    });
    await expect(repositories.company.delete('c1')).rejects.toBeInstanceOf(AppError);
  });

  it('AC-DOC-001..006: document CRUD + transition methods delegate to the documents DAL fns', async () => {
    vi.mocked(documentsDal.listProjectDocuments).mockResolvedValue([] as never);
    vi.mocked(documentsDal.getProjectDocument).mockResolvedValue({ id: 'd1' } as never);
    vi.mocked(documentsDal.createProjectDocument).mockResolvedValue({ id: 'new' } as never);
    vi.mocked(documentsDal.updateProjectDocument).mockResolvedValue(undefined);
    vi.mocked(documentsDal.transitionProjectDocument).mockResolvedValue(undefined);
    vi.mocked(documentsDal.deleteProjectDocument).mockResolvedValue(undefined);

    await repositories.document.list('p1');
    expect(documentsDal.listProjectDocuments).toHaveBeenCalledWith('p1');

    await repositories.document.get('d1');
    expect(documentsDal.getProjectDocument).toHaveBeenCalledWith('d1');

    const input = { code: 'DOC-1', category: 'Drawing', title: 'T', revision: 'A', doc_date: '2026-06-08' };
    await repositories.document.create('p1', input, 'author-1');
    expect(documentsDal.createProjectDocument).toHaveBeenCalledWith('p1', input, 'author-1');

    await repositories.document.update('d1', input);
    expect(documentsDal.updateProjectDocument).toHaveBeenCalledWith('d1', input);

    await repositories.document.transition('d1', 'Issued' as never);
    expect(documentsDal.transitionProjectDocument).toHaveBeenCalledWith('d1', 'Issued');

    await repositories.document.delete('d1');
    expect(documentsDal.deleteProjectDocument).toHaveBeenCalledWith('d1');
  });

  it('profile.listProjectManagers delegates', async () => {
    vi.mocked(profilesDal.listProjectManagers).mockResolvedValue([] as never);
    await repositories.profile.listProjectManagers();
    expect(profilesDal.listProjectManagers).toHaveBeenCalledTimes(1);
  });

  it('AC-TASK-008: profile.listOrgProfiles delegates to listOrgProfiles', async () => {
    vi.mocked(profilesDal.listOrgProfiles).mockResolvedValue([] as never);
    await repositories.profile.listOrgProfiles();
    expect(profilesDal.listOrgProfiles).toHaveBeenCalledTimes(1);
  });

  it('AC-AU-001/003/004: profile admin-users methods delegate to the adminUsers DAL', async () => {
    vi.mocked(adminUsersDal.listUsers).mockResolvedValue([] as never);
    vi.mocked(adminUsersDal.updateUserRole).mockResolvedValue(undefined);
    vi.mocked(adminUsersDal.assignUserManager).mockResolvedValue(undefined);

    await repositories.profile.listUsers();
    expect(adminUsersDal.listUsers).toHaveBeenCalledTimes(1);

    await repositories.profile.updateUserRole('u2', 'Executive' as never);
    expect(adminUsersDal.updateUserRole).toHaveBeenCalledWith('u2', 'Executive');

    await repositories.profile.assignUserManager('u3', 'mgr-1');
    expect(adminUsersDal.assignUserManager).toHaveBeenCalledWith('u3', 'mgr-1');

    await repositories.profile.assignUserManager('u3', null);
    expect(adminUsersDal.assignUserManager).toHaveBeenLastCalledWith('u3', null);
  });

  it('AC-INV/OPR: profile.inviteUser and profile.setUserStatus delegate to the adminUsers DAL', async () => {
    vi.mocked(adminUsersDal.inviteUser).mockResolvedValue('sent');
    vi.mocked(adminUsersDal.setUserStatus).mockResolvedValue(undefined);

    await repositories.profile.inviteUser({ fullName: 'Nia Baru', email: 'new@example.com', role: 'Engineer' as never });
    expect(adminUsersDal.inviteUser).toHaveBeenCalledWith({ fullName: 'Nia Baru', email: 'new@example.com', role: 'Engineer' });

    await repositories.profile.setUserStatus({ id: 'u4', status: 'disabled', orgId: 'org-1' });
    expect(adminUsersDal.setUserStatus).toHaveBeenCalledWith({ id: 'u4', status: 'disabled', orgId: 'org-1' });
  });

  it('AC-OPR-003: operator.isOperator delegates to the operators DAL', async () => {
    vi.mocked(operatorsDal.isOperator).mockResolvedValue(true);
    const result = await repositories.operator.isOperator();
    expect(operatorsDal.isOperator).toHaveBeenCalledTimes(1);
    expect(result).toBe(true);
  });

  it('AC-USE-001/002: usage methods delegate to the usage DAL', async () => {
    vi.mocked(usageDal.getOrgUsageSummary).mockResolvedValue([] as never);
    vi.mocked(usageDal.getOperatorUsageSummary).mockResolvedValue([] as never);
    vi.mocked(usageDal.listOperatorOrgs).mockResolvedValue([] as never);

    await repositories.usage.getOrgUsageSummary();
    expect(usageDal.getOrgUsageSummary).toHaveBeenCalledTimes(1);

    await repositories.usage.getOperatorUsageSummary('org-1');
    expect(usageDal.getOperatorUsageSummary).toHaveBeenCalledWith('org-1');

    await repositories.usage.listOperatorOrgs();
    expect(usageDal.listOperatorOrgs).toHaveBeenCalledTimes(1);
  });

  it('AC-TASK-001..007: task methods delegate to the tasks DAL fns', async () => {
    vi.mocked(tasksDal.listTasks).mockResolvedValue([] as never);
    vi.mocked(tasksDal.getTask).mockResolvedValue({ id: 't1' } as never);
    vi.mocked(tasksDal.createTask).mockResolvedValue({ id: 'new' } as never);
    vi.mocked(tasksDal.updateTask).mockResolvedValue(undefined);
    vi.mocked(tasksDal.updateTaskStatus).mockResolvedValue(undefined);
    vi.mocked(tasksDal.deleteTask).mockResolvedValue(undefined);
    vi.mocked(tasksDal.addDependency).mockResolvedValue(undefined);
    vi.mocked(tasksDal.removeDependency).mockResolvedValue(undefined);

    await repositories.task.list('p1');
    expect(tasksDal.listTasks).toHaveBeenCalledWith('p1');

    await repositories.task.get('t1');
    expect(tasksDal.getTask).toHaveBeenCalledWith('t1');

    const input = { project_id: 'p1', name: 'T', status: 'To Do' as never, assignee_id: null };
    await repositories.task.create(input);
    expect(tasksDal.createTask).toHaveBeenCalledWith(input);

    await repositories.task.update('t1', { name: 'X' });
    expect(tasksDal.updateTask).toHaveBeenCalledWith('t1', { name: 'X' });

    await repositories.task.updateStatus('t1', 'Done' as never);
    expect(tasksDal.updateTaskStatus).toHaveBeenCalledWith('t1', 'Done');

    await repositories.task.delete('t1');
    expect(tasksDal.deleteTask).toHaveBeenCalledWith('t1');

    await repositories.task.addDependency('t2', 't1');
    expect(tasksDal.addDependency).toHaveBeenCalledWith('t2', 't1');

    await repositories.task.removeDependency('t2', 't1');
    expect(tasksDal.removeDependency).toHaveBeenCalledWith('t2', 't1');

    // #2587: the record-link reads delegate to the DAL.
    await repositories.task.linkedRecords(['t1']);
    expect(tasksDal.taskLinkedRecords).toHaveBeenCalledWith(['t1']);
    await repositories.task.findOpenForRecord('expense_claim', 'c1');
    expect(tasksDal.findOpenTaskForRecord).toHaveBeenCalledWith('expense_claim', 'c1');
  });

  it('AC-TASK-005: task.updateStatus normalizes a 42501 RLS denial to AppError preserving the code', async () => {
    const denied = Object.assign(new Error('permission denied'), { code: '42501' });
    vi.mocked(tasksDal.updateTaskStatus).mockRejectedValue(denied);
    await expect(repositories.task.updateStatus('t1', 'Done' as never)).rejects.toMatchObject({
      name: 'AppError',
      code: '42501',
    });
    await expect(repositories.task.updateStatus('t1', 'Done' as never)).rejects.toBeInstanceOf(AppError);
  });

  it('procurement.list / get / transition / create* delegate', async () => {
    vi.mocked(procurementsDal.listProcurements).mockResolvedValue([] as never);
    vi.mocked(procLifecycleDal.getProcurementDetail).mockResolvedValue({ id: 'pr1' } as never);
    vi.mocked(procLifecycleDal.transitionProcurement).mockResolvedValue(undefined);
    vi.mocked(procLifecycleDal.createQuotation).mockResolvedValue({} as never);
    vi.mocked(procLifecycleDal.createReceipt).mockResolvedValue({} as never);
    vi.mocked(procLifecycleDal.createInvoice).mockResolvedValue({} as never);

    await repositories.procurement.list();
    expect(procurementsDal.listProcurements).toHaveBeenCalledTimes(1);
    expect(procurementsDal.listProcurements).toHaveBeenLastCalledWith();

    await repositories.procurement.get('pr1');
    expect(procLifecycleDal.getProcurementDetail).toHaveBeenCalledWith('pr1');

    await repositories.procurement.transition('pr1', 'Requested' as never, 'note');
    expect(procLifecycleDal.transitionProcurement).toHaveBeenCalledWith('pr1', 'Requested', 'note');

    await repositories.procurement.createQuotation('pr1', 'v1', 100, '2026-06-07');
    expect(procLifecycleDal.createQuotation).toHaveBeenCalledWith('pr1', 'v1', 100, '2026-06-07');

    await repositories.procurement.createReceipt('pr1', 'Complete', '2026-06-07');
    expect(procLifecycleDal.createReceipt).toHaveBeenCalledWith('pr1', 'Complete', '2026-06-07');

    // #505: ONE object param, and the DAL receives it verbatim (no arity dance any more).
    await repositories.procurement.createInvoice({
      procurementId: 'pr1', status: 'Received', invoiceDate: '2026-06-07',
      taxTreatment: 'exclusive', taxAmount: 0,
    });
    expect(procLifecycleDal.createInvoice).toHaveBeenCalledWith({
      procurementId: 'pr1', status: 'Received', invoiceDate: '2026-06-07',
      taxTreatment: 'exclusive', taxAmount: 0,
    });
  });

  // task FIX-1 (Discover CRITICAL 1 follow-up): createReceipt/createInvoice thread an optional
  // referenceNumber (+ amount for invoice) through to the DAL when the caller supplies one — the
  // PMO-owned path a hook needs once it routes through the repository seam instead of calling the
  // DAL directly. The bare 3-arg shape above stays byte-for-byte; this is additive.
  it('procurement.createReceipt/createInvoice forward an optional referenceNumber/amount to the DAL when supplied', async () => {
    vi.mocked(procLifecycleDal.createReceipt).mockResolvedValue({} as never);
    vi.mocked(procLifecycleDal.createInvoice).mockResolvedValue({} as never);

    await repositories.procurement.createReceipt('pr1', 'Complete', '2026-06-07', 'DN-9');
    expect(procLifecycleDal.createReceipt).toHaveBeenCalledWith('pr1', 'Complete', '2026-06-07', 'DN-9');

    await repositories.procurement.createInvoice({
      procurementId: 'pr1', status: 'Received', invoiceDate: '2026-06-07',
      referenceNumber: 'BILL-9', amount: 950,
      // #505: the tax facts thread through the seam to the DAL alongside the optionals.
      taxTreatment: 'inclusive', taxAmount: 94.14, taxRate: 11,
    });
    expect(procLifecycleDal.createInvoice).toHaveBeenCalledWith({
      procurementId: 'pr1', status: 'Received', invoiceDate: '2026-06-07',
      referenceNumber: 'BILL-9', amount: 950,
      taxTreatment: 'inclusive', taxAmount: 94.14, taxRate: 11,
    });
  });

  it('delegates an atomic procurement creation with stable IDs', async () => {
    const input = { id: 'request', header: { title: 'T', projectId: null, vendorId: null }, lines: [{ id: 'line', name: 'Item', quantity: 1, rate: 2 }] };
    vi.mocked(procCrudDal.createProcurementWithItems).mockResolvedValue({ id: 'request' } as never);
    await expect(repositories.procurement.createWithItems(input)).resolves.toEqual({ id: 'request' });
    expect(procCrudDal.createProcurementWithItems).toHaveBeenCalledWith(input);
  });

  it('procurement CRUD methods (create/header/items/selectQuote/documents) delegate', async () => {
    vi.mocked(procCrudDal.createProcurement).mockResolvedValue({ id: 'pr9' } as never);
    vi.mocked(procCrudDal.updateProcurementHeader).mockResolvedValue(undefined);
    vi.mocked(procCrudDal.updateProcurementVendor).mockResolvedValue(undefined);
    vi.mocked(procCrudDal.createProcurementItem).mockResolvedValue({ id: 'it1' } as never);
    vi.mocked(procCrudDal.updateProcurementItem).mockResolvedValue(undefined);
    vi.mocked(procCrudDal.deleteProcurementItem).mockResolvedValue(undefined);
    vi.mocked(procCrudDal.selectProcurementQuote).mockResolvedValue(undefined);
    vi.mocked(procCrudDal.listProcurementDocuments).mockResolvedValue([] as never);
    vi.mocked(procCrudDal.createProcurementDocument).mockResolvedValue({ id: 'd1' } as never);
    vi.mocked(procCrudDal.deleteProcurementDocument).mockResolvedValue(undefined);

    await repositories.procurement.create({ title: 'T', projectId: null, vendorId: null }, 'u1');
    expect(procCrudDal.createProcurement).toHaveBeenCalledWith(
      { title: 'T', projectId: null, vendorId: null },
      'u1',
    );

    await repositories.procurement.updateHeader('pr9', { title: 'T2', projectId: null, vendorId: null });
    expect(procCrudDal.updateProcurementHeader).toHaveBeenCalledWith('pr9', {
      title: 'T2',
      projectId: null,
      vendorId: null,
    });

    await repositories.procurement.updateVendor('pr9', 'vendor-1');
    expect(procCrudDal.updateProcurementVendor).toHaveBeenCalledWith('pr9', 'vendor-1', undefined);
    await repositories.procurement.updateVendor('pr9', 'vendor-1', true);
    expect(procCrudDal.updateProcurementVendor).toHaveBeenLastCalledWith('pr9', 'vendor-1', true);

    await repositories.procurement.createItem('pr9', { name: 'W', quantity: 2, rate: 5 });
    expect(procCrudDal.createProcurementItem).toHaveBeenCalledWith('pr9', { name: 'W', quantity: 2, rate: 5 });

    await repositories.procurement.updateItem('it1', { rate: 6 });
    expect(procCrudDal.updateProcurementItem).toHaveBeenCalledWith('it1', { rate: 6 });

    await repositories.procurement.deleteItem('it1');
    expect(procCrudDal.deleteProcurementItem).toHaveBeenCalledWith('it1');

    await repositories.procurement.selectQuote('q1');
    expect(procCrudDal.selectProcurementQuote).toHaveBeenCalledWith('q1');

    await repositories.procurement.listDocuments('pr9');
    expect(procCrudDal.listProcurementDocuments).toHaveBeenCalledWith('pr9');

    await repositories.procurement.createDocument('pr9', {
      type: 'PO',
      referenceNumber: null,
      status: 'Draft',
    });
    expect(procCrudDal.createProcurementDocument).toHaveBeenCalledWith('pr9', {
      type: 'PO',
      referenceNumber: null,
      status: 'Draft',
    });

    await repositories.procurement.deleteDocument('d1');
    expect(procCrudDal.deleteProcurementDocument).toHaveBeenCalledWith('d1');
  });

  it('procurement needed-by methods delegate through the repository seam', async () => {
    vi.mocked(procNeededByDal.getPoNeededByRequired).mockResolvedValue(true);
    vi.mocked(procNeededByDal.setPoNeededByRequired).mockResolvedValue(true);
    vi.mocked(procNeededByDal.getProcurementNeededBy).mockResolvedValue('2026-12-31');
    vi.mocked(procNeededByDal.setProcurementNeededBy).mockResolvedValue(undefined);

    await expect(repositories.procurement.getPoNeededByRequired()).resolves.toBe(true);
    expect(procNeededByDal.getPoNeededByRequired).toHaveBeenCalledTimes(1);
    await expect(repositories.procurement.setPoNeededByRequired(true)).resolves.toBe(true);
    expect(procNeededByDal.setPoNeededByRequired).toHaveBeenCalledWith(true);
    await expect(repositories.procurement.getNeededBy('pr1')).resolves.toBe('2026-12-31');
    expect(procNeededByDal.getProcurementNeededBy).toHaveBeenCalledWith('pr1');
    await expect(repositories.procurement.setNeededBy('pr1', '2026-12-31', [{ itemId: 'it1', neededBy: null }])).resolves.toBeUndefined();
    expect(procNeededByDal.setProcurementNeededBy).toHaveBeenCalledWith('pr1', '2026-12-31', [{ itemId: 'it1', neededBy: null }]);
  });

  it('AC-SEC-220: approveAmount delegates the higher approved amount to the DAL and maps a refusal to AppError', async () => {
    vi.mocked(procCeilingDal.approveProcurementAmount).mockResolvedValue(undefined);
    await repositories.procurement.approveAmount('proc-1', 1200);
    expect(procCeilingDal.approveProcurementAmount).toHaveBeenCalledWith('proc-1', 1200);

    vi.mocked(procCeilingDal.approveProcurementAmount).mockRejectedValue(Object.assign(new Error('separation of duties'), { code: '42501' }));
    await expect(repositories.procurement.approveAmount('proc-1', 1200)).rejects.toMatchObject({ name: 'AppError', code: '42501' });
  });

  it('AC-PR-004: procurement record creators (createPurchaseRequest/createRfq/createPurchaseOrder/createPayment) delegate to procurementRecords DAL', async () => {
    vi.mocked(procRecordsDal.createPurchaseRequest).mockResolvedValue({ id: 'pr-r1' } as never);
    vi.mocked(procRecordsDal.createRfq).mockResolvedValue({ id: 'rfq-r1' } as never);
    vi.mocked(procRecordsDal.createPurchaseOrder).mockResolvedValue({ id: 'po-r1' } as never);
    vi.mocked(procRecordsDal.createPayment).mockResolvedValue({ id: 'pay-r1' } as never);

    await repositories.procurement.createPurchaseRequest('proc-1', 'REF-001', 'Draft', '2026-06-19', 1000);
    expect(procRecordsDal.createPurchaseRequest).toHaveBeenCalledWith(
      'proc-1', 'REF-001', 'Draft', '2026-06-19', 1000,
    );

    await repositories.procurement.createRfq('proc-1', null, null, null, null);
    expect(procRecordsDal.createRfq).toHaveBeenCalledWith('proc-1', null, null, null, null);

    await repositories.procurement.createPurchaseOrder('proc-1', 'VENDOR-PO-99', 'Issued', '2026-06-20', 50000);
    expect(procRecordsDal.createPurchaseOrder).toHaveBeenCalledWith(
      'proc-1', 'VENDOR-PO-99', 'Issued', '2026-06-20', 50000,
    );

    await repositories.procurement.createPayment('proc-1', null, null, 'Scheduled', null, 50000);
    expect(procRecordsDal.createPayment).toHaveBeenCalledWith(
      'proc-1', null, null, 'Scheduled', null, 50000,
    );

    // invoiceId optional predecessor FK (FR-PR-004b)
    await repositories.procurement.createPayment('proc-1', 'inv-1', null, 'Paid', '2026-06-21', 50000);
    expect(procRecordsDal.createPayment).toHaveBeenCalledWith(
      'proc-1', 'inv-1', null, 'Paid', '2026-06-21', 50000,
    );
  });

  it('purchaseOrderSettings and setPurchaseOrderSettings delegate to purchaseOrderSettings DAL', async () => {
    vi.mocked(poSettingsDal.getPurchaseOrderSettings).mockResolvedValue({
      enabled: true,
      signatureBlocks: ['Sign 1'],
      authorisedCollectors: ['Collector 1'],
    });
    vi.mocked(poSettingsDal.setPurchaseOrderSettings).mockResolvedValue(undefined);

    await expect(repositories.procurement.purchaseOrderSettings()).resolves.toEqual({
      enabled: true,
      signatureBlocks: ['Sign 1'],
      authorisedCollectors: ['Collector 1'],
    });
    expect(poSettingsDal.getPurchaseOrderSettings).toHaveBeenCalledTimes(1);

    await repositories.procurement.setPurchaseOrderSettings(true, ['Sign 1'], ['Collector 1']);
    expect(poSettingsDal.setPurchaseOrderSettings).toHaveBeenCalledWith(true, ['Sign 1'], ['Collector 1']);
  });

  it('timesheet methods delegate to the timesheet DAL fns', async () => {
    vi.mocked(timesheetsDal.listTimesheets).mockResolvedValue([] as never);
    vi.mocked(timesheetsDal.createDraftTimesheet).mockResolvedValue({} as never);
    vi.mocked(timesheetsDal.upsertTimesheetEntries).mockResolvedValue(undefined);
    vi.mocked(timesheetsDal.deleteTimesheetEntry).mockResolvedValue(undefined);
    vi.mocked(tsTransitionDal.submitTimesheet).mockResolvedValue(undefined);
    vi.mocked(tsTransitionDal.approveTimesheet).mockResolvedValue(undefined);
    vi.mocked(tsTransitionDal.rejectTimesheet).mockResolvedValue(undefined);
    vi.mocked(tsTransitionDal.listTimesheetsAwaitingApproval).mockResolvedValue([] as never);

    vi.mocked(timesheetsDal.saveTimesheetWeek).mockResolvedValue('t1');
    await expect(repositories.timesheet.saveWeek(null, '2026-06-01', [], [])).resolves.toBe('t1');
    expect(timesheetsDal.saveTimesheetWeek).toHaveBeenCalledWith(null, '2026-06-01', [], []);
    const failure = Object.assign(new Error('Save failed'), { code: '42501' });
    vi.mocked(timesheetsDal.saveTimesheetWeek).mockRejectedValueOnce(failure);
    await expect(repositories.timesheet.saveWeek('t1', '2026-06-01', [], [])).rejects.toBe(failure);
    vi.mocked(tsTransitionDal.reopenTimesheet).mockResolvedValue(undefined);
    await repositories.timesheet.reopen('t1');
    expect(tsTransitionDal.reopenTimesheet).toHaveBeenCalledWith('t1');

    vi.mocked(tsTransitionDal.attestTimesheetNoErpDocument).mockResolvedValue(undefined);
    await repositories.timesheet.attestNoErpDocument('t1', 'reason');
    expect(tsTransitionDal.attestTimesheetNoErpDocument).toHaveBeenCalledWith('t1', 'reason');
    vi.mocked(tsTransitionDal.listReopenableApprovedTimesheets).mockResolvedValue([]);
    await expect(repositories.timesheet.listReopenableApproved('u1', 'Project Manager')).resolves.toEqual([]);
    expect(tsTransitionDal.listReopenableApprovedTimesheets).toHaveBeenCalledWith('u1', 'Project Manager');

    vi.mocked(tsTransitionDal.hasTimesheetApprovalWork).mockResolvedValue(true);
    await expect(repositories.timesheet.hasApprovalWork('u1', 'Project Manager')).resolves.toBe(true);
    expect(tsTransitionDal.hasTimesheetApprovalWork).toHaveBeenCalledWith('u1', 'Project Manager');
    vi.mocked(tsPushDal.listPushesNeedingAttention).mockResolvedValue([]);
    await expect(repositories.timesheet.listPushesNeedingAttention()).resolves.toEqual([]);
    vi.mocked(tsPushDal.confirmEmployeeLink).mockResolvedValue(undefined);
    await repositories.timesheet.confirmEmployeeLink('employee', 'profile');
    expect(tsPushDal.confirmEmployeeLink).toHaveBeenCalledWith('employee', 'profile');
    vi.mocked(tsPushDal.getPushState).mockResolvedValue(null);
    await expect(repositories.timesheet.getPushState('t1')).resolves.toBeNull();
    expect(tsPushDal.getPushState).toHaveBeenCalledWith('t1');

    await repositories.timesheet.list('u1');
    expect(timesheetsDal.listTimesheets).toHaveBeenCalledWith('u1');

    await repositories.timesheet.createDraft('2026-06-01', 'u1');
    expect(timesheetsDal.createDraftTimesheet).toHaveBeenCalledWith('2026-06-01', 'u1');

    const entries = [{ timesheet_id: 't1' }] as never;
    await repositories.timesheet.upsertEntries(entries);
    expect(timesheetsDal.upsertTimesheetEntries).toHaveBeenCalledWith(entries);

    await repositories.timesheet.deleteEntry('e1');
    expect(timesheetsDal.deleteTimesheetEntry).toHaveBeenCalledWith('e1');

    await repositories.timesheet.submit('t1');
    expect(tsTransitionDal.submitTimesheet).toHaveBeenCalledWith('t1');

    await repositories.timesheet.approve('t1', 'ok');
    expect(tsTransitionDal.approveTimesheet).toHaveBeenCalledWith('t1', 'ok');

    await repositories.timesheet.reject('t1', 'no');
    expect(tsTransitionDal.rejectTimesheet).toHaveBeenCalledWith('t1', 'no');

    await repositories.timesheet.listAwaitingApproval('u1', 'Project Manager');
    expect(tsTransitionDal.listTimesheetsAwaitingApproval).toHaveBeenCalledWith('u1', 'Project Manager');
  });

  it('budget methods delegate to the budget DAL fns', async () => {
    vi.mocked(budgetsDal.deriveProjectBudget).mockResolvedValue(0);
    vi.mocked(budgetsDal.listBudgetVersions).mockResolvedValue([] as never);
    vi.mocked(budgetsDal.createLineItem).mockResolvedValue({} as never);
    vi.mocked(budgetsDal.updateLineItem).mockResolvedValue(undefined);
    vi.mocked(budgetsDal.deleteLineItem).mockResolvedValue(undefined);
    vi.mocked(budgetsDal.createBudgetVersion).mockResolvedValue({} as never);
    vi.mocked(budgetsDal.cloneVersion).mockResolvedValue('v2');
    vi.mocked(budgetsDal.activateVersion).mockResolvedValue({ pushState: 'pushed' });
    vi.mocked(budgetsDal.archiveVersion).mockResolvedValue({ cancelErp: true, liveTargetCount: 1, queuedCount: 1 });
    vi.mocked(budgetsDal.deleteDraftVersion).mockResolvedValue(undefined);
    vi.mocked(budgetImportSkipDal.findImportTargetDraft).mockResolvedValue(null);
    vi.mocked(budgetImportSkipDal.findImportedLine).mockResolvedValue(null);

    await repositories.budget.deriveProjectBudget('p1');
    expect(budgetsDal.deriveProjectBudget).toHaveBeenCalledWith('p1');

    await repositories.budget.listVersions('p1');
    expect(budgetsDal.listBudgetVersions).toHaveBeenCalledWith('p1');

    const savedDistribution = { basis: 'contract_span', years: ['FY-A'], amounts: { Labor: { 'FY-A': 100 } } } as never;
    vi.mocked(budgetsDal.getBudgetDistribution).mockResolvedValue(savedDistribution);
    await expect(repositories.budget.getDistribution('v1')).resolves.toBe(savedDistribution);
    expect(budgetsDal.getBudgetDistribution).toHaveBeenCalledWith('v1');

    const item = { category: 'Labour', description: null, budgeted_amount: 5 } as never;
    const importRequest = { versionId: 'v1', item, batchId: 'b1', importedAt: 'now', v2Key: 'v2', legacyKey: 'old', hasReference: true };
    vi.mocked(budgetsDal.importBudgetLine).mockResolvedValue({ outcome: 'created', line_id: 'line' });
    await expect(repositories.budget.importLine(importRequest)).resolves.toEqual({ outcome: 'created', line_id: 'line' });
    expect(budgetsDal.importBudgetLine).toHaveBeenCalledWith(importRequest);
    await repositories.budget.createLineItem('v1', item);
    expect(budgetsDal.createLineItem).toHaveBeenCalledWith('v1', item, undefined);

    // #495 — the import path threads provenance through the same seam; every other caller omits it
    // and the three columns stay NULL, which is what keeps them out of the partial unique indexes.
    const prov = { importBatchId: 'b1', importedAt: '2026-08-20T00:00:00.000Z', importKey: 'k1' };
    await repositories.budget.createLineItem('v1', item, prov);
    expect(budgetsDal.createLineItem).toHaveBeenLastCalledWith('v1', item, prov);

    await repositories.budget.findImportTargetDraft('p1');
    expect(budgetImportSkipDal.findImportTargetDraft).toHaveBeenCalledWith('p1');

    await repositories.budget.findImportedLine('v1', 'k1');
    expect(budgetImportSkipDal.findImportedLine).toHaveBeenCalledWith('v1', 'k1');

    await repositories.budget.updateLineItem('li1', { budgeted_amount: 9 } as never);
    expect(budgetsDal.updateLineItem).toHaveBeenCalledWith('li1', { budgeted_amount: 9 });

    await repositories.budget.deleteLineItem('li1');
    expect(budgetsDal.deleteLineItem).toHaveBeenCalledWith('li1');

    await repositories.budget.createVersion('p1', 'v2');
    expect(budgetsDal.createBudgetVersion).toHaveBeenCalledWith('p1', 'v2', undefined, undefined);

    // #1472 S6A — the distribution seam delegates to the accepted S3 RPC wrapper.
    const plan = { method: 'by_days', inputs: {}, categoryOverrides: {}, basis: { projectStart: '2026-01-01', projectEnd: null, years: [] }, rows: [] } as never;
    vi.mocked(budgetsDal.getBudgetDistribution).mockResolvedValue(plan);
    await expect(repositories.budget.getDistribution('v1')).resolves.toBe(plan);
    expect(budgetsDal.getBudgetDistribution).toHaveBeenCalledWith('v1');
    await repositories.budget.saveDistribution('v1', plan);
    expect(budgetsDal.saveBudgetDistribution).toHaveBeenCalledWith('v1', plan, undefined);

    await repositories.budget.cloneVersion('v1');
    expect(budgetsDal.cloneVersion).toHaveBeenCalledWith('v1');

    await repositories.budget.activateVersion('v1');
    expect(budgetsDal.activateVersion).toHaveBeenCalledWith('v1', undefined);

    await repositories.budget.archiveVersion('v1', true);
    expect(budgetsDal.archiveVersion).toHaveBeenCalledWith('v1', true);

    await repositories.budget.deleteDraftVersion('v1');
    expect(budgetsDal.deleteDraftVersion).toHaveBeenCalledWith('v1');
  });

  it('AC-IN-001..005: incident methods delegate to the incidents DAL fns', async () => {
    vi.mocked(incidentsDal.listIncidents).mockResolvedValue([] as never);
    vi.mocked(incidentsDal.getIncident).mockResolvedValue({ id: 'i1' } as never);
    vi.mocked(incidentsDal.listIncidentsPage).mockResolvedValue({ rows: [], total: 0 } as never);
    vi.mocked(incidentsDal.countIncidents).mockResolvedValue(0);
    vi.mocked(incidentsDal.createIncident).mockResolvedValue({ id: 'new' } as never);
    vi.mocked(incidentsDal.updateIncident).mockResolvedValue(undefined);
    vi.mocked(incidentsDal.transitionIncident).mockResolvedValue(undefined);
    vi.mocked(incidentsDal.deleteIncident).mockResolvedValue(undefined);

    const params = { status: 'Open' as never };
    await repositories.incident.list(params);
    expect(incidentsDal.listIncidents).toHaveBeenCalledWith(params);

    await repositories.incident.list();
    expect(incidentsDal.listIncidents).toHaveBeenLastCalledWith(undefined);

    vi.mocked(incidentsDal.mayTaskIncident).mockResolvedValue(true);
    await expect(repositories.incident.mayTaskIncident('wo1')).resolves.toBe(true);
    expect(incidentsDal.mayTaskIncident).toHaveBeenCalledWith('wo1');

    await repositories.incident.get('i1');
    const pageArgs = { page: 2, pageSize: 50, status: 'Open' as const, search: 'x' };
    await expect(repositories.incident.listPage(pageArgs)).resolves.toEqual({ rows: [], total: 0 });
    expect(incidentsDal.listIncidentsPage).toHaveBeenCalledWith(pageArgs);
    await expect(repositories.incident.count()).resolves.toBe(0);
    expect(incidentsDal.getIncident).toHaveBeenCalledWith('i1');

    const input = { incident_date: '2026-06-08', type: 'Near Miss', severity: 'Low' as never };
    await repositories.incident.create(input);
    expect(incidentsDal.createIncident).toHaveBeenCalledWith(input);

    await repositories.incident.update('i1', input);
    expect(incidentsDal.updateIncident).toHaveBeenCalledWith('i1', input);

    await repositories.incident.transition('i1', 'Investigating' as never);
    expect(incidentsDal.transitionIncident).toHaveBeenCalledWith('i1', 'Investigating', undefined);

    await repositories.incident.delete('i1');
    expect(incidentsDal.deleteIncident).toHaveBeenCalledWith('i1');
  });

  it('AC-IN-004: incident.transition normalizes a 42501 RLS denial to AppError preserving the code', async () => {
    const sod = Object.assign(new Error('permission denied'), { code: '42501' });
    vi.mocked(incidentsDal.transitionIncident).mockRejectedValue(sod);
    await expect(repositories.incident.transition('i1', 'Closed' as never)).rejects.toMatchObject({
      name: 'AppError',
      code: '42501',
    });
    await expect(
      repositories.incident.transition('i1', 'Closed' as never),
    ).rejects.toBeInstanceOf(AppError);
  });

  it('AC-DEL-008: milestone.list delegates to listMilestones', async () => {
    const rows = [{ id: 'm1', name: 'Phase 1' }];
    vi.mocked(milestonesDal.listMilestones).mockResolvedValue(rows as never);
    const result = await repositories.milestone.list('p1');
    expect(milestonesDal.listMilestones).toHaveBeenCalledWith('p1');
    expect(result).toBe(rows);
  });

  it('AC-DEL-017: milestone.deliveryForProjects delegates to getProjectsDelivery', async () => {
    const delivery = { p1: 75, p2: 50 };
    vi.mocked(milestonesDal.getProjectsDelivery).mockResolvedValue(delivery);
    const ids = ['p1', 'p2'];
    const result = await repositories.milestone.deliveryForProjects(ids);
    expect(milestonesDal.getProjectsDelivery).toHaveBeenCalledWith(ids);
    expect(result).toBe(delivery);
  });

  it('AC-DEL-017: milestone.deliverySummaryForProjects delegates to getProjectsDeliverySummary', async () => {
    const summary = { p1: { deliveryPct: 75, committedSpend: 500000, budget: 900000 } };
    vi.mocked(milestonesDal.getProjectsDeliverySummary).mockResolvedValue(summary);
    const ids = ['p1'];
    const { signal } = new AbortController(); // AC-S20: the query's abort signal reaches the DAL
    const result = await repositories.milestone.deliverySummaryForProjects(ids, signal);
    expect(milestonesDal.getProjectsDeliverySummary).toHaveBeenCalledWith(ids, signal);
    expect(result).toBe(summary);
  });

  it('AC-DEL-008: milestone.create normalizes a thrown error to AppError (code preserved)', async () => {
    const denied = Object.assign(new Error('new row violates RLS'), { code: '42501' });
    vi.mocked(milestonesDal.createMilestone).mockRejectedValue(denied);
    const input = { name: 'M1', sort_order: 0, target_date: null, weight: 1 };
    await expect(repositories.milestone.create(input, 'p1')).rejects.toMatchObject({
      name: 'AppError',
      code: '42501',
    });
    await expect(repositories.milestone.create(input, 'p1')).rejects.toBeInstanceOf(AppError);
  });
});

describe('error normalization — DAL errors become AppError with code preserved', () => {
  it('rethrows a code-bearing DAL error as AppError preserving code (e.g. 42501 SoD)', async () => {
    const sod = Object.assign(new Error('permission denied'), { code: '42501' });
    vi.mocked(procLifecycleDal.transitionProcurement).mockRejectedValue(sod);
    await expect(repositories.procurement.transition('pr1', 'Approved' as never)).rejects.toMatchObject({
      name: 'AppError',
      message: 'permission denied',
      code: '42501',
    });
    await expect(
      repositories.procurement.transition('pr1', 'Approved' as never),
    ).rejects.toBeInstanceOf(AppError);
  });

  it('rethrows a plain DAL error as AppError with undefined code', async () => {
    vi.mocked(projectsDal.listProjects).mockRejectedValue(new Error('network down'));
    await expect(repositories.project.list()).rejects.toMatchObject({
      name: 'AppError',
      message: 'network down',
      code: undefined,
    });
  });
});
