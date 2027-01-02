import { projectDrawdownQuery } from '@/src/lib/routeQueries/projectArea';
import { projectWorkOrdersQuery, projectWorkOrderNamesQuery } from '@/src/lib/routeQueries/useWorkOrders';
import { allWorkOrdersQuery } from '@/src/lib/routeQueries/useWorkOrderRecord';
export { projectWorkOrdersQuery, type ProjectOrdersViewer } from '@/src/lib/routeQueries/useWorkOrders';
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import {
  repositories,
  type WorkOrderInput,
  type WorkOrderPatch,
  type WorkOrderNameTypeInput,
  type WorkOrderStatus,
  type SetWorkOrderValueInput,
} from '@/src/lib/repositories';
import { useAuth } from '@/src/auth/useAuth';

/**
 * Work-order reads + writes for one project (#566), over the repository seam (ADR-0017).
 * Query keys carry org_id (tenant scope) + project_id, matching `useMilestones`.
 */

/** Every work order on a project, newest first. */

export function useProjectWorkOrders(projectId: string, enabled = true) {
  const query = projectWorkOrdersQuery(useAuth().currentUser, projectId);
  return useQuery({ ...query, enabled: enabled && query.enabled });
}

/** A project's orders as id, number and title only: for a screen that shows an order's number, not its money or status. */
export function useProjectWorkOrderNames(projectId: string, enabled = true) {
  const query = projectWorkOrderNamesQuery(useAuth().currentUser, projectId);
  return useQuery({ ...query, enabled: enabled && query.enabled });
}

/**
 * The project's derived drawdown. Resolves to `null` for a project the caller cannot see — the
 * card renders that as an error state, never as a zero ceiling.
 */
export function useProjectDrawdown(projectId: string) {
  const { currentUser } = useAuth();
  const orgId = currentUser?.org_id;
  return useQuery({
    ...projectDrawdownQuery(orgId, projectId),
    enabled: Boolean(orgId) && Boolean(projectId),
  });
}

interface CreateArgs {
  input: WorkOrderInput;
  /** The Work orders page chooses the project at submit; a project's own tab uses the hook's. */
  projectId?: string;
}
interface UpdateArgs {
  id: string;
  patch: WorkOrderPatch;
}
interface TransitionArgs {
  id: string;
  to: WorkOrderStatus;
  overCommitAck?: boolean;
}

/** Every derived surface that reads a project's work-order allocations or billing facts. */
export function invalidateWorkOrderQueries(qc: QueryClient, orgId: string | undefined, projectId: string) {
  void qc.invalidateQueries({ queryKey: ['work-order-plan-vs-actual', orgId, 'project-table'] });
  void qc.invalidateQueries({ queryKey: ['tasks', orgId, projectId, 'tab'] });
  void qc.invalidateQueries({ queryKey: ['work-orders', orgId, projectId] });
  void qc.invalidateQueries({ queryKey: ['work-orders', orgId, 'home-open'] });
  void qc.invalidateQueries({ queryKey: ['project-drawdown', orgId, projectId] });
  void qc.invalidateQueries({ queryKey: ['work-order-billing', orgId, projectId] });
  void qc.invalidateQueries({ queryKey: ['unbilled-work-orders', orgId] });
  void qc.invalidateQueries({ queryKey: ['project-billing', orgId, projectId] });
  void qc.invalidateQueries({ queryKey: ['work-order-lines', orgId] });
  void qc.invalidateQueries({ queryKey: ['work-order-acceptances', orgId, projectId] });
  void qc.invalidateQueries({ queryKey: ['work-order-acceptances', orgId, 'work-order'] });
  void qc.invalidateQueries({ queryKey: ['work-order', orgId] }); // the work order's own page (#2898: issued or cancelled there)
}

/**
 * The four write paths, each invalidating BOTH the list and the drawdown.
 *
 * ⚑ The drawdown MUST be invalidated by every one of them, including `update` — a body edit does
 * not move money today, but the drawdown card and the list sit on the same screen, and a card that
 * refreshes on three of four writes is the shape that eventually shows a stale committed figure
 * next to a fresh list. The two reads are one view of one fact.
 */
export function useWorkOrderMutations(projectId: string) {
  const qc = useQueryClient();
  const { currentUser } = useAuth();
  const orgId = currentUser?.org_id;

  const invalidate = () => {
    // OD-BILL-1: a status move changes whether a work order can be invoiced.
    // Contract quantities (ADR-0091): ordered/balance facts count Issued and Closed allocations only, and a
    // status move freezes or releases the allocation list and BAST actions.
    invalidateWorkOrderQueries(qc, orgId, projectId);
  };

  const create = useMutation({
    mutationFn: ({ input, projectId: chosen }: CreateArgs) => repositories.workOrder.create(chosen ?? projectId, input),
    onSuccess: (_created, { projectId: chosen }) => {
      invalidateWorkOrderQueries(qc, orgId, chosen ?? projectId);
      // The org-wide list and its figures (the Work orders page) read other keys than one project's.
      void qc.invalidateQueries({ queryKey: ['work-orders', orgId, 'all'] });
      void qc.invalidateQueries({ queryKey: ['work-order-dashboard', orgId] });
    },
  });

  const update = useMutation({
    mutationFn: ({ id, patch }: UpdateArgs) => repositories.workOrder.update(id, patch),
    onSuccess: invalidate,
  });

  const setValue = useMutation({
    mutationFn: (input: SetWorkOrderValueInput) => repositories.workOrder.setValue(input),
    onSuccess: invalidate,
  });

  // #3952: the short name and the type, at every status. The save ends when the open record shows the new values. It is sent
  // at once without a connection too, so the person sees the failure and not an endless wait.
  const setNameType = useMutation({
    networkMode: 'always',
    mutationFn: ({ id, ...values }: { id: string } & WorkOrderNameTypeInput) => repositories.workOrder.setTypeShortName(id, values),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['work-orders', orgId] });
      void qc.invalidateQueries({ queryKey: ['record-history', orgId] });
      return qc.invalidateQueries({ queryKey: ['work-order', orgId] });
    },
  });

  const transition = useMutation({
    mutationFn: ({ id, to, overCommitAck }: TransitionArgs) =>
      repositories.workOrder.transition(
        id,
        to,
        // Omitted unless the caller actually has an acknowledgement to make: the RPC refuses one
        // attached to a non-issue transition, and refuses one when nothing is over the ceiling.
        overCommitAck === undefined ? undefined : { overCommitAck },
      ),
    onSuccess: invalidate,
  });

  const cancel = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) => repositories.workOrder.cancel(id, reason),
    onSuccess: (_result, { id }) => {
      invalidate();
      void qc.invalidateQueries({ queryKey: ['record-history', orgId, 'work_order', id] });
    },
  });

  const reopen = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) => repositories.workOrder.reopen(id, reason),
    onSuccess: () => {
      invalidate();
      void qc.invalidateQueries({ queryKey: ['work-orders', orgId, 'all'] });
      void qc.invalidateQueries({ queryKey: ['work-order-dashboard', orgId] });
    },
  });

  return { create, update, setValue, setNameType, transition, cancel, reopen };
}

/** Every work order the reader may see, across projects (the menu's Work orders page). RLS-scoped, no money. */
export function useAllWorkOrders(enabled = true) {
  const { currentUser } = useAuth();
  const orgId = currentUser?.org_id;
  const query = allWorkOrdersQuery(orgId, currentUser?.id, currentUser?.role);
  return useQuery({
    ...query,
    enabled: enabled && query.enabled,
  });
}

/** The five newest open work orders visible to the home tile's reader. */
export function useOpenWorkOrdersForHome(enabled = true) {
  const { currentUser } = useAuth();
  const orgId = currentUser?.org_id;
  return useQuery({
    queryKey: ['work-orders', orgId, 'home-open', currentUser?.id, currentUser?.role, currentUser?.manager_id],
    queryFn: () => repositories.workOrder.listOpenForHome(),
    enabled: Boolean(orgId) && enabled,
  });
}
