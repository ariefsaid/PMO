import { describe, expect, it } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useGateRoles } from './useGateRoles';

describe('useGateRoles', () => {
  it('names the roles the action gate lets act, with the job role that only the gate adds', () => {
    const { result } = renderHook(() => useGateRoles());
    expect(result.current('post', 'stockDocument', { kind: 'count' })).toBe('Material Coordinator, Finance, Project Manager, Executive or Admin');
  });
  it('leaves the Admin out of a held line while another role can act, and names the Admin when nobody else can', () => {
    const { result } = renderHook(() => useGateRoles());
    expect(result.current('create', 'incomingPayment', {}, { holder: true })).toBe('Finance');
    expect(result.current('edit', 'closeoutChecklist', {}, { holder: true })).toBe('Admin');
  });
  it('names nobody when the gate lets nobody act', () => {
    const { result } = renderHook(() => useGateRoles());
    expect(result.current('submit_sales_invoice', 'salesInvoice', { author_id: null, author_ids: [] })).toBe('');
  });
});
