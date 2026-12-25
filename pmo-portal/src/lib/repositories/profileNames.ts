import { listOrgProfileNames, listProfileNamesByIds } from '@/src/lib/db/profiles';
import { wrap } from './repositoryErrors';

export const profileNamesRepository = {
  list: () => wrap(() => listOrgProfileNames()),
  byIds: (ids: readonly string[]) => wrap(() => listProfileNamesByIds(ids)),
};
