import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as companies from '@/src/lib/db/companies';
import * as contacts from '@/src/lib/db/contacts';
import * as activities from '@/src/lib/db/crmActivities';
import { routeDomainWrite } from '@/src/lib/adapterSeam/ownershipCache';
import { dispatchDomainCommand } from '@/src/lib/adapterSeam/dispatchClient';
import { companyRepository, contactRepository } from './companies';
import { itDelegates } from './__tests__/delegation';

vi.mock('@/src/lib/db/companies');
vi.mock('@/src/lib/db/contacts');
vi.mock('@/src/lib/db/crmActivities');
vi.mock('@/src/lib/adapterSeam/ownershipCache');
vi.mock('@/src/lib/adapterSeam/dispatchClient');

beforeEach(() => {
  vi.mocked(routeDomainWrite).mockReturnValue('pmo');
  vi.mocked(dispatchDomainCommand).mockReset();
});

describe('companyRepository reads and lifecycle', () => {
  itDelegates(companyRepository as never, companies, [
    ['listClients', 'listClientCompanies', []],
    ['list', 'listCompanies', [{ search: 'a' }]],
    ['listPage', 'listCompaniesPage', [{ page: 2, pageSize: 50, type: 'Vendor', search: 'steel' }]],
    ['count', 'countCompanies', []],
    ['listOptions', 'listCompanyOptions', []],
    ['listAll', 'listCompanies', [{ type: 'Client', search: 'st' }]],
    ['get', 'getCompany', ['c1']],
    ['getMany', 'getCompaniesByIds', [['c1', 'c2']]],
    ['setProjectNumberSegment', 'setCompanyProjectNumberSegment', ['c1', 'ABC']],
    ['setTaxDefaults', 'setCompanyTaxDefaults', ['c1', { rate: 11 }]],
    ['archive', 'archiveCompany', ['c1']],
    ['delete', 'deleteCompany', ['c1']],
  ]);

  it('E01-REQ-09: directory and options reads forward the query cancel signal to the DAL', async () => {
    const { signal } = new AbortController();
    const input = { page: 2, pageSize: 50, type: 'Vendor' as const, search: 'steel' };
    vi.mocked(companies.listCompaniesPage).mockResolvedValue({ rows: [], total: 0 });
    await companyRepository.listPage(input, signal);
    expect(companies.listCompaniesPage).toHaveBeenCalledWith(input, undefined, signal);

    vi.mocked(companies.listCompanyDirectoryDetails).mockResolvedValue({ contacts: [], projects: [] });
    await companyRepository.directoryDetails(['c1'], signal);
    expect(companies.listCompanyDirectoryDetails).toHaveBeenCalledWith(['c1'], signal);

    vi.mocked(companies.countCompanies).mockResolvedValue(0);
    await companyRepository.count(signal);
    expect(companies.countCompanies).toHaveBeenCalledWith(signal);

    vi.mocked(companies.listCompanyOptions).mockResolvedValue([]);
    await companyRepository.listOptions(signal);
    expect(companies.listCompanyOptions).toHaveBeenCalledWith(signal);

    vi.mocked(companies.listCompanies).mockResolvedValue([]);
    await companyRepository.list(undefined, signal);
    expect(companies.listCompanies).toHaveBeenCalledWith(undefined, signal);
  });

  it('E01-REQ-09: the export mutation read gains no signal', async () => {
    vi.mocked(companies.listCompanies).mockResolvedValue([]);
    await companyRepository.listAll({ type: 'Client', search: 'st' });
    expect(companies.listCompanies).toHaveBeenCalledWith({ type: 'Client', search: 'st' });
  });
});

describe('companyRepository create/update routing', () => {
  const vendor = { name: 'V', type: 'Vendor' } as never;
  const internal = { name: 'Us', type: 'Internal' } as never;

  it('create writes natively when the companies domain is not externally owned', async () => {
    vi.mocked(companies.createCompany).mockResolvedValue({ id: 'c1' } as never);
    await expect(companyRepository.create(vendor)).resolves.toEqual({ id: 'c1' });
    expect(companies.createCompany).toHaveBeenCalledWith(vendor);
    expect(dispatchDomainCommand).not.toHaveBeenCalled();
  });

  it('create of an Internal company stays native even when companies are externally owned', async () => {
    vi.mocked(routeDomainWrite).mockReturnValue('external');
    vi.mocked(companies.createCompany).mockResolvedValue({ id: 'c2' } as never);
    await companyRepository.create(internal);
    expect(companies.createCompany).toHaveBeenCalledWith(internal);
    expect(dispatchDomainCommand).not.toHaveBeenCalled();
  });

  it('external create of a Client dispatches a customer create and returns the canonical row', async () => {
    vi.mocked(routeDomainWrite).mockReturnValue('external');
    vi.mocked(dispatchDomainCommand).mockResolvedValue({ canonical: { id: 'c3', name: 'C' } } as never);
    await expect(companyRepository.create({ name: 'C', type: 'Client' } as never)).resolves.toEqual({ id: 'c3', name: 'C' });
    expect(dispatchDomainCommand).toHaveBeenCalledWith(
      'companies', 'create', expect.objectContaining({ name: 'C', erp_doc_kind: 'customer' }), { idempotencyKey: expect.any(String) },
    );
    expect(companies.createCompany).not.toHaveBeenCalled();
  });

  it('update writes natively when not externally owned, and for Internal companies', async () => {
    vi.mocked(companies.updateCompany).mockResolvedValue(undefined as never);
    await companyRepository.update('c1', vendor);
    expect(companies.updateCompany).toHaveBeenCalledWith('c1', vendor, undefined);
    vi.mocked(routeDomainWrite).mockReturnValue('external');
    await companyRepository.update('c2', internal);
    expect(companies.updateCompany).toHaveBeenLastCalledWith('c2', internal, undefined);
    expect(dispatchDomainCommand).not.toHaveBeenCalled();
  });

  it('external update without a short name dispatches an ERP update command', async () => {
    vi.mocked(routeDomainWrite).mockReturnValue('external');
    await companyRepository.update('c1', { name: 'V', type: 'Vendor' } as never);
    expect(dispatchDomainCommand).toHaveBeenCalledWith(
      'companies', 'update', { id: 'c1', name: 'V', type: 'Vendor', erp_doc_kind: 'supplier' }, { idempotencyKey: expect.any(String) },
    );
    expect(companies.updateCompany).not.toHaveBeenCalled();
  });
});

describe('contactRepository', () => {
  itDelegates(contactRepository as never, { ...contacts, ...activities }, [
    ['list', 'listContacts', []],
    ['listPage', 'listContactsPage', [{ page: 1, pageSize: 50, companyId: 'c1', search: 'ha' }]],
    ['count', 'countContacts', []],
    ['listAll', 'listContacts', [{ companyId: 'c1', search: 'ha' }]],
    ['listByCompany', 'listContactsByCompany', ['c1']],
    ['get', 'getContact', ['k1']],
    ['update', 'updateContact', ['k1', { name: 'N' }, { name: 'O' }]],
    ['archive', 'archiveContact', ['k1']],
    ['delete', 'deleteContact', ['k1']],
    ['listActivities', 'listActivities', ['k1']],
    ['listActivitiesForContacts', 'listActivitiesForContacts', [['k1', 'k2']]],
    ['listActivitiesPage', 'listActivitiesPage', ['k1', null]],
    ['listActivitiesForContactsPage', 'listActivitiesForContactsPage', [['k1', 'k2'], null]],
    ['listActivitiesForCompanyPage', 'listActivitiesForCompanyPage', ['c1', null]],
    ['createActivity', 'createActivity', [{ contactId: 'k1', note: 'n' }, 'u1']],
    ['updateActivity', 'updateActivity', ['a1', { note: 'm' }]],
    ['deleteActivity', 'deleteActivity', ['a1']],
  ]);
});
