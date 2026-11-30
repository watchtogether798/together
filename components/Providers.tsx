'use client';
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { api, type Me } from '@/lib/api';
import { sb } from '@/lib/supabase';

type Toast = { id: number; text: string; icon?: string };
type Ctx = {
  me: Me | null;
  refresh: () => Promise<Me>;
  setMe: (m: Me) => void;
  toast: (text: string, icon?: string) => void;
};
const AppCtx = createContext<Ctx>(null as unknown as Ctx);
export const useApp = () => useContext(AppCtx);

export function Providers({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);

  const refresh = useCallback(async () => {
    try {
      const m = await api<Me>('/me');
      setMe(m);
      return m;
    } catch {
      const m = { user: null };
      setMe(m);
      return m;
    }
  }, []);

  useEffect(() => {
    refresh();
    // Refresh after email-confirmation links, logins in other tabs and token renewals.
    const { data } = sb().auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_IN' || event === 'SIGNED_OUT' || event === 'USER_UPDATED') setTimeout(refresh, 0);
    });
    return () => data.subscription.unsubscribe();
  }, [refresh]);

  const toast = useCallback((text: string, icon?: string) => {
    const id = Math.random();
    setToasts((t) => [...t.slice(-3), { id, text, icon }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3600);
  }, []);

  useEffect(() => {
    if (me?.couple?.theme) document.documentElement.dataset.theme = me.couple.theme;
  }, [me?.couple?.theme]);

  return (
    <AppCtx.Provider value={{ me, refresh, setMe, toast }}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 top-4 z-[100] flex flex-col items-center gap-2 px-4">
        <AnimatePresence>
          {toasts.map((t) => (
            <motion.div
              key={t.id}
              initial={{ opacity: 0, y: -16, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -10, scale: 0.96 }}
              className="glass-strong flex max-w-md items-center gap-2 rounded-full px-4 py-2.5 text-sm shadow-2xl"
            >
              {t.icon && <span>{t.icon}</span>}
              <span>{t.text}</span>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </AppCtx.Provider>
  );
}
