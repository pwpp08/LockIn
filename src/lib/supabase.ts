import { createClient } from '@supabase/supabase-js';
import { AppState, Platform } from 'react-native';

import { kv } from '@/lib/kv';

// LockIn's own Supabase project. The publishable key is meant to ship inside the app:
// row-level security, not the key, keeps each account's data to itself.
// .env.local can point a development build at another project.
const url = process.env.EXPO_PUBLIC_SUPABASE_URL || 'https://mwkwtdepbhjzzqrsnkfx.supabase.co';
const key = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY || 'sb_publishable_FpiXrf-0E9Hk30kOdp5MAg_z_JySuwJ';

/** Null only if both are emptied; the app then runs offline-only. */
export const supabase =
  url && key
    ? createClient(url, key, {
        auth: {
          storage: kv,
          autoRefreshToken: true,
          persistSession: true,
          detectSessionInUrl: false,
        },
      })
    : null;

// Refresh tokens only while the app is in the foreground (recommended for React Native).
if (supabase && Platform.OS !== 'web') {
  AppState.addEventListener('change', (state) => {
    if (state === 'active') supabase.auth.startAutoRefresh();
    else supabase.auth.stopAutoRefresh();
  });
}
