import { describe, it, expect } from 'vitest';
import { pickLineRate } from './workOrderScopeRate';

describe('AC-WSR-008 pickLineRate: the rate that applies to a work order line', () => {
  it('takes the rate for the work order\'s area before the contract rate', () => {
    expect(pickLineRate({ contractRate: 5, areaRate: '8.5', quantity: 100 })).toEqual({ kind: 'area', rate: '8.5', value: '850.00' });
  });
  it('falls back to the contract rate when the area has none', () => {
    expect(pickLineRate({ contractRate: '5', areaRate: null, quantity: 100 })).toEqual({ kind: 'contract', rate: '5', value: '500.00' });
    expect(pickLineRate({ contractRate: 5, quantity: 2.5 })).toEqual({ kind: 'contract', rate: '5', value: '12.50' });
  });
  it('has no rate when neither is above zero', () => {
    expect(pickLineRate({ contractRate: 0, areaRate: null, quantity: 100 })).toEqual({ kind: 'none' });
    expect(pickLineRate({ contractRate: null, quantity: 100 })).toEqual({ kind: 'none' });
    expect(pickLineRate({ contractRate: 'x', areaRate: '0', quantity: 1 })).toEqual({ kind: 'none' });
  });
  it('multiplies exactly, rounding the value once to cents', () => {
    expect(pickLineRate({ contractRate: 0, areaRate: '0.12345678', quantity: 3 })).toEqual({ kind: 'area', rate: '0.12345678', value: '0.37' });
    expect(pickLineRate({ contractRate: 1234567.89, quantity: 0.1 })).toEqual({ kind: 'contract', rate: '1234567.89', value: '123456.79' });
  });
  it('a lump-sum line is priced by its share of the lot', () => {
    expect(pickLineRate({ contractRate: 12000, quantity: 0.25 })).toEqual({ kind: 'contract', rate: '12000', value: '3000.00' });
  });
});
