'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { api, type User } from '@/lib/api';
import { resetSocket } from '@/lib/socket';
import { useApp } from '@/components/Providers';
import { Avatar, Button, Field, HeartLoader, Logo, NightSky } from '@/components/ui';

export default function Invite() {
  const router = useRouter();
  const [code, setCode] = useState('');
  useEffect(() => {
    const c = (new URLSearchParams(window.location.search).get('code') || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    if (c) setCode(c);
    else setError('This invite link is not valid');
  }, []);
  const { me, refresh, toast } = useApp();
  const [inviter, setInviter] = useState<User | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState('');

  useEffect(() => {
    if (!code) return;
    api<{ inviter: User }>(`/invite/${code}`).then((r) => setInviter(r.inviter)).catch((e) => setError(e.message));
  }, [code]);

  if (!me || (!inviter && !error)) return <HeartLoader text="Opening your invitation…" />;
  const back = encodeURIComponent(`/invite/?code=${code}`);

  async function accept() {
    setBusy(true);
    try {
      // No account needed: if you're not signed in, you join as a guest with just your name.
      if (!me?.user) await api('/auth/guest', { body: { name } });
      await api(`/invite/${code}/accept`, { method: 'POST' });
      resetSocket();
      await refresh();
      toast(`You and ${inviter?.name} are paired 💞`);
      router.replace('/room');
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <main className="relative grid min-h-screen place-items-center px-5">
      <NightSky />
      <motion.div initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} className="glass ring-glow w-full max-w-md rounded-[32px] p-9 text-center">
        <Logo />
        {error ? (
          <>
            <div className="mt-8 text-5xl">🥀</div>
            <p className="mt-4 text-haze">{error}</p>
            <Link href="/" className="mt-6 inline-block text-blush hover:underline">Go home</Link>
          </>
        ) : (
          <>
            <div className="mt-8 flex items-center justify-center gap-3">
              <Avatar user={inviter} size={72} />
              <motion.span animate={{ scale: [1, 1.25, 1] }} transition={{ duration: 1.2, repeat: Infinity }} className="text-3xl">❤️</motion.span>
              {me.user ? <Avatar user={me.user} size={72} /> : <span className="grid h-[72px] w-[72px] place-items-center rounded-full border-2 border-dashed border-white/25 text-2xl">?</span>}
            </div>
            <h1 className="mt-6 font-serif text-4xl italic">{inviter!.name} invited you</h1>
            <p className="mt-2 text-sm text-haze">to share a private room for movie nights, calls and everything in between.</p>
            {me.user ? (
              me.user.id === inviter!.id ? (
                <p className="mt-6 text-sm text-haze">This is your own invite. Send this link to your partner 💌</p>
              ) : (
                <Button className="mt-8 w-full py-3.5 text-base" loading={busy} onClick={accept}>Accept & open our room</Button>
              )
            ) : (
              <form className="mt-8 space-y-3 text-left" onSubmit={(e) => { e.preventDefault(); if (name.trim()) accept(); }}>
                <Field label="Your name" value={name} onChange={(e) => setName(e.target.value)} placeholder="What should they call you?" maxLength={40} autoComplete="given-name" autoFocus required />
                <Button type="submit" className="w-full py-4 text-base" loading={busy} disabled={!name.trim()}>Join {inviter!.name} ❤️</Button>
                <p className="text-center text-xs text-haze">No sign-up, no password. This phone will remember you.</p>
                <p className="pt-2 text-center text-xs text-haze/70">Have an account? <Link href={`/login?next=${back}`} className="text-blush hover:underline">Log in</Link></p>
              </form>
            )}
          </>
        )}
      </motion.div>
    </main>
  );
}
