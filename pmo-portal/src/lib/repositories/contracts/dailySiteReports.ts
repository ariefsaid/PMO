import type { ListPreimage, ListPatch } from '@/src/lib/db/conditionalListWrite';
import type {
  DsrContractItem, DsrForemanChoice, DsrWorkOrderChoice, DsrDraftInput, DsrListAdminOption, DsrListFilter, DsrListKind, DsrListOption, DsrPersonOption, DsrReportHours, DsrPhoto,
  DsrLineChange, DsrQueueRow, DsrReport, DsrReportDetail, DsrReportListRow, DsrRevenueLineRow, DsrStatus,
} from '@/src/lib/db/dailySiteReports';
import type { DsrValidationRoute } from '@/src/lib/db/dsrValidationRoute';
import type { DailySalesPageAnswer, DailySalesPageParams, DailySalesTotalsAnswer, DailySalesTotalsParams } from '@/src/lib/dailySales/contract';

/** #1522 daily site report seam (ADR-0017). Every write is a server RPC; org_id never leaves the server. */
export interface DailySiteReportRepository {
  /** Daily sales (#3953): one page of the lines of a period, keyset by cursor. Money is decided by the server per project. */
  salesPage(params: DailySalesPageParams): Promise<DailySalesPageAnswer>;
  /** Daily sales (#3953): totals, counts and column definitions of one filter. */
  salesTotals(params: DailySalesTotalsParams): Promise<DailySalesTotalsAnswer>;
  list(filter: DsrListFilter, page?: number): Promise<{ rows: DsrReportListRow[]; hasMore: boolean }>;
  /** Reports per status for the list tabs (crew scope optional). */
  countByStatus(filter?: Pick<DsrListFilter, 'crewId'>): Promise<Record<DsrStatus, number>>;
  get(id: string): Promise<DsrReportDetail | null>;
  listIdleReasons(): Promise<DsrListOption[]>;
  listWeatherConditions(): Promise<DsrListOption[]>;
  listListItems(kind: DsrListKind): Promise<DsrListAdminOption[]>;
  addListItem(kind: DsrListKind, label: string): Promise<void>;
  conditionalUpdateListItem(kind: DsrListKind, expected: ListPreimage, patch: ListPatch): Promise<ListPreimage>;
  renameListItem(kind: DsrListKind, id: string, label: string): Promise<void>;
  setListItemArchived(kind: DsrListKind, id: string, archived: boolean): Promise<void>;
  searchWorkOrders(input: { projectId: string; query: string; offset: number }): Promise<{ rows: DsrWorkOrderChoice[]; hasMore: boolean }>;
  getWorkOrderChoice(projectId: string | null, id: string): Promise<DsrWorkOrderChoice | null>;
  searchContractItems(input: { workOrderId: string; query: string; offset: number }): Promise<{ rows: DsrContractItem[]; hasMore: boolean }>;
  getContractItems(workOrderId: string, ids: readonly string[]): Promise<DsrContractItem[]>;
  listContractItems(workOrderId: string): Promise<DsrContractItem[]>;
  /** The people a report may name when no crew applies (member-readable directory). */
  listLinkPeople(): Promise<DsrPersonOption[]>;
  listForemanChoices(): Promise<DsrForemanChoice[]>;
  personName(id: string): Promise<string | null>;
  reportHours(reportId: string): Promise<DsrReportHours>;
  saveDraft(input: DsrDraftInput): Promise<string>;
  submit(id: string): Promise<void>;
  /** The author takes a sent report back to a draft, until it is validated or returned. */
  withdraw(id: string): Promise<void>;
  validate(id: string): Promise<void>;
  returnReport(id: string, reason: string): Promise<void>;
  correct(id: string, reason: string): Promise<string>;
  revenue(id: string): Promise<DsrRevenueLineRow[]>;
  /** The changes to the report's lines after their first submission (REQ-17). */
  lineChanges(id: string): Promise<DsrLineChange[]>;
  workOrderRevenue(workOrderId: string): Promise<number>;
  queue(): Promise<DsrQueueRow[]>;
  /** 2886: the work orders the signed-in site supervisor supervises today. */
  mySupervisedWorkOrders(): Promise<string[]>;
  /** fix-waiting item 3 (FR-WAIT-006): the server-computed validator route of ONE visible Submitted report. */
  validationRoute(reportId: string): Promise<DsrValidationRoute>;
  /** 2290: built-in job role keys whose holders may validate daily site reports in this organisation. */
  validateRoles(): Promise<string[]>;
  setValidateRoles(roles: string[]): Promise<string[]>;
  uploadPhoto(report: Pick<DsrReport, 'id' | 'org_id'>, file: File, kind?: DsrPhoto['kind']): Promise<void>;
  /** #3297: the database decides who may remove a submitted report's paper-form photo and writes the history entry. */
  removePhoto(photo: Pick<DsrPhoto, 'id' | 'file_path'>): Promise<void>;
  photoUrl(path: string): Promise<string>;
}
