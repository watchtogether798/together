'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { api, type Me } from '@/lib/api';
import { getSocket, resetSocket } from '@/lib/socket';
import { BASE_PATH } from '@/lib/supabase';
import { useApp } from '@/components/Providers';
import { Avatar, Button, Field, HeartLoader, Logo, NightSky } from '@/components/ui';

export default function Pair() {
  const router = useRouter();
  const { me, setMe, refresh, toast } = useApp();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [origin, setOrigin] = useState('');

  useEffect(() => setOrigin(window.location.origin), []);
  useEffect(() => {
    if (!me) return;
    if (!me.user) router.replace('/login?next=/pair');
    else if (me.couple?.paired) router.replace('/room');
  }, [me, router]);

  // When the partner accepts, the server pings this user's channel.
  useEffect(() => {
    if (!me?.user || me.couple?.paired) return;
    const s = getSocket();
    const onPaired = async () => {
      resetSocket();
      toast("You're paired! Opening your room…", '💞');
      await refresh();
    };
    s.on('paired', onPaired);
    return () => { s.off('paired', onPaired); };
  }, [me, refresh, toast]);

  if (!me?.user || me.couple?.paired) return <HeartLoader />;
  const invite = me.couple?.inviteCode;
  const link = invite ? `${origin}${BASE_PATH}/invite/?code=${invite}` : '';

  async function createInvite() {
    setBusy(true);
    try {
      const r = await api<{ couple: Me['couple'] }>('/couple/invite', { method: 'POST' });
      setMe({ ...me!, couple: r.couple });
    } catch (e) {
      toast((e as Error).message, '⚠️');
    }
    setBusy(false);
  }

  async function join() {
    setError('');
    const c = code.trim().replace(/^.*[?&]code=/, '').replace(/^.*\/invite\//, '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    if (!c) return;
    setBusy(true);
    try {
      await api(`/invite/${c}/accept`, { method: 'POST' });
      resetSocket();
      toast("You're paired! Welcome home.", '💞');
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  }

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      toast('Copied. Now send it to your love', '💌');
    } catch {
      window.prompt('Copy this:', text);
    }
  }

  async function share() {
    if (navigator.share) {
      try { await navigator.share({ title: 'Join me on TOGETHER ❤️', text: 'Come watch movies with me 💞', url: link }); } catch {}
    } else copy(link);
  }

  return (
    <main className="relative min-h-screen px-5 py-6">
      <NightSky />
      <nav className="mx-auto flex max-w-5xl items-center justify-between">
        <Logo />
        <div className="flex items-center gap-3 text-sm text-haze">
          <Avatar user={me.user} size={32} /> <span className="hidden sm:inline">{me.user.name}</span>
          <Button
            variant="ghost" className="px-3 py-2"
            onClick={async () => { await api('/auth/logout', { method: 'POST' }); resetSocket(); await refresh(); router.replace('/'); }}
          >
            Log out
          </Button>
        </div>
      </nav>

      <section className="mx-auto mt-12 max-w-5xl text-center">
        <h1 className="font-serif text-5xl italic md:text-6xl">Bring your person in</h1>
        <p className="mx-auto mt-3 max-w-lg text-haze">Your room opens as soon as you&apos;re both here. Send an invite, or paste the one they sent you.</p>
      </section>

      <div className="mx-auto mt-12 grid max-w-5xl gap-5 md:grid-cols-2">
        <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="glass ring-glow rounded-[28px] p-7">
          <div className="mb-4 text-4xl">💌</div>
          <h2 className="text-xl font-semibold">Invite your partner</h2>
          <p className="mt-1 text-sm text-haze">They just open the link and type their name. No sign-up, no password. You lead: their screen follows yours. The link works once, for 7 days.</p>
          {invite ? (
            <div className="mt-6 space-y-3">
              <div className="rounded-2xl border border-white/10 bg-black/30 p-4 text-center">
                <div className="text-xs uppercase tracking-widest text-haze">Invite code</div>
                <div className="mt-1 font-mono text-3xl tracking-[0.3em] text-blush">{invite}</div>
              </div>
              <div className="truncate rounded-xl bg-white/5 px-3 py-2 font-mono text-xs text-haze">{link}</div>
              <div className="flex gap-2">
                <Button className="flex-1" onClick={share}>Send invite link</Button>
                <Button variant="glass" onClick={() => copy(invite)}>Copy code</Button>
              </div>
              <div className="flex items-center justify-center gap-2 pt-2 text-sm text-haze">
                <motion.span animate={{ opacity: [0.3, 1, 0.3] }} transition={{ duration: 1.8, repeat: Infinity }}>●</motion.span>
                Waiting for your partner to join…
              </div>
            </div>
          ) : (
            <Button className="mt-6 w-full" loading={busy} onClick={createInvite}>Create my invite</Button>
          )}
        </motion.div>

        <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.08 }} className="glass rounded-[28px] p-7">
          <div className="mb-4 text-4xl">🔑</div>
          <h2 className="text-xl font-semibold">I have a code</h2>
          <p className="mt-1 text-sm text-haze">Paste the invite code or link your partner sent you.</p>
          <div className="mt-6 space-y-3">
            <Field value={code} onChange={(e) => setCode(e.target.value)} placeholder="e.g. K7M2QX9A" onKeyDown={(e) => e.key === 'Enter' && join()} />
            {error && <p role="alert" className="rounded-2xl bg-rose/15 px-4 py-2.5 text-sm text-blush">{error}</p>}
            <Button className="w-full" variant="glass" loading={busy} onClick={join}>Join my partner</Button>
          </div>
        </motion.div>
      </div>
    </main>
  );
}
