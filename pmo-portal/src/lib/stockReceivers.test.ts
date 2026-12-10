import { describe, expect, it } from 'vitest';
import { defaultReceiver, receiverCandidates } from './stockReceivers';

const profiles = [
  { id: 'sender', is_active: true, built_in_role: 'engineer' },
  { id: 'keeper', is_active: true, built_in_role: 'engineer' },
  { id: 'otherKeeper', is_active: true, built_in_role: 'engineer' },
  { id: 'foreman', is_active: true, built_in_role: 'foreman' },
  { id: 'gone', is_active: false, built_in_role: 'foreman' },
  { id: 'left', is_active: true, status: 'disabled', built_in_role: 'engineer' },
  { id: 'stranger', is_active: true, built_in_role: 'engineer' },
];
const keepers = [{ user_id: 'keeper', warehouse_id: 'dest' }, { user_id: 'sender', warehouse_id: 'dest' }, { user_id: 'left', warehouse_id: 'dest' }, { user_id: 'otherKeeper', warehouse_id: 'src' }];

describe('receiverCandidates (#1122 item 1)', () => {
  it('offers keepers of the destination and field accounts, never the sender, an inactive person or an unrelated person', () => {
    expect(receiverCandidates(profiles, keepers, 'dest', 'sender').map((p) => p.id)).toEqual(['keeper', 'foreman']);
  });
  it('offers only field accounts until a destination is chosen', () => {
    expect(receiverCandidates(profiles, keepers, '', 'sender').map((p) => p.id)).toEqual(['foreman']);
  });
});

describe('site supervisor as the default receiver (#3103)', () => {
  const withSupervisor = [...profiles, { id: 'sup', is_active: true, built_in_role: 'site_supervisor' }, { id: 'plainSup', is_active: true, built_in_role: 'engineer' }];
  it('offers the destination supervisor only when they hold the site supervisor key', () => {
    expect(receiverCandidates(withSupervisor, keepers, 'dest', 'sender', 'sup').map((p) => p.id)).toEqual(['keeper', 'foreman', 'sup']);
    expect(receiverCandidates(withSupervisor, keepers, 'dest', 'sender', 'plainSup').map((p) => p.id)).toEqual(['keeper', 'foreman']);
    expect(receiverCandidates(withSupervisor, keepers, 'dest', 'sender').map((p) => p.id)).toEqual(['keeper', 'foreman']);
  });
  it('never offers the sender, even as the supervisor', () => {
    expect(receiverCandidates(withSupervisor, keepers, 'dest', 'sup', 'sup').map((p) => p.id)).not.toContain('sup');
  });
  it('defaults to the supervisor only when they are a candidate', () => {
    const c = receiverCandidates(withSupervisor, keepers, 'dest', 'sender', 'sup');
    expect(defaultReceiver(c, 'sup')).toBe('sup');
    expect(defaultReceiver(c, 'stranger')).toBe('');
    expect(defaultReceiver(c, null)).toBe('');
  });
});
