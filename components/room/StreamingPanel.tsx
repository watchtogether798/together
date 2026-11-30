'use client';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { useRoom } from './RoomProvider';
import { useApp } from '@/components/Providers';
import { Avatar, Button, Card, IconButton } from '@/components/ui';
import { api, fmtTime } from '@/lib/api';
import { detectSource } from '@/lib/engines';

const SERVICES = [
  { name: 'Netflix', url: 'https://www.netflix.com/browse', color: 'from-[#e50914] to-[#6b0309]', letter: 'N', sync: true },
  { name: 'Prime Video', url: 'https://www.primevideo.com/', color: 'from-[#00a8e1] to-[#08304a]', letter: 'P', sync: true },
  { name: 'Disney+', url: 'https://www.disneyplus.com/', color: 'from-[#113ccf] to-[#06123f]', letter: 'D+', sync: true },
  { name: 'YouTube', url: 'https://www.youtube.com/', color: 'from-[#ff0000] to-[#5a0000]', letter: '▶', sync: true },
];
// These services forbid being shown inside other websites, so they open in their own window.
const NO_FRAME = /(^|\.)(netflix\.com|primevideo\.com|amazon\.[a-z.]+|disneyplus\.com|hulu\.com|max\.com|tv\.apple\.com|google\.com|facebook\.com|instagram\.com|x\.com|twitter\.com|youtube\.com)$/i;

type Bookmark = { id: number; title: string; url: string };
type ExtState = { installed: boolean; players: number; site?: string; title?: string; time?: number; paused?: boolean };
type PartnerStream = { ext?: boolean; site?: string; title?: string; time?: number; paused?: boolean };

function toUrl(input: string) {
  const s = input.trim();
  if (!s) return null;
  if (/^https?:\/\//i.test(s)) return s;
  if (/^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(s)) return `https://${s}`;
  return `https://duckduckgo.com/?q=${encodeURIComponent(s)}`;
}
const hostOf = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };

/**
 * The streaming hub + private browser.
 * Netflix, Prime Video and Disney+ only play on their own official sites, signed in with each
 * partner's own account. We open them in a dedicated window, and the TOGETHER browser extension
 * syncs play / pause / seek through this room. We never touch the protected video itself.
 */
export function StreamingPanel({ onWatch }: { onWatch: () => void }) {
  const { socket, partner } = useRoom();
  const { toast } = useApp();
  const [address, setAddress] = useState('');
  const [history, setHistory] = useState<string[]>([]);
  const [pos, setPos] = useState(-1);
  const [frameKey, setFrameKey] = useState(0);
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
  const [recent, setRecent] = useState<Bookmark[]>([]);
  const [ext, setExt] = useState<ExtState>({ installed: false, players: 0 });
  const [partnerStream, setPartnerStream] = useState<PartnerStream>({});
  const [partnerOpened, setPartnerOpened] = useState<{ url: string; name: string; byName: string } | null>(null);
  const [external, setExternal] = useState<{ url: string; name: string } | null>(null);
  const [countdown, setCountdown] = useState<string | null>(null);
  const frameBox = useRef<HTMLDivElement>(null);
  const win = useRef<Window | null>(null);
  const extRef = useRef(ext);
  extRef.current = ext;

  const current = pos >= 0 ? history[pos] : null;

  const loadMarks = useCallback(() => {
    api<{ bookmarks: Bookmark[]; recent: Bookmark[] }>('/bookmarks').then((r) => { setBookmarks(r.bookmarks); setRecent(r.recent); }).catch(() => {});
  }, []);
  useEffect(() => {
    loadMarks();
    socket.on('bookmarks', loadMarks);
    return () => { socket.off('bookmarks', loadMarks); };
  }, [socket, loadMarks]);

  // ---------- bridge to the TOGETHER browser extension ----------
  useEffect(() => {
    const toExt = (msg: object) => window.postMessage({ __together: 'to-ext', ...msg }, window.location.origin);
    const onMessage = (e: MessageEvent) => {
      if (e.source !== window || e.data?.__together !== 'from-ext') return;
      const d = e.data;
      if (d.type === 'hello' || d.type === 'status') {
        const next = { installed: true, players: d.players ?? 0, site: d.site, title: d.title, time: d.time, paused: d.paused };
        setExt(next);
        socket.emit('stream:status', { ext: true, site: d.site, title: d.title, time: d.time, paused: d.paused });
      }
      if (d.type === 'sync') socket.emit('stream:sync', d); // my player → partner
    };
    addEventListener('message', onMessage);
    toExt({ type: 'ping' });
    const ping = setInterval(() => toExt({ type: 'ping' }), 4000);

    const onPartnerSync = (d: { action: string; time: number; site?: string; byName: string; force?: boolean; paused?: boolean }) => {
      if (extRef.current.installed && extRef.current.players > 0) toExt({ type: 'apply', ...d });
      else {
        const verb = d.action === 'pause' ? 'paused' : d.action === 'play' ? 'pressed play' : 'jumped';
        toast(`${d.byName} ${verb} ${d.site || ''} at ${fmtTime(d.time)}. Match it on your side`, '📺');
      }
    };
    const onPartnerStatus = (d: PartnerStream) => setPartnerStream(d);
    const onOpen = (d: { url: string; name: string; byName: string }) => {
      setPartnerOpened(d);
      toast(`${d.byName} opened ${d.name}`, '🍿');
    };
    const onCountdown = (d: { byName: string }) => {
      ['3', '2', '1', 'Play! ▶'].forEach((s, i) => setTimeout(() => setCountdown(s), i * 1000));
      setTimeout(() => setCountdown(null), 4600);
      toast(`${d.byName} started the countdown`, '⏱️');
    };
    socket.on('stream:sync', onPartnerSync);
    socket.on('stream:status', onPartnerStatus);
    socket.on('stream:open', onOpen);
    socket.on('stream:countdown', onCountdown);
    return () => {
      removeEventListener('message', onMessage);
      clearInterval(ping);
      socket.off('stream:sync', onPartnerSync);
      socket.off('stream:status', onPartnerStatus);
      socket.off('stream:open', onOpen);
      socket.off('stream:countdown', onCountdown);
    };
  }, [socket, toast]);

  function openExternal(url: string, name: string, tell = true) {
    win.current = window.open(url, 'together-stream', 'popup,width=1280,height=800');
    if (!win.current) toast('Your browser blocked the window. Allow pop-ups for TOGETHER', '🪟');
    setExternal({ url, name });
    if (tell) socket.emit('stream:open', { url, name });
  }

  function navigate(raw: string, push = true) {
    const url = toUrl(raw);
    if (!url) return;
    const yt = detectSource(url);
    if (yt?.kind === 'youtube') {
      // YouTube officially supports embedded, synced playback, so use the shared player.
      socket.emit('player:load', { ...yt, title: 'YouTube video', poster: `https://i.ytimg.com/vi/${yt.source}/hqdefault.jpg` });
      toast('Opening in your synced player', '▶️');
      onWatch();
      return;
    }
    api('/bookmarks', { body: { kind: 'recent', url, title: hostOf(url) } }).then(loadMarks).catch(() => {});
    if (NO_FRAME.test(hostOf(url))) {
      openExternal(url, hostOf(url));
      setAddress(url);
      return;
    }
    if (push) {
      const h = [...history.slice(0, pos + 1), url];
      setHistory(h);
      setPos(h.length - 1);
    }
    setAddress(url);
    setExternal(null);
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    navigate(address);
  }

  const isBookmarked = current && bookmarks.some((b) => b.url === current);
  async function toggleBookmark() {
    if (!current) return;
    const b = bookmarks.find((x) => x.url === current);
    if (b) await api(`/bookmarks/${b.id}`, { method: 'DELETE' });
    else await api('/bookmarks', { body: { url: current, title: hostOf(current) } });
    loadMarks();
  }

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-4">
      {/* Browser chrome */}
      <div className="glass-strong ring-glow overflow-hidden rounded-[28px]">
        <form onSubmit={submit} className="flex items-center gap-1.5 border-b border-white/5 p-2.5">
          <IconButton type="button" label="Back" disabled={pos <= 0} onClick={() => { setPos(pos - 1); setAddress(history[pos - 1]); }} className="disabled:opacity-30">←</IconButton>
          <IconButton type="button" label="Forward" disabled={pos >= history.length - 1} onClick={() => { setPos(pos + 1); setAddress(history[pos + 1]); }} className="disabled:opacity-30">→</IconButton>
          <IconButton type="button" label="Reload" onClick={() => (current ? setFrameKey((k) => k + 1) : external && openExternal(external.url, external.name, false))}>↻</IconButton>
          <IconButton type="button" label="Home" onClick={() => { setPos(-1); setAddress(''); setExternal(null); }}>⌂</IconButton>
          <div className="relative flex-1">
            <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-xs text-haze">🔒</span>
            <input value={address} onChange={(e) => setAddress(e.target.value)} placeholder="Search or enter an address"
              className="w-full rounded-full border border-white/10 bg-black/30 py-2.5 pl-9 pr-4 text-sm outline-none focus:border-blush/50" />
          </div>
          <IconButton type="button" label={isBookmarked ? 'Remove bookmark' : 'Bookmark'} disabled={!current} onClick={toggleBookmark} className="disabled:opacity-30">{isBookmarked ? '★' : '☆'}</IconButton>
          <IconButton type="button" label="Fullscreen" disabled={!current} onClick={() => frameBox.current?.requestFullscreen?.().catch(() => {})} className="hidden disabled:opacity-30 sm:grid">⤢</IconButton>
        </form>

        <div ref={frameBox} className="relative min-h-[420px] bg-black/30">
          {current ? (
            <>
              <iframe key={`${current}-${frameKey}`} src={current} title="Browser" className="h-[65vh] w-full bg-white"
                sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-presentation" referrerPolicy="no-referrer" allow="fullscreen; encrypted-media; picture-in-picture" />
              <div className="glass-strong absolute bottom-3 right-3 flex items-center gap-2 rounded-full py-1 pl-3 pr-1 text-xs">
                Page blank? Some sites refuse to load inside others.
                <Button variant="glass" className="px-3 py-1.5 text-xs" onClick={() => openExternal(current, hostOf(current))}>Open in window</Button>
              </div>
            </>
          ) : external ? (
            <ExternalCard name={external.name} ext={ext} partner={partner} partnerStream={partnerStream}
              onFocus={() => (win.current && !win.current.closed ? win.current.focus() : openExternal(external.url, external.name, false))}
              onSync={() => window.postMessage({ __together: 'to-ext', type: 'report' }, location.origin)}
              onCountdown={() => socket.emit('stream:countdown')} />
          ) : (
            <div className="p-5 md:p-7">
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                {SERVICES.map((s) => (
                  <motion.button key={s.name} whileHover={{ y: -4 }} whileTap={{ scale: 0.97 }} onClick={() => navigate(s.url)}
                    className={`relative aspect-[16/10] overflow-hidden rounded-2xl bg-gradient-to-br ${s.color} p-4 text-left ring-1 ring-white/10`}>
                    <span className="text-3xl font-black tracking-tight">{s.letter}</span>
                    <span className="absolute bottom-3 left-4 text-sm font-semibold">{s.name}</span>
                    <span className="absolute bottom-3 right-3 rounded-full bg-black/30 px-2 py-0.5 text-[10px]">{s.name === 'YouTube' ? 'plays here' : 'synced'}</span>
                  </motion.button>
                ))}
              </div>
              {partnerOpened && (
                <div className="mt-4 flex items-center gap-3 rounded-2xl bg-rose/10 p-3 text-sm">
                  <Avatar user={partner} size={28} />
                  <span className="flex-1">{partnerOpened.byName} opened <b>{partnerOpened.name}</b></span>
                  <Button className="px-4 py-1.5" onClick={() => openExternal(partnerOpened.url, partnerOpened.name, false)}>Open it too</Button>
                </div>
              )}
              <div className="mt-6 grid gap-6 md:grid-cols-2">
                <MarkList title="Bookmarks" items={bookmarks} empty="Star a page to save it for both of you." onOpen={navigate}
                  onRemove={(id) => api(`/bookmarks/${id}`, { method: 'DELETE' }).then(loadMarks)} />
                <MarkList title="Recently visited" items={recent} empty="Places you open will show up here." onOpen={navigate} />
              </div>
            </div>
          )}

          <AnimatePresence>
            {countdown && (
              <motion.div key={countdown} initial={{ scale: 0.4, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 1.6, opacity: 0 }}
                className="absolute inset-0 z-10 grid place-items-center bg-black/60 font-serif text-8xl italic text-blush">{countdown}</motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <Card className="md:col-span-2">
          <h3 className="text-lg font-semibold">How streaming sync works</h3>
          <ol className="mt-3 space-y-2 text-sm text-haze">
            <li><b className="text-moon">1.</b> Each of you signs in to <b className="text-moon">your own</b> Netflix, Prime Video or Disney+ account. Both of you need a subscription, and the title has to be available in both of your countries.</li>
            <li><b className="text-moon">2.</b> Install the <b className="text-moon">TOGETHER extension</b> in Chrome or Edge, from the <code className="rounded bg-white/10 px-1">extension</code> folder via chrome://extensions → Developer mode → Load unpacked.</li>
            <li><b className="text-moon">3.</b> Open the service here. It opens in its own window, and you both play the same episode.</li>
            <li><b className="text-moon">4.</b> Play, pause and skip sync between you while this room stays open. If you drift apart, press <b className="text-moon">Sync {partner.name} to me</b>.</li>
          </ol>
          <p className="mt-3 text-xs text-haze/80">TOGETHER only sends play/pause/seek commands. It never reads, records or re-streams the protected video. On a phone or TV, use the 3-2-1 countdown and press play at the same moment.</p>
        </Card>
        <Card>
          <h3 className="text-lg font-semibold">Sync status</h3>
          <div className="mt-3 space-y-3 text-sm">
            <StatusRow label="Your extension" ok={ext.installed} text={ext.installed ? (ext.players ? `${ext.site} connected` : 'Ready. Open a service') : 'Not installed'} />
            <StatusRow label={`${partner.name}'s extension`} ok={!!partnerStream.ext} text={partnerStream.ext ? (partnerStream.site ? `${partnerStream.site}${partnerStream.time ? ` · ${fmtTime(partnerStream.time)}` : ''}` : 'Ready') : 'Not detected'} />
          </div>
          <div className="mt-4 flex gap-2">
            <Button variant="glass" className="flex-1 px-3" onClick={() => socket.emit('stream:countdown')}>⏱️ 3-2-1</Button>
            <Button variant="glass" className="flex-1 px-3" disabled={!ext.players} onClick={() => window.postMessage({ __together: 'to-ext', type: 'report' }, location.origin)}>🔁 Sync</Button>
          </div>
        </Card>
      </div>
    </div>
  );
}

function StatusRow({ label, ok, text }: { label: string; ok: boolean; text: string }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-xl bg-black/20 px-3 py-2">
      <span className="text-haze">{label}</span>
      <span className="flex items-center gap-1.5"><span className={`h-2 w-2 rounded-full ${ok ? 'bg-emerald-400' : 'bg-zinc-500'}`} />{text}</span>
    </div>
  );
}

function MarkList({ title, items, empty, onOpen, onRemove }: { title: string; items: Bookmark[]; empty: string; onOpen: (u: string) => void; onRemove?: (id: number) => void }) {
  return (
    <div>
      <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-haze">{title}</h4>
      {items.length === 0 ? <p className="text-sm text-haze/70">{empty}</p> : (
        <ul className="space-y-1">
          {items.map((b) => (
            <li key={b.id} className="group flex items-center gap-2 rounded-xl px-2 py-1.5 hover:bg-white/5">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`https://icons.duckduckgo.com/ip3/${hostOf(b.url)}.ico`} alt="" className="h-4 w-4 rounded" />
              <button onClick={() => onOpen(b.url)} className="min-w-0 flex-1 truncate text-left text-sm">{b.title}</button>
              {onRemove && <button onClick={() => onRemove(b.id)} className="text-xs text-haze opacity-0 group-hover:opacity-100">✕</button>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ExternalCard({ name, ext, partner, partnerStream, onFocus, onSync, onCountdown }: {
  name: string; ext: ExtState; partner: { name: string; avatar: string | null }; partnerStream: PartnerStream;
  onFocus: () => void; onSync: () => void; onCountdown: () => void;
}) {
  return (
    <div className="grid min-h-[420px] place-items-center p-6 text-center">
      <div className="max-w-md">
        <div className="text-5xl">🪟</div>
        <h3 className="mt-4 font-serif text-3xl italic">{name} is open in its own window</h3>
        <p className="mt-2 text-sm text-haze">
          Streaming services only play on their official site, signed in to your own account. Keep this room open for the call and chat.
        </p>
        <div className="mt-5 space-y-2 text-left text-sm">
          <StatusRow label="Your sync" ok={ext.players > 0} text={!ext.installed ? 'Install the extension' : ext.players ? `${ext.site}${ext.time ? ` · ${fmtTime(ext.time)}` : ''}` : 'Start playing to connect'} />
          <StatusRow label={partner.name} ok={!!partnerStream.site} text={partnerStream.site ? `${partnerStream.site}${partnerStream.time ? ` · ${fmtTime(partnerStream.time)}` : ''}` : 'Not playing yet'} />
        </div>
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          <Button onClick={onFocus}>Show {name}</Button>
          <Button variant="glass" onClick={onSync} disabled={!ext.players}>Sync {partner.name} to me</Button>
          <Button variant="glass" onClick={onCountdown}>3-2-1 countdown</Button>
        </div>
      </div>
    </div>
  );
}
