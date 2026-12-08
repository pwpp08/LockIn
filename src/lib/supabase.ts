import { createClient } from '@supabase/supabase-js';
import { AppState, Platform } from 'react-native';

import { kv } from '@/lib/kv';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const key = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

/** Null until the Supabase project is set in .env.local; the app then runs offline-only. */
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
