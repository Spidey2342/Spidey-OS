import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * Supabase is optional. Set these in `.env.local` (see `.env.example`):
 *   VITE_SUPABASE_URL=https://<project>.supabase.co
 *   VITE_SUPABASE_ANON_KEY=<anon public key>
 * Without them the app runs exactly as before, saving to this browser only.
 * Only the public anon key belongs here; access is enforced by row-level security.
 */
const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const supabase: SupabaseClient | null =
  url && anonKey
    ? createClient(url, anonKey, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
      })
    : null;

export const isCloudEnabled = supabase !== null;
