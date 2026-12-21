import { expectTypeOf, it } from 'vitest';
import type { Database, Json } from '../supabase/database.types';

it('accepts a JSON batch of timesheet groups and returns the saved entry count', () => {
  type Batch = Database['public']['Functions']['save_timesheet_entries_batch'];
  expectTypeOf<Batch['Args']>().toEqualTypeOf<{ p_groups: Json }>();
  expectTypeOf<Batch['Returns']>().toEqualTypeOf<number>();
});
