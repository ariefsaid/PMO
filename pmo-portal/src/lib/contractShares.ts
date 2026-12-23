import { isTaxTreatment } from '@/src/lib/taxTreatment';

/** Quantity × rate sums carry float residue; money compares to the cent. */
export const HALF_CENT = 0.005;

export interface ContractBases {
  /** The contract items are the contract once they add up to the approved value; until then the approved value is. */
  itemsAreContract: boolean;
  /** The contract without tax: what work orders and accepted work are a share of. */
  net: number;
  /** The contract with tax: what invoices and payments including tax are a share of. Null when it cannot be known. */
  withTax: number | null;
}

/** The one rule for what a project's money figures are a share of. `approvedNet` is the approved value without tax. */
export function contractBases(
  project: { contract_value: number | null; tax_treatment?: string | null; tax_amount?: number | null },
  approvedNet: number,
  itemsTotal: number | null,
): ContractBases {
  const itemsAreContract = itemsTotal !== null && itemsTotal > approvedNet - HALF_CENT;
  const net = itemsAreContract ? itemsTotal : approvedNet;
  const { contract_value: value, tax_treatment: treatment, tax_amount: tax } = project;
  const approvedWithTax = value == null || tax == null || !isTaxTreatment(treatment) ? null
    : treatment === 'inclusive' ? Number(value) : Number(value) + Number(tax);
  return { itemsAreContract, net, withTax: approvedWithTax === null || !(approvedNet > 0) ? null : net * (approvedWithTax / approvedNet) };
}

/** Whole percent of the contract, or null when there is no contract to compare with. */
export const contractShare = (value: number | null, contract: number | null): number | null =>
  value !== null && contract !== null && contract > 0 ? Math.max(0, Math.round((value / contract) * 100)) : null;
