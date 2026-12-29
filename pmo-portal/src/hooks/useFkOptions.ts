import { companyDisplayName } from '@/src/lib/companyDisplayName';
import { projectDisplayName, projectOptionSub } from '@/src/lib/projectDisplayName';
import { useQuery } from '@tanstack/react-query';
import { repositories } from '@/src/lib/repositories';
import type { ProjectWithRefs } from '@/src/lib/db/projects';
import { projectKeys } from './projectQueryKeys';
import { companyOptionsQuery } from '@/src/lib/routeQueries/useDirectories';
import { useAuth } from '@/src/auth/useAuth';
import type { ComboboxOption } from '@/src/components/blocks/fields';

// ---------------------------------------------------------------------------
// FK-option hooks (crud-components §4, "hooks own data fetching").
//
// Each returns a stable, cached, org-scoped `ComboboxOption[]` for a foreign-key
// `<Combobox>` picker (vendor / project / client company / project manager).
// Promoting the FK loaders out of the create/edit components into TanStack Query
// hooks gives them the same caching + dedup the rest of the app uses, and fixes
// the empty-picker flake (AC-PRJ-001): the option list is fetched + cached once
// rather than re-fetched on every popover open. Archived rows are filtered so a
// soft-archived record can never be selected as an FK target.
//
// The org_id is NEVER sent from the client — RLS scopes rows; org_id only keys
// the cache so it is tenant-scoped (FR-QRY-002). Disabled until org is known.
// ---------------------------------------------------------------------------

const FK_STALE_MS = 5 * 60_000; // FK reference lists change rarely; cache for 5 min.

/** `code` and `address` tell suppliers with similar names apart; a picker shows them only when it asks to. */
export type VendorOption = ComboboxOption & { code?: string; address?: string };

/**
 * Org-scoped vendor companies as FK options (id→value, name→label). Every option is a supplier, so no
 * type tag rides on the row; a company with a short name keeps its legal name as the sub (AC-NICK-001).
 */
export function useVendorOptions(opts?: { enabled?: boolean }) {
  const { currentUser } = useAuth();
  const orgId = currentUser?.org_id;
  return useQuery({
    ...companyOptionsQuery(orgId),
    select: (rows) => rows.filter((c) => c.type === 'Vendor').map((c): VendorOption => ({
      value: c.id, label: companyDisplayName(c), ...(c.short_name ? { sub: c.name } : {}),
      ...(c.vendor_code?.trim() ? { code: c.vendor_code.trim() } : {}), ...(c.address?.trim() ? { address: c.address.trim() } : {}),
    })),
    enabled: Boolean(orgId) && opts?.enabled !== false,
    staleTime: FK_STALE_MS,
  });
}

/** Active (non-archived) projects as FK options (id→value, name→label, code→sub). */
export function useProjectOptions(opts?: { enabled?: boolean }) {
  const { currentUser } = useAuth();
  const orgId = currentUser?.org_id;
  // Same query as `useProjects` (one network read per session); this hook only reshapes the cached rows.
  return useQuery<ProjectWithRefs[], Error, ComboboxOption[]>({
    queryKey: projectKeys.all(orgId),
    queryFn: () => repositories.project.list(),
    select: selectProjectOptions,
    enabled: Boolean(orgId) && opts?.enabled !== false,
    staleTime: FK_STALE_MS,
  });
}

const selectProjectOptions = (rows: ProjectWithRefs[]): ComboboxOption[] => rows
  .filter((p) => p.archived_at == null)
  .map((p) => ({ value: p.id, label: projectDisplayName(p), sub: projectOptionSub(p) }));

/** A project as an invoice picker option, with what the invoice form needs to know about it (#784). */
export interface InvoiceProjectOption extends ComboboxOption {
  /** Immutable legal/contractual title for document previews and approvals. */
  contractualName: string;
  /** The project's client — the invoice form offers only the chosen customer's projects (M-1). */
  clientId: string | null;
  /** Native invoice entry follows the authorized project's source currency, never the org default. */
  currency?: string | null;
  /** Stored tax-base fraction facts for native invoice previews; consumers must not recompute them. */
  taxBaseNumerator?: number | null;
  taxBaseDenominator?: number | null;
  /** OD-TAX-4: the project decides a PMO invoice's VAT; a VAT project with no rate is refused (DD-TAX-4a). */
  subjectToVat: boolean;
  taxRate: number | null;
  /** Customer's own contract / PO reference on the project, when recorded. */
  customerContractRef?: string | null;
  /** Archived projects stay resolvable by name (an approval preview) but are never offered for a new invoice. */
  archived: boolean;
}

/** Every project with its client and VAT setting, for the sales-invoice form and the invoice approval preview (#784). */
export function useInvoiceProjectOptions(opts?: { enabled?: boolean }) {
  const { currentUser } = useAuth();
  const orgId = currentUser?.org_id;
  // Same query as `useProjects` (one network read per session); this hook only reshapes the cached rows.
  return useQuery<ProjectWithRefs[], Error, InvoiceProjectOption[]>({
    queryKey: projectKeys.all(orgId),
    queryFn: () => repositories.project.list(),
    select: selectInvoiceProjectOptions,
    enabled: Boolean(orgId) && opts?.enabled !== false,
    staleTime: FK_STALE_MS,
  });
}

const selectInvoiceProjectOptions = (rows: ProjectWithRefs[]): InvoiceProjectOption[] => rows.map((p) => ({
  value: p.id,
  label: projectDisplayName(p),
  sub: projectOptionSub(p),
  contractualName: p.name,
  clientId: p.client_id,
  ...(p.currency !== undefined ? { currency: p.currency } : {}),
  ...(p.tax_base_numerator !== undefined ? { taxBaseNumerator: p.tax_base_numerator } : {}),
  ...(p.tax_base_denominator !== undefined ? { taxBaseDenominator: p.tax_base_denominator } : {}),
  subjectToVat: p.subject_to_vat,
  taxRate: p.tax_rate,
  customerContractRef: p.customer_contract_ref,
  archived: p.archived_at != null,
}));

/** Client companies as FK options (id→value, name→label). Every option is a client, so no type tag rides on the row. */
export function useClientCompanyOptions(enabled = true) {
  const { currentUser } = useAuth();
  const orgId = currentUser?.org_id;
  return useQuery({
    ...companyOptionsQuery(orgId),
    select: (rows) => rows.filter((c) => c.type === 'Client').map((c) => ({ value: c.id, label: companyDisplayName(c), ...(c.short_name ? { sub: c.name } : {}) })),
    enabled: enabled && Boolean(orgId),
    staleTime: FK_STALE_MS,
  });
}
