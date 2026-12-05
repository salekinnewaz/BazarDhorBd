/**
 * The Supabase client, created lazily.
 *
 * Supabase is optional. The app works without it — the static snapshot
 * carries the prices, and a report still lands in `localStorage` — so the
 * client is only built when both env vars are present, and a build that
 * leaves them unset must not fail or ship a broken client.
 */

import type { SupabaseClient } from '@supabase/supabase-js';

const SUPABASE_URL = import.meta.env?.VITE_SUPABASE_URL as string | undefined;
const SUPABASE_ANON_KEY = import.meta.env?.VITE_SUPABASE_ANON_KEY as string | undefined;

/** The table the crowd reports live in. */
export const REPORTS_TABLE = 'kacha_bazar_reports';

/**
 * A row in `kacha_bazar_reports`.
 *
 * This is the *database* shape, which is deliberately narrower than the
 * app's `CrowdPriceReport` — the database does not know about unit labels
 * or a reporter's name.
 */
export interface SupabaseReportRow {
  id: string;
  product_id: string;
  area: string;
  bazar_name: string | null;
  price: number;
  note: string | null;
  created_at: string;
}

let client: SupabaseClient | null = null;
let loading: Promise<SupabaseClient | null> | null = null;

/** True when the build was given a Supabase project to talk to. */
export function isSupabaseConfigured(): boolean {
  return Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);
}

/**
 * The shared client, or `null` when Supabase is not configured.
 *
 * The client library is imported dynamically rather than at the top of the
 * module. It is a large dependency, and the app only ever needs it when a
 * shopper submits a report — which is rare. Loading it statically would put
 * ~200 kB on the critical path of every page load, for a feature most
 * visitors never touch, on connections that are often one bar of signal.
 *
 * The import is cached, so the browser fetches it at most once.
 */
export async function getSupabaseClient(): Promise<SupabaseClient | null> {
  if (!isSupabaseConfigured()) return null;
  if (client) return client;

  if (!loading) {
    loading = import('@supabase/supabase-js').then(({ createClient }) => {
      client = createClient(
        SUPABASE_URL as string,
        SUPABASE_ANON_KEY as string,
        {
          auth: {
            // Nothing here is user-scoped: the anon key is the identity,
            // and the RLS policies are what decide what that identity may
            // do.
            persistSession: false,
            autoRefreshToken: false,
          },
        },
      );
      return client;
    });
  }

  return loading;
}
