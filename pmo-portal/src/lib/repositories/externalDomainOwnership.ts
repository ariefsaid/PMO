/** Home needs this small implementation ready before choosing its native or ERP read path. */
import { listOwnExternalDomainOwnership } from '@/src/lib/db/externalDomainOwnership';
import type { ExternalDomainOwnershipRepository } from './contracts/admin';
import { wrap } from './repositoryErrors';

export const externalDomainOwnershipRepository: ExternalDomainOwnershipRepository = {
  listOwn: () => wrap(() => listOwnExternalDomainOwnership()),
};
