import type { FinancialStatementCatalogue } from "@/src/lib/financialStatements";
import { toAppError } from '@/src/lib/appError';
import {
  getFinancialStatement,
  getFinancialStatementCatalogue,
  requestFinancialStatementRefresh,
  type FinancialStatementCatalogueOptions,
  type GetFinancialStatementInput,
} from '@/src/lib/db/financialStatements';

export const financialStatementsRepository = {
  async catalogue(options: FinancialStatementCatalogueOptions = {}) {
    try {
      return await getFinancialStatementCatalogue(options);
    } catch (error) {
      throw toAppError(error);
    }
  },
  async refreshNow() {
    try {
      return await requestFinancialStatementRefresh();
    } catch (error) {
      throw toAppError(error);
    }
  },
  async get(input: GetFinancialStatementInput, catalogue?: FinancialStatementCatalogue) {
    try {
      return await (catalogue ? getFinancialStatement(input, catalogue) : getFinancialStatement(input));
    } catch (error) {
      throw toAppError(error);
    }
  },
};
