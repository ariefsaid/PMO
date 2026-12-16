import { describe, it, expect } from 'vitest';
import { entityRoute } from '../notificationEntity';

describe('#3564 a missing-material request notification has a working destination', () => {
  it('opens the Materials screen with the requested name', () => {
    expect(entityRoute({ type: 'missing_material_request', id: 'r1', label: 'Elbow 2 in & cap' })).toBe('/stock/materials?newItem=Elbow%202%20in%20%26%20cap&request=r1');
  });
  it('the requester\'s answer notification has no route, so the bell only marks it read', () => {
    expect(entityRoute(undefined)).toBeNull();
  });
  it('has no destination without a name', () => {
    expect(entityRoute({ type: 'missing_material_request', id: 'r1' })).toBeNull();
  });
});
