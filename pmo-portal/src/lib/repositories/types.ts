import type { StockOpeningRepository } from './stockOpening';
import type { TaskProofRepository } from './taskProofs';
import type { ThirdPartyInspectionRepository } from './contracts/thirdPartyInspections';
import type { OrgDefaultsRepository } from './orgDefaults';
/**
 * Typed repository interfaces — the API seam (ADR-0017).
 *
 * One interface per entity, mirroring the *existing* DAL function signatures
 * (`pmo-portal/src/lib/db/*`). These interfaces are the backend-agnostic contract the
 * FE/CRUD layer consumes: today the only implementation is the Supabase DAL (assembled
 * in `./index`); a future ERP/REST backend is a new implementation behind the same
 * interface with ZERO FE change. All methods reject with `AppError` (code preserved) on failure.
 *
 * NOTE (additive seam): existing hooks keep importing the DAL directly — this seam is
 * consumed only by new CRUD code. No signature here diverges from its DAL counterpart;
 * the repository is a thin wrapper that normalizes the thrown error type.
 *
 * ⚠ Vocabulary: "entity" in this seam ("one interface per entity", `Repositories`) names any
 * persisted record type generically. It is NOT the operating-company **Entity** dimension of
 * docs/GLOSSARY.md, and nothing here implies a project-to-Entity relation.
 *
 * Since the domain split (T-29) the per-domain contracts live in `./contracts/*`, grouped
 * by domain. This module keeps the `Repositories` aggregate plus TYPE-ONLY re-exports of
 * every contract, so the external import surface of the seam is unchanged.
 */
import type { EquipmentAvailabilityRepository } from './equipmentAvailability';
import type { RecordHistoryRepository } from './contracts/recordHistory';
import type { AccountingReferenceRepository, PaymentListRepository, PaymentRequestRepository } from '@/src/lib/paymentRequests/contract';
import type { ProjectStageRepository } from './contracts/projectStages';
import type { RateCatalogueRepository } from './contracts/rateCatalogue';
import type { DailySiteReportRepository } from './contracts/dailySiteReports';
import type { TaskTemplateRepository } from './contracts/taskTemplates';
import type { SafetyDayRepository } from './contracts/safetyDays';
import type { QuantityChangeRepository } from './contracts/quantityChanges';
import type { SubcontractRepository } from './contracts/subcontracts';
import type { SubcontractCertificateRepository } from './contracts/subcontractCertificates';
import type { ProjectMoneyRepository } from './contracts/projectMoney';
import type { ProjectOverviewRepository } from './contracts/projectOverview';
import type { ProjectTabsRepository } from './contracts/projectTabs';
import type { DashboardRepository } from './contracts/dashboard';
import type { AgentRunRepository } from './contracts/agentRuns';
import type { NotificationRepository } from './contracts/notifications';
import type {
  CreditsRepository,
  ExternalDomainOwnershipRepository,
  OperatorRepository,
  OrgFeatureRepository,
  OrgSettingsRepository,
  ProfileRepository,
  UsageRepository,
  UserViewRepository,
} from './contracts/admin';
import type { SavedListViewRepository } from './contracts/savedViews';
import type {
  StockRepository,
} from './contracts/stock';
import type {
  BudgetRepository,
} from './contracts/budget';
import type {
  CompanyCollectionsRepository,
  CompanyRepository,
  ContactRepository,
} from './contracts/companies';
import type {
  AgentAttachmentRepository,
  DocumentRepository,
  M365DocumentSettingsRepository,
  M365RecordFoldersRepository,
} from './contracts/documents';
import type {
  ErpPurchaseRepository,
} from './contracts/erpPurchases';
import type { ErpJournalLineRepository } from './contracts/erpJournalLines';
import type { OdooLedgerRepository } from './contracts/odooLedger';
import type {
  ExpenseClaimRepository,
  ExpensePostingRepository,
  ExpenseReceiptRepository,
} from './contracts/expenses';
import type { ImprestRepository } from './contracts/imprest';
import type { JournalRepository } from './contracts/journals';
import type { EquipmentRepository } from './contracts/equipment';
import type { DocumentExpiryRepository } from './contracts/documentExpiry';
import type { DocumentCategoryRepository } from './contracts/documentCategories';
import type { PeopleRepository } from './contracts/people';
import type { TimeAndMaterialsRepository } from './contracts/timeAndMaterials';
import type {
  IncidentRepository,
} from './contracts/incidents';
import type { IssueClosingReportRepository } from './contracts/issueClosingReport';
import type { IncidentTypeRepository } from './contracts/incidentTypes';
import type { CommentRepository } from './contracts/comments';
import type {
  IntegrationsRepository,
} from './contracts/integrations';
import type {
  MeetingRepository,
} from './contracts/meetings';
import type {
  ProcurementFileRepository,
  ProcurementRepository,
} from './contracts/procurement';
import type {
  ProjectRepository,
} from './contracts/projects';
import type {
  ErpSnapshotsRepository,
  FinancialStatementsRepository,
  FxRatesRepository,
  ReportsRepository,
} from './contracts/reporting';
import type {
  RevenueRepository,
} from './contracts/revenue';
import type {
  TaskRepository,
} from './contracts/tasks';
import type {
  TimesheetRepository,
} from './contracts/timesheets';
import type {
  VendorWithholdingSlipsRepository,
} from './contracts/vendorWithholdingSlips';
import type {
  MilestoneRepository,
  ProgressBillingRepository,
  WorkOrderAcceptanceRepository,
  WorkOrderRepository,
} from './contracts/workOrders';
import type { BillingStagesRepository } from './contracts/billingStages';
import type { CloseoutChecklistRepository } from './contracts/closeoutChecklist';
import type { SurveyRecordRepository } from './contracts/surveyRecords';
import type { WorkInHandRepository } from './contracts/workInHand';
import type { OpeningBalanceRepository } from './contracts/openingBalances';
import type { SupplyRiskRepository } from './contracts/supplyRisk';

import type { OdooRepository } from './contracts/odoo';

export interface Repositories {
  fxRates: FxRatesRepository;
  m365DocumentSettings: M365DocumentSettingsRepository;
  m365RecordFolders: M365RecordFoldersRepository;
  recordHistory: RecordHistoryRepository;
  vendorWithholdingSlips: VendorWithholdingSlipsRepository;
  supplyRisk: SupplyRiskRepository;
  project: ProjectRepository;
  projectStage: ProjectStageRepository;
  rateCatalogue: RateCatalogueRepository;
  dailySiteReport: DailySiteReportRepository;
  taskTemplate: TaskTemplateRepository;
  safetyDay: SafetyDayRepository;
  quantityChange: QuantityChangeRepository;
  company: CompanyRepository;
  document: DocumentRepository;
  agentAttachment: AgentAttachmentRepository;
  profile: ProfileRepository;
  procurement: ProcurementRepository;
  subcontracts: SubcontractRepository;
  subcontractCertificates: SubcontractCertificateRepository;
  revenue: RevenueRepository;
  timesheet: TimesheetRepository;
  budget: BudgetRepository;
  task: TaskRepository;
  taskProof: TaskProofRepository;
  thirdPartyInspection: ThirdPartyInspectionRepository;
  incident: IncidentRepository;
  issueClosingReport: IssueClosingReportRepository;
  incidentType: IncidentTypeRepository;
  comment: CommentRepository;
  milestone: MilestoneRepository;
  workOrder: WorkOrderRepository;
  progressBilling: ProgressBillingRepository;
  billingStages: BillingStagesRepository;
  closeoutChecklist: CloseoutChecklistRepository;
  surveyRecord: SurveyRecordRepository;
  workInHand: WorkInHandRepository;
  openingBalances: OpeningBalanceRepository;
  stock: StockRepository;
  stockOpening: StockOpeningRepository;
  workOrderAcceptance: WorkOrderAcceptanceRepository;
  procurementFiles: ProcurementFileRepository;
  expenseClaim: ExpenseClaimRepository;
  imprest: ImprestRepository;
  journal: JournalRepository;
  equipment: EquipmentRepository;
  documentExpiry: DocumentExpiryRepository;
  documentCategory: DocumentCategoryRepository;
  equipmentAvailability: EquipmentAvailabilityRepository;
  people: PeopleRepository;
  timeAndMaterials: TimeAndMaterialsRepository;
  expenseReceipts: ExpenseReceiptRepository;
  expensePostings: ExpensePostingRepository;
  erpPurchases: ErpPurchaseRepository;
  erpJournalLines: ErpJournalLineRepository;
  odooLedger: OdooLedgerRepository;
  contact: ContactRepository;
  meeting: MeetingRepository;
  savedListView: SavedListViewRepository;
  userView: UserViewRepository;
  operator: OperatorRepository;
  usage: UsageRepository;
  orgFeature: OrgFeatureRepository;
  orgDefaults: OrgDefaultsRepository;
  orgSettings: OrgSettingsRepository;
  credits: CreditsRepository;
  externalDomainOwnership: ExternalDomainOwnershipRepository;
  erpSnapshots: ErpSnapshotsRepository;
  companyCollections: CompanyCollectionsRepository;
  financialStatements: FinancialStatementsRepository;
  integrations: IntegrationsRepository;
  odoo: OdooRepository;
  reports: ReportsRepository;
  paymentRequests: PaymentRequestRepository;
  paymentLists: PaymentListRepository;
  accountingReferences: AccountingReferenceRepository;
  projectMoney: ProjectMoneyRepository;
  projectOverview: ProjectOverviewRepository;
  projectTabs: ProjectTabsRepository;
  dashboard: DashboardRepository;
  agentRun: AgentRunRepository;
  notification: NotificationRepository;
}

export type { CommandIntent } from './contracts/commandIntent';
export type { AccountingReferenceRepository, PaymentListRepository, PaymentRequestRepository } from '@/src/lib/paymentRequests/contract';
export type { SubcontractRepository, CaptureSubcontractVendorInvoiceInput } from './contracts/subcontracts';
export type { SubcontractCertificateRepository } from './contracts/subcontractCertificates';
export type { FieldChange, HistoryCursor, HistoryEvent, HistoryNameKind, HistoryPage, RecordHistoryRepository } from './contracts/recordHistory';
export type { ProjectStageRepository } from './contracts/projectStages';
export type { DirectoryKind, MirrorKind, ListMasterInput, MasterRecord, OdooConnectionRead, OdooRepository, OdooConfigProposalRead, OdooProjectLinksRead, SaveDefaultsInput } from './contracts/odoo';
export type { ProjectRepository } from './contracts/projects';
export type { CompanyCollectionsRepository, CompanyRepository, ContactRepository } from './contracts/companies';
export type { TaskRepository } from './contracts/tasks';
export type { MeetingRepository } from './contracts/meetings';
export type { AgentAttachmentRepository, DocumentRegisterPage, DocumentRegisterPageOptions, DocumentRepository, M365DocumentSettingsRepository, M365RecordFoldersRepository } from './contracts/documents';
export type { ProcurementFileRepository, ProcurementListOptions, ProcurementListRow, ProcurementRepository } from './contracts/procurement';
export type { ProjectMoneyRepository } from './contracts/projectMoney';
export type { ProjectOverviewRepository } from './contracts/projectOverview';
export type { ProjectTabsRepository } from './contracts/projectTabs';
export type { DashboardRepository } from './contracts/dashboard';
export type { AgentRunRepository } from './contracts/agentRuns';
export type { NotificationRepository } from './contracts/notifications';
export type { RevenueRepository } from './contracts/revenue';
export type { TimesheetRepository } from './contracts/timesheets';
export type { BudgetRepository } from './contracts/budget';
export type { StockMasterRepository, StockRepository } from './contracts/stock';
export type { StockOpeningRepository } from './stockOpening';
export type { IncidentRepository } from './contracts/incidents';
export type { ThirdPartyInspectionRepository } from './contracts/thirdPartyInspections';
export type { IssueClosingReportRepository } from './contracts/issueClosingReport';
export type { IncidentTypeRepository } from './contracts/incidentTypes';
export type { CommentRepository } from './contracts/comments';
export type { MilestoneRepository, ProgressBillingRepository, WorkOrderAcceptanceRepository, WorkOrderRepository } from './contracts/workOrders';
export type { BillingStagesRepository } from './contracts/billingStages';
export type { CloseoutChecklistRepository } from './contracts/closeoutChecklist';
export type { SurveyRecordRepository } from './contracts/surveyRecords';
export type { WorkInHandRepository } from './contracts/workInHand';
export type { OpeningBalanceRepository } from './contracts/openingBalances';
export type { ExpenseClaimRepository, ExpensePostingRepository, ExpenseReceiptRepository } from './contracts/expenses';
export type { ImprestRepository } from './contracts/imprest';
export type { JournalRepository } from './contracts/journals';
export type { EquipmentRepository } from './contracts/equipment';
export type { DocumentExpiryRepository } from './contracts/documentExpiry';
export type { DocumentCategoryRepository } from './contracts/documentCategories';
export type { PeopleRepository } from './contracts/people';
export type { TimeAndMaterialsRepository } from './contracts/timeAndMaterials';
export type { ErpPurchaseRepository } from './contracts/erpPurchases';
export type { ErpJournalLineRepository } from './contracts/erpJournalLines';
export type { OdooLedgerRepository } from './contracts/odooLedger';
export type { VendorWithholdingSlipsRepository } from './contracts/vendorWithholdingSlips';
export type { SupplyRiskRepository } from './contracts/supplyRisk';
export type { OrgDefaultsRepository } from './orgDefaults';
export type { CreditsRepository, ExternalDomainOwnershipRepository, OperatorRepository, OrgFeatureRepository, OrgSettingsRepository, ProfileRepository, UsageRepository, UserViewRepository } from './contracts/admin';
export type { SavedListViewRepository } from './contracts/savedViews';
export type { ErpSnapshotsRepository, FinancialStatementsRepository, FxCommitCounts, FxRateInput, FxRateMatch, FxRatePage, FxRateRow, FxRatesRepository, ReportsRepository } from './contracts/reporting';
export type { AccountSendGroup, CompanyDefaultOptions, CompanyDefaultSlot, CompanyDefaultsSetResponse, ClickUpListItem, ConnectCredential, ConnectCensusRow, ConnectCounts, ConnectDomain, ConnectKind, ConnectProposal, ConnectReviewChoice, ConnectStatus, ConnectStagedRecord, ConnectTier, ConnectAcceptResult, ConnectResponse, DisconnectResponse, ErpProjectLink, ErpProjectOption, ErpSetupReadiness, ExternalTier, IntegrationBinding, IntegrationHealth, IntegrationStatus, IntegrationsRepository, LinkClickUpProjectInput, LinkDirection, LinkInput, LinkResponse, ProjectBinding, UnlinkInput, UnlinkResponse } from './contracts/integrations';
