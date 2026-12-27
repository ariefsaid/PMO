import { routeDomainWrite } from '@/src/lib/adapterSeam/ownershipCache';
import { repositories } from '@/src/lib/repositories';
import type { CompanyInput, CompanyType } from '@/src/lib/db/companies';
import type { ImportDescriptor } from './types';
import { existingBy, keyText } from './importShared';

/** The three company_type enum values (mirrors the New-company form). */
const COMPANY_TYPES: CompanyType[] = ['Internal', 'Client', 'Vendor'];

/**
 * v1 import descriptor — Companies (ADR-0027). Flat fields: `name` (required) and
 * `type` (must be one of the three enum values). `toInput` emits the legal name, type, and optional short name —
 * never `org_id`; a crafted xlsx cannot carry an org_id. `create` delegates to the EXISTING
 * `repositories.company.create` → `createCompany`, so RLS `companies_write` (org_id =
 * auth_org_id() AND role ∈ write-roles) stamps org_id and is the sole write authority.
 */
export const companyImportDescriptor: ImportDescriptor<CompanyInput> = {
  entity: 'Companies',
  fields: [
    {
      key: 'name',
      label: 'Company name',
      required: true,
      validate: (raw) => (raw.trim() ? null : 'Company name is required.'),
    },
    { key: 'short_name', label: 'Short name', required: false, validate: () => null },
    {
      key: 'type',
      label: 'Type',
      required: true,
      validate: (raw) => {
        const allowed = routeDomainWrite('companies') === 'external' ? COMPANY_TYPES.filter((type) => type !== 'Internal') : COMPANY_TYPES;
        return allowed.includes(raw.trim() as CompanyType) ? null : `Type must be one of: ${allowed.join(', ')}.`;
      },
    },
  ],
  // A company is the same company when its legal name and type match: a repeat of the file marks every row as existing.
  existingKeys: existingBy(
    async () => (await repositories.company.listOptions()).map((c) => `${keyText(c.name)}|${keyText(c.type)}`),
    (cells) => `${keyText(cells.name)}|${keyText(cells.type)}`,
    'A company with this name and type already exists.',
  ),
  toInput: (cells) => ({ name: cells.name.trim(), type: cells.type.trim() as CompanyType, ...(cells.short_name?.trim() ? { short_name: cells.short_name.trim() } : {}) }),
  create: (input) => repositories.company.create(input),
};

// Future (NOT built in v1): projectImportDescriptor, taskImportDescriptor — descriptor-only
// fast-follows that reuse this wizard unchanged (see ADR-0027).
