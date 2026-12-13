import { listOrgProfileNames } from '@/src/lib/db/profiles';
import { wrap } from './repositoryErrors';

export const profileNamesRepository = { list: () => wrap(() => listOrgProfileNames()) };
