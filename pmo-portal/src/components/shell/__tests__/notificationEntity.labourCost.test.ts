import { it, expect } from 'vitest';
import { entityRoute } from '../notificationEntity';

it('the notice that labour stopped counting opens the labour cost settings', () => {
  expect(entityRoute({ type: 'labour_cost_settings', id: 'o1' })).toBe('/administration/labour-cost?tab=settings');
});
