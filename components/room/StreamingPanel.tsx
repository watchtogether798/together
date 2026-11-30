'use client';
import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { useRoom } from './RoomProvider';
import { useApp } from '@/components/Providers';
import { Avatar } from '@/components/ui';
import { useFloat } from './FloatWindow';

/**
 * "Netflix & more": a simple way to watch the big streaming services together.
 * Netflix, Prime Video and Disney+ only play on their own apps and sites, so a website can't
 * press pause on your partner's screen. Instead you each open the same episode, get ready,
 * and use a shared 3-2-1 countdown plus "Pause for both" / "Play for both" alerts.
 */
const SERVICES = [
  { name: 'Netflix', url: 'https://www.netflix.com/', color: 'from-[#e50914] to-[#5c0307]', letter: 'N' },
  { name: 'Prime Video', url: 'https://www.primevideo.com/', color: 'from-[#00a8e1] to-[#062b44]', letter: 'prime' },
  { name: 'Disney+', url: 'https://www.disneyplus.com/', color: 'from-[#1b4fe0] to-[#06123f]', letter: 'D+' },
  { name: 'YouTube', url: '', color: 'from-[#ff0000] to-[#4d0000]', letter: '▶' },
];

type Alert = { kind: 'pause' | 'play' | 'countdown'; byName: string; id: number };

/** A short, soft two-note chime so your partner notices even if they're looking at the TV. */
function chime() {
  try {
    const ac = new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
    [880, 1320].forEach((f, i) => {
      const o = ac.createOscillator(), g = ac.createGain();
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, ac.currentTime + i * 0.16);
      g.gain.exponentialRampToValueAtTime(0.25, ac.currentTime + i * 0.16 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + i * 0.16 + 0.35);
      o.connect(g).connect(ac.destination);
      o.start(ac.currentTime + i * 0.16);
      o.stop(ac.currentTime + i * 0.16 + 0.4);
    });
  } catch {}
}
const buzz = (p: number | number[]) => { try { navigator.vibrate?.(p); } catch {} };

export function StreamingPanel({ onWatch }: { onWatch: () => void }) {
  const { socket, me, partner, partnerOnline, isHost } = useRoom();
  const [openPrompt, setOpenPrompt] = useState<{ name: string; url: string } | null>(null);
  const float = useFloat();
  const { toast } = useApp();
  const [service, setService] = useState<string | null>(null);
  const [partnerService, setPartnerService] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [partnerReady, setPartnerReady] = useState(false);
  const [count, setCount] = useState<string | null>(null);
  const [alert, setAlert] = useState<Alert | null>(null);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);

  function runCountdown(byName: string) {
    timers.current.forEach(clearTimeout);
    setAlert(null);
    ['3', '2', '1', 'Play!'].forEach((s, i) =>
      timers.current.push(setTimeout(() => { setCount(s); buzz(s === 'Play!' ? [120, 60, 220] : 60); if (s === 'Play!') chime(); }, i * 1000)),
    );
    timers.current.push(setTimeout(() => setCount(null), 4800));
    if (byName !== me.name) toast(`${byName} started the countdown`, '⏱️');
  }

  useEffect(() => {
    const onOpen = (d: { name: string; url: string; byName: string }) => {
      setPartnerService(d.name);
      // You lead: your partner gets one big button to open the same app.
      if (!isHost && d.url) setOpenPrompt({ name: d.name, url: d.url });
      else toast(`${d.byName} opened ${d.name}`, '🍿');
    };
    const onReady = (d: { ready: boolean }) => setPartnerReady(!!d.ready);
    const onCountdown = (d: { byName: string }) => runCountdown(d.byName || partner.name);
    const onAlert = (d: { kind: 'pause' | 'play'; byName: string }) => {
      if (d.kind === 'play') return runCountdown(d.byName);
      setAlert({ kind: d.kind, byName: d.byName, id: Date.now() });
      buzz([200, 100, 200]);
      chime();
    };
    socket.on('stream:open', onOpen);
    socket.on('stream:ready', onReady);
    socket.on('stream:countdown', onCountdown);
    socket.on('stream:alert', onAlert);
    return () => {
      socket.off('stream:open', onOpen);
      socket.off('stream:ready', onReady);
      socket.off('stream:countdown', onCountdown);
      socket.off('stream:alert', onAlert);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [socket, partner.name, isHost]);

  // When your partner reconnects, tell them again whether you're ready.
  useEffect(() => { if (partnerOnline) socket.emit('stream:ready', ready); }, [partnerOnline, ready, socket]);

  function open(s: (typeof SERVICES)[number]) {
    if (!s.url) return onWatch(); // YouTube plays and syncs right inside TOGETHER
    // On Chrome/Edge computers, a small TOGETHER window floats on top of the movie.
    float.open({ name: s.name, url: s.url });
    setService(s.name);
    socket.emit('stream:open', { name: s.name, url: s.url });
  }

  function toggleReady() {
    const next = !ready;
    setReady(next);
    socket.emit('stream:ready', next);
  }

  function pauseBoth() {
    socket.emit('stream:alert', { kind: 'pause' });
    toast(`Told ${partner.name} to pause`, '⏸️');
    buzz(60);
  }

  const both = ready && partnerReady;

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4">
      <div className="text-center">
        <h2 className="font-serif text-3xl italic sm:text-4xl">Netflix & more</h2>
        <p className="mx-auto mt-1 max-w-md text-sm text-haze">Each of you plays it on your own account. We help you press play at the same moment.</p>
      </div>

      {/* Step 1 */}
      <Step n={1} title="Open the same app" done={!!service}>
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          {SERVICES.map((s) => (
            <motion.button key={s.name} whileTap={{ scale: 0.96 }} onClick={() => open(s)}
              className={`relative flex aspect-[4/3] flex-col justify-between overflow-hidden rounded-2xl bg-gradient-to-br ${s.color} p-3 text-left ring-1 ring-white/10 ${service === s.name ? 'ring-2 ring-white' : ''}`}>
              <span className="text-2xl font-black tracking-tight">{s.letter}</span>
              <span className="text-sm font-semibold">{s.name}</span>
              {partnerService === s.name && (
                <span className="absolute right-2 top-2"><Avatar user={partner} size={22} /></span>
              )}
            </motion.button>
          ))}
        </div>
        {partnerService && (
          <p className="mt-3 text-sm text-haze"><b className="text-moon">{partner.name}</b> opened {partnerService}.</p>
        )}
        <p className="mt-2 text-xs text-haze/80">YouTube plays right here and syncs by itself, no countdown needed.</p>
      </Step>

      {/* Step 2 */}
      <Step n={2} title="Find the same episode, then tap ready" done={both}>
        <div className="flex items-center gap-3">
          <button onClick={toggleReady}
            className={`flex-1 rounded-2xl py-4 text-base font-semibold transition active:scale-[.98] ${ready ? 'bg-emerald-500/90 text-white' : 'btn-love text-white'}`}>
            {ready ? '✓ I’m ready' : 'I’m ready'}
          </button>
          <div className={`flex items-center gap-2 rounded-2xl px-3 py-3 text-sm ${partnerReady ? 'bg-emerald-500/15 text-emerald-300' : 'bg-white/5 text-haze'}`}>
            <Avatar user={partner} size={26} online={partnerOnline} />
            {partnerReady ? 'Ready' : partnerOnline ? 'Not yet' : 'Offline'}
          </div>
        </div>
      </Step>

      {/* Step 3 */}
      <Step n={3} title="Press play together" done={false}>
        <motion.button whileTap={{ scale: 0.97 }} onClick={() => socket.emit('stream:countdown')}
          className={`w-full rounded-2xl py-5 text-lg font-bold transition ${both ? 'btn-love text-white' : 'glass text-moon'}`}>
          ▶ 3-2-1 Play together
        </motion.button>
        <div className="mt-2.5 grid grid-cols-2 gap-2.5">
          <button onClick={pauseBoth} className="glass rounded-2xl py-4 font-semibold active:scale-[.98]">⏸ Pause for both</button>
          <button onClick={() => socket.emit('stream:countdown')} className="glass rounded-2xl py-4 font-semibold active:scale-[.98]">▶ Play for both</button>
        </div>
        {float.supported && (
          <button onClick={() => float.open()} className="mt-2.5 w-full rounded-2xl border border-white/10 py-3 text-sm text-moon hover:bg-white/5">
            🪟 {float.isOpen ? 'Mini window is open' : 'Float TOGETHER over the movie'}
          </button>
        )}
        <p className="mt-3 text-xs leading-relaxed text-haze/80">
          On “Play!”, both press play. “Pause for both” flashes and buzzes on {partner.name}’s screen so they pause too.
          Watching on a phone? Keep a voice call going in TOGETHER and you can just say “pause”.
        </p>
      </Step>

      {/* Big countdown, shown on both screens */}
      <AnimatePresence>
        {count && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 z-[80] grid place-items-center bg-black/80 backdrop-blur-sm" onClick={() => setCount(null)}>
            <motion.div key={count} initial={{ scale: 0.4, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 1.6, opacity: 0 }}
              className="text-center font-serif text-[120px] italic leading-none text-blush sm:text-[180px]">
              {count}
              {count === 'Play!' && <div className="mt-4 font-sans text-lg not-italic text-white">Press play now ▶</div>}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Your partner opened Netflix etc.: one tap opens it here too */}
      <AnimatePresence>
        {openPrompt && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 z-[80] grid place-items-center bg-ink/90 p-6 text-center backdrop-blur">
            <div>
              <Avatar user={partner} size={72} />
              <div className="mt-4 text-2xl font-semibold">{partner.name} opened {openPrompt.name}</div>
              <p className="mt-2 text-haze">Open it too and pick the same episode.</p>
              <button onClick={() => { float.open(openPrompt); setService(openPrompt.name); setOpenPrompt(null); }}
                className="btn-love mt-8 rounded-full px-10 py-4 text-lg font-semibold">Open {openPrompt.name}</button>
              <button onClick={() => setOpenPrompt(null)} className="mt-4 block w-full text-sm text-haze">Not now</button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Pause alert from your partner */}
      <AnimatePresence>
        {alert && (
          <motion.div key={alert.id} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 z-[80] grid place-items-center bg-rose/90 p-6 text-center" onClick={() => setAlert(null)}>
            <div>
              <motion.div animate={{ scale: [1, 1.15, 1] }} transition={{ repeat: Infinity, duration: 0.9 }} className="text-8xl">⏸</motion.div>
              <div className="mt-4 text-3xl font-bold">{alert.byName} paused</div>
              <div className="mt-2 text-lg text-white/85">Pause yours too</div>
              <button className="mt-8 rounded-full bg-white px-8 py-3 font-semibold text-rose">OK, paused</button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function Step({ n, title, done, children }: { n: number; title: string; done: boolean; children: React.ReactNode }) {
  return (
    <section className="glass rounded-3xl p-4 sm:p-5">
      <h3 className="mb-3 flex items-center gap-2.5 font-semibold">
        <span className={`grid h-7 w-7 place-items-center rounded-full text-sm ${done ? 'bg-emerald-500 text-white' : 'bg-white/10'}`}>{done ? '✓' : n}</span>
        {title}
      </h3>
      {children}
    </section>
  );
}
