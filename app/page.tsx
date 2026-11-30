'use client';
import Link from 'next/link';
import { motion } from 'framer-motion';
import { useApp } from '@/components/Providers';
import { Logo, NightSky } from '@/components/ui';

const features = [
  { icon: '🎬', title: 'Watch in perfect sync', text: 'Play, pause and skip together. Join late and you land on the exact same second.' },
  { icon: '📹', title: 'See each other', text: 'An HD video call floats over the movie. Drag it anywhere, resize it, or pop it out.' },
  { icon: '💬', title: 'Whisper while you watch', text: 'Chat with GIFs, photos, voice notes and stickers, with read receipts and typing dots.' },
  { icon: '🍿', title: 'Netflix, Prime, Disney+', text: 'Each of you plays it on your own account. A shared 3-2-1 countdown gets you pressing play together.' },
  { icon: '🌙', title: 'Little rituals', text: 'A daily question, a relationship timer, an anniversary countdown, and hugs on demand.' },
  { icon: '🔒', title: 'Just the two of you', text: 'One private room per couple. Strangers can never get in, and your chats stay yours.' },
];

export default function Home() {
  const { me } = useApp();
  const signedIn = !!me?.user;
  const cta = signedIn ? (me?.couple?.paired ? '/room' : '/pair') : '/signup';

  return (
    <main className="relative min-h-screen overflow-hidden">
      <NightSky />
      <nav className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-4 py-5 sm:px-6 sm:py-6">
        <Logo size="sm" />
        <div className="flex shrink-0 items-center gap-1 whitespace-nowrap sm:gap-2">
          {signedIn ? (
            <Link href={cta} className="btn-love rounded-full px-5 py-2.5 text-sm font-semibold">Open our room</Link>
          ) : (
            <>
              <Link href="/login" className="rounded-full px-3 py-2 text-sm text-haze hover:text-moon">Log in</Link>
              <Link href="/signup" className="glass rounded-full px-4 py-2 text-sm font-semibold hover:bg-white/10">Sign up</Link>
            </>
          )}
        </div>
      </nav>

      <section className="mx-auto max-w-6xl px-6 pb-24 pt-14 text-center md:pt-24">
        <motion.p
          initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6 }}
          className="glass mx-auto mb-8 inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-xs tracking-wide text-haze"
        >
          <span className="h-1.5 w-1.5 rounded-full bg-blush" /> A private digital home for long-distance couples
        </motion.p>
        <motion.h1
          initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.8, delay: 0.1 }}
          className="mx-auto max-w-4xl text-5xl font-semibold leading-[1.02] tracking-tight md:text-7xl"
        >
          Miles apart.
          <br />
          <span className="text-gradient font-serif text-6xl italic md:text-8xl">Same couch.</span>
        </motion.h1>
        <motion.p
          initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.8, delay: 0.25 }}
          className="mx-auto mt-7 max-w-xl text-lg text-haze"
        >
          Watch movies in perfect sync, see each other&apos;s faces, and talk the whole way through, as if you were sharing a blanket.
        </motion.p>
        <motion.div
          initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.8, delay: 0.4 }}
          className="mt-10 flex flex-wrap items-center justify-center gap-3"
        >
          <Link href={cta} className="btn-love rounded-full px-8 py-4 text-base font-semibold transition hover:brightness-110">
            {signedIn ? 'Go to our room ❤' : 'Create our space ❤'}
          </Link>
          {!signedIn && (
            <Link href="/login" className="glass rounded-full px-8 py-4 text-base font-semibold hover:bg-white/10">
              I have an invite
            </Link>
          )}
        </motion.div>

        {/* A little preview of the room */}
        <motion.div
          initial={{ opacity: 0, y: 40, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ duration: 1, delay: 0.55 }}
          className="glass ring-glow relative mx-auto mt-20 aspect-[16/9] max-w-4xl overflow-hidden rounded-[28px] p-2 text-left"
        >
          <div className="relative h-full w-full overflow-hidden rounded-[22px] bg-gradient-to-br from-[#1d1240] via-[#0d1030] to-[#2a0e2c]">
            <div className="absolute inset-0 bg-[radial-gradient(circle_at_30%_40%,rgba(255,126,182,.25),transparent_50%)]" />
            <div className="absolute left-6 top-6 text-xs uppercase tracking-[0.3em] text-white/50">Now watching together</div>
            <div className="absolute left-6 top-12 font-serif text-3xl italic md:text-5xl">Before Sunrise</div>
            <div className="glass absolute bottom-5 left-5 right-5 rounded-2xl p-3">
              <div className="flex items-center gap-3 text-xs text-white/70">
                <span>▶</span>
                <div className="h-1 flex-1 rounded-full bg-white/15"><div className="h-full w-2/5 rounded-full bg-blush" /></div>
                <span>41:08</span>
              </div>
            </div>
            <motion.div
              drag dragConstraints={{ left: -300, right: 0, top: 0, bottom: 100 }}
              className="glass absolute right-5 top-5 h-[34%] w-[26%] cursor-grab overflow-hidden rounded-2xl active:cursor-grabbing"
            >
              <div className="grid h-full w-full place-items-center bg-gradient-to-br from-rose/40 to-violet/40 text-3xl">🥰</div>
            </motion.div>
            <div className="glass absolute bottom-24 right-5 rounded-2xl rounded-br-sm px-3 py-2 text-sm">this scene 😭❤️</div>
          </div>
        </motion.div>
      </section>

      <section className="mx-auto grid max-w-6xl gap-4 px-6 pb-28 sm:grid-cols-2 lg:grid-cols-3">
        {features.map((f, i) => (
          <motion.div
            key={f.title}
            initial={{ opacity: 0, y: 24 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} transition={{ delay: i * 0.06 }}
            className="glass rounded-3xl p-6"
          >
            <div className="mb-4 text-3xl">{f.icon}</div>
            <h3 className="mb-1.5 text-lg font-semibold">{f.title}</h3>
            <p className="text-sm leading-relaxed text-haze">{f.text}</p>
          </motion.div>
        ))}
      </section>

      <footer className="pb-10 text-center text-sm text-haze">Made for everyone counting down the days ❤</footer>
    </main>
  );
}
