import type { CandidateRecord } from '@/src/lib/db/workOrderCandidateRecords';
/** Delivery contracts: milestones, work orders, progress billing, acceptances. */
import type { TaskGroupRow, TaskGroupInput, TaskGroupPatch } from '@/src/lib/db/taskGroups';
import type { CommandIntent } from './commandIntent';
import type {
  BoqItemInput,
  BoqItemRow,
  ProgressAssessmentInput,
  ProgressClaimInput,
  ProgressClaimWithInvoice,
} from '@/src/lib/db/progressBilling';
import type {
  AcceptanceAwaitingConfirmationRow,
  ConfirmWorkOrderAcceptanceResult,
  PrepareWorkOrderAcceptanceInput,
  WorkOrderAcceptanceWithLines,
  WorkOrderLineInput,
  WorkOrderLineRow,
  WorkOrderScope,
} from '@/src/lib/db/workOrderAcceptances';
import type { ProjectBillingFacts } from '@/src/lib/progressBilling';
import type {
  WorkOrderRow,
  WorkOrderRecord,
  WorkOrderListRow,
  WorkOrderStatus,
  WorkOrderInput,
  WorkOrderImportRow,
  WorkOrderPatch,
  WorkOrderNameTypeInput,
  SetWorkOrderValueInput,
  ProjectDrawdown,
} from '@/src/lib/db/workOrders';
import type { WorkOrderAcceptanceAge, WorkOrderBilledMonths, WorkOrderBillingRow, UnbilledWorkOrders } from '@/src/lib/db/workOrderBilling';
import type {
  MilestoneRow,
  MilestoneWithProgress,
  MilestoneInput,
  MilestonePatch,
  ProjectDeliverySummary,
  ProjectMilestoneOverview,
  MilestoneDate,
} from '@/src/lib/db/milestones';

export interface MilestoneRepository {
  list: (projectId: string) => Promise<MilestoneWithProgress[]>;
  deliveryForProjects: (ids: string[]) => Promise<Record<string, number>>;
  deliverySummaryForProjects: (ids: string[], signal?: AbortSignal) => Promise<Record<string, ProjectDeliverySummary>>;
  managementOverviewForProjects: (ids: string[]) => Promise<Record<string, ProjectMilestoneOverview>>;
  /** Dated milestones for a set of projects — the read-only calendar view (one batched read). */
  milestoneDatesForProjects: (ids: string[], range?: { from: string; to: string }) => Promise<MilestoneDate[]>;
  /** The calendar's phases dated in `[from, to)`, across every open project. */
  listCalendarPhases: (window: { from: string; to: string }) => Promise<MilestoneDate[]>;
  create: (input: MilestoneInput, projectId: string) => Promise<MilestoneRow>;
  update: (id: string, patch: MilestonePatch) => Promise<void>;
  delete: (id: string) => Promise<void>;
  setTaskMilestone: (taskId: string, milestoneId: string | null) => Promise<void>;
  /** Task groups (#2679): per-project groups of tasks that can be linked to a milestone (phase). */
  listTaskGroups: (projectId: string) => Promise<TaskGroupRow[]>;
  createTaskGroup: (input: TaskGroupInput, projectId: string) => Promise<void>;
  updateTaskGroup: (id: string, patch: TaskGroupPatch) => Promise<void>;
  deleteTaskGroup: (id: string) => Promise<void>;
}

/**
 * Work orders (#566) — the CLIENT's inbound PO drawing down against a project's committed ceiling.
 *
 * ⚑ The asymmetry is the contract, not an accident: `create` and `update` are table writes over
 * two DIFFERENT granted column lists, while the value+basis and every status move go through
 * security-definer RPCs. A future ERP-backed implementation must preserve the same split — folding
 * `setValue` into `update` would discard the witness the issue SoD reads.
 */
export interface WorkOrderRepository {
  claimDocuments(id: string): Promise<string[]>;
  list(projectId: string): Promise<WorkOrderRow[]>;
  /** One project's orders as id, number and title only (no money or joins), for a screen that names an order. */
  listNames(projectId: string): Promise<Array<{ id: string; wo_number: string | null; title: string }>>;
  /** The numbers of the listed orders only, for a list of other records that names their orders. */
  listNumbersByIds(ids: readonly string[]): Promise<Array<{ id: string; wo_number: string | null }>>;
  /** Id and status of every order on several projects in one read, newest first within each project. */
  listStatusesByProject(projectIds: string[]): Promise<Record<string, Array<{ id: string; status: string }>>>;
  /** Every work order the reader may see across projects (RLS-scoped; no money). */
  listAll(): Promise<WorkOrderListRow[]>;
  listOpenForHome(): Promise<Pick<WorkOrderListRow, 'id' | 'wo_number' | 'title' | 'status'>[]>;
  /** #3249: the record page's own read — the order, its project and the counts its header shows, in one request. */
  get(id: string): Promise<WorkOrderRecord | null>;
  create(projectId: string, input: WorkOrderInput): Promise<WorkOrderRow>;
  /** Spreadsheet import: Draft work orders (area, scope lines) for one project, all saved or none (FR-WOI-003). */
  importBatch(projectId: string, rows: WorkOrderImportRow[]): Promise<{ created: number; lines: number }>;
  /** Body only — never the value or its tax basis (0197 §5(a) revoked those from the grant). */
  update(id: string, patch: WorkOrderPatch): Promise<void>;
  /** The short name and the type, at every status (#3952). Only the values given are written, in one call. */
  setTypeShortName(id: string, values: WorkOrderNameTypeInput): Promise<void>;
  /** The value AND the basis that describes it, in one witnessed call. */
  setValue(input: SetWorkOrderValueInput): Promise<void>;
  /** Status moves; `overCommitAck` is sent only for an issue that actually exceeds the ceiling. */
  transition(id: string, to: WorkOrderStatus, opts?: { overCommitAck?: boolean }): Promise<void>;
  /** Cancel with a reason (#2898): `cancel_work_order`, then the transition's own gates. */
  cancel(id: string, reason: string): Promise<void>;
  /** Admin-only audited reopen of a Closed work order without a confirmed final acceptance (#3024). */
  reopen(id: string, reason: string): Promise<void>;
  /** The retired candidate work orders of a project, read-only (#2898 keeps them readable). */
  listCandidateRecords(projectId: string): Promise<CandidateRecord[]>;
  /** The derived drawdown, or null when the project is invisible/absent (never a fabricated zero). */
  drawdown(projectId: string): Promise<ProjectDrawdown | null>;
  /** OD-BILL-1: per-work-order billing for one project (view work_order_billing, RLS-scoped). */
  /** The project's billing rows, or only the named order's row. */
  billing(projectId: string, workOrderId?: string): Promise<WorkOrderBillingRow[]>;
  /** Billed per month for one work order, first billed month through this month to date (rpc get_work_order_billed_months). */
  billedMonths(workOrderId: string): Promise<WorkOrderBilledMonths>;
  /** OD-BILL-1 / #786: what is still to invoice across the org's issued and closed work orders. */
  unbilled(limit: number): Promise<UnbilledWorkOrders>;
  /** #1640: days since acceptance, not invoiced, per work order of one project (RLS-scoped view). */
  acceptanceAge(projectId: string): Promise<WorkOrderAcceptanceAge[]>;
}

/** Progress billing (#766): BoQ, assessments (operational), billing claims + evidence, the summary. */
export interface ProgressBillingRepository {
  listBoq(projectId: string): Promise<BoqItemRow[]>;
  createBoq(projectId: string, input: BoqItemInput): Promise<BoqItemRow>;
  updateBoq(id: string, input: BoqItemInput): Promise<void>;
  deleteBoq(id: string): Promise<void>;
  /** Records the month's quantities done to date; returns the derived percent. Never reaches the ERP. */
  recordAssessment(input: ProgressAssessmentInput): Promise<number>;
  listClaims(projectId: string): Promise<ProgressClaimWithInvoice[]>;
  /** Returns the new claim id. The server computes gross and recovery. */
  createClaim(input: ProgressClaimInput): Promise<string>;
  attachEvidence(claimId: string, documentId: string): Promise<void>;
  withdrawClaim(id: string): Promise<void>;
  /** Raise the claim's ERP invoice; the claim id IS the invoice's PMO record id (ADR-0077). */
  raiseInvoice(claim: { claimId: string; projectId: string; customerId: string }, intent?: CommandIntent): Promise<{ id: string; si_number: string }>;
  /** No ERP owns revenue: the claim's invoice is a PMO Draft (the claim's id), approved by someone else, paid in PMO. */
  raiseNativeInvoice(claimId: string): Promise<string>;
  /** Null when the project is invisible — never a zero summary. */
  summary(projectId: string): Promise<ProjectBillingFacts | null>;
}

/**
 * Contract quantities (ADR-0091): allocations of contract lines to a work order (plain table writes) and BAST
 * acceptances (definer RPCs only). Nothing here dispatches to an ERP.
 */
export interface WorkOrderAcceptanceRepository {
  listScope(workOrderId: string): Promise<WorkOrderScope>;
  /** Every acceptance on a project with its lines, newest first; refuses a saturated list. */
  listByProject(projectId: string): Promise<WorkOrderAcceptanceWithLines[]>;
  /** The acceptances of one work order with their lines, newest first; refuses a saturated list. */
  listByWorkOrder(workOrderId: string): Promise<WorkOrderAcceptanceWithLines[]>;
  /** Every BAST the signed-in Admin/Finance user may confirm; the whole caller-scoped waiting read. */
  listAwaitingConfirmation(): Promise<AcceptanceAwaitingConfirmationRow[]>;
  /** The allocations of one work order. */
  listLines(workOrderId: string): Promise<WorkOrderLineRow[]>;
  /** The contract lines one work order allocates (its slice of the project BoQ, through the allocation join). */
  listBoq(workOrderId: string): Promise<BoqItemRow[]>;
  /** Every allocation on a project's work orders. */
  listProjectLines(projectId: string): Promise<WorkOrderLineRow[]>;
  createLine(input: WorkOrderLineInput): Promise<WorkOrderLineRow>;
  updateLine(id: string, quantity: number): Promise<void>;
  deleteLine(id: string): Promise<void>;
  /** Creates a Draft, or replaces the Draft named by `acceptanceId`; returns the acceptance id. */
  prepare(input: PrepareWorkOrderAcceptanceInput): Promise<string>;
  withdraw(id: string): Promise<void>;
  /** Confirms; a final one closes the work order. Figures come only from this response. */
  confirm(id: string): Promise<ConfirmWorkOrderAcceptanceResult>;
}
