import { repositories } from '../repositories';
import type { CompanyTypeFilter } from '../listWorkingSet';

type DirectoryPage = { search: string; page: number; pageSize: number };
export type CompaniesPageInput = DirectoryPage & { type: CompanyTypeFilter };
export type ContactsPageInput = DirectoryPage & { companyId: string };
export const companyPageArgs = (input: CompaniesPageInput) => ({
  page: input.page, pageSize: input.pageSize, type: input.type === 'All' ? undefined : input.type,
  search: input.search.trim() || undefined,
});
export const contactPageArgs = (input: ContactsPageInput) => ({
  page: input.page, pageSize: input.pageSize, companyId: input.companyId === 'All' ? undefined : input.companyId,
  search: input.search.trim() || undefined,
});
/** Every company's name and type, for the supplier and client pickers. */
export const companyOptionsQuery = (orgId: string | undefined) => ({
  queryKey: ['companies', orgId, 'options'] as const,
  queryFn: ({ signal }: { signal: AbortSignal }) => repositories.company.listOptions(signal),
});
export const companiesPageQuery = (orgId: string | undefined, input: CompaniesPageInput) => ({
  queryKey: ['companies', orgId, 'page', input.type, input.search, input.page, input.pageSize] as const,
  queryFn: ({ signal }: { signal: AbortSignal }) => repositories.company.listPage(companyPageArgs(input), signal),
});
export const contactsPageQuery = (orgId: string | undefined, input: ContactsPageInput) => ({
  queryKey: ['contacts', orgId, 'page', input.companyId, input.search, input.page, input.pageSize] as const,
  queryFn: () => repositories.contact.listPage(contactPageArgs(input)),
});
