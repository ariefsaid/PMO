import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { repositories } from '@/src/lib/repositories';
import { useAuth } from '@/src/auth/useAuth';

/** Whose home project it is. Both follow the same rules, in two tables. */
export type HomeProjectKind = 'person' | 'machine';
export interface HomeProjectMove { projectId: string | null; startsOn: string }

const CALLS = {
  person: {
    list: (id: string) => repositories.people.listHomeProjects(id),
    save: (personId: string, move: HomeProjectMove) => repositories.people.saveHomeProject({ personId, ...move }),
    cancel: (row: string) => repositories.people.cancelHomeProject(row),
  },
  machine: {
    list: (id: string) => repositories.equipment.listHomeProjects(id),
    save: (assetId: string, move: HomeProjectMove) => repositories.equipment.saveHomeProject({ assetId, ...move }),
    cancel: (row: string) => repositories.equipment.cancelHomeProject(row),
  },
} as const;

/** The home projects of one person or one machine, newest start first. */
export function useHomeProjects(kind: HomeProjectKind, id: string) {
  const orgId = useAuth().currentUser?.org_id;
  return useQuery({
    queryKey: ['home-project', orgId, kind, id],
    queryFn: () => CALLS[kind].list(id),
    enabled: Boolean(orgId && id),
  });
}

/** Move a person or a machine, or cancel a move that has not started. The save waits for the history on the record only.
 *  A refusal reads the history again: another person may have changed it. */
export function useHomeProjectMutations(kind: HomeProjectKind, id: string) {
  const qc = useQueryClient();
  const orgId = useAuth().currentUser?.org_id;
  const reread = () => qc.invalidateQueries({ queryKey: ['home-project', orgId, kind, id] });
  // Without a connection a save fails at once with its own message. It does not wait to be sent later.
  const after = { networkMode: 'always' as const, onSuccess: () => { void qc.invalidateQueries({ queryKey: ['daily-profit'] }); return reread(); }, onError: () => void reread() };
  return {
    save: useMutation({ mutationFn: (move: HomeProjectMove) => CALLS[kind].save(id, move), ...after }),
    cancel: useMutation({ mutationFn: (row: string) => CALLS[kind].cancel(row), ...after }),
  };
}
