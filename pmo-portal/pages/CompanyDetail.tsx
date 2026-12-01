import { useDomainOwnershipMode } from '@/src/hooks/useDomainOwnershipMode';
import { useCompanyPartyMappings } from '@/src/hooks/useCompanyPartyMappings';
import { HistorySection } from '@/src/components/history/HistorySection';
import { companyDisplayName } from '@/src/lib/companyDisplayName';
import React, { useEffect, useLayoutEffect, useState } from 'react';
import { useParams, useNavigate, useLocation } from 'react-router';
import { useTranslation } from 'react-i18next';
import {
  RecordHeader,
  RecordShell,
  tabId,
  tabPanelId,
  Button,
  Icon,
  StatusPill,
  ListState,
  ConfirmDialog,
  AccessDenied,
  useToast,
} from '@/src/components/ui';
import { BackBar } from '@/src/components/shell';
import { VendorTaxDefaultsCard } from './company/VendorTaxDefaultsCard';
import { SupplyRiskCard } from './company/SupplyRiskCard';
import { CompanyFormModal } from './company/CompanyFormModal';
import { AccountActivityCard } from './company/AccountActivityCard';
import { PrimaryContactField } from './company/CompanyContacts';
import {
  COMPANY_CONTACTS_ID, COMPANY_PROJECTS_ID, COMPANY_PROCUREMENT_ID,
  companyContactsCollection, companyProjectsCollection, companyProcurementCollection,
} from './company/companyCollections';
import { RecordCollection } from './lists/RecordCollection';
import { CompanyCollections } from '@/src/components/companies/CompanyCollections';
import { usePermission } from '@/src/auth/usePermission';
import { useListReturn } from '@/src/hooks/useListReturn';
import { useCompany, useCompanyMutations, useCompanyTaxNumber, useProjectsByClient, useProcurementsByVendor } from '@/src/hooks/useCompanies';
import { useContactsByCompany, useContactMutations } from '@/src/hooks/useContacts';
import { ContactFormModal } from './contact/ContactFormModal';
import { classifyMutationError } from '@/src/lib/classifyMutationError';
import { useAgentContextPublisher } from '@/src/lib/agent/context/useAgentContext';
import { companyTypeVariant } from '@/src/lib/status/statusVariants';
import { typeLabels } from './company/companyTypeLabels';

/**
 * CompanyDetail — the routable `/companies/:id` master-data record page (CW-4b).
 *
 * Fixes the audit's #1 P1 rupture: companies were URL-less drawer-as-record overlays while
 * transactional records (Projects, Procurement, Incidents) are navigable pages. Mirrors the
 * CW-4a `IncidentDetail` pattern exactly — the shared `RecordHeader` (page variant: icon + name
 * + the categorical company-type pill via the CW-2 `companyTypeVariant` registry + the role-allowed
 * Edit/Archive action zone), a `BackBar` "Back to Companies", read-only field sections with
 * edit-in-modal, and the FR-CRM-008 Contacts list moved off the retired drawer onto the page.
 * RLS is the enforcement authority; `can()` (via `usePermission`) gates affordances for clarity.
 *
 * JTBD T14: in-context "Add contact" in the Contacts card head — opens the contact create modal
 * with company_id pre-filled + locked (the user is already on a company page).
 * JTBD T15/T16w3: Contacts section shows a proper error state (not "No contacts yet") on fetch error.
 * JTBD T17: Account activity timeline — aggregates crm_activities across all company contacts.
 * JTBD T18: Primary-contact link on the account card + related projects (RelatedList already renders).
 */

const CompanyDetail: React.FC = () => {
  const { t } = useTranslation();
  const { companyId } = useParams<{ companyId: string }>();
  const location = useLocation();
  const navigate = useNavigate();
  const may = usePermission();
  const { toast } = useToast();

  const query = useCompany(companyId);
  // The record's tabs and their counts (map #3277 rules 6, 10): one collection per tab, the count answering
  // "how much is in here" while the list's own toolbar answers "what am I looking at". Each read is the same
  // query the tab's card makes, so the page adds no request.
  const { tab: tabParam } = useParams<{ companyId: string; tab?: string }>();
  const contactsInCompany = useContactsByCompany(companyId);
  const projectsOfCompany = useProjectsByClient(companyId);
  const procurementOfCompany = useProcurementsByVendor(companyId);
  const ownership = useDomainOwnershipMode('companies');
  const ownershipReady = ownership.mode === 'pmo' || ownership.mode === 'external';
  const externalCompanies = ownership.mode === 'external';
  const mappings = useCompanyPartyMappings(companyId ? [companyId] : [], externalCompanies);
  const { update, setProjectNumberSegment, archive } = useCompanyMutations();
  // #3025 slice 2: the vendor's tax number lives on its own side table, readable only by the four
  // vendor-edit roles (others get no row, so nothing shows). The form gets the number only once
  // the read succeeded: while it is unknown the form neither offers nor writes it.
  const isVendor = query.data?.type === 'Vendor';
  const { query: taxNumberQuery, save: saveTaxNumber } = useCompanyTaxNumber(companyId, isVendor);
  const taxNumber = taxNumberQuery.data ?? null;
  const taxNumberKnown = taxNumberQuery.isSuccess ? taxNumber : undefined;
  // The in-context "Add contact" modal (shared contact form) creates through the same seam.
  const { create: createContact } = useContactMutations();

  const [editOpen, setEditOpen] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  // T14: "Add contact" modal state
  const [addContactOpen, setAddContactOpen] = useState(false);

  // FR-AXP-021 (Track C): publish the loaded record to the live agent context so a
  // follow-up like "summarize this" grounds to the viewed company — grounding only
  // (NFR-AXP-SEC-003), never an authorization signal. Placed before any early return
  // (Rules of Hooks) — cleared on unmount/navigate.
  const { setEntity } = useAgentContextPublisher();
  useLayoutEffect(() => {
    const loaded = query.data;
    if (!loaded) return;
    setEntity({ type: 'company', id: loaded.id, label: loaded.name });
    return () => setEntity(undefined);
  }, [query.data, setEntity]);

  // Master-data directory access = Admin·Exec·PM·Finance (rbac-visibility §D); Engineer = ○.
  // The rail hides Companies for an Engineer but the ROUTE does not — so an Engineer reaching
  // /companies/:id by URL gets a clean access-denied surface, not the record. RLS is the row
  // authority; this is FE clarity (mirrors Companies.tsx).
  const canView = may('view', 'company');
  const canEdit = ownershipReady && may('edit', 'company');
  const canArchive = ownershipReady && may('archive', 'company');
  const canCreateContact = ownershipReady && may('create', 'contact') && (!externalCompanies || (!mappings.isPending && !mappings.isError && mappings.ids.includes(companyId ?? '')));
  const canViewSalesInvoices = may('view', 'salesInvoice');

  useEffect(() => {
    const company = query.data;
    if (location.hash !== '#collections' || company?.type !== 'Client' || !canViewSalesInvoices) return;

    const frame = window.requestAnimationFrame(() => {
      const section = document.getElementById('collections');
      const heading = document.getElementById('company-collections-heading');
      if (!section || !heading) return;
      heading.focus({ preventScroll: true });
      section.scrollIntoView?.({ block: 'start' });
    });

    return () => window.cancelAnimationFrame(frame);
  }, [canViewSalesInvoices, location.hash, query.data]);

  // list-working-set-return (#683, AC-LRC-006): the mobile BackBar returns to the validated
  // Companies list context (filter + search + scroll) when the record was opened from that list,
  // and falls back to the bare index for a direct/copied link. The desktop parent breadcrumb reads
  // the same context via App.tsx's `contextualListReturnNavigation`.
  const { returnToList } = useListReturn({ list: 'companies' });
  const goBack = () => returnToList();

  // A-5 page view-gate (before the hooks-dependent branches; the hooks above already ran so
  // Rules of Hooks hold) — a denied role gets the shared access-denied surface.
  if (!canView) {
    return (
      <AccessDenied
        title={t('companyDetail.accessDenied.title', "You don't have access to Companies")}
        sub={t(
          'companyDetail.accessDenied.sub',
          'The company directory is shared master data for managers and finance. Your work lives on your dashboard, projects, and tasks.',
        )}
        onBack={() => navigate('/')}
      />
    );
  }

  // ── Loading ───────────────────────────────────────────────────────────────
  if (query.isPending) {
    return (
      <>
        <BackBar label={t('companyDetail.backToCompanies', 'Companies')} phoneOnly onBack={goBack} />
        <div data-testid="company-loading">
          <ListState variant="loading" shape="detail" rows={5} />
        </div>
      </>
    );
  }

  // ── Error (a genuine transient failure — offer Retry) ─────────────────────
  if (query.isError) {
    return (
      <>
        <BackBar label={t('companyDetail.backToCompanies', 'Companies')} phoneOnly onBack={goBack} />
        <ListState
          variant="error"
          title={t('companyDetail.error.title', "Couldn't load company")}
          sub={t('companyDetail.error.sub', 'Something went wrong fetching this company.')}
          onRetry={() => query.refetch()}
        />
      </>
    );
  }

  // ── Not found / no access — a calm empty state (RLS scoped it out, or a bad id) ──
  const company = query.data;
  if (!company) {
    return (
      <>
        <BackBar label={t('companyDetail.backToCompanies', 'Companies')} phoneOnly onBack={goBack} />
        <div data-testid="company-not-found">
          <ListState
            variant="empty"
            icon="folder"
            title={t('companyDetail.notFound.title', 'Company not found')}
            sub={t(
              'companyDetail.notFound.sub',
              "This company either doesn't exist or isn't visible to you. Return to the directory to find it.",
            )}
          />
        </div>
      </>
    );
  }

  const onMutationError = (err: unknown) => {
    const { headline, detail } = classifyMutationError(err);
    toast(headline, detail, 'warning');
  };

  const onArchiveConfirm = async () => {
    try {
      await archive.mutateAsync(company.id);
      toast(t('companyDetail.toast.archived', 'Company archived'), company.name, 'success');
      setArchiveOpen(false);
      // Archived records drop out of the default directory. AC-LRC-006: return to the SAME
      // filtered/searched list context (not a bare index reset) — the archived row simply drops
      // out of the resulting set, shown truthfully.
      returnToList();
    } catch (err) {
      onMutationError(err);
    }
  };


  // One collection per tab (rules 6, 10). A company that is not a vendor only offers Procurement when it
  // actually has purchase requests — a tab with nothing in it is not offered.
  type CompanyTab = 'overview' | 'contacts' | 'projects' | 'procurement';
  const procurementTabVisible = company.type === 'Vendor' || (procurementOfCompany.data?.length ?? 0) > 0;
  const tabs: { value: CompanyTab; label: string; count?: number }[] = [
    { value: 'overview', label: t('crm:companyRecord.tabs.overview', 'Overview') },
    { value: 'contacts', label: t('companyDetail.contacts.title', 'Contacts'), count: (contactsInCompany.data ?? []).filter((c) => c.archived_at === null).length },
    { value: 'projects', label: t('companyDetail.relatedProjects.heading', 'Related projects'), count: projectsOfCompany.data?.length ?? 0 },
    ...(procurementTabVisible ? [{ value: 'procurement' as const, label: t('companyDetail.relatedProcurement.heading', 'Procurement'), count: procurementOfCompany.data?.length ?? 0 }] : []),
  ];
  const knownTab: CompanyTab = tabs.some((item) => item.value === tabParam) ? (tabParam as CompanyTab) : 'overview';
  const goTab = (next: string) => navigate(`/companies/${company.id}${next === 'overview' ? '' : `/${next}`}`);

  return (
    <RecordShell
      trail={[{ label: t('companyDetail.backToCompanies', 'Companies'), href: '/companies' }, { label: companyDisplayName(company) }]}
      back={{ label: t('companyDetail.backToCompanies', 'Companies'), onBack: goBack, testId: 'mobile-back-bar', className: 'hidden max-[920px]:block' }}
      header={<RecordHeader
        panelInset
        meta={<dl><PrimaryContactField companyId={company.id} /></dl>}
        stats={[
          ...(company.short_name ? [{ label: t('companies.form.shortName.label', 'Short name'), value: company.short_name }] : []),
          ...(company.client_number_segment ? [{ label: t('companyDetail.field.clientNumberSegment', 'Client number segment'), value: <span className="record-id text-foreground">{company.client_number_segment}</span> }] : []),
          // #3025: the PMO-native vendor master data, shown when the record carries it.
          ...(company.vendor_code ? [{ label: t('companies.form.vendorCode.label', 'Vendor code'), value: <span className="record-id text-foreground">{company.vendor_code}</span> }] : []),
          ...(company.payment_terms_days != null ? [{ label: t('companies.form.paymentTermsDays.label', 'Payment terms (days)'), value: String(company.payment_terms_days) }] : []),
          ...(company.address ? [{ label: t('companyDetail.field.address', 'Address'), value: company.address }] : []),
          ...(isVendor && taxNumber ? [{ label: t('companyDetail.field.taxNumber', 'Tax number'), value: <span className="record-id text-foreground">{taxNumber}</span> }] : []),
        ]}
        name={companyDisplayName(company)}
        icon={(companyDisplayName(company).trim().charAt(0) || '•').toUpperCase()}
        status={<StatusPill variant={companyTypeVariant(company.type)}>{typeLabels(t)[company.type]}</StatusPill>}
        primaryAction={canEdit ? (
          <Button variant="primary" size="sm" data-testid="company-edit" onClick={() => setEditOpen(true)}>
            {t('companyDetail.edit', 'Edit')}
          </Button>
        ) : undefined}
        menuItems={canArchive ? [{ key: 'archive', testId: 'company-archive', label: t('companyDetail.archive', 'Archive'), onSelect: () => setArchiveOpen(true) }] : undefined}
      />}
      items={tabs}
      value={knownTab}
      onChange={goTab}
      ariaLabel={t('crm:companyRecord.tabs.label', 'Company sections')}
      idBase="company-detail"
    >
      <div
        role="tabpanel"
        id={tabPanelId('company-detail', knownTab)}
        aria-labelledby={tabId('company-detail', knownTab)}
        data-testid={`company-tabpanel-${knownTab}`}
        className="pt-4 md:pt-6"
      >

      {!ownershipReady && <p className="mb-3 text-sm text-muted-foreground">{ownership.mode === 'error' ? t('crm:ownershipError', 'Ownership could not be loaded. Try again.') : t('crm:ownershipChecking', 'Checking ownership…')}{ownership.mode === 'error' && <Button variant="ghost" size="sm" onClick={ownership.retry}>{t('crm:retry', 'Retry')}</Button>}</p>}
      {knownTab === 'overview' && (
        <>
      {/* #876 slice 2 (OD-VWH-1): the vendor's default tax treatment pre-fills its bills. */}
      {company.type === 'Vendor' && <VendorTaxDefaultsCard company={company} />}
      {/* #2583: the supplier's supply-risk status, the payables-age suggestion and the exposed work orders. */}
      {company.type === 'Vendor' && <SupplyRiskCard company={company} />}

      {/* The customer's aging doorway belongs to the account, not to a collection of its own. */}
      {company.type === 'Client' && canViewSalesInvoices && <CompanyCollections companyId={company.id} />}
      {/* T17: Account-level activity timeline — aggregated across all company contacts.
          CD-4: pass the add-contact opener so the cold-start card can surface it. */}
      <AccountActivityCard
        companyId={company.id}
        onAddContact={canCreateContact ? () => setAddContactOpen(true) : undefined}
      />

        </>
      )}

      {/* The record's three collections, each on the one list block (#3278): header with count,
          Export & import and New; search, + Add filter, Group, Columns and "Showing n of N"; the table
          with its own sort and pager. */}
      {knownTab === 'contacts' && (
        <RecordCollection
          id={COMPANY_CONTACTS_ID}
          title={t('companyDetail.contacts.title', 'Contacts')}
          rows={contactsInCompany.data ?? []}
          {...companyContactsCollection(t)}
          exportEntity={t('companyDetail.contacts.title', 'Contacts')}
          primaryAction={canCreateContact ? (
            <Button variant="outline" size="sm" onClick={() => setAddContactOpen(true)}>
              <Icon name="plus" />
              {t('companyDetail.contacts.addContact', 'Add contact')}
            </Button>
          ) : undefined}
          headerSecondaryActions={externalCompanies && may('create', 'contact') && !canCreateContact ? (
            <p className="text-control text-muted-foreground">
              {mappings.isError ? t('crm:mappingUnavailable', 'Company mappings could not be loaded. Try again later.')
                : mappings.isPending ? t('crm:mappingLoading', 'Checking company mappings…')
                  : t('crm:companyMappingRequired', 'Map this company to ERP before adding a contact.')}
            </p>
          ) : undefined}
          rowKey={(c) => c.id}
          loading={contactsInCompany.isPending}
          loadingLabel={t('companyDetail.contacts.loading', 'Loading…')}
          loadingAriaLabel={t('companyDetail.contacts.loadingLabel', 'Loading contacts')}
          isError={contactsInCompany.isError}
          onRetry={() => void contactsInCompany.refetch()}
          errorTitle={t('crm:companyRecord.contacts.error', "Couldn't load contacts")}
          emptyTitle={t('companyDetail.contacts.empty', 'No contacts yet')}
          emptySub={t('crm:companyRecord.contacts.emptySub', 'Add the people you deal with at this company.')}
        />
      )}

      {knownTab === 'projects' && (
        <RecordCollection
          id={COMPANY_PROJECTS_ID}
          title={t('companyDetail.relatedProjects.heading', 'Related projects')}
          rows={projectsOfCompany.data ?? []}
          {...companyProjectsCollection(t, projectsOfCompany.data ?? [])}
          exportEntity={t('companyDetail.relatedProjects.heading', 'Related projects')}
          rowKey={(p) => p.id}
          loading={projectsOfCompany.isPending}
          isError={projectsOfCompany.isError}
          onRetry={() => void projectsOfCompany.refetch()}
          errorTitle={t('companyDetail.related.loadError', "Couldn't load {{section}}", { section: t('companyDetail.relatedProjects.heading', 'Related projects').toLowerCase() })}
          emptyTitle={t('companyDetail.relatedProjects.empty', 'No related projects yet')}
        />
      )}

      {knownTab === 'procurement' && (
        <RecordCollection
          id={COMPANY_PROCUREMENT_ID}
          title={t('companyDetail.relatedProcurement.heading', 'Procurement')}
          rows={procurementOfCompany.data ?? []}
          {...companyProcurementCollection(t, procurementOfCompany.data ?? [])}
          exportEntity={t('companyDetail.relatedProcurement.heading', 'Procurement')}
          rowKey={(p) => p.id}
          loading={procurementOfCompany.isPending}
          isError={procurementOfCompany.isError}
          onRetry={() => void procurementOfCompany.refetch()}
          errorTitle={t('companyDetail.related.loadError', "Couldn't load {{section}}", { section: t('companyDetail.relatedProcurement.heading', 'Procurement').toLowerCase() })}
          emptyTitle={t('companyDetail.relatedProcurement.empty', 'No procurement yet')}
        />
      )}

      </div>

      {/* #719 (spec D5): read-only change history — record-wide, so it sits under the tabs on every one. */}
      <HistorySection entityType="company" entityId={company.id} />

      {/* T14: Add contact modal — the ONE shared contact form in its locked-company mode
          (PGA02-005/OE02R01-002): company_id pre-filled and locked to this record. */}
      {addContactOpen && canCreateContact && (
        <ContactFormModal
          contact={null}
          ownership={ownership.mode}
          companyOptions={[{ value: company.id, label: companyDisplayName(company) }]}
          lockedCompanyId={company.id}
          lockedCompanyLabel={companyDisplayName(company)}
          onClose={() => setAddContactOpen(false)}
          onCreate={async (input) => {
            await createContact.mutateAsync(input);
            toast(t('companyDetail.toast.contactCreated', 'Contact created'), input.full_name, 'success');
            setAddContactOpen(false);
          }}
          onError={onMutationError}
        />
      )}

      {/* Edit modal — the ONE shared company form (PGA02-003/OE01-005): same fields, ownership
          gating and persistent submit-error handling as the directory. The edit save separates
          the company row from the client-number segment; a segment failure after the row
          committed is reported as PARTIAL success in-dialog (PGA02-001), and the record gains
          the persistent submit error the detail modal previously lacked (toast-only recovery). */}
      {editOpen && canEdit && (
        <CompanyFormModal
          company={company}
          ownership={ownership.mode}
          onClose={() => setEditOpen(false)}
          taxNumber={taxNumberKnown}
          onTaxNumberUpdate={saveTaxNumber}
          onUpdate={async (id, input, segment) => {
            await update.mutateAsync({ id, input });
            try {
              await setProjectNumberSegment.mutateAsync({ id, segment });
            } catch (segmentSaveError) {
              // The company row is already saved — the shared form states the partial truth.
              return { segmentSaveError };
            }
            toast(t('companyDetail.toast.updated', 'Company updated'), input.name, 'success');
            setEditOpen(false);
          }}
          onError={onMutationError}
        />
      )}

      {/* Archive confirm (default tone — reversible soft-archive, ADR-0018). */}
      <ConfirmDialog
        open={archiveOpen}
        tone="default"
        title={t('companyDetail.archiveConfirm.title', 'Archive {{name}}?', {
          name: company.name,
        })}
        description={t(
          'companyDetail.archiveConfirm.description',
          "It will be hidden from the default list and can't be selected on new records. Existing references stay intact. You can restore it any time.",
        )}
        confirmLabel={t('companyDetail.archiveConfirm.confirmLabel', 'Archive company')}
        loading={archive.isPending}
        onConfirm={onArchiveConfirm}
        onCancel={() => setArchiveOpen(false)}
      />
    </RecordShell>
  );
};

export default CompanyDetail;
