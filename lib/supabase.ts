'use client';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
const SUPABASE_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';
/** Path the site is served under (e.g. "/together" on GitHub Pages). */
export const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH || '';

let client: SupabaseClient | null = null;
export function sb(): SupabaseClient {
  if (!client) {
    if (!SUPABASE_URL || !SUPABASE_KEY) throw new Error('TOGETHER is missing its Supabase settings');
    client = createClient(SUPABASE_URL, SUPABASE_KEY, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
      realtime: { params: { eventsPerSecond: 20 } },
    });
  }
  return client;
}

/** Full URL of a page on this site (includes the GitHub Pages base path). */
export function siteUrl(path: string) {
  return `${window.location.origin}${BASE_PATH}${path}`;
}

// Private files (chat photos, voice notes, uploaded movies) are stored as "sb:<path>"
// and turned into short-lived signed links only for the two partners.
const signed = new Map<string, { url: string; exp: number }>();
export async function resolveMedia(url: string): Promise<string> {
  if (!url.startsWith('sb:')) return url;
  const path = url.slice(3);
  const hit = signed.get(path);
  if (hit && hit.exp > Date.now()) return hit.url;
  const { data, error } = await sb().storage.from('media').createSignedUrl(path, 6 * 3600);
  if (error || !data) throw new Error('This file is no longer available');
  signed.set(path, { url: data.signedUrl, exp: Date.now() + 5 * 3600 * 1000 });
  return data.signedUrl;
}
