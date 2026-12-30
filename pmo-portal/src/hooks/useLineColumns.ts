import { useMutation, useQueryClient } from '@tanstack/react-query';
import { lineColumnRepository } from '@/src/lib/repositories/dsrLineColumns';
import { useOrgQuery } from '@/src/hooks/useOrgQuery';

export const LINE_COLUMNS_KEY = 'dsr-line-columns';

/** #3952: the organisation's extra line columns, live and archived. */
export function useLineColumns() {
  return useOrgQuery([LINE_COLUMNS_KEY], () => lineColumnRepository.list(), { staleness: 'live' });
}

export function useLineColumnMutations() {
  const qc = useQueryClient();
  const onSettled = () => qc.invalidateQueries({ queryKey: [LINE_COLUMNS_KEY] });
  return {
    create: useMutation({ mutationFn: (input: Parameters<typeof lineColumnRepository.create>[0]) => lineColumnRepository.create(input), onSettled }),
    update: useMutation({ mutationFn: ({ id, patch }: { id: string; patch: Parameters<typeof lineColumnRepository.update>[1] }) => lineColumnRepository.update(id, patch), onSettled }),
    setArchived: useMutation({ mutationFn: ({ id, archived }: { id: string; archived: boolean }) => lineColumnRepository.setArchived(id, archived), onSettled }),
  };
}
