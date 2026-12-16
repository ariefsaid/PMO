import { describe, it, expect } from 'vitest';
import { entityRoute } from '../notificationEntity';

describe('#3564 a missing-material request notification has a working destination', () => {
  it('opens the Materials screen with the requested name', () => {
    expect(entityRoute({ type: 'missing_material_request', id: 'r1', label: 'Elbow 2 in & cap' })).toBe('/stock/materials?newItem=Elbow%202%20in%20%26%20cap&request=r1');
  });
  it('the answer opens the screen the requester sent the request from, and only an in-app path', () => {
    expect(entityRoute({ type: 'missing_material_answer', id: 'i1', path: '/material-requests/new?draft=1' })).toBe('/material-requests/new?draft=1');
    expect(entityRoute({ type: 'missing_material_answer', id: 'i1', path: '//evil.example/x' })).toBeNull();
    expect(entityRoute({ type: 'missing_material_answer', id: 'i1', path: 'https://evil.example' })).toBeNull();
  });
  it('has no destination without a name', () => {
    expect(entityRoute({ type: 'missing_material_request', id: 'r1' })).toBeNull();
  });
});
