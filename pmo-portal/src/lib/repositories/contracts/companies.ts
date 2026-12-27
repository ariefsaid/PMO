/** Company, contact and customer-reference repository contracts (ADR-0017). */
import type { VendorTaxDefaultsInput } from '@/src/lib/vendorWithholding';
import type {
  CompanyDirectoryPage,
  CompanyListRow,
  CompanyDirectoryDetails,
  CompanyOptionRow,
  CompanyRow,
  CompanyType,
  CompanyInput,
} from '@/src/lib/db/companies';
import type { ContactDirectoryPage, ContactRow, ContactInput } from '@/src/lib/db/contacts';
import type {
  CrmActivityRow,
  CrmActivityInput,
  CrmActivityPatch,
  ActivityCursor,
  ActivityPage,
} from '@/src/lib/db/crmActivities';
import type { CompanyCustomerRef } from '@/src/lib/db/companyCollections';

export interface CompanyRepository {
  /** Client companies only — the FK picker for project/opportunity clients. */
  listClients(): Promise<CompanyRow[]>;
  /** All companies in the org (archived hidden by default), optionally filtered by type. */
  list(params?: { type?: CompanyType }, signal?: AbortSignal): Promise<CompanyRow[]>;
  /** EVERY company matching the directory filter/search — the full-set export read (#1989). */
  listAll(params?: { type?: CompanyType; search?: string }): Promise<CompanyRow[]>;
  /** ONE server page of the directory: type filter + search applied server-side, exact total (#1989). */
  listPage(input: { page: number; pageSize: number; type?: CompanyType; search?: string }, signal?: AbortSignal): Promise<CompanyDirectoryPage>;
  /** Related rows for the visible directory page. */
  directoryDetails(ids: readonly string[], signal?: AbortSignal): Promise<CompanyDirectoryDetails>;
  /** The exact non-archived total — the "of Y" behind a filtered "Showing X of Y" (#1989). */
  count(signal?: AbortSignal): Promise<number>;
  /** Every company as a display row (id + name fields) for pickers that must offer everyone (#1989). */
  listOptions(signal?: AbortSignal): Promise<CompanyOptionRow[]>;
  /** A single company by id, or null when not found / not readable. */
  get(id: string): Promise<CompanyRow | null>;
  /** The readable subset of `ids` in batched reads; ids the caller cannot read are absent. */
  getMany(ids: readonly string[]): Promise<CompanyRow[]>;
  /** Create a company (org_id stamped by RLS, never sent). */
  create(input: CompanyInput): Promise<CompanyRow>;
  /** Update a company's name + type. */
  /** `opened`: the values the form opened with; only changed fields are written, and only while unchanged (#3797). */
  update(id: string, input: CompanyInput, opened?: Partial<CompanyInput>): Promise<void>;
  /** Update only the PMO-local client-number segment; never dispatches to an external native adapter. */
  setProjectNumberSegment(id: string, segment: string | null): Promise<void>;
  /** #876 slice 2: set the vendor's default tax treatment (Admin/Finance; `set_vendor_tax_defaults`). */
  setTaxDefaults(id: string, input: VendorTaxDefaultsInput): Promise<void>;
  /** #3025 slice 2: the vendor's tax number (side table; reads/writes are the four vendor-edit roles only). */
  getTaxNumber(id: string): Promise<string | null>;
  setTaxNumber(id: string, taxNumber: string | null): Promise<void>;
  /** Soft-archive a company (stamps archived_at). */
  archive(id: string): Promise<void>;
  /** Hard-delete a company; rejects with AppError code 23503 if referenced. */
  delete(id: string): Promise<void>;
}

export interface ContactRepository {
  /** All non-archived contacts in the org, ordered by name. */
  list(): Promise<ContactRow[]>;
  /** Every non-archived contact's id and name only, ordered by name — the search palette's read. */
  listNames(): Promise<{ id: string; full_name: string }[]>;
  /** EVERY contact matching the directory filter/search — the full-set export read (#1989). */
  listAll(params?: { companyId?: string; search?: string }): Promise<ContactRow[]>;
  /** ONE server page of the directory: company filter + search applied server-side, exact total (#1989). */
  listPage(input: { page: number; pageSize: number; companyId?: string; search?: string }): Promise<ContactDirectoryPage>;
  /** The exact non-archived total — the "of Y" behind a filtered "Showing X of Y" (#1989). */
  count(): Promise<number>;
  /** A company's non-archived contacts (the company-detail list). */
  listByCompany(companyId: string): Promise<ContactRow[]>;
  /** A single contact by id, or null when not found / not readable. */
  get(id: string): Promise<ContactRow | null>;
  /** Create a contact (org_id stamped by RLS, never sent). */
  create(input: ContactInput): Promise<ContactRow>;
  /** Update a contact's fields. */
  update(id: string, input: ContactInput, opened?: Partial<ContactInput>): Promise<void>;
  /** Soft-archive a contact (stamps archived_at). */
  archive(id: string): Promise<void>;
  /** Hard-delete a contact (Admin-only at the RLS layer); cascades its activities. */
  delete(id: string): Promise<void>;
  /** A contact's activities, newest-first by occurred_at. */
  listActivities(contactId: string): Promise<CrmActivityRow[]>;
  /** Batch-fetch activities for N contacts in one query (C3 N+1 fix), merged newest-first. */
  listActivitiesForContacts(contactIds: string[]): Promise<CrmActivityRow[]>;
  /** One page of a contact's timeline, newest-first (#1990); pass the previous page's nextCursor for the next. */
  listActivitiesPage(contactId: string, cursor: ActivityCursor | null): Promise<ActivityPage>;
  /** One page of the merged timeline for N contacts in one query (#1990). */
  listActivitiesForContactsPage(contactIds: string[], cursor: ActivityCursor | null): Promise<ActivityPage>;
  /** One page of a company's merged timeline over its live contacts, in one query (#3757). */
  listActivitiesForCompanyPage(companyId: string, cursor: ActivityCursor | null): Promise<ActivityPage>;
  /** Log an activity (org_id trigger-stamped from the parent; logged_by from the caller). */
  createActivity(input: CrmActivityInput, loggedById: string | null): Promise<CrmActivityRow>;
  /** Update an activity's editable fields (kind/subject/body/occurred_at). */
  updateActivity(id: string, patch: CrmActivityPatch): Promise<void>;
  /** Hard-delete an activity by id (RLS gate: MASTER_DATA roles + org). */
  deleteActivity(id: string): Promise<void>;
}

export type { CompanyListRow };

/** Read-only canonical Customer-reference reads for composing ERP aging by PMO company. */
export interface CompanyCollectionsRepository {
  listPartyIds(companyIds: readonly string[]): Promise<string[]>;
  listForCompanies(companyIds: readonly string[]): Promise<CompanyCustomerRef[]>;
  listForErpCustomerIds(erpCustomerIds: readonly string[]): Promise<CompanyCustomerRef[]>;
}
