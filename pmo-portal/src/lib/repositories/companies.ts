/** Company and contact repository implementations (ADR-0017 seam). Contact follows the companies routing: an externally-owned parties domain dispatches contact creates too. */
import { AppError } from '@/src/lib/appError';
import {
  listClientCompanies,
  listCompanies,
  listCompaniesPage,
  listCompanyDirectoryDetails,
  countCompanies,
  listCompanyOptions,
  getCompany,
  getCompaniesByIds,
  createCompany,
  updateCompany,
  updateCompanyShortName,
  getCompanyTaxNumber,
  setCompanyTaxNumber,
  setCompanyProjectNumberSegment,
  setCompanyTaxDefaults,
  archiveCompany,
  deleteCompany,
  type CompanyRow,
  type CompanyType,
} from '@/src/lib/db/companies';
import { routeDomainWrite } from '@/src/lib/adapterSeam/ownershipCache';
import { dispatchDomainCommand } from '@/src/lib/adapterSeam/dispatchClient';
import {
  type ContactRow,
  listContacts,
  listContactNames,
  listContactsPage,
  countContacts,
  listContactsByCompany,
  getContact,
  createContact,
  updateContact,
  archiveContact,
  deleteContact,
} from '@/src/lib/db/contacts';
import {
  listActivities,
  listActivitiesForContacts,
  listActivitiesPage,
  listActivitiesForContactsPage,
  listActivitiesForCompanyPage,
  createActivity,
  updateActivity,
  deleteActivity,
} from '@/src/lib/db/crmActivities';
import { wrap } from './repositoryErrors';
import type { AppSupabaseClient } from '@/src/lib/supabase/clientType';
import { keyFor, dispatchCreate } from './repositoryDispatch';
import type { CompanyRepository, ContactRepository } from './contracts/companies';

// task 3.8 (finding-3 path fix, FR-ENA-090/091): the ERP party kind is DERIVED from the company's
// own type — Vendor->'supplier', Client->'customer'. 'Internal' is never ERP-flipped (it is PMO's
// own org marker, FR-ENA-090/091) — no `erp_doc_kind` exists for it in DOCTYPE_REGISTRY, so an
// Internal-type write ALWAYS takes the direct DAL path regardless of the org's companies routing.
function erpPartyDocKind(type: CompanyType): 'supplier' | 'customer' | null {
  if (type === 'Vendor') return 'supplier';
  if (type === 'Client') return 'customer';
  return null;
}

export const sessionDirectoryReads = {
  companies: (client: AppSupabaseClient, input: Parameters<typeof listCompaniesPage>[0]) => wrap(() => listCompaniesPage(input, client)),
  contacts: (client: AppSupabaseClient, input: Parameters<typeof listContactsPage>[0]) => wrap(() => listContactsPage(input, client)),
};

export const companyRepository: CompanyRepository = {
  listClients: () => wrap(() => listClientCompanies()),
  list: (params, signal) => wrap(() => (signal ? listCompanies(params, signal) : listCompanies(params))),
  listAll: (params) => wrap(() => listCompanies(params)),
  listPage: (input, signal) => wrap(() => (signal ? listCompaniesPage(input, undefined, signal) : listCompaniesPage(input))),
  directoryDetails: (ids, signal) => wrap(() => (signal ? listCompanyDirectoryDetails(ids, signal) : listCompanyDirectoryDetails(ids))),
  count: (signal) => wrap(() => (signal ? countCompanies(signal) : countCompanies())),
  listOptions: (signal) => wrap(() => (signal ? listCompanyOptions(signal) : listCompanyOptions())),
  get: (id) => wrap(() => getCompany(id)),
  getMany: (ids) => wrap(() => getCompaniesByIds(ids)),
  create: async (input) => {
    const kind = erpPartyDocKind(input.type);
    if (routeDomainWrite('companies') !== 'external' || !kind) return wrap(() => createCompany(input));
    const { short_name, ...native } = input;
    const res = await dispatchCreate('companies', { ...native, erp_doc_kind: kind }, undefined);
    const row = res.canonical as unknown as CompanyRow;
    if (short_name !== undefined) {
      await wrap(() => updateCompanyShortName(row.id, short_name));
      return { ...row, short_name: short_name?.trim() || null };
    }
    return row;
  },
  update: async (id, input, opened) => {
    const kind = erpPartyDocKind(input.type);
    if (routeDomainWrite('companies') !== 'external' || !kind) return wrap(() => updateCompany(id, input, opened));
    const shortName = input.short_name;
    if (shortName !== undefined) {
      const current = await wrap(() => getCompany(id));
      if (!current) throw new AppError('Company not found or you do not have permission to edit it.', '42501');
      if (current.name !== input.name || current.type !== input.type) {
        throw new AppError('Company legal name and type are read-only while externally-owned.', '42501');
      }
      return wrap(() => updateCompanyShortName(id, shortName));
    }
    await dispatchDomainCommand('companies', 'update', { id, ...input, erp_doc_kind: kind }, keyFor());
  },
  setProjectNumberSegment: (id, segment) => wrap(() => setCompanyProjectNumberSegment(id, segment)),
  setTaxDefaults: (id, input) => wrap(() => setCompanyTaxDefaults(id, input)),
  getTaxNumber: (id) => wrap(() => getCompanyTaxNumber(id)),
  setTaxNumber: (id, taxNumber) => wrap(() => setCompanyTaxNumber(id, taxNumber)),
  archive: (id) => wrap(() => archiveCompany(id)),
  delete: (id) => wrap(() => deleteCompany(id)),
};

export const contactRepository: ContactRepository = {
  list: () => wrap(() => listContacts()),
  listNames: () => wrap(() => listContactNames()),
  listAll: (params) => wrap(() => listContacts(params)),
  listPage: (input) => wrap(() => listContactsPage(input)),
  count: () => wrap(() => countContacts()),
  listByCompany: (id) => wrap(() => listContactsByCompany(id)),
  get: (id) => wrap(() => getContact(id)),
  create: async (input) => {
    if (routeDomainWrite('companies') !== 'external') return wrap(() => createContact(input));
    const result = await dispatchCreate('companies', {...input, erp_doc_kind: 'contact'}, undefined);
    return result.canonical as unknown as ContactRow;
  },
  update: (id, input, opened) => wrap(() => updateContact(id, input, opened)),
  archive: (id) => wrap(() => archiveContact(id)),
  delete: (id) => wrap(() => deleteContact(id)),
  listActivities: (id) => wrap(() => listActivities(id)),
  listActivitiesForContacts: (ids) => wrap(() => listActivitiesForContacts(ids)),
  listActivitiesPage: (id, cursor) => wrap(() => listActivitiesPage(id, cursor)),
  listActivitiesForContactsPage: (ids, cursor) => wrap(() => listActivitiesForContactsPage(ids, cursor)),
  listActivitiesForCompanyPage: (companyId, cursor) => wrap(() => listActivitiesForCompanyPage(companyId, cursor)),
  createActivity: (input, loggedById) => wrap(() => createActivity(input, loggedById)),
  updateActivity: (id, patch) => wrap(() => updateActivity(id, patch)),
  deleteActivity: (id) => wrap(() => deleteActivity(id)),
};
