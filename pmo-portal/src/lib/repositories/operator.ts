import { isOperator } from '@/src/lib/db/operators';
import { wrap } from './repositoryErrors';
import type { OperatorRepository } from './contracts/admin';

/** The shell checks operator membership on every open (#3617). This read loads without the operator console writes in admin.ts. */
export const operatorRepository: OperatorRepository = {
  isOperator: () => wrap(() => isOperator()),
};
