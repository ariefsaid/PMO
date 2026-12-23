import { describe, expect, it } from 'vitest';
import { contractBases, contractShare } from './contractShares';

const exclusive = { contract_value: 1_000, tax_treatment: 'exclusive', tax_amount: 110 };
const inclusive = { contract_value: 1_110, tax_treatment: 'inclusive', tax_amount: 110 };

describe('contractBases', () => {
  it.each([
    ['exclusive, no items', exclusive, null, 1_000, 1_110],
    ['inclusive, no items', inclusive, null, 1_000, 1_110],
    ['exclusive, items below the approved value', exclusive, 100, 1_000, 1_110],
    ['exclusive, items above the approved value', exclusive, 2_000, 2_000, 2_220],
    ['inclusive, items equal to the approved value', inclusive, 1_000, 1_000, 1_110],
  ])('fully billed reads 100%% of the contract: %s', (_case, project, items, net, withTax) => {
    const bases = contractBases(project, 1_000, items);
    expect(bases.net).toBe(net);
    expect(bases.withTax).toBeCloseTo(withTax);
    expect(contractShare(withTax, bases.withTax)).toBe(100);
  });

  it('reads items that reach the approved value but for float residue as the contract', () => {
    expect(contractBases(exclusive, 1_000, 999.9999999).itemsAreContract).toBe(true);
    expect(contractBases(exclusive, 1_000, 999.99).itemsAreContract).toBe(false);
  });

  it.each([
    ['the tax treatment', { ...exclusive, tax_treatment: null }, 1_000],
    ['the tax amount', { ...exclusive, tax_amount: null }, 1_000],
    ['the contract value', { ...exclusive, contract_value: null }, 0],
  ])('does not guess the value with tax without %s', (_case, project, net) => {
    expect(contractShare(500, contractBases(project, net, 700).withTax)).toBeNull();
  });
});
