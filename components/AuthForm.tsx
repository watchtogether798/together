'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import { motion } from 'framer-motion';
import { api, type Me } from '@/lib/api';
import { useApp } from '@/components/Providers';
import { Button, Field, Logo, NightSky } from '@/components/ui';
import { resetSocket } from '@/lib/socket';

export function AuthForm({ mode }: { mode: 'login' | 'signup' }) {
  const router = useRouter();
  const { refresh } = useApp();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);

  const nextUrl = () => {
    const n = new URLSearchParams(window.location.search).get('next');
    return n && n.startsWith('/') && !n.startsWith('//') ? n : null;
  };
  const [query, setQuery] = useState('');
  useEffect(() => setQuery(window.location.search), []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const r = await api<{ needsConfirm?: boolean }>(`/auth/${mode}`, {
        body: mode === 'signup' ? { name, email, password, next: nextUrl() || '/pair' } : { email, password },
      });
      if (r.needsConfirm) {
        setSent(true);
        setLoading(false);
        return;
      }
      resetSocket();
      const me: Me = await refresh();
      router.replace(nextUrl() || (me.couple?.paired ? '/room' : '/pair'));
    } catch (err) {
      setError((err as Error).message);
      setLoading(false);
    }
  }

  return (
    <main className="relative grid min-h-screen place-items-center px-5 py-10">
      <NightSky />
      <motion.div
        initial={{ opacity: 0, y: 24, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ duration: 0.6 }}
        className="glass ring-glow w-full max-w-md rounded-[32px] p-8 md:p-10"
      >
        <div className="mb-8 text-center">
          <Logo />
          <h1 className="mt-6 font-serif text-4xl italic">{mode === 'signup' ? 'Begin your story' : 'Welcome back'}</h1>
          <p className="mt-2 text-sm text-haze">
            {mode === 'signup' ? 'Create your account, then invite your person.' : 'Your room missed you.'}
          </p>
        </div>
        {sent ? (
          <div className="space-y-3 text-center">
            <div className="text-5xl">💌</div>
            <h2 className="text-xl font-semibold">Check your inbox</h2>
            <p className="text-sm text-haze">We sent a confirmation link to <b className="text-moon">{email}</b>. Open it on this device and you&apos;ll come straight back here, signed in.</p>
          </div>
        ) : (
        <form onSubmit={submit} className="space-y-4">
          {mode === 'signup' && (
            <Field label="Your name" value={name} onChange={(e) => setName(e.target.value)} placeholder="What should they call you?" autoComplete="name" required maxLength={40} />
          )}
          <Field label="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" autoComplete="email" required />
          <Field
            label="Password" type="password" value={password} onChange={(e) => setPassword(e.target.value)}
            placeholder={mode === 'signup' ? 'At least 8 characters' : '••••••••'} autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
            required minLength={mode === 'signup' ? 8 : undefined}
          />
          {error && (
            <motion.p initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} role="alert" className="rounded-2xl bg-rose/15 px-4 py-2.5 text-sm text-blush">
              {error}
            </motion.p>
          )}
          <Button type="submit" loading={loading} className="w-full py-3.5 text-base">
            {mode === 'signup' ? 'Create account' : 'Log in'}
          </Button>
        </form>
        )}
        <p className="mt-6 text-center text-sm text-haze">
          {mode === 'signup' ? 'Already have an account? ' : 'New here? '}
          <Link href={`/${mode === 'signup' ? 'login' : 'signup'}${query}`} className="font-medium text-blush hover:underline">
            {mode === 'signup' ? 'Log in' : 'Create an account'}
          </Link>
        </p>
      </motion.div>
    </main>
  );
}
