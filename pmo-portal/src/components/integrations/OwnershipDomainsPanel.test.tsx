import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { OwnershipDomainsPanel } from './OwnershipDomainsPanel';

const query = (rows: Array<{ externalTier: string; domain: string }>) => ({ isPending: false, isError: false, refetch: () => {}, data: rows });
const erpRows = [{ externalTier: 'erpnext', domain: 'procurement' }, { externalTier: 'erpnext', domain: 'revenue' }];

describe('#3805 after ERPNext is disconnected the panel says what ERPNext still owns', () => {
  it('names the record types and how to release them, only while ERPNext is not connected', () => {
    render(<OwnershipDomainsPanel query={query(erpRows)} tiers={['clickup', 'erpnext']} connectedTiers={[]} />);
    const note = screen.getByTestId('tier-still-owns');
    expect(note).toHaveTextContent(/still owned by ERPNext/i);
    expect(note).toHaveTextContent(/operator/i);
  });
  it('says nothing extra while ERPNext is connected', () => {
    render(<OwnershipDomainsPanel query={query(erpRows)} tiers={['clickup', 'erpnext']} connectedTiers={['erpnext']} />);
    expect(screen.queryByTestId('tier-still-owns')).toBeNull();
  });
  it('says nothing for a connected tier', () => {
    render(<OwnershipDomainsPanel query={query([{ externalTier: 'clickup', domain: 'tasks' }])} tiers={['clickup', 'erpnext']} connectedTiers={['clickup']} />);
    expect(screen.queryByTestId('tier-still-owns')).toBeNull();
  });
});
