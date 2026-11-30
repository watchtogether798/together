'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { api, upload, type User } from '@/lib/api';
import { resetSocket } from '@/lib/socket';
import { useApp } from '@/components/Providers';
import { Avatar, Button, Field, HeartLoader, NightSky } from '@/components/ui';

export default function Settings() {
  const { me, setMe, refresh, toast } = useApp();
  const router = useRouter();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [pct, setPct] = useState<number | null>(null);
  const file = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (me && !me.user) router.replace('/login?next=/settings');
    if (me?.user) setName(me.user.name);
  }, [me, router]);
  if (!me?.user) return <HeartLoader />;

  async function save() {
    setBusy(true);
    try {
      const r = await api<{ user: User }>('/me', { method: 'PATCH', body: { name } });
      setMe({ ...me!, user: r.user });
      toast('Saved', '✨');
    } catch (e) {
      toast((e as Error).message, '⚠️');
    }
    setBusy(false);
  }

  async function onAvatar(f: File) {
    if (!/^image\/(png|jpe?g|gif|webp|avif)$/.test(f.type)) return toast('Please choose a JPG, PNG, WebP or GIF', '🖼️');
    if (f.size > 5e6) return toast('Please choose a photo under 5 MB', '🖼️');
    setPct(0);
    try {
      const r = await upload(f, 'avatar', f.name, setPct);
      if (r.user) setMe({ ...me!, user: r.user });
      toast('Looking lovely', '📸');
    } catch (e) {
      toast((e as Error).message, '⚠️');
    }
    setPct(null);
  }

  return (
    <main className="relative min-h-screen px-5 py-8">
      <NightSky />
      <div className="mx-auto max-w-lg">
        <Link href={me.couple?.paired ? '/room' : '/pair'} className="text-sm text-haze hover:text-moon">← Back to {me.couple?.paired ? 'our room' : 'pairing'}</Link>
        <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="glass ring-glow mt-6 rounded-[32px] p-8">
          <h1 className="font-serif text-4xl italic">Your profile</h1>
          <div className="mt-6 flex items-center gap-5">
            <button onClick={() => file.current?.click()} className="group relative rounded-full" aria-label="Change profile picture">
              <Avatar user={me.user} size={88} />
              <span className="absolute inset-0 grid place-items-center rounded-full bg-black/50 text-xs opacity-0 transition group-hover:opacity-100">
                {pct !== null ? `${pct}%` : 'Change'}
              </span>
            </button>
            <input ref={file} type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/avif" hidden onChange={(e) => e.target.files?.[0] && onAvatar(e.target.files[0])} />
            <div className="text-sm text-haze">
              <div className="text-moon">{me.user.guest ? 'Joined as a guest (no account)' : me.user.email}</div>
              {me.couple?.partner && <div className="mt-1">Paired with {me.couple.partner.name} 💞</div>}
            </div>
          </div>
          <div className="mt-6 space-y-4">
            <Field label="Name" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
            <Button className="w-full" loading={busy} onClick={save} disabled={!name.trim()}>Save</Button>
          </div>
          {me.couple?.paired && me.couple.isHost && (
            <div className="mt-8 rounded-2xl border border-white/10 p-4">
              <h2 className="font-semibold">Partner lost access?</h2>
              <p className="mt-1 text-sm text-haze">
                If {me.couple.partner?.name} joined as a guest and changed phone or cleared their browser, unpair, then send them a fresh invite link.
                Your chats, playlist and history stay in your room.
              </p>
              <Button variant="glass" className="mt-3 w-full" onClick={async () => {
                if (!window.confirm(`Unpair from ${me.couple?.partner?.name}? You can send a new invite right after.`)) return;
                try {
                  await api('/couple/unpair', { method: 'POST' });
                  resetSocket();
                  await refresh();
                  router.replace('/pair');
                } catch (e) { toast((e as Error).message, '⚠️'); }
              }}>Unpair and send a new invite</Button>
            </div>
          )}
          <div className="mt-8 border-t border-white/10 pt-6">
            <Button variant="glass" className="w-full" onClick={async () => {
              if (me.user?.guest && !window.confirm("You joined without an account, so after logging out you'll need a new invite link to get back in. Log out?")) return;
              await api('/auth/logout', { method: 'POST' }); resetSocket(); await refresh(); router.replace('/');
            }}>
              Log out
            </Button>
          </div>
        </motion.div>
      </div>
    </main>
  );
}
