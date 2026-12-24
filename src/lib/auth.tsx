import type { Session } from '@supabase/supabase-js';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';

import { supabase } from '@/lib/supabase';

type AuthValue = {
  /** False when no Supabase project is configured. */
  configured: boolean;
  session: Session | null;
  loading: boolean;
  signIn(email: string, password: string): Promise<string | null>;
  signUp(email: string, password: string): Promise<string | null>;
  signOut(): Promise<void>;
};

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(supabase != null);

  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setLoading(false);
    });
    const { data } = supabase.auth.onAuthStateChange((_event, next) => setSession(next));
    return () => data.subscription.unsubscribe();
  }, []);

  const value: AuthValue = {
    configured: supabase != null,
    session,
    loading,
    async signIn(email, password) {
      if (!supabase) return 'Nincs beállítva szinkronizálás.';
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      return error ? translateAuthError(error.message) : null;
    },
    async signUp(email, password) {
      if (!supabase) return 'Nincs beállítva szinkronizálás.';
      const { error } = await supabase.auth.signUp({ email, password });
      return error ? translateAuthError(error.message) : null;
    },
    async signOut() {
      // Only this device: the default would sign the other one out too.
      await supabase?.auth.signOut({ scope: 'local' });
    },
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside AuthProvider');
  return value;
}

function translateAuthError(message: string): string {
  if (/invalid login credentials/i.test(message)) return 'Hibás e-mail-cím vagy jelszó.';
  if (/email not confirmed/i.test(message)) return 'Előbb erősítsd meg az e-mail-címedet a kapott levélben.';
  if (/password should be at least/i.test(message)) return 'A jelszó legyen legalább 6 karakter.';
  if (/already registered/i.test(message)) return 'Ezzel az e-mail-címmel már van fiók. Jelentkezz be.';
  return message;
}
