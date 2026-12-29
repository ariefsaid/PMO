import { useDomainOwnershipMode } from '@/src/hooks/useDomainOwnershipMode';
import { useCompanyPartyMappings } from '@/src/hooks/useCompanyPartyMappings';
import { RecordHistoryLink } from '@/src/components/history/RecordHistoryLink';
import { companyDisplayName } from '@/src/lib/companyDisplayName';
import React, { useEffect, useLayoutEffect, useState } from 'react';
import { useParams, useNavigate, useLocation } from 'react-router';
import { useTranslation } from 'react-i18next';
import { tabId, tabPanelId } from '@/src/lib/ui/tabIds';
import { AccessDenied } from '@/src/components/blocks/AccessDenied';
import { RecordHeader, type PageStat } from '@/src/components/templates/RecordHeader';
import { RecordStack } from '@/src/components/blocks/RecordSection';
import { RecordShell } from '@/src/components/templates/RecordShell';
import { ConfirmDialog, UnsavedChangesDialog } from '@/src/components/blocks/dialogs';
import { useUnsavedChangesGuard } from '@/src/hooks/useUnsavedChangesGuard';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { useToast } from '@/src/components/blocks/Toast';
import { StatusPill } from '@/src/components/blocks/StatusPill';
import { ListState } from '@/src/components/blocks/ListState';
import { BackBar } from '@/src/components/shell';
import { VendorTaxDefaultsCard } from './company/VendorTaxDefaultsCard';
import { SupplyRiskCard } from './company/SupplyRiskCard';
import { CompanyFormModal } from './company/CompanyFormModal';
import { AccountActivityCard } from './company/AccountActivityCard';
import { PrimaryContactField } from './company/CompanyContacts';
import {
  CompanyContactsList, CompanyProjectsList, CompanyProcurementList,
} from './company/CompanyLists';
import { CompanyCollections } from '@/src/components/companies/CompanyCollections';
import { usePermission } from '@/src/auth/usePermission';
import { AuthContext } from '@/src/auth/AuthContext';
import { canOpenBreadcrumbParent } from '@/src/components/shell/routeMatch';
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
  const breadcrumbRole = React.useContext(AuthContext)?.role ?? null;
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
  const ownership = useDomainOwnershipMode('companies', { orgBinding: false });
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
  // The activity form reports its unsaved entries here, where Back and the tabs can be held (#2080).
  const [activityDirty, setActivityDirty] = useState(false);
  const [pendingLeave, setPendingLeave] = useState<(() => void) | null>(null);
  const guardLeave = useUnsavedChangesGuard({ dirty: activityDirty, guardHistory: true, onBlocked: (leave) => setPendingLeave(() => leave) });
  const goBack = () => guardLeave(returnToList);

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
          title={t('companyDetail.error.title', 'Company could not be loaded.')}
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
  // #3546: a count is a claim about the collection, so it shows only once that read answered. A pending,
  // failed or disabled read leaves the tab without a count; a confirmed empty answer still counts zero.
  const answered = (read: { data?: unknown; isPending: boolean; isError: boolean }) => !read.isPending && !read.isError && read.data !== undefined;
  const procurementTabVisible = company.type === 'Vendor' || (procurementOfCompany.data?.length ?? 0) > 0;
  const tabs: { value: CompanyTab; label: string; count?: number }[] = [
    { value: 'overview', label: t('crm:companyRecord.tabs.overview', 'Overview') },
    { value: 'contacts', label: t('companyDetail.contacts.title', 'Contacts'), count: answered(contactsInCompany) ? (contactsInCompany.data ?? []).filter((c) => c.archived_at === null).length : undefined },
    { value: 'projects', label: t('companyDetail.relatedProjects.heading', 'Related projects'), count: answered(projectsOfCompany) ? projectsOfCompany.data?.length ?? 0 : undefined },
    ...(procurementTabVisible ? [{ value: 'procurement' as const, label: t('companyDetail.relatedProcurement.heading', 'Procurement'), count: answered(procurementOfCompany) ? procurementOfCompany.data?.length ?? 0 : undefined }] : []),
  ];
  const knownTab: CompanyTab = tabs.some((item) => item.value === tabParam) ? (tabParam as CompanyTab) : 'overview';
  const countFact = <Row,>(label: string, read: { data?: Row[]; isPending: boolean; isError: boolean; refetch?: () => unknown }, count: (rows: Row[]) => number): PageStat =>
    read.isError ? { label, value: null, state: 'failed', onRetry: read.refetch ? () => void read.refetch?.() : undefined }
      : !answered(read) ? { label, value: null, state: 'loading' }
        : { label, value: String(count(read.data ?? [])) };
  const goTab = (next: string) => guardLeave(() => navigate(`/companies/${company.id}${next === 'overview' ? '' : `/${next}`}`));

  return (
    <RecordShell
      headerCard
      sidePanel={knownTab === 'overview' ? <div><AccountActivityCard companyId={company.id} onAddContact={canCreateContact ? () => setAddContactOpen(true) : undefined} onDirtyChange={setActivityDirty} /></div> : undefined}
      parentInBreadcrumb={canOpenBreadcrumbParent('/companies', breadcrumbRole)}
      trail={[{ label: t('companyDetail.backToCompanies', 'Companies'), href: '/companies' }, { label: companyDisplayName(company) }]}
      back={{ label: t('companyDetail.backToCompanies', 'Companies'), onBack: goBack, testId: 'mobile-back-bar', className: 'hidden max-[920px]:block' }}
      header={<RecordHeader
        // The record's change history opens from the header (#719), at the end of the held row.
        holderEnd={<RecordHistoryLink entityType="company" entityId={company.id} />}
        panelInset
        showAllStats
        dockPrimaryOnMobile
        meta={<><span>{t('crm:companyRecord.caption', 'Company')}</span><PrimaryContactField companyId={company.id} /></>}
        stats={[
          // Key facts from the two lists this page already reads. A list still loading or failed never shows as zero.
          countFact(t('crm:companyRecord.facts.contacts', 'Active contacts'), contactsInCompany, (rows) => rows.filter((c) => c.archived_at === null).length),
          countFact(t('crm:companyRecord.facts.projects', 'Projects'), projectsOfCompany, (rows) => rows.length),
          ...(company.short_name ? [{ label: t('companies.form.shortName.label', 'Short name'), value: company.short_name }] : []),
          ...(company.client_number_segment ? [{ label: t('companyDetail.field.clientNumberSegment', 'Client number segment'), value: <span className="record-id text-foreground">{company.client_number_segment}</span> }] : []),
          // #3025: the PMO-native vendor master data, shown when the record carries it.
          ...(company.vendor_code ? [{ label: t('companies.form.vendorCode.label', 'Vendor code'), value: <span className="record-id text-foreground">{company.vendor_code}</span> }] : []),
          ...(company.payment_terms_days != null ? [{ label: t('companies.form.paymentTermsDays.label', 'Payment terms (days)'), value: String(company.payment_terms_days) }] : []),
        ]}
        name={companyDisplayName(company)}
        recordPath={`/companies/${company.id}`}
        icon={(companyDisplayName(company).trim().charAt(0) || '•').toUpperCase()}
        status={<StatusPill variant={companyTypeVariant(company.type)}>{typeLabels(t)[company.type]}</StatusPill>}
        primaryAction={canEdit ? (
          <Button variant="primary" size="sm" data-testid="company-edit" onClick={() => setEditOpen(true)}>
            <Icon name="pencil" />{t('companyDetail.edit', 'Edit')}
          </Button>
        ) : undefined}
        menuItems={canArchive ? [{ key: 'archive', testId: 'company-archive', label: t('companyDetail.archive', 'Archive'), onSelect: () => setArchiveOpen(true) }] : undefined}
      >
        {(company.address || (isVendor && taxNumber)) && <div aria-label={t('crm:companyRecord.details', 'Company details')} className="mt-2 text-sm">
          <div className="font-semibold">{t('crm:companyRecord.details', 'Company details')}</div>
          {company.address && <div>{t('companyDetail.field.address', 'Address')}: {company.address}</div>}
          {isVendor && taxNumber && <div>{t('companyDetail.field.taxNumber', 'Tax number')}: <span className="record-id">{taxNumber}</span></div>}
        </div>}
      </RecordHeader>}
      items={tabs}
      value={knownTab}
      onChange={goTab}
      ariaLabel={t('crm:companyRecord.tabs.label', 'Company sections')}
      idBase="company-detail"
    >
      <RecordStack>
      <div
        role="tabpanel"
        id={tabPanelId('company-detail', knownTab)}
        aria-labelledby={tabId('company-detail', knownTab)}
        data-testid={`company-tabpanel-${knownTab}`}
        className="flex flex-col gap-[var(--space-panel-gap)] empty:hidden"
      >

      {!ownershipReady && <p className="text-sm text-muted-foreground">{ownership.mode === 'error' ? t('crm:ownershipError', 'Ownership could not be loaded. Try again.') : t('crm:ownershipChecking', 'Checking ownership…')}{ownership.mode === 'error' && <Button variant="ghost" size="sm" onClick={ownership.retry}>{t('crm:retry', 'Retry')}</Button>}</p>}
      {knownTab === 'overview' && (
        <>
      {/* #876 slice 2 (OD-VWH-1): the vendor's default tax treatment pre-fills its bills. */}
      {company.type === 'Vendor' && <VendorTaxDefaultsCard company={company} />}
      {/* #2583: the supplier's supply-risk status, the payables-age suggestion and the exposed work orders. */}
      {company.type === 'Vendor' && <SupplyRiskCard company={company} />}

      {/* The customer's aging doorway belongs to the account, not to a collection of its own. */}
      {company.type === 'Client' && canViewSalesInvoices && <div className="[&>section]:mb-0"><CompanyCollections companyId={company.id} /></div>}

        </>
      )}

      {/* The record's three collections, each on the one list block (#3278): header with count,
          Export & import and New; search, + Add filter, Group, Columns and "Showing n of N"; the table
          with its own sort and pager. */}
      {knownTab === 'contacts' && (
        <CompanyContactsList
          query={contactsInCompany}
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
        />
      )}

      {knownTab === 'projects' && <CompanyProjectsList query={projectsOfCompany} />}

      {knownTab === 'procurement' && <CompanyProcurementList query={procurementOfCompany} />}

      </div>

      </RecordStack>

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
          // The form shows the reason (#3833): classifying here only records the one `save_failed` event.
          onError={(err) => { classifyMutationError(err); }}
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
          onUpdate={async (id, input, segment, opened) => {
            await update.mutateAsync({ id, input, opened });
            try {
              await setProjectNumberSegment.mutateAsync({ id, segment });
            } catch (segmentSaveError) {
              // The company row is already saved — the shared form states the partial truth.
              return { segmentSaveError };
            }
            toast(t('companyDetail.toast.updated', 'Company updated'), input.name, 'success');
            setEditOpen(false);
          }}
          // The form shows the reason (#3833): classifying here only records the one `save_failed` event.
          onError={(err) => { classifyMutationError(err); }}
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
      <UnsavedChangesDialog
        open={pendingLeave !== null}
        onDiscard={() => { setPendingLeave(null); pendingLeave?.(); }}
        onKeepEditing={() => setPendingLeave(null)}
      />
    </RecordShell>
  );
};

export default CompanyDetail;
