import { safeTrack, trackJobStarted } from '@/src/lib/analytics';
import { AttentionRow } from '@/src/components/blocks/AttentionRow';
import { parsePageParam } from '@/src/hooks/usePageParam';
import { AutoPagedDataTable as DataTable } from '@/src/components/templates/table/AutoPagedDataTable';
import { salesInvoiceColumns } from './sales-invoices/salesInvoiceColumns';
import { SalesInvoiceDetail } from './sales-invoices/SalesInvoiceDetail';
import { SalesInvoiceDialogs } from './sales-invoices/SalesInvoiceDialogs';
import { useSalesInvoiceActions } from './sales-invoices/useSalesInvoiceActions';
import { SalesInvoiceFormModal } from './sales-invoices/SalesInvoiceFormModal';
import SalesInvoicesFilters from './sales-invoices/SalesInvoicesFilters';
import SalesInvoicePanelDrawer from './sales-invoices/SalesInvoicePanelDrawer';
import { createInvoiceReceiptGate, createInvoiceStatus } from './sales-invoices/salesInvoiceStatus';
import { buildInvoiceRowMenu } from './sales-invoices/salesInvoiceRowMenu';
import React, { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { TaxBasisLabel } from '@/src/components/blocks/figures';
import { useUrlFilters } from '@/src/hooks/useUrlFilters';
import { ListPage } from '@/src/components/templates/ListPage';
import { Button } from '@/src/components/blocks/ActionButton';
import { Icon } from '@/src/components/blocks/Icon';
import { useToast } from '@/src/components/blocks/Toast';
import { ListState } from '@/src/components/blocks/ListState';
import { useListStateCopy } from '@/src/components/blocks/useListStateCopy';
import { EfakturModal } from '@/src/components/EfakturModal';
import { issuedWithinMonthWindow, monthWindowFromParams } from '@/src/lib/finance/invoicePeriod';
import { useLocation, useNavigate, useParams, useSearchParams } from 'react-router';
import { ExportButton } from '@/src/components/export';
import { salesInvoiceQuery } from '@/src/lib/routeQueries/recordDetails';
import { usePermission } from '@/src/auth/usePermission';
import { useOrgCurrency } from '@/src/hooks/useOrgCurrency';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { useAssignInvoiceProject, useSalesInvoices, useIncomingPayments } from '@/src/hooks/useRevenue';
import { useClientCompanyOptions, useInvoiceProjectOptions } from '@/src/hooks/useFkOptions';
import { useProjects } from '@/src/hooks/useProjects';
import { projectQuery } from '@/src/lib/routeQueries/useProjects';
import { useAssignableProfiles } from '@/src/hooks/useTasks';
import { InvoiceProjectModal } from '@/src/components/InvoiceProjectModal';
import { canAttributeInvoice } from '@/src/lib/invoiceProjectAssignment';
import { useRecordContext } from '@/src/hooks/useRecordContext';
import { listReturnFocusElement, useListReturn } from '@/src/hooks/useListReturn';
import { listReturnNavigation, listScrollRestorePending, readListReturnContext } from '@/src/lib/listReturnContext';
import { trackFilterApplied } from '@/src/lib/analytics';
import { formatTileMoney } from '@/src/lib/format';
import type { SalesInvoiceRow } from '@/src/lib/db/revenue';
import { clientInvoiceOverdueDays } from '@/src/lib/repositories/revenueDisplay';
import { useAuth } from '@/src/auth/useAuth';
import { useRevenueMode } from '@/src/hooks/useRevenueMode';
import { invoiceNumber } from '@/src/lib/revenue/nativeInvoice';
import { useInvoicePdfDownload } from '@/src/hooks/useInvoicePdfDownload';
import { useFxOrgDay } from '@/src/hooks/useFxOrgDay';
import { BulkBar } from '@/src/components/finance/receivables/BulkBar';
import { useIsDesktop } from '@/src/hooks/useIsDesktop';
import { isTaxTreatment } from '@/src/lib/taxTreatment';
import { odooOwnsRevenueTier } from '@/src/lib/adapterSeam/odoo/ownership';
import { useExternalDomainOwnership } from '@/src/hooks/useExternalDomainOwnership';
import { useOdooRevenueCommandsForInvoices } from '@/src/hooks/useOdooRevenue';
import { useOdooUnreachable } from '@/src/hooks/useOdooPurchase';

import { ERP_STATUS_FILTERS, NATIVE_STATUS_FILTERS, matchesStatus, salesInvoiceStatusLabel, type StatusFilter } from './sales-invoices/salesInvoiceListModel';
import { ListFilterChips, type ListFilterDef } from '@/pages/lists/ListFilterChips';
import { FLUSH_TOOLBAR } from '@/pages/finance/receivables/ReceivablesLayout';
import { InvoiceQueueGrid, QueueClientCell, type QueueColumn, type QueueGroup } from '@/pages/finance/receivables/InvoiceQueueGrid';

import {
  cycleSort,
  sortTableRows,
  useColumnVisibility,
  type SortState,
  MenuButton,
} from '@/src/components/templates/table';
type InvoiceGroupMode = 'none' | 'client' | 'project' | 'step';

interface SalesInvoicesProps {
  embedded?: boolean;
  /** The page's other create action; on a phone it sits in the toolbar ⋯ menu. */
  secondaryAction?: { label: string; onSelect: () => void };
  onRecordPayment?: (invoice: SalesInvoiceRow) => void;
}

/** Stable empty default: a fresh `[]` each render rebuilt invoiceStatus + columns while a query was pending. */
const NONE: never[] = [];

const SalesInvoices: React.FC<SalesInvoicesProps> = ({ embedded = false, onRecordPayment, secondaryAction: _secondaryAction }) => {
  const { t } = useTranslation();
  const copy = useListStateCopy();
  const may = usePermission();
  const { realRole } = useEffectiveRole();
  const navigate = useNavigate();
  const location = useLocation();
  const { currentUser } = useAuth();
  const { toast } = useToast();
  // A record address reads its one invoice by id (below); it uses the list only when the list is already loaded.
  const { invoiceId } = useParams<{ invoiceId: string }>();
  const { data, isPending: listPending, fetchStatus: listFetchStatus, isError, refetch } = useSalesInvoices(undefined, { enabled: !invoiceId });
  const isPending = listPending && listFetchStatus !== 'idle';
  const mode = useRevenueMode();
  const ownership = useExternalDomainOwnership().data ?? NONE;
  const odoo = ownership.some((row) => row.domain === 'revenue' && odooOwnsRevenueTier(row.externalTier));
  const odooUnreachable = useOdooUnreachable(odoo).unreachable;
  const odooOffline = odoo && odooUnreachable;
  const odooCommands = useOdooRevenueCommandsForInvoices(invoiceId ? [invoiceId] : (data ?? []).map((invoice) => invoice.id), odoo);
  const { data: paymentRows = NONE } = useIncomingPayments(undefined, embedded || mode === 'erp');
  // The people list only names authors in the invoice rows: one invoice record never shows it.
  const { data: profileRows = NONE } = useAssignableProfiles({ enabled: !invoiceId });
  const profilesById = useMemo(() => new Map(profileRows.map((profile) => [profile.id, profile])), [profileRows]);
  const { day: organizationToday, isError: orgDayError, retry: retryOrgDay } = useFxOrgDay(true);
  const orgCurrency = useOrgCurrency();
  const actions = useSalesInvoiceActions();
  const { create, setReceivedDate, setEfaktur, submitInvoice, pendingPush, cancelTarget, setCancelTarget, submitTarget, setSubmitTarget, receiptTarget, setReceiptTarget, efakturTarget, setEfakturTarget, projectTarget, setProjectTarget } = actions;
  React.useEffect(() => { if (efakturTarget) safeTrack(() => trackJobStarted('AR-3')); }, [efakturTarget]);
  const pdfDownload = useInvoicePdfDownload();
  // #784: undefined while ownership loads — the page waits rather than flash the wrong mode's copy and actions.
  const native = mode === 'native';
  const statusFilters = native ? NATIVE_STATUS_FILTERS : ERP_STATUS_FILTERS;
  const recordContext = useRecordContext('/sales-invoices', invoiceId);
  const listReturn = useListReturn({ list: 'receivables', contentReady: !invoiceId && !isPending && !isError && Boolean(data) && mode !== undefined });
  const [searchParams, setSearchParams] = useSearchParams();
  const [queuePageSize, setQueuePageSize] = useState(50);
  // The client list names a customer filter and checks a create-for-project link; the create form reads its own.
  const customerOptionsQuery = useClientCompanyOptions(Boolean(searchParams.get('customer')) || (searchParams.get('create') === '1' && Boolean(searchParams.get('project'))));
  // One invoice record names its single project by id (below); only the list and its forms read every project.
  const projectOptionsQuery = useInvoiceProjectOptions({ enabled: !invoiceId });
  const projectOptions = projectOptionsQuery.data;
  const projectOptionsById = useMemo(() => new Map((projectOptions ?? []).map((option) => [option.value, option])), [projectOptions]);
  const projectsQuery = useProjects({ enabled: embedded });
  const projectsById = useMemo(() => new Map((projectsQuery.data ?? []).map((project) => [project.id, project])), [projectsQuery.data]);
  const refetchProjectOptions = projectOptionsQuery.refetch;
  const assignProject = useAssignInvoiceProject();
  const loadProjectOptions = useCallback(async () => {
    const result = await refetchProjectOptions();
    if (result.error) throw result.error;
    return result.data ?? [];
  }, [refetchProjectOptions]);
  const refetchCustomerOptions = customerOptionsQuery.refetch;

  const canView = may('view', 'salesInvoice');
  const canCreate = may('create', 'salesInvoice');
  const canCancel = may('transition', 'salesInvoice');
  const canRecordReceipt = may('record_received_date', 'salesInvoice');
  const canRecordEfaktur = may('record_efaktur', 'salesInvoice');
  // One permission oracle for both the row-menu action and its View-modal continuation. The RPC
  // applies the same append-only author-set SoD rule; read-only users may still open invoice details.
  const canApproveDraft = useCallback((inv: SalesInvoiceRow) =>
    inv.status === 'Draft'
    && may('submit_sales_invoice', 'salesInvoice', {
      currentUserId: currentUser?.id,
      record: { author_id: inv.author_user_id, author_ids: inv.author_user_ids },
    }), [currentUser?.id, may]);
  // Memoised so the columns below can depend on them (#2102): the table's row memo keys on the
  // columns array's identity, and an unstable callback would rebuild it on every render.
  const receiptAwaitingOdooForInvoice = useMemo(() => createInvoiceReceiptGate(paymentRows), [paymentRows]);
  const odooCommandsData = odooCommands.data;
  const invoiceStatus = useMemo(() => createInvoiceStatus({
    t,
    canApproveDraft,
    receiptAwaitingOdooForInvoice,
    odoo,
    odooOffline,
    organizationToday,
    odooCommandsData,
  }), [t, canApproveDraft, receiptAwaitingOdooForInvoice, odoo, odooOffline, organizationToday, odooCommandsData]);

  const all = useMemo(() => data ?? [], [data]);

  // Search and status live in the list URL so a record address can retain and restore the exact context.
  const urlFilters = useUrlFilters(['q', 'status', 'attribution']);
  const search = urlFilters.values.q;
  const [searchResetKey, resetSearchBox] = useReducer((n: number) => n + 1, 0);
  const clearFilters = () => { resetSearchBox(); urlFilters.clear(); };
  const requestedCustomerId = searchParams.get('customer');
  const selectedCustomer = requestedCustomerId
    ? customerOptionsQuery.data?.find((option) => option.value === requestedCustomerId) ?? null
    : null;
  const requestedStatus = urlFilters.values.status;
  const statusFilter: StatusFilter = requestedStatus && statusFilters.includes(requestedStatus as StatusFilter)
    ? requestedStatus as StatusFilter
    : 'All';
  useEffect(() => {
    if (mode === undefined) return;
    const requested = searchParams.get('status');
    if (requested === null || (requested !== 'All' && statusFilters.includes(requested as StatusFilter))) return;
    urlFilters.setFilter('status', '', { replace: true });
  }, [mode, searchParams, statusFilters, urlFilters]);
  // The record is read by id (the list also leaves out a PMO copy that counts through its ERP invoice, ECA-5); a row of a
  // list already loaded shows while that read is in flight (#2197 A4).
  const listedTarget = invoiceId ? all.find((inv) => inv.id === invoiceId) : undefined;
  const unlisted = useQuery({
    ...salesInvoiceQuery(currentUser?.org_id, invoiceId),
    enabled: Boolean(invoiceId && currentUser?.org_id),
    retry: false,
  });
  const recordProjectId = invoiceId ? (unlisted.isSuccess ? unlisted.data?.project_id : listedTarget?.project_id) ?? undefined : undefined;
  const recordProject = useQuery({ ...projectQuery(currentUser?.org_id, recordProjectId), staleTime: 60_000 });
  // The project's contractual name: from the loaded options, or on a record address from the one project read by id.
  const contractualProjectName = (projectId: string | null | undefined) =>
    projectOptionsById.get(projectId ?? '')?.contractualName ?? (invoiceId && projectId && projectId === recordProjectId ? recordProject.data?.name : undefined);
  const projectOptionsPending = invoiceId ? recordProject.isPending && recordProject.fetchStatus !== 'idle' : projectOptionsQuery.isPending;
  const invoiceDisplayLabel = (inv: SalesInvoiceRow) => {
    if (inv.si_number) return inv.si_number;
    const project = contractualProjectName(inv.project_id);
    const context = project || inv.customer_name || t('financeCopy.unnamedInvoice', 'invoice');
    return t('financeCopy.draftInvoiceForProject', 'Draft invoice · {{project}}', { project: context });
  };
  const viewTarget = invoiceId ? (unlisted.isSuccess ? unlisted.data : listedTarget ?? null) : null;
  const invoiceRecordLabel = viewTarget ? invoiceNumber(viewTarget) ?? invoiceDisplayLabel(viewTarget) : null;
  const leavingRecordRef = useRef(false);
  const browserPathMatchedRef = useRef(false);
  useEffect(() => {
    leavingRecordRef.current = false;
    browserPathMatchedRef.current = typeof window !== 'undefined' && window.location.pathname === location.pathname;
  }, [invoiceId, location.pathname]);
  const handleBack = useCallback(() => {
    leavingRecordRef.current = true;
    if (readListReturnContext(location.state, 'receivables')) {
      const back = listReturnNavigation(location.state, 'receivables');
      navigate(back.path, { replace: true, state: back.state });
    } else recordContext.closeRecord();
  }, [location.state, navigate, recordContext]);
  useEffect(() => {
    if (!invoiceId || !invoiceRecordLabel || leavingRecordRef.current) return;
    if (browserPathMatchedRef.current && window.location.pathname !== location.pathname) return;
    const state = location.state && typeof location.state === 'object'
      ? location.state as Record<string, unknown>
      : {};
    const existingContext = state.recordContext && typeof state.recordContext === 'object'
      ? state.recordContext as Record<string, unknown>
      : {};
    if (existingContext.recordLabel === invoiceRecordLabel) return;
    navigate(`${location.pathname}${location.search}${location.hash}`, {
      replace: true,
      state: {
        ...state,
        recordContext: { ...existingContext, recordLabel: invoiceRecordLabel },
      },
    });
  }, [invoiceId, invoiceRecordLabel, location.hash, location.pathname, location.search, location.state, navigate]);
  const openInvoiceId = embedded ? searchParams.get('open') : null;
  const panelInvoice = openInvoiceId ? all.find((inv) => inv.id === openInvoiceId) ?? null : null;
  // Browser Back can reopen the panel. No control on this page opened it, so its first close puts the focus on the row.
  const [returnedPanel] = useState(() => ({ id: listScrollRestorePending() ? openInvoiceId : null }));
  const panelFinalFocus = () => {
    const id = returnedPanel.id;
    returnedPanel.id = null;
    return (id && listReturnFocusElement(`receivables:${id}`)) || true;
  };
  const [localSelectedKeys, setLocalSelectedKeys] = useState<Set<string>>(() => new Set());
  const handleSelectionChange = (next: Set<string>) => {
    setLocalSelectedKeys(next);
  };

  const selectedProject = projectOptionsById.get(searchParams.get('project') ?? '') ?? null;
  const requestedGroup = searchParams.get('group');
  // P5: on a phone the status chips become one select, so no chip is clipped at the scroll edge.
  const isDesktop = useIsDesktop();
  // The desktop receivables list opens grouped by next step; a phone keeps its flat card list.
  const queue = embedded && isDesktop;
  // Below this width the card cannot hold the Delivery column: its text moves under the due date.
  const wideTable = useIsDesktop(1440);
  const defaultGroup: InvoiceGroupMode = queue ? 'step' : 'none';
  const groupMode: InvoiceGroupMode = requestedGroup === 'client' || requestedGroup === 'project' || requestedGroup === 'none' || (queue && requestedGroup === 'step') ? requestedGroup : defaultGroup;

  const updateListParam = (key: 'q' | 'status' | 'attribution' | 'project' | 'customer' | 'overdue', value: string) => {
    if (key === 'q') {
      urlFilters.setFilter(key, value, { replace: true });
    } else if (key === 'status') {
      urlFilters.setFilter(key, value === 'All' ? '' : value);
    } else {
      setSearchParams((current) => {
        const next = new URLSearchParams(current);
        if (!value) next.delete(key);
        else next.set(key, value);
        return next;
      }, { replace: true });
    }
  };

  const setQueryValue = (key: string, value: string) => {
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      if (value) next.set(key, value);
      else next.delete(key);
      return next;
    }, { replace: true });
  };
  const openInvoicePanel = (invoice: SalesInvoiceRow) => setQueryValue('open', invoice.id);
  const closeInvoicePanel = () => setQueryValue('open', '');

  const invoiceEfakturContext = (inv: SalesInvoiceRow): React.ReactNode => {
    if (inv.si_number?.trim()) {
      return (
        <p className="min-w-0 break-words font-medium">
          {t('efaktur.issuedSalesInvoice', 'Issued sales invoice number')}: <span className="record-id text-foreground">{inv.si_number}</span>
        </p>
      );
    }
    const project = contractualProjectName(inv.project_id);
    const projectContext = project
      ?? (inv.project_id
        ? projectOptionsPending
          ? t('financeCopy.projectLoading', 'Project details loading')
          : t('financeCopy.projectUnavailable', 'Project details unavailable')
        : t('financeCopy.projectNotRecorded', 'Project not recorded'));
    const customerContext = inv.customer_name?.trim()
      ? inv.customer_name
      : t('financeCopy.customerNotRecorded', 'Customer not recorded');
    return (
      <div className="min-w-0 space-y-0.5 break-words">
        <p className="font-medium">{t('financeCopy.draftInvoice', 'Draft invoice')}</p>
        <p className="text-muted-foreground">{t('financeCopy.project', 'Project')}: {projectContext}</p>
        <p className="text-muted-foreground">{t('financeCopy.customer', 'Customer')}: {customerContext}</p>
      </div>
    );
  };

  const [formTarget, setFormTarget] = useState<{
    initialContext?: { projectId: string; customerId: string };
  } | null>(null);
  const [contextError, setContextError] = useState<'options' | 'invalid' | null>(null);
  const createRequested = searchParams.get('create') === '1';
  const contextualProjectId = searchParams.get('project');

  useEffect(() => {
    if (!createRequested || invoiceId || formTarget || !canCreate || mode === undefined) return;

    const consumeCreateIntent = () => {
      setSearchParams((current) => {
        const next = new URLSearchParams(current);
        next.delete('create');
        return next;
      }, { replace: true });
    };

    // `?create=1` without a project is the existing global create, with no inferred FK values.
    if (!contextualProjectId) {
      setContextError(null);
      setFormTarget({});
      consumeCreateIntent();
      return;
    }

    // Do not turn a still-loading or failed authorized option read into a guessed customer.
    if (projectOptionsQuery.isPending || customerOptionsQuery.isPending) return;
    if (projectOptionsQuery.isError || customerOptionsQuery.isError) {
      setContextError('options');
      return;
    }

    const project = projectOptionsById.get(contextualProjectId);
    const customerId = project?.clientId;
    const customerIsAuthorized = Boolean(customerId && customerOptionsQuery.data?.some((option) => option.value === customerId));
    if (!project || project.archived || !customerId || !customerIsAuthorized) {
      setContextError('invalid');
      consumeCreateIntent();
      return;
    }

    setContextError(null);
    setFormTarget({ initialContext: { projectId: project.value, customerId } });
    consumeCreateIntent();
  }, [
    canCreate,
    contextualProjectId,
    createRequested,
    customerOptionsQuery.data,
    customerOptionsQuery.isError,
    customerOptionsQuery.isPending,
    formTarget,
    invoiceId,
    mode,
    projectOptionsById,
    projectOptionsQuery.isError,
    projectOptionsQuery.isPending,
    setSearchParams,
  ]);

  const openNewInvoice = () => {
    setContextError(null);
    setFormTarget({});
  };
  // #2197 A4: the action waits on the revenue mode (it reads `native`); the record itself does not.
  const recordActionPending = !odooOffline && viewTarget && mode === undefined
    && (viewTarget.status === 'Draft' || viewTarget.status === 'Submitted' || viewTarget.status === 'Unpaid');
  const recordPrimaryAction = recordActionPending
    ? { pending: true as const }
    : !odooOffline && viewTarget && mode !== undefined
    ? canApproveDraft(viewTarget)
      ? { key: 'approve' as const, label: t('finance:receivables.approve', 'Approve'), onClick: () => setSubmitTarget(viewTarget) }
      : (viewTarget.status === 'Submitted' || viewTarget.status === 'Unpaid') && !viewTarget.received_date && canRecordReceipt && !(viewTarget.pmo_native && !native)
        ? { key: 'recordDelivery' as const, label: t('finance:receivables.markReceived', 'Record delivery'), onClick: () => setReceiptTarget(viewTarget) }
        : (viewTarget.status === 'Submitted' || viewTarget.status === 'Unpaid') && (viewTarget.erp_outstanding_amount ?? 0) > 0 && may('create', 'incomingPayment')
          ? {
            key: 'recordPayment' as const,
            label: t('finance:receivables.recordPayment', 'Record payment'),
            onClick: () => {
              leavingRecordRef.current = true;
              navigate(`/finance/receivables?view=payments&invoice=${encodeURIComponent(viewTarget.id)}&create=1`);
            },
          }
          : null
    : null;

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    // #1461: a dashboard 'Invoiced · excl. tax' drill carries its window (`from`/`to` month
    // tokens). The list then shows exactly the issued, non-cancelled invoices dated in that
    // window — the records the management-pack figure sums.
    const periodWindow = monthWindowFromParams(searchParams.get('from'), searchParams.get('to'));
    return all
      .filter((inv) => searchParams.get('attribution') !== 'unassigned' || inv.project_id === null)
      .filter((inv) => matchesStatus(inv, statusFilter))
      .filter((inv) => (periodWindow ? issuedWithinMonthWindow(inv, periodWindow) : true))
      .filter((inv) => !searchParams.get('project') || inv.project_id === searchParams.get('project'))
      .filter((inv) => !searchParams.get('customer') || inv.customer_id === searchParams.get('customer'))
      .filter((inv) => {
        const todo = searchParams.get('todo');
        if (todo === 'approve') return canApproveDraft(inv);
        if (todo === 'second') return inv.status === 'Draft' && (inv.author_user_id === currentUser?.id || inv.author_user_ids.includes(currentUser?.id ?? ''));
        if (todo === 'send') return inv.status !== 'Draft' && inv.status !== 'Cancelled' && inv.status !== 'Paid' && !inv.received_date;
        return true;
      })
      .filter((inv) => searchParams.get('overdue') !== 'true' || !organizationToday || (
        // #1457: the one shared overdue rule decides the "Overdue only" filter.
        clientInvoiceOverdueDays(inv, organizationToday) !== null
      ))
      .filter((inv) => !q
        || invoiceNumber(inv)?.toLowerCase().includes(q)
        || inv.reference_number?.toLowerCase().includes(q)
        // #781 (AC-FIN-001): the list search also indexes the resolved customer company name.
        || inv.customer_name?.toLowerCase().includes(q)
        // FIN-S1: the project filter control is gone; the project is reachable through search.
        // AC-002 #1325: either the short label or the contractual title finds the invoice.
        || [projectOptionsById.get(inv.project_id ?? '')].some((o) => o && (o.label.toLowerCase().includes(q) || o.contractualName?.toLowerCase().includes(q))));
  }, [all, canApproveDraft, currentUser?.id, search, organizationToday, projectOptionsById, searchParams, statusFilter]);

  // The oldest overdue invoice comes first in every view (DS-7); the rest keep the server's order.
  const sortedInvoicesBase = useMemo(() => filtered
    // #1457: the one shared overdue rule also provides the oldest-first sort age.
    .map((invoice, index) => ({ invoice, index, age: Math.max(0, clientInvoiceOverdueDays(invoice, organizationToday) ?? 0) }))
    .sort((a, b) => b.age - a.age || a.index - b.index)
    .map(({ invoice }) => invoice), [filtered, organizationToday]);
  // C6: the Amount header states the basis most listed amounts share, once; only rows on another basis carry their own.
  const sharedTaxBasis = useMemo(() => {
    if (!embedded) return null;
    const counts = new Map<string, number>();
    for (const inv of sortedInvoicesBase) {
      if (inv.amount == null || !isTaxTreatment(inv.tax_treatment)) continue;
      counts.set(inv.tax_treatment, (counts.get(inv.tax_treatment) ?? 0) + 1);
    }
    const [majority] = [...counts.entries()].sort((left, right) => right[1] - left[1]);
    return majority && isTaxTreatment(majority[0]) ? majority[0] : null;
  }, [embedded, sortedInvoicesBase]);

  // ONE memo unit (#2102): a toast, a menu open or an unrelated re-render must not rebuild the
  // columns; every input that changes what a cell paints is a dependency. Above the early
  // returns so the hook order is stable.
  const { projectLabelOf, projectManagerNameOf, deliveryLabelOf, displayColumns, exportColumns, mobileCardDetails } = useMemo(
    () => salesInvoiceColumns({ t, all, embedded, native, actionsPending: mode === undefined, location, orgCurrency, sharedTaxBasis, projectOptionsById, projectsById, profilesById, invoiceStatus }),
    [t, all, embedded, native, mode, location, orgCurrency, sharedTaxBasis, projectOptionsById, projectsById, profilesById, invoiceStatus],
  );
  const columnVisibility = useColumnVisibility('sales-invoices-list', displayColumns, currentUser?.id);
  const [sort, setSort] = useState<SortState | undefined>(undefined);
  const sortedInvoices = useMemo(
    () => (sort ? sortTableRows(sortedInvoicesBase, displayColumns, sort) : sortedInvoicesBase),
    [sortedInvoicesBase, displayColumns, sort],
  );

  const invoiceFilterDefs = useMemo<ListFilterDef[]>(() => {
    const customerMap = new Map<string, string>();
    for (const opt of customerOptionsQuery.data ?? []) customerMap.set(opt.value, opt.label);
    for (const inv of all) {
      if (inv.customer_id && inv.customer_name && !customerMap.has(inv.customer_id)) {
        customerMap.set(inv.customer_id, inv.customer_name);
      }
    }
    const customerOpts = [...customerMap.entries()]
      .map(([value, label]) => ({ value, label }))
      .sort((a, b) => a.label.localeCompare(b.label));
    const projectOpts = (projectOptions ?? []).map((o) => ({ value: o.value, label: o.label }));
    return [
      { key: 'customer', label: t('financeCopy.customer', 'Customer'), kind: 'select', options: customerOpts },
      { key: 'project', label: t('financeCopy.project', 'Project'), kind: 'select', options: projectOpts },
      {
        key: 'overdue',
        label: t('uxs05.overdueOnly', 'Overdue only'),
        kind: 'select',
        options: [{ value: 'true', label: t('uxs05.overdueOnly', 'Overdue only') }],
      },
      {
        key: 'attribution',
        label: t('finance:invoiceProject.attribution', 'Project attribution'),
        kind: 'select',
        options: [{ value: 'unassigned', label: t('invoiceProject.unassignedFilter', 'Unassigned invoices') }],
      },
    ];
  }, [all, customerOptionsQuery.data, projectOptions, t]);

  // #2197 A3: the rows gate on the invoice read alone; the revenue mode only holds the action cells (`actionsPending`).
  const state: 'loading' | 'empty' | 'error' | undefined = isPending
    ? 'loading'
    : isError || !data
      ? 'error'
      : all.length === 0
        ? 'empty'
        : undefined;

  if (!canView && !embedded) {
    return (
      <div className="flex h-[calc(100dvh-var(--header-h))] items-center justify-center px-4">
        <div className="text-center">
          <h1 className="text-heading font-semibold">{t('financeCopy.youDonTHaveAccessToSalesInvoices', "You don't have access to Sales Invoices")}</h1>
          <p className="mt-2 text-muted-foreground">
            {t('financeCopy.theSalesInvoicesDirectoryIsAvailableToFinanceProjectManagersAndExecutives', "The sales invoices directory is available to Finance, Project Managers, and Executives.")}</p>
          <Button variant="outline" onClick={() => navigate('/')} className="mt-4">
            <Icon name="back" className="size-4 mr-2" />
            {t('financeCopy.backToDashboard', "Back to dashboard")}</Button>
        </div>
      </div>
    );
  }

  if (invoiceId) {
    return <SalesInvoiceDetail viewTarget={viewTarget} routeInvoiceId={canView ? invoiceId : null} isPending={!viewTarget && !unlisted.isError && unlisted.isPending && unlisted.fetchStatus !== 'idle'} isError={!viewTarget && unlisted.isError} data={unlisted.isSuccess ? NONE : data} organizationToday={organizationToday} onBack={handleBack} refetch={() => { void unlisted.refetch(); }} recordPrimaryAction={recordPrimaryAction} invoiceDisplayLabel={invoiceDisplayLabel} projectName={viewTarget ? contractualProjectName(viewTarget.project_id) ?? null : null} receiptAwaitingOdoo={viewTarget ? receiptAwaitingOdooForInvoice(viewTarget) : false} odoo={odoo} may={may} pdfDownload={pdfDownload} dialogs={<SalesInvoiceDialogs actions={actions} submitFallback={invoiceDisplayLabel} />} />;
  }

  const groupRowsBy = groupMode === 'client'
    ? (inv: SalesInvoiceRow) => inv.customer_name ?? t('finance:receivables.clientUnavailable', 'Client not recorded')
    : groupMode === 'project'
      ? (inv: SalesInvoiceRow) => projectLabelOf(inv) ?? t('finance:receivables.projectUnassigned', 'Unassigned project')
      : undefined;
  const groupBalance = (_label: string, groupInvoices: SalesInvoiceRow[]) => {
    const balances = new Map<string, number>();
    for (const invoice of groupInvoices) {
      if ((invoice.status === 'Submitted' || invoice.status === 'Unpaid') && invoice.erp_outstanding_amount != null) {
        balances.set(invoice.currency, (balances.get(invoice.currency) ?? 0) + Math.round(invoice.erp_outstanding_amount * 100));
      }
    }
    // The group figure reads like the page's tiles: whole units, with the currency named for a foreign one.
    const amounts = Array.from(balances, ([currency, cents]) =>
      formatTileMoney(cents / 100, currency, { code: currency !== orgCurrency }))
      .filter((amount): amount is string => amount !== null);
    return amounts.length
      ? <span className="text-control font-medium tabular text-muted-foreground">{t('finance:receivables.openBalance', 'Open balance {{amount}}', { amount: amounts.join(' · ') })}</span>
      : null;
  };

  /** Open the full page. `returnPath` is the list address its own Back goes to. */
  const openInvoiceRecord = (id: string, returnPath = `${location.pathname}${location.search}`) => {
    const { search: returnSearch, searchParams: returnParams } = new URL(returnPath, window.location.origin);
    const recordPath = `/sales-invoices/${encodeURIComponent(id)}`;
    const state = { recordContext: { listPath: `${returnPath}${location.hash}` } };
    const opened = listReturn.openRecord(`${recordPath}${returnSearch}`, 'receivables', {
      returnPath, state, focusTarget: returnParams.has('open') ? undefined : `receivables:${id}`,
    });
    if (!opened) navigate(`${recordPath}${returnSearch}`, { state });
  };
  /** Marks a row's name, inside its open button, as the place the focus returns to. */
  const returnMark = (invoice: SalesInvoiceRow, content: React.ReactNode) => <span className="contents" data-list-return-focus={`receivables:${invoice.id}`}>{content}</span>;

  const builtRowMenu = buildInvoiceRowMenu({
    t, may, pdfDownload, native, odooOffline: Boolean(odooOffline), canCancel, canCancelIssued: may('approve', 'salesInvoice'), canRecordReceipt, canRecordEfaktur,
    canApproveDraft, openRecord: (id) => openInvoiceRecord(id), setProjectTarget, setReceiptTarget, setEfakturTarget, setCancelTarget, setSubmitTarget,
  });

  // While the revenue mode is unknown the action cells hold their slot as one disabled entry.
  const rowMenu = mode === undefined
    ? () => [{ label: t('ui.listState.loading', 'Loading…'), onClick: () => undefined, disabled: true }]
    : builtRowMenu;
  const toolbarPending = state === 'loading' || mode === undefined;

  const panelPayments = panelInvoice
    ? paymentRows.filter((payment) => (!payment.pmo_native && payment.sales_invoice_id === panelInvoice.id)
      || Boolean(payment.allocation_details?.some((allocation) => allocation.invoice_id === panelInvoice.id))
      // #1415: a PMO receipt reaches an invoice through its live allocations, never through its own invoice pointer.
      || Boolean(payment.allocations?.some((allocation) => allocation.sales_invoice_id === panelInvoice.id)))
    : [];
  // One rule names an invoice's next step: the drawer's main button and the row's button both read it.
  const nextStepFor = (invoice: SalesInvoiceRow) => odooOffline
    ? null
    : canApproveDraft(invoice)
      ? { label: t('finance:receivables.approve', 'Approve'), onClick: () => setSubmitTarget(invoice) }
      : (invoice.status === 'Submitted' || invoice.status === 'Unpaid') && !invoice.received_date && canRecordReceipt && !(invoice.pmo_native && !native)
        ? { label: t('finance:receivables.markReceived', 'Record delivery'), onClick: () => setReceiptTarget(invoice) }
        : (invoice.status === 'Submitted' || invoice.status === 'Unpaid') && (invoice.erp_outstanding_amount ?? 0) > 0 && may('create', 'incomingPayment')
          ? { label: t('finance:receivables.recordPayment', 'Record payment'), onClick: () => onRecordPayment?.(invoice) }
          : null;
  const panelPrimary = panelInvoice ? nextStepFor(panelInvoice) : null;
  const openFullInvoice = () => {
    if (!panelInvoice) return;
    const query = new URLSearchParams(searchParams);
    query.delete('open');
    const queryString = query.toString();
    openInvoiceRecord(panelInvoice.id, `${location.pathname}${queryString ? `?${queryString}` : ''}`);
  };

  const filtersNode = (
          <div className="flex min-w-0 flex-wrap items-center gap-2" aria-busy={toolbarPending ? 'true' : undefined}>
          <ListFilterChips
            defs={invoiceFilterDefs}
            values={{
              customer: requestedCustomerId ?? '',
              project: contextualProjectId ?? '',
              overdue: searchParams.get('overdue') === 'true' ? 'true' : '',
              attribution: searchParams.get('attribution') === 'unassigned' ? 'unassigned' : '',
            }}
            onChange={(next) => setSearchParams((current) => {
              const updated = new URLSearchParams(current);
              for (const key of ['customer', 'project', 'overdue', 'attribution'] as const) {
                if (next[key]) updated.set(key, next[key]);
                else updated.delete(key);
              }
              return updated;
            }, { replace: true })}
            testId="sales-invoices-filters"
          />
          <SalesInvoicesFilters
            embedded={embedded}
            hideSearchStatus
            isDesktop={isDesktop}
            statusFilters={statusFilters}
            statusPending={mode === undefined}
            statusFilter={statusFilter}
            onStatusChange={(v) => {
              updateListParam('status', v);
              trackFilterApplied('status', statusFilters.length, 'salesInvoices');
            }}
            search={search}
            onSearchChange={(v) => updateListParam('q', v)}
            onClearFilters={clearFilters}
            shownCount={filtered.length}
            totalCount={all.length}
            requestedCustomerId={requestedCustomerId}
            selectedCustomerLabel={selectedCustomer?.label ?? null}
            customerOptionsPending={customerOptionsQuery.isPending}
            onClearCustomer={() => updateListParam('customer', '')}
            contextualProjectId={contextualProjectId}
            selectedProjectLabel={selectedProject?.label ?? null}
            onClearProject={() => updateListParam('project', '')}
            overdueActive={searchParams.get('overdue') === 'true'}
            organizationToday={organizationToday}
            onToggleOverdue={() => updateListParam('overdue', searchParams.get('overdue') === 'true' ? '' : 'true')}
            groupMode={groupMode}
            onGroupChange={(value) => setQueryValue('group', value === defaultGroup ? '' : value)}
          />
          </div>
        );
  const canExport = state !== 'loading' && !(searchParams.get('overdue') === 'true' && !organizationToday);
  const bulkExportNode = embedded && localSelectedKeys.size > 0 ? (
    <BulkBar count={localSelectedKeys.size} onClear={() => handleSelectionChange(new Set())}>
      <ExportButton
        rows={all.filter((invoice) => localSelectedKeys.has(invoice.id))}
        columns={exportColumns}
        entity="Sales Invoices"
        label={t('finance:bulk.exportSelected', 'Export selected')}
      />
    </BulkBar>
  ) : undefined;

  // The desktop receivables grid: the same rows, cells and handlers, laid out on the library grid.
  const queueRows = queue && state === undefined && sortedInvoices.length > 0;
  const queueColumns: QueueColumn<SalesInvoiceRow>[] = !queueRows ? [] : (['client', 'si_number', 'status', 'due_date', ...(wideTable ? ['delivery' as const] : []), 'amount', 'erp_outstanding_amount'] as const)
    .flatMap((key) => displayColumns.filter((column) => column.key === key && !columnVisibility.hiddenColumns.has(key)))
    // A column with nothing to show on any row is left out (the hidden-figures line says why).
    .filter((column) => sortedInvoices.some((invoice) => column.cell(invoice) != null))
    .map((column) => ({
      key: column.key,
      header: column.header,
      label: column.key === 'amount' ? t('financeCopy.amount', 'Amount') : column.key === 'due_date' ? t('finance:receivables.dueShort', 'Due date') : undefined,
      headerNote: column.key === 'amount' && sharedTaxBasis ? <TaxBasisLabel treatment={sharedTaxBasis} showDetails={false} className="whitespace-nowrap! text-xs normal-case tracking-normal" /> : undefined,
      align: column.align,
      // The due date and the delivery text keep their set width: a long delivery text ("Draf oleh …") wraps instead of widening the column.
      kind: column.key === 'si_number' ? 'number' : column.key === 'due_date' || column.key === 'delivery' ? 'text' : column.kind,
      size: ({ client: 170, si_number: 132, status: 144, due_date: 100, delivery: 110, amount: 120, erp_outstanding_amount: 105 } as Record<string, number>)[column.key],
      strong: column.key === 'erp_outstanding_amount',
      cell: column.key === 'due_date'
        ? (invoice: SalesInvoiceRow) => <span className="block whitespace-nowrap">{column.cell(invoice)}{!wideTable && !columnVisibility.hiddenColumns.has('delivery') && <span className="block text-xs text-muted-foreground">{deliveryLabelOf(invoice)}</span>}</span>
        : column.key === 'si_number'
        ? (invoice: SalesInvoiceRow) => <span className={invoiceNumber(invoice) ? 'block whitespace-nowrap [&_*]:whitespace-nowrap [&_*]:break-normal' : 'block [&_*]:break-normal'}>{column.cell(invoice)}</span>
        : column.key === 'client'
        ? (invoice: SalesInvoiceRow) => <QueueClientCell name={invoice.customer_name ?? t('finance:receivables.clientUnavailable', 'Client not recorded')} project={projectLabelOf(invoice) ?? null} manager={projectManagerNameOf(invoice)} />
        : column.cell,
    }))
    .map((column, index) => (index === 0 ? { ...column, cell: (invoice: SalesInvoiceRow) => returnMark(invoice, column.cell(invoice)) } : column));
  const queueGroups: QueueGroup<SalesInvoiceRow>[] = !queueRows ? [] : (() => {
    if (groupMode === 'step') {
      const needs: SalesInvoiceRow[] = [], waiting: SalesInvoiceRow[] = [], closed: SalesInvoiceRow[] = [];
      for (const invoice of sortedInvoices) {
        (nextStepFor(invoice) ? needs : invoice.status === 'Paid' || invoice.status === 'Cancelled' ? closed : waiting).push(invoice);
      }
      return [
        { key: 'needs', label: t('finance:receivables.stepNeedsYou', 'Needs you'), tone: 'amber' as const, rows: needs },
        { key: 'waiting', label: t('finance:receivables.stepWaiting', 'Waiting'), tone: 'violet' as const, rows: waiting },
        { key: 'closed', label: t('finance:receivables.stepClosed', 'Closed'), tone: 'green' as const, rows: closed },
      ].map((group) => ({ ...group, summary: groupBalance(group.label, group.rows) }));
    }
    if (!groupRowsBy) return [{ key: 'all', label: '', tone: 'grey' as const, rows: sortedInvoices }];
    const byLabel = new Map<string, SalesInvoiceRow[]>();
    for (const invoice of sortedInvoices) {
      const label = groupRowsBy(invoice);
      byLabel.set(label, [...(byLabel.get(label) ?? []), invoice]);
    }
    return [...byLabel].map(([label, rows]) => ({ key: label, label, tone: 'grey' as const, rows, summary: groupBalance(label, rows) }));
  })();
  const queueAllRows = queueGroups.flatMap((group) => group.rows);
  const queuePage = Math.min(parsePageParam(searchParams.get('page') ?? ''), Math.max(1, Math.ceil(queueAllRows.length / queuePageSize)));
  const queuePageIds = new Set(queueAllRows.slice((queuePage - 1) * queuePageSize, queuePage * queuePageSize).map((invoice) => invoice.id));
  const queuePageGroups = queueGroups.map((group) => ({ ...group, rows: group.rows.filter((invoice) => queuePageIds.has(invoice.id)) }));
  const setQueuePage = (next: number) => setSearchParams((current) => {
    const updated = new URLSearchParams(current);
    if (next > 1) updated.set('page', String(next)); else updated.delete('page');
    return updated;
  });
  const invoiceName = (inv: SalesInvoiceRow) => invoiceNumber(inv) ?? inv.customer_name ?? invoiceDisplayLabel(inv);

  return (
    <ListPage
      title={invoiceId ? t('shell.nav.invoiceRecord', 'Invoice record') : embedded ? t('finance:area.invoicesList', 'Invoices') : t('financeCopy.salesInvoices', "Sales Invoices")}
      count={!invoiceId && state === undefined ? sortedInvoices.length : undefined}
      toolbarCount={!invoiceId && state === undefined && !embedded ? t('common:ui.listPage.showingOf', 'Showing {{count}} of {{total}}', { count: sortedInvoices.length, total: all.length }) : undefined}
      total={undefined}
      headingLevel={embedded ? 2 : 1}
      banner={odooOffline ? <p role="status" className="mb-3 text-sm text-muted-foreground">{t('finance:odooOutcome.offlineAction', 'Odoo is unavailable. You can still view the last data PMO read; no new changes were sent from this screen.')}</p> : undefined}
      primaryAction={!embedded && mode !== undefined && !createRequested && canCreate ? (
        <Button variant="primary" onClick={openNewInvoice}>
          <Icon name="plus" />
          {t('financeCopy.newInvoice', "New Invoice")}</Button>
      ) : undefined}
      hideHeader={embedded}
      desktopToolbarClassName={queue ? FLUSH_TOOLBAR : undefined}
      viewsOwnRow={queue}
      searchConfig={{
        value: search,
        onChange: (value) => updateListParam('q', value),
        settled: true,
        resetKey: searchResetKey,
        placeholder: t('financeCopy.searchInvoices', 'Search invoices…'),
        ariaLabel: t('financeCopy.searchSalesInvoices', 'Search sales invoices'),
        searchSurface: 'sales-invoices-list',
        module: 'salesInvoices',
        resultCount: filtered.length,
        pending: toolbarPending,
      }}
      viewsConfig={{
        options: statusFilters.map((value) => ({ value, label: salesInvoiceStatusLabel(value, t) })),
        value: statusFilter,
        onChange: (value) => {
          updateListParam('status', value);
          trackFilterApplied('status', statusFilters.length, 'salesInvoices');
        },
        ariaLabel: t('financeCopy.filterByStatus', 'Filter by status'),
        semantics: 'tabs',
        pending: toolbarPending,
        pendingTestId: mode === undefined ? 'status-filters-pending' : undefined,
        // The queue's row holds five more controls; a one-line strip there shrinks the tabs to a cut letter.
        horizontal: !queue,
      }}
      filterBuilder={embedded && !isDesktop ? undefined : filtersNode}
      filterBuilderPending={embedded && !isDesktop ? undefined : toolbarPending}
      // On a phone the filter buttons sit in the toolbar, not behind Options.
      mobilePrimaryFilter={embedded && !isDesktop ? filtersNode : undefined}
      groupConfig={{
        label: t('finance:receivables.groupBy', 'Group by'),
        options: [
          ...(queue ? [{ value: 'step' as const, label: wideTable ? t('finance:receivables.groupStep', 'Next step') : t('finance:receivables.groupStepShort', 'Next step') }] : []),
          { value: 'none', label: t('finance:receivables.groupNone', 'None') },
          { value: 'client', label: t('finance:receivables.groupClient', 'Client') },
          { value: 'project', label: t('finance:receivables.groupProject', 'Project') },
        ],
        value: groupMode,
        onChange: (value) => setQueryValue('group', value === defaultGroup ? '' : value),
        pending: toolbarPending,
      }}
      columnsConfig={{ ...columnVisibility.columnsConfig, pending: toolbarPending }}
      showing={{ shown: sortedInvoices.length, total: all.length }}
      pagination={queueRows ? { page: queuePage, pageSize: queuePageSize, onPageChange: setQueuePage, onPageSizeChange: (size) => { setQueuePageSize(size); setQueuePage(1); } } : undefined}
      paginationTotal={queueRows ? queueAllRows.length : undefined}
      paginationShown={queueRows ? queuePageIds.size : undefined}
      bulkBar={bulkExportNode}
      exportImport={canExport ? {
        content: <ExportButton rows={sortedInvoices} columns={exportColumns} entity="Sales Invoices" />,
      } : undefined}
    >
      {/* Body */}
      {contextError && (
        <AttentionRow role="alert" className="mb-3 gap-3 text-sm">
          <p className="text-muted-foreground">
            {contextError === 'options'
              ? t('uxs15.contextOptionsUnavailable', 'Project and customer options could not be loaded. Retry to confirm the invoice context.')
              : t('uxs15.contextInvalid', 'This project or its customer is no longer available. Start a new invoice and choose from the current options.')}
          </p>
          {contextError === 'options' && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => { void refetchProjectOptions(); void refetchCustomerOptions(); }}
            >
              {t('uxs15.retryContext', 'Retry context')}
            </Button>
          )}
        </AttentionRow>
      )}
      {search.trim() && projectOptionsQuery.isPending && <p role="status" className="text-sm text-muted-foreground">{t('finance:receivables.projectSearchLoading', 'Loading projects for search…')}</p>}
      {searchParams.get('overdue') === 'true' && !organizationToday && !orgDayError && <p role="status" className="text-sm text-muted-foreground">{t('finance:receivables.businessDayLoading', 'Loading the business day; overdue results cannot be calculated yet.')}</p>}
      {projectOptionsQuery.isError && <div role="alert" className="flex items-center gap-3 text-sm">{t('finance:receivables.projectSearchUnavailable', 'Project search is unavailable.')} <Button variant="outline" size="sm" onClick={() => void refetchProjectOptions()}>{t('finance:receivables.retryProjects', 'Retry projects')}</Button></div>}
      {orgDayError && <div role="alert" className="flex items-center gap-3 text-sm">{t('finance:receivables.businessDayUnavailable', 'Business day unavailable; overdue results cannot be calculated.')} <Button variant="outline" size="sm" onClick={retryOrgDay}>{t('finance:receivables.retryBusinessDay', 'Retry business day')}</Button></div>}
      {searchParams.get('attribution') === 'unassigned' && (
        <div className="mb-3 flex items-center gap-2">
          <span className="rounded-full border border-border bg-secondary px-3 py-1 text-sm">
            {t('invoiceProject.unassignedFilter', 'Unassigned invoices')}
          </span>
          <Button variant="ghost" size="sm" onClick={() => updateListParam('attribution', '')}>
            {t('finance:financeCopy.clearAttribution', 'Clear attribution')}
          </Button>
        </div>
      )}
      {state === 'loading' && (
        <ListState variant="loading" shape="table" columns={6} rows={6} framed />
      )}

      {state === 'error' && (
        <ListState
          variant="error"
          title={t('financeCopy.salesInvoicesLoadFailed', 'Sales invoices could not be loaded.')}
          sub={t('financeCopy.theRequestFailedCheckYourConnectionAndTryAgain', "The request failed. Check your connection and try again.")}
          onRetry={() => refetch()}
        />
      )}

      {state === 'empty' && (
        <ListState
          variant="empty"
          icon="doc"
          title={copy.empty(t('finance:recordPlural', 'invoices'))}
          sub={canCreate ? t('financeCopy.createYourFirstInvoiceToStartBillingClients', 'Use New Invoice to start billing.') : t('uxs26.invoiceEmptyProjectManager', 'Finance manages invoice creation.')}
          stateId="sales-invoices-empty"
          role={realRole ?? undefined}
          module="salesInvoices"
        />
      )}

      {state === undefined && (
        <div data-testid="invoice-list-body" className="contents">
        {queueRows ? <InvoiceQueueGrid<SalesInvoiceRow>
          columns={queueColumns}
          groups={queuePageGroups}
          selectionRows={queueAllRows}
          rowId={(inv) => inv.id}
          rowName={invoiceName}
          onOpen={openInvoicePanel}
          openLabel={(inv) => t('table.openRow', 'Open {{name}}', { name: invoiceName(inv) })}
          selected={localSelectedKeys}
          onSelectedChange={handleSelectionChange}
          selectLabel={(inv) => t('finance:table.selectRow', 'Select {{name}}', { name: invoiceName(inv) })}
          nextStep={(invoice) => nextStepFor(invoice) ?? (invoice.status === 'Paid' || invoice.status === 'Cancelled' ? null : { label: t('finance:receivables.reviewInvoice', 'Review invoice'), onClick: () => openInvoicePanel(invoice) })}
          nextStepHeader={t('finance:receivables.groupStep', 'Next step')}
          rowMenu={(inv) => { const items = rowMenu(inv); return items.length > 0 ? <MenuButton items={items} /> : null; }}
          sort={sort}
          onSortChange={setSort}
        /> : <DataTable<SalesInvoiceRow>
          rows={sortedInvoices}
          columns={displayColumns}
          hiddenColumns={columnVisibility.hiddenColumns}
          sort={sort}
          onSort={(key) => setSort((current) => cycleSort(current, key))}
          onSortChange={setSort}
          rowKey={(inv) => inv.id}
          rowMenu={rowMenu}
          onActivate={embedded ? openInvoicePanel : undefined}
          rowLabel={embedded ? (inv) => t('table.openRow', 'Open {{name}}', { name: invoiceNumber(inv) ?? inv.customer_name ?? invoiceDisplayLabel(inv) }) : undefined}
          mobileCardTitle={embedded ? (inv) => returnMark(inv, <span className="flex min-w-0 flex-col gap-0.5">
            <span className="min-w-0 truncate text-control font-semibold">{inv.customer_name ?? t('finance:receivables.clientUnavailable', 'Client not recorded')}</span>
            <span className="min-w-0 truncate record-id">{invoiceNumber(inv) ?? t('financeCopy.draftInvoiceLabel', 'Draft · {{customer}}', { customer: inv.customer_name ?? '—' })}</span>
          </span>) : undefined}
          mobileCardDetails={embedded ? mobileCardDetails : undefined}
          selection={embedded ? {
            selectedIds: localSelectedKeys,
            onChange: handleSelectionChange,
            selectAllAfterFirst: true,
            rowLabel: (inv) => t('finance:table.selectRow', 'Select {{name}}', { name: invoiceNumber(inv) ?? inv.customer_name ?? invoiceDisplayLabel(inv) }),
          } : undefined}
          groupBy={groupRowsBy}
          groupHeader={embedded && groupRowsBy ? groupBalance : undefined}
          state={sortedInvoices.length === 0 ? 'empty' : undefined}
          recordName={t('finance:recordPlural', 'invoices')}
          filteredEmpty={all.length > 0 ? {
            message: searchParams.get('overdue') === 'true' && !organizationToday ? t('finance:receivables.overdueUnavailable', 'Overdue results are unavailable') : undefined,
            onClearFilters: clearFilters,
          } : undefined}
        tableId="salesinvoices-table" />}
        </div>
      )}

      {/* Create modal */}
      {formTarget && (
        <SalesInvoiceFormModal
          initialContext={formTarget.initialContext}
          pendingPush={pendingPush}
          native={native}
          onClose={() => setFormTarget(null)}
          onCreate={async (input, intent) => {
            await create.mutateAsync({
              customerId: input.customerId,
              projectId: input.projectId,
              items: input.lineItems,
              ...(input.billingKind ? { billingKind: input.billingKind } : {}),
              intent,
            });
            toast(t('financeCopy.invoiceCreated', 'Invoice created'), undefined, 'success');
            setFormTarget(null);
          }}
        />
      )}

      {projectTarget && (
        <InvoiceProjectModal
          invoice={projectTarget}
          projects={projectOptions ?? []}
          loadProjects={loadProjectOptions}
          currentProjectName={projectOptionsById.get(projectTarget.project_id ?? '')?.label ?? null}
          loading={assignProject.isPending}
          projectLocked={!canAttributeInvoice(projectTarget)}
          onClose={() => setProjectTarget(null)}
          onSave={async (projectId, billingKind) => {
            await assignProject.mutateAsync({
              siId: projectTarget.id,
              projectId,
              oldProjectId: projectTarget.project_id,
              billingKind,
            });
          }}
        />
      )}

      {efakturTarget && (
        <EfakturModal
          recordContext={invoiceEfakturContext(efakturTarget)}
          number={efakturTarget.efaktur_number}
          date={efakturTarget.efaktur_date}
          loading={setEfaktur.isPending}
          onClose={() => setEfakturTarget(null)}
          onSave={async ({ efakturNumber, efakturDate }) => {
            await setEfaktur.mutateAsync({ siId: efakturTarget.id, efakturNumber, efakturDate });
            toast(t('efaktur.saved', 'e-Faktur details saved'), efakturTarget.si_number ?? efakturTarget.id, 'success');
            setEfakturTarget(null);
          }}
        />
      )}

      <SalesInvoiceDialogs actions={actions} submitFallback={(invoice) => invoice.id} />

      <SalesInvoicePanelDrawer
        panelInvoice={panelInvoice}
        panelPayments={panelPayments}
        profileRows={profileRows}
        panelPrimary={panelPrimary}
        invoiceStatus={invoiceStatus}
        projectLabelOf={projectLabelOf}
        projectManagerNameOf={projectManagerNameOf}
        deliveryLabelOf={deliveryLabelOf}
        rowMenu={rowMenu}
        odoo={odoo}
        onClose={closeInvoicePanel}
        onOpenFullInvoice={openFullInvoice}
        nestedOpen={Boolean(submitTarget || receiptTarget || formTarget || cancelTarget || projectTarget || efakturTarget)}
        loading={submitInvoice.isPending || setReceivedDate.isPending}
        finalFocus={panelFinalFocus}
      />
    </ListPage>
  );
};

export default SalesInvoices;
