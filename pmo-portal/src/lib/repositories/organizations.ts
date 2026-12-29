import { supabase } from '@/src/lib/supabase/client';
import { getVisibleOrganizationId } from '@/src/lib/db/organizations';

export const organizationRepository = {
  getName: async (): Promise<string | null> => {
    // A document prints without the name when it cannot be read, so every failure here gives null.
    const orgId = await getVisibleOrganizationId(null).catch(() => null);
    if (orgId === null) return null;
    const { data, error } = await supabase.from('organizations').select('name').eq('id', orgId).maybeSingle();
    return error ? null : data?.name ?? null;
  },
};
