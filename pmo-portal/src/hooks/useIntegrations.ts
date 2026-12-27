import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { repositories } from '@/src/lib/repositories';
import type { IntegrationBinding, ConnectCredential, IntegrationHealth, ExternalTier, ClickUpListItem, LinkInput, UnlinkInput, ProjectBinding } from '@/src/lib/repositories/types';
import { useAuth } from '@/src/auth/useAuth';
import { setProjectBinding } from '@/src/lib/adapterSeam/ownershipCache';
import { integrationBindingsQuery, integrationHealthKey, integrationHealthQuery } from '@/src/lib/routeQueries/adminReads';

/**
 * The single constructor for the org health cache family (AC-IRUX-009).
 * Keys are scoped by the ACTIVE organization and one service tier, so a changed
 * organization receives a distinct key and can never reuse another org's health result. The three
 * integration mutations (connect, disconnect, setCompany) invalidate the org-wide prefix
 * `['integrations', 'health', orgId]`, which reaches every exact key built by this helper.
 */
export function integrationHealthQueryKey(
  orgId: string | undefined,
  tier: ExternalTier,
): readonly ['integrations', 'health', string | undefined, ExternalTier] {
  return integrationHealthKey(orgId, tier);
}

/**
 * Hook for managing integrations (connect/disconnect/status/health).
 * Wraps the IntegrationsRepository with React Query for query/mutation management.
 */
export function useIntegrations({ loadCompanies = true, projectBindingsRequireClickup = false }: {
  loadCompanies?: boolean;
  projectBindingsRequireClickup?: boolean;
} = {}) {
  const { currentUser } = useAuth();
  const orgId = currentUser?.org_id;
  const qc = useQueryClient();

  // Query: list all bindings for the org
  const { data: bindings = [], isPending, isError, isSuccess, error, refetch } = useQuery<IntegrationBinding[]>({
    ...integrationBindingsQuery(orgId),
    enabled: Boolean(orgId),
  });

  // The list, the single-tier binding (useErpnextBinding) and the health family all describe the same connection.
  const invalidateBindingCaches = () => {
    qc.invalidateQueries({ queryKey: ['integrations', 'bindings', orgId] });
    qc.invalidateQueries({ queryKey: ['integrations', 'binding', orgId] });
    qc.invalidateQueries({ queryKey: ['integrations', 'health', orgId] });
  };

  // Mutation: connect
  const connect = useMutation({
    mutationFn: (credential: ConnectCredential) => repositories.integrations.connectIntegration(orgId!, credential),
    onSuccess: (_data, _vars) => {
      invalidateBindingCaches();
    },
  });

  // Mutation: disconnect
  const disconnect = useMutation({
    mutationFn: (tier: ExternalTier) => repositories.integrations.disconnectIntegration(orgId!, tier),
    onSuccess: (_data, _tier) => {
      invalidateBindingCaches();
    },
  });

  // Helper: get binding for a specific tier from cached list
  const getBinding = (tier: ExternalTier): IntegrationBinding | undefined =>
    bindings.find((b) => b.external_tier === tier);

  // Helper: fetch health for a specific tier (direct call, not a hook)
  const getHealth = async (tier: ExternalTier): Promise<IntegrationHealth> => {
    if (!orgId) throw new Error('No orgId available');
    return integrationHealthQuery(orgId, tier).queryFn();
  };

  // Query: list ClickUp lists for the org
  // AC-449-1 (issue #449): gate on the ACTIVE org ClickUp binding — the external-lists edge fn
  // needs the org credential, so invoking it while no binding is active always fails and used
  // to poison every project page's integration card with a transport error. While bindings are
  // still loading the gate is closed; it opens the moment the binding resolves 'active'.
  const { data: clickupLists = [], isPending: isListsPending, isError: isListsError, error: listsError, refetch: refetchLists } = useQuery<ClickUpListItem[]>({
    queryKey: ['integrations', 'clickup-lists', orgId],
    queryFn: () => repositories.integrations.listProjectLists(orgId!),
    enabled: Boolean(orgId) && isSuccess && !isError && getBinding('clickup')?.status === 'active',
  });

  // Query: list ERPNext companies for the org (OD-INT-6)
  // AC-639-1 (issue #639): gate on the ACTIVE org ERPNext binding, mirroring the ClickUp lists
  // query above — the external-companies edge fn needs the org credential, so firing it with no
  // binding always fails: a silent failing invoke (plus retries) on every Administration mount.
  // (Nothing consumes isCompaniesError, so the failure never rendered — it was pure wasted calls.)
  const { data: erpnextCompanies = [], isPending: isCompaniesPending, isError: isCompaniesError, error: companiesError, refetch: refetchCompanies } = useQuery<Array<{ name: string }>>({
    queryKey: ['integrations', 'erpnext-companies', orgId],
    queryFn: () => repositories.integrations.listCompanies(orgId!, 'erpnext'),
    enabled: loadCompanies && Boolean(orgId) && isSuccess && !isError && getBinding('erpnext')?.status === 'active',
  });

  // Mutation: link project
  const linkProject = useMutation({
    mutationFn: (input: LinkInput) => repositories.integrations.linkProject(orgId!, input),
    onSuccess: (_data, input) => {
      if (input.tier === 'clickup') setProjectBinding(input.projectId, true);
      qc.invalidateQueries({ queryKey: ['integrations', 'project-bindings', orgId] });
    },
  });

  // Mutation: unlink project
  const unlinkProject = useMutation({
    mutationFn: (input: UnlinkInput) => repositories.integrations.unlinkProject(orgId!, input),
    onSuccess: (_data, input) => {
      if (input.projectId) setProjectBinding(input.projectId, false);
      qc.invalidateQueries({ queryKey: ['integrations', 'project-bindings', orgId] });
    },
  });

  // Mutation: set ERPNext company (OD-INT-6)
  const setCompany = useMutation({
    mutationFn: (companyId: string) => repositories.integrations.setCompany(orgId!, 'erpnext', companyId),
    onSuccess: () => {
      invalidateBindingCaches();
    },
  });

  // Query: list project bindings for the org
  const { data: projectBindings = [], isPending: isBindingsPending, isError: isBindingsError, error: bindingsError, refetch: refetchBindings } = useQuery<ProjectBinding[]>({
    queryKey: ['integrations', 'project-bindings', orgId],
    queryFn: () => repositories.integrations.listProjectBindings(orgId!),
    enabled: Boolean(orgId) && (!projectBindingsRequireClickup || (isSuccess && !isError && getBinding('clickup')?.status === 'active')),
  });

  return {
    orgId,
    bindings,
    isPending,
    isError,
    isSuccess,
    error,
    refetch,
    connect,
    disconnect,
    getBinding,
    getHealth,
    clickupLists,
    isListsPending,
    isListsError,
    listsError,
    refetchLists,
    linkProject,
    unlinkProject,
    projectBindings,
    isBindingsPending,
    isBindingsError,
    bindingsError,
    refetchBindings,
    // OD-INT-6: ERPNext company selection
    erpnextCompanies,
    isCompaniesPending,
    isCompaniesError,
    companiesError,
    refetchCompanies,
    setCompany,
  };
}
