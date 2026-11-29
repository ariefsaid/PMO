import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { repositories } from '@/src/lib/repositories';
import type { MirrorKind, ListMasterInput, OdooConfigProposalRead, OdooProjectLinksRead } from '@/src/lib/repositories/types';
import type { ConnectCredential } from '@/src/lib/repositories/types';
import { useAuth } from '@/src/auth/useAuth';
import { externalDomainOwnershipKey } from './approvalsQueryKeys';
import { POLLED_META, pollWhileActive } from '@/src/lib/activePolling';

/** One cache key for the org's accounting-system connection, so every screen shares one read (3060). The connection card keeps its minute-by-minute check;
 *  a screen that only needs to know whether Odoo is connected passes `{ poll: false }` and never starts a poll of its own. Polling stops while the tab is hidden or idle. */
export function useOdooConnection(enabled = true, opts?: { poll?: boolean }) {
  const orgId = useAuth().currentUser?.org_id;
  return useQuery({
    queryKey: ['odoo', 'connection', orgId],
    queryFn: () => repositories.odoo.getConnection(),
    enabled: Boolean(orgId) && enabled,
    refetchInterval: opts?.poll === false ? false : pollWhileActive(60_000),
    meta: POLLED_META,
  });
}

export function useMasterRecords(input: ListMasterInput, enabled = true) {
  const orgId = useAuth().currentUser?.org_id;
  return useQuery({
    queryKey: ['odoo', 'master', orgId, input],
    queryFn: () => repositories.odoo.listMasterRecords(input),
    enabled: Boolean(orgId) && enabled,
    placeholderData: keepPreviousData,
  });
}

/** Pages of the mirror appended as the user asks for more (the item picker); each page is a fresh bounded read. */
export function useMasterRecordsInfinite(input: Omit<ListMasterInput, 'page'>, enabled = true) {
  const orgId = useAuth().currentUser?.org_id;
  return useInfiniteQuery({
    queryKey: ['odoo', 'master-infinite', orgId, input],
    queryFn: ({ pageParam }) => repositories.odoo.listMasterRecords({ ...input, page: pageParam }),
    initialPageParam: 1,
    getNextPageParam: (last, all) => (last.rows.length > 0 && all.reduce((n, p) => n + p.rows.length, 0) < last.total ? all.length + 1 : undefined),
    enabled: Boolean(orgId) && enabled,
  });
}

/** One setup verb through `external-set-company` (tier odoo). Refreshes everything Odoo and the integration cards read. */
export function useOdooSetup(verb: string) {
  const orgId = useAuth().currentUser?.org_id;
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: Record<string, unknown> = {}) => repositories.odoo.setup(verb, input),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['odoo'] });
      void qc.invalidateQueries({ queryKey: ['integrations', 'health', orgId] });
      void qc.invalidateQueries({ queryKey: ['integrations', 'bindings', orgId] });
    },
  });
}

export function useOdooConnect() {
  const orgId = useAuth().currentUser?.org_id;
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (credential: ConnectCredential['credential']) => repositories.integrations.connectIntegration(orgId!, { tier: 'odoo', credential }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['odoo'] });
      void qc.invalidateQueries({ queryKey: ['integrations', 'bindings', orgId] });
      void qc.invalidateQueries({ queryKey: ['integrations', 'health', orgId] });
    },
  });
}

export function useOdooDisconnect() {
  const orgId = useAuth().currentUser?.org_id;
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => repositories.integrations.disconnectIntegration(orgId!, 'odoo'),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['odoo'] });
      void qc.invalidateQueries({ queryKey: ['integrations', 'bindings', orgId] });
      void qc.invalidateQueries({ queryKey: ['integrations', 'health', orgId] });
    },
  });
}

export function useMasterSummary(kind: MirrorKind, enabled = true) {
  const orgId = useAuth().currentUser?.org_id;
  return useQuery({
    queryKey: ['odoo', 'master-summary', orgId, kind],
    queryFn: () => repositories.odoo.masterSummary(kind),
    enabled: Boolean(orgId) && enabled,
  });
}

export interface JournalCandidate { id: string; code: string; name: string }
export interface JournalProposal {
  journal: { state: 'set' | 'proposed' | 'choose' | 'none'; current: JournalCandidate | null; proposed?: JournalCandidate; candidates: JournalCandidate[] };
}

/** The setup page's payment-journal proposal (one bank journal, a choice, or none), read from the mirror by `propose-config`. */
export function useOdooJournalProposal(enabled = true) {
  const orgId = useAuth().currentUser?.org_id;
  return useQuery({
    queryKey: ['odoo', 'journal-proposal', orgId],
    queryFn: () => repositories.odoo.setup<JournalProposal>('propose-config'),
    enabled: Boolean(orgId) && enabled,
  });
}

/** The one-time map's proposal (FR-ODC-090): read when the screen opens, read again after a save or a sync (`['odoo']` is invalidated). */
export function useOdooConfigProposal(enabled = true) {
  const orgId = useAuth().currentUser?.org_id;
  return useQuery({
    queryKey: ['odoo', 'config-proposal', orgId],
    queryFn: () => repositories.odoo.setup<OdooConfigProposalRead>('propose-config', { map: true }),
    enabled: Boolean(orgId) && enabled,
    retry: false,
  });
}

/** Cost accounts of the chosen plan and which project holds each (FR-ODC-070/071). Reads PMO's mirror; Odoo is not called. */
export function useOdooProjectLinks(enabled = true) {
  const orgId = useAuth().currentUser?.org_id;
  return useQuery({
    queryKey: ['odoo', 'project-links', orgId],
    queryFn: () => repositories.odoo.setup<OdooProjectLinksRead>('list-projects'),
    enabled: Boolean(orgId) && enabled,
    retry: false,
  });
}

/** The shared setup run for Odoo (census, waiting sends, proposal counts). Same key as the review panel and the send states, so they share one read; polls while sends wait. */
export function useOdooConnectStatus(enabled = true) {
  return useQuery({
    queryKey: ['integrations', 'connect-status', 'odoo'],
    queryFn: () => repositories.integrations.getConnectStatus('odoo'),
    enabled,
    retry: false,
    refetchInterval: (q) => (q.state.data?.waitingForSend ? 10_000 : false),
  });
}

/** Hand a domain to Odoo (`employ-domain`); refreshes ownership so the checklist step turns Done. */
export function useOdooEmploy() {
  const orgId = useAuth().currentUser?.org_id;
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (domain: 'companies' | 'procurement') => repositories.odoo.setup('employ-domain', { domain }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['odoo'] });
      void qc.invalidateQueries({ queryKey: externalDomainOwnershipKey(orgId) });
      void qc.invalidateQueries({ queryKey: ['integrations', 'health', orgId] });
      void qc.invalidateQueries({ queryKey: ['integrations', 'bindings', orgId] });
    },
  });
}
