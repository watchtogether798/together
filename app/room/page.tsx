'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { useApp } from '@/components/Providers';
import { Avatar, HeartLoader, IconButton, Logo, NightSky } from '@/components/ui';
import { RoomProvider, useRoom, type Tab } from '@/components/room/RoomProvider';
import { CallProvider, useCall } from '@/components/room/CallProvider';
import { CallWindow } from '@/components/room/CallWindow';
import { FloatProvider } from '@/components/room/FloatWindow';
import { WatchPanel } from '@/components/room/WatchPanel';
import { ChatPanel } from '@/components/room/ChatPanel';
import { StreamingPanel } from '@/components/room/StreamingPanel';
import { UsPanel } from '@/components/room/UsPanel';
import { LoveLayer } from '@/components/room/LoveLayer';

export default function RoomPage() {
  const { me } = useApp();
  const router = useRouter();
  useEffect(() => {
    if (!me) return;
    if (!me.user) router.replace('/login?next=/room');
    else if (!me.couple?.paired) router.replace('/pair');
  }, [me, router]);
  if (!me?.user || !me.couple?.paired) return <HeartLoader />;
  return (
    <RoomProvider>
      <CallProvider>
        <FloatProvider>
          <Room />
        </FloatProvider>
      </CallProvider>
    </RoomProvider>
  );
}

const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: 'watch', label: 'Watch', icon: '🎬' },
  { id: 'stream', label: 'Netflix', icon: '📺' },
  { id: 'us', label: 'Us', icon: '💞' },
  { id: 'chat', label: 'Chat', icon: '💬' },
];

function Room() {
  const { socket, partner, partnerOnline, connected, ready, initialPlayer, tab, setTab, chatOpen, setChatOpen, couple, isHost, started, setStarted } = useRoom();
  const call = useCall();
  const [unread, setUnread] = useState(0);
  const [isDesktop, setIsDesktop] = useState(true);
  const [everReady, setEverReady] = useState(false);

  useEffect(() => { if (ready) setEverReady(true); }, [ready]);
  useEffect(() => {
    const mq = matchMedia('(min-width: 1024px)');
    const on = () => setIsDesktop(mq.matches);
    on();
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  // On desktop, chat is a side column, not a tab.
  useEffect(() => { if (isDesktop && tab === 'chat') setTab('watch'); }, [isDesktop, tab, setTab]);
  const onUnread = useCallback((n: number) => setUnread(n), []);

  // Inside the Android app sound and video are already allowed, so skip the "Tap to start" screen.
  useEffect(() => { if (window.TogetherAndroid) setStarted(true); }, [setStarted]);

  // You lead, your partner follows: their room switches to whatever tab you open.
  useEffect(() => {
    if (isHost && partnerOnline && tab !== 'chat') socket.emit('follow:tab', { tab });
  }, [isHost, partnerOnline, tab, socket]);
  useEffect(() => {
    if (isHost) return;
    const onFollow = (d: { tab: Tab }) => d?.tab && setTab(d.tab);
    socket.on('follow:tab', onFollow);
    return () => { socket.off('follow:tab', onFollow); };
  }, [isHost, socket, setTab]);

  if (!everReady && !initialPlayer) return <><NightSky /><HeartLoader text={`Opening your room with ${partner.name}…`} /></>;

  const chatVisible = isDesktop ? chatOpen : tab === 'chat';
  const daysTogether = couple.togetherSince ? Math.floor((Date.now() - new Date(`${couple.togetherSince}T00:00:00`).getTime()) / 864e5) : null;

  return (
    <div className="flex h-dvh flex-col">
      <NightSky />
      <LoveLayer />

      {/* Browsers need one tap before sound and video can play, so the partner taps once here. */}
      {!isHost && !started && (
        <button
          onClick={() => { setStarted(true); window.dispatchEvent(new Event('together:start')); }}
          className="fixed inset-0 z-[90] grid place-items-center bg-ink/90 p-6 text-center backdrop-blur"
        >
          <div>
            <motion.div animate={{ scale: [1, 1.15, 1] }} transition={{ repeat: Infinity, duration: 1.4 }} className="text-7xl">❤️</motion.div>
            <div className="mt-5 font-serif text-4xl italic">{partner.name} is waiting</div>
            <div className="btn-love mt-8 inline-block rounded-full px-10 py-4 text-lg font-semibold">Tap to start</div>
            <p className="mt-4 text-sm text-haze">After this, {partner.name} controls everything.</p>
          </div>
        </button>
      )}

      {/* Top bar */}
      <header className="glass-strong z-30 flex items-center gap-3 border-x-0 border-t-0 px-3 pb-2.5 pt-[max(0.625rem,env(safe-area-inset-top))] md:px-5">
        <div className="hidden md:block"><Logo size="sm" /></div>
        <nav className="hidden items-center gap-1 rounded-full bg-white/5 p-1 md:ml-4 md:flex">
          {TABS.filter((t) => t.id !== 'chat').map((t) => (
            <button key={t.id} onClick={() => setTab(t.id)} className="relative rounded-full px-4 py-1.5 text-sm">
              {tab === t.id && <motion.span layoutId="tab" className="absolute inset-0 rounded-full bg-white/15" transition={{ type: 'spring', bounce: 0.2, duration: 0.5 }} />}
              <span className="relative">{t.icon} {t.label}</span>
            </button>
          ))}
        </nav>
        <div className="flex min-w-0 items-center gap-2.5 md:ml-auto">
          <Avatar user={partner} size={36} online={partnerOnline} />
          <div className="min-w-0 leading-tight">
            <div className="truncate text-sm font-semibold">{partner.name}</div>
            <div className="text-[11px] text-haze">
              {!connected ? <span className="text-amber-300">Reconnecting…</span> : partnerOnline ? (isHost ? 'Here with you · you lead' : `Here with you · ${partner.name} leads`) : 'Away'}
              {daysTogether !== null && daysTogether >= 0 && <span className="hidden sm:inline"> · {daysTogether} days together</span>}
            </div>
          </div>
        </div>
        <div className="ml-auto flex items-center gap-1.5 md:ml-3">
          {!call.inCall ? (
            <>
              <IconButton label="Start video call" onClick={() => call.join(true)}>📹</IconButton>
              <IconButton label="Start voice call" onClick={() => call.join(false)}>📞</IconButton>
            </>
          ) : (
            <IconButton label="Hang up" danger onClick={call.leave}>✕</IconButton>
          )}
          {isDesktop && (
            <IconButton label={chatOpen ? 'Hide chat' : 'Show chat'} active={chatOpen} onClick={() => setChatOpen(!chatOpen)} className="relative">
              💬{!chatOpen && unread > 0 && <span className="absolute -right-0.5 -top-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-rose px-1 text-[10px] text-white">{unread}</span>}
            </IconButton>
          )}
          <Link href="/settings" aria-label="Settings" className="glass grid h-10 w-10 place-items-center rounded-full hover:bg-white/15">⚙︎</Link>
        </div>
      </header>

      <AnimatePresence>
        {!connected && (
          <motion.div initial={{ height: 0 }} animate={{ height: 'auto' }} exit={{ height: 0 }} className="overflow-hidden bg-amber-500/15 text-center text-xs text-amber-200">
            <div className="py-1.5">You&apos;re offline. We&apos;ll reconnect automatically, and the movie will catch up.</div>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="flex min-h-0 flex-1">
        <main className="scroll-thin min-w-0 flex-1 overflow-y-auto px-3 pb-24 pt-4 md:px-6 lg:pb-8">
          {/* Every panel stays mounted so the movie and call keep going while you switch tabs. */}
          <section className={tab === 'watch' ? '' : 'hidden'}><WatchPanel /></section>
          <section className={tab === 'stream' ? '' : 'hidden'}><StreamingPanel onWatch={() => setTab('watch')} /></section>
          <section className={tab === 'us' ? '' : 'hidden'}><UsPanel onWatch={() => setTab('watch')} /></section>
          {!isDesktop && (
            <section className={tab === 'chat' ? 'glass fixed inset-x-0 bottom-[68px] top-[60px] z-20 rounded-t-3xl' : 'hidden'}>
              <ChatPanel visible={chatVisible} onUnread={onUnread} />
            </section>
          )}
        </main>
        {isDesktop && (
          <AnimatePresence initial={false}>
            {chatOpen && (
              <motion.aside initial={{ width: 0, opacity: 0 }} animate={{ width: 380, opacity: 1 }} exit={{ width: 0, opacity: 0 }}
                className="glass-strong min-h-0 shrink-0 overflow-hidden border-y-0 border-r-0">
                <div className="h-full w-[380px]"><ChatPanel visible={chatVisible} onUnread={onUnread} /></div>
              </motion.aside>
            )}
          </AnimatePresence>
        )}
      </div>

      {/* Mobile tab bar */}
      <nav className="glass-strong fixed inset-x-0 bottom-0 z-30 flex justify-around border-x-0 border-b-0 pb-[env(safe-area-inset-bottom)] lg:hidden">
        {TABS.map((t) => (
          <button key={t.id} onClick={() => setTab(t.id)} className={`relative flex flex-1 flex-col items-center gap-0.5 py-2.5 text-[11px] ${tab === t.id ? 'text-moon' : 'text-haze'}`}>
            <span className="text-xl">{t.icon}</span>{t.label}
            {t.id === 'chat' && unread > 0 && tab !== 'chat' && <span className="absolute right-[28%] top-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-rose px-1 text-[10px] text-white">{unread}</span>}
          </button>
        ))}
      </nav>

      <CallWindow />
    </div>
  );
}
