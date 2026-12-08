import type { SupabaseClient } from '@supabase/supabase-js';

export type IntegratedContactLockState = 'locked' | 'unlocked' | 'unknown';

export async function getIntegratedContactIds(
  supabase: SupabaseClient,
  contactIds: string[]
): Promise<Set<string>> {
  if (contactIds.length === 0) return new Set();

  const { data, error } = await supabase.rpc('get_integrated_contact_ids', {
    p_contact_ids: contactIds,
  });
  if (error) throw error;

  const lockedIds = new Set<string>();
  for (const row of data ?? []) {
    if (typeof row?.contact_id !== 'string') {
      throw new Error('Invalid integrated-contact lock response');
    }
    lockedIds.add(row.contact_id);
  }
  return lockedIds;
}
