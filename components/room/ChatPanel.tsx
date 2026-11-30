'use client';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { useRoom } from './RoomProvider';
import { useApp } from '@/components/Providers';
import { Avatar } from '@/components/ui';
import { api, upload } from '@/lib/api';
import { resolveMedia } from '@/lib/supabase';

type Msg = {
  id: number; senderId: string; kind: string; body: string; reactions: Record<string, string[]>;
  createdAt: number; readAt: number | null; tempId?: string; pending?: boolean; failed?: boolean;
};
const EMOJI = '😀 😂 🥹 😊 😍 🥰 😘 😚 🤗 🤭 😴 🥺 😢 😭 😤 😳 😱 🤯 🙈 💀 👀 🫶 🙏 👏 💪 🤝 ✨ 🔥 💯 🎉 🌙 ⭐ 🌹 🌸 🍿 🍕 🍷 ☕ 🎬 📺 🎧 💌 ❤️ 🩷 💜 💙 💕 💞 💖 💘 💋'.split(' ');
const STICKERS = ['🥰', '😘', '🫶', '💌', '🧸💕', '🌹', '🍿🎬', '🌙✨', '😴💤', '🥺👉👈', '💃🕺', '🫂', '🏠❤️', '✈️💕', '📞🥹', '🍷🌃'];
const REACTIONS = ['❤️', '😂', '😮', '😢', '🔥', '👍', '😘', '🥺'];

const time = (t: number) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const day = (t: number) => {
  const d = new Date(t), today = new Date();
  const y = new Date(); y.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return 'Today';
  if (d.toDateString() === y.toDateString()) return 'Yesterday';
  return d.toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' });
};

export function ChatPanel({ visible, onUnread }: { visible: boolean; onUnread?: (n: number) => void }) {
  const { socket, me, partner, partnerOnline, partnerLastSeen, ready } = useRoom();
  const { toast } = useApp();
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [hasMore, setHasMore] = useState(true);
  const [loading, setLoading] = useState(true);
  const [text, setText] = useState('');
  const [partnerTyping, setPartnerTyping] = useState(false);
  const [drawer, setDrawer] = useState<null | 'emoji' | 'sticker' | 'gif'>(null);
  const [reactFor, setReactFor] = useState<number | null>(null);
  const [lightbox, setLightbox] = useState<string | null>(null);
  const [recording, setRecording] = useState<{ start: number } | null>(null);
  const [recNow, setRecNow] = useState(0);
  const scroller = useRef<HTMLDivElement>(null);
  const stickBottom = useRef(true);
  const typingSent = useRef(0);
  const typingStop = useRef<ReturnType<typeof setTimeout>>(undefined);
  const partnerTypingTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const recorder = useRef<MediaRecorder | null>(null);
  const recChunks = useRef<Blob[]>([]);
  const recCancel = useRef(false);
  const imageInput = useRef<HTMLInputElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const lastSeenId = useRef(0);

  // History (and re-fetch after reconnecting, to catch anything missed)
  useEffect(() => {
    if (!ready) return;
    api<{ messages: Msg[] }>('/messages').then((r) => {
      setMsgs((cur) => {
        const pending = cur.filter((m) => m.pending || m.failed);
        return [...r.messages, ...pending];
      });
      setHasMore(r.messages.length === 50);
      setLoading(false);
      stickBottom.current = true;
    }).catch(() => setLoading(false));
  }, [ready]);

  async function loadOlder() {
    const first = msgs.find((m) => !m.pending);
    if (!first) return;
    const el = scroller.current!;
    const before = el.scrollHeight;
    const r = await api<{ messages: Msg[] }>(`/messages?before=${first.id}`);
    setHasMore(r.messages.length === 50);
    setMsgs((cur) => [...r.messages, ...cur]);
    requestAnimationFrame(() => { el.scrollTop = el.scrollHeight - before; });
  }

  // Live events
  useEffect(() => {
    const onNew = (m: Msg) => {
      setMsgs((cur) => {
        if (cur.some((x) => x.id === m.id)) return cur;
        const i = m.tempId ? cur.findIndex((x) => x.tempId === m.tempId) : -1;
        if (i >= 0) { const next = [...cur]; next[i] = m; return next; }
        return [...cur, m];
      });
      if (m.senderId !== me.id) setPartnerTyping(false);
    };
    const onTyping = (d: { typing: boolean }) => {
      setPartnerTyping(d.typing);
      clearTimeout(partnerTypingTimer.current);
      if (d.typing) partnerTypingTimer.current = setTimeout(() => setPartnerTyping(false), 5000);
    };
    const onRead = (d: { upTo: number; at: number }) =>
      setMsgs((cur) => cur.map((m) => (m.senderId === me.id && m.id <= d.upTo && !m.readAt ? { ...m, readAt: d.at } : m)));
    const onReaction = (d: { id: number; reactions: Msg['reactions'] }) =>
      setMsgs((cur) => cur.map((m) => (m.id === d.id ? { ...m, reactions: d.reactions } : m)));
    socket.on('chat:new', onNew);
    socket.on('chat:typing', onTyping);
    socket.on('chat:read', onRead);
    socket.on('chat:reaction', onReaction);
    return () => {
      socket.off('chat:new', onNew); socket.off('chat:typing', onTyping);
      socket.off('chat:read', onRead); socket.off('chat:reaction', onReaction);
    };
  }, [socket, me.id]);

  // Auto-scroll when new messages land (if you were already at the bottom)
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && stickBottom.current) el.scrollTop = el.scrollHeight;
  }, [msgs, partnerTyping, visible]);

  // Read receipts + unread badge
  const lastPartnerMsg = [...msgs].reverse().find((m) => m.senderId === partner.id && !m.pending);
  useEffect(() => {
    if (!lastPartnerMsg) return onUnread?.(0);
    const markRead = () => {
      if (visible && document.visibilityState === 'visible') {
        if (!lastPartnerMsg.readAt && lastPartnerMsg.id > lastSeenId.current) socket.emit('chat:read', lastPartnerMsg.id);
        lastSeenId.current = Math.max(lastSeenId.current, lastPartnerMsg.id);
        onUnread?.(0);
      } else {
        const n = msgs.filter((m) => m.senderId === partner.id && !m.readAt && m.id > lastSeenId.current).length;
        onUnread?.(n);
      }
    };
    markRead();
    document.addEventListener('visibilitychange', markRead);
    return () => document.removeEventListener('visibilitychange', markRead);
  }, [lastPartnerMsg, visible, msgs, partner.id, socket, onUnread]);

  const send = useCallback((kind: string, body: string) => {
    const tempId = Math.random().toString(36).slice(2);
    const optimistic: Msg = { id: Number.MAX_SAFE_INTEGER - Math.random() * 1e6, senderId: me.id, kind, body, reactions: {}, createdAt: Date.now(), readAt: null, tempId, pending: true };
    setMsgs((cur) => [...cur, optimistic]);
    stickBottom.current = true;
    socket.timeout(10000).emit('chat:send', { kind, body, tempId }, (err: unknown, res?: { error?: string }) => {
      if (err || res?.error) setMsgs((cur) => cur.map((m) => (m.tempId === tempId && m.pending ? { ...m, pending: false, failed: true } : m)));
    });
  }, [socket, me.id]);

  function retry(m: Msg) {
    setMsgs((cur) => cur.filter((x) => x.tempId !== m.tempId));
    send(m.kind, m.body);
  }

  function submit(e?: FormEvent) {
    e?.preventDefault();
    const t = text.trim();
    if (!t) return;
    send('text', t);
    setText('');
    setDrawer(null);
    clearTimeout(typingStop.current);
    socket.emit('chat:typing', false);
    typingSent.current = 0;
  }

  function onType(v: string) {
    setText(v);
    if (Date.now() - typingSent.current > 1500) {
      socket.emit('chat:typing', true);
      typingSent.current = Date.now();
    }
    clearTimeout(typingStop.current);
    typingStop.current = setTimeout(() => { socket.emit('chat:typing', false); typingSent.current = 0; }, 2500);
  }

  async function sendImage(f: File) {
    if (!f.type.startsWith('image/')) return toast('Please pick an image', '🖼️');
    if (f.size > 15e6) return toast('That photo is over 15 MB', '⚠️');
    toast('Sending photo…', '📷');
    try {
      const { url } = await upload(f, 'image', f.name);
      send('image', url);
    } catch (e) {
      toast((e as Error).message, '⚠️');
    }
  }

  async function startRecording() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      const mime = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm'].find((m) => MediaRecorder.isTypeSupported(m)) || '';
      const r = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      recChunks.current = [];
      recCancel.current = false;
      r.ondataavailable = (e) => e.data.size && recChunks.current.push(e.data);
      r.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        setRecording(null);
        if (recCancel.current) return;
        const blob = new Blob(recChunks.current, { type: (r.mimeType || 'audio/webm').split(';')[0] });
        if (blob.size < 1500) return toast('Hold on a bit longer to record', '🎙️');
        try {
          const { url } = await upload(blob, 'voice', 'voice-note');
          send('voice', url);
        } catch (e) {
          toast((e as Error).message, '⚠️');
        }
      };
      r.start();
      recorder.current = r;
      setRecording({ start: Date.now() });
    } catch {
      toast('Microphone permission is needed for voice notes', '🎙️');
    }
  }
  function stopRecording(cancel = false) {
    recCancel.current = cancel;
    recorder.current?.stop();
    recorder.current = null;
  }
  useEffect(() => {
    if (!recording) return;
    const id = setInterval(() => {
      setRecNow(Date.now());
      if (Date.now() - recording.start > 120000) stopRecording();
    }, 250);
    return () => clearInterval(id);
  }, [recording]);

  const myLastRead = [...msgs].reverse().find((m) => m.senderId === me.id && m.readAt);
  const myLast = [...msgs].reverse().find((m) => m.senderId === me.id);

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Header */}
      <div className="flex items-center gap-3 border-b border-white/5 px-4 py-3">
        <Avatar user={partner} size={38} online={partnerOnline} />
        <div className="min-w-0 flex-1">
          <div className="truncate font-semibold">{partner.name}</div>
          <div className="text-xs text-haze">
            {partnerTyping ? <span className="text-blush">typing…</span> : partnerOnline ? 'Online now' : partnerLastSeen ? `Last seen ${time(partnerLastSeen)}` : 'Offline'}
          </div>
        </div>
      </div>

      {/* Messages */}
      <div
        ref={scroller}
        onScroll={(e) => {
          const el = e.currentTarget;
          stickBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
        }}
        className="scroll-thin min-h-0 flex-1 space-y-1 overflow-y-auto px-3 py-4"
      >
        {hasMore && !loading && msgs.length >= 50 && (
          <button onClick={loadOlder} className="mx-auto mb-3 block rounded-full bg-white/5 px-3 py-1 text-xs text-haze hover:bg-white/10">Load earlier messages</button>
        )}
        {loading && <div className="py-10 text-center text-sm text-haze">Loading your messages…</div>}
        {!loading && msgs.length === 0 && (
          <div className="py-12 text-center">
            <div className="text-4xl">💌</div>
            <p className="mt-2 text-sm text-haze">Say hi to {partner.name}. Everything here stays between you two.</p>
          </div>
        )}
        {msgs.map((m, i) => {
          const mine = m.senderId === me.id;
          const prev = msgs[i - 1];
          const newDay = !prev || day(prev.createdAt) !== day(m.createdAt);
          const grouped = prev && !newDay && prev.senderId === m.senderId && m.createdAt - prev.createdAt < 120000;
          const reactions = Object.entries(m.reactions || {});
          return (
            <div key={m.tempId || m.id}>
              {newDay && <div className="my-4 text-center text-[11px] uppercase tracking-wider text-haze/70">{day(m.createdAt)}</div>}
              <motion.div
                initial={{ opacity: 0, y: 8, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }}
                className={`group relative flex ${mine ? 'justify-end' : 'justify-start'} ${grouped ? '' : 'mt-2'}`}
              >
                <div className={`relative max-w-[80%] ${mine ? 'items-end' : 'items-start'} flex flex-col`}>
                  <Bubble m={m} mine={mine} onImage={setLightbox} />
                  {reactions.length > 0 && (
                    <div className={`-mt-1.5 flex gap-1 ${mine ? 'justify-end pr-2' : 'pl-2'}`}>
                      {reactions.map(([e, who]) => (
                        <button key={e} onClick={() => socket.emit('chat:react', { id: m.id, emoji: e })}
                          className={`rounded-full border px-1.5 text-xs ${who.includes(me.id) ? 'border-blush/60 bg-rose/20' : 'border-white/10 bg-night'}`}>
                          {e}{who.length > 1 && ` ${who.length}`}
                        </button>
                      ))}
                    </div>
                  )}
                  <div className={`mt-0.5 flex items-center gap-1 px-1 text-[10px] text-haze/80 ${grouped && !m.failed && m !== myLast ? 'hidden group-hover:flex' : ''}`}>
                    {time(m.createdAt)}
                    {mine && (m.failed ? (
                      <button onClick={() => retry(m)} className="text-rose">Not sent · tap to retry</button>
                    ) : m.pending ? <span>· sending</span> : <span className={m.readAt ? 'text-blush' : ''}>{m.readAt ? '✓✓' : '✓'}</span>)}
                    {mine && m === myLastRead && m.readAt && <span>· Seen {time(m.readAt)}</span>}
                  </div>
                </div>
                {!m.pending && !m.failed && (
                  <button
                    onClick={() => setReactFor(reactFor === m.id ? null : m.id)}
                    aria-label="React"
                    className={`absolute top-1 ${mine ? 'left-0' : 'right-0'} rounded-full p-1 text-sm opacity-0 transition group-hover:opacity-70 hover:!opacity-100 pointer-coarse:opacity-50`}
                  >☺︎</button>
                )}
                <AnimatePresence>
                  {reactFor === m.id && (
                    <motion.div
                      initial={{ opacity: 0, scale: 0.8, y: 6 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.8 }}
                      className={`glass-strong absolute -top-10 z-10 flex gap-0.5 rounded-full p-1 ${mine ? 'right-0' : 'left-0'}`}
                    >
                      {REACTIONS.map((e) => (
                        <button key={e} className="rounded-full p-1 text-lg transition hover:scale-125"
                          onClick={() => { socket.emit('chat:react', { id: m.id, emoji: e }); setReactFor(null); }}>{e}</button>
                      ))}
                    </motion.div>
                  )}
                </AnimatePresence>
              </motion.div>
            </div>
          );
        })}
        <AnimatePresence>
          {partnerTyping && (
            <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="mt-2 flex">
              <div className="glass flex gap-1 rounded-2xl rounded-bl-md px-4 py-3">
                {[0, 1, 2].map((i) => (
                  <motion.span key={i} className="h-1.5 w-1.5 rounded-full bg-white/70" animate={{ y: [0, -4, 0] }} transition={{ repeat: Infinity, duration: 0.9, delay: i * 0.15 }} />
                ))}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Drawers */}
      <AnimatePresence>
        {drawer && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden border-t border-white/5">
            {drawer === 'emoji' && (
              <div className="grid max-h-48 grid-cols-8 gap-1 overflow-y-auto p-3 scroll-thin">
                {EMOJI.map((e) => <button key={e} className="rounded-lg p-1 text-xl hover:bg-white/10" onClick={() => { setText((t) => t + e); inputRef.current?.focus(); }}>{e}</button>)}
              </div>
            )}
            {drawer === 'sticker' && (
              <div className="grid max-h-56 grid-cols-4 gap-2 overflow-y-auto p-3 scroll-thin">
                {STICKERS.map((s) => <button key={s} className="rounded-2xl bg-white/5 p-2 text-3xl transition hover:scale-105 hover:bg-white/10" onClick={() => { send('sticker', s); setDrawer(null); }}>{s}</button>)}
              </div>
            )}
            {drawer === 'gif' && <GifPicker onPick={(url) => { send('gif', url); setDrawer(null); }} />}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Composer */}
      <form onSubmit={submit} className="border-t border-white/5 p-3">
        {recording ? (
          <div className="flex items-center gap-3 rounded-2xl bg-rose/15 px-3 py-2">
            <motion.span animate={{ opacity: [1, 0.2, 1] }} transition={{ repeat: Infinity, duration: 1 }} className="h-2.5 w-2.5 rounded-full bg-rose" />
            <span className="flex-1 font-mono text-sm">{Math.max(0, Math.floor((recNow - recording.start) / 1000))}s · recording voice note</span>
            <button type="button" onClick={() => stopRecording(true)} className="text-sm text-haze hover:text-moon">Cancel</button>
            <button type="button" onClick={() => stopRecording()} className="btn-love rounded-full px-4 py-1.5 text-sm font-semibold">Send</button>
          </div>
        ) : (
          <div className="flex items-end gap-1.5">
            <div className="flex">
              <ToolButton label="Emoji" active={drawer === 'emoji'} onClick={() => setDrawer(drawer === 'emoji' ? null : 'emoji')}>😊</ToolButton>
              <ToolButton label="GIFs" active={drawer === 'gif'} onClick={() => setDrawer(drawer === 'gif' ? null : 'gif')}><span className="text-[11px] font-bold">GIF</span></ToolButton>
              <ToolButton label="Stickers" active={drawer === 'sticker'} onClick={() => setDrawer(drawer === 'sticker' ? null : 'sticker')}>🧸</ToolButton>
              <ToolButton label="Send a photo" onClick={() => imageInput.current?.click()}>📷</ToolButton>
            </div>
            <input ref={imageInput} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) sendImage(f); e.target.value = ''; }} />
            <textarea
              ref={inputRef}
              value={text}
              onChange={(e) => onType(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(); } }}
              placeholder="Message…"
              rows={1}
              maxLength={4000}
              className="max-h-28 min-h-[40px] flex-1 resize-none rounded-2xl border border-white/10 bg-white/5 px-3.5 py-2.5 text-sm outline-none placeholder:text-haze/60 focus:border-blush/50"
            />
            {text.trim() ? (
              <button type="submit" aria-label="Send" className="btn-love grid h-10 w-10 shrink-0 place-items-center rounded-full">➤</button>
            ) : (
              <button type="button" aria-label="Record a voice note" onClick={startRecording} className="glass grid h-10 w-10 shrink-0 place-items-center rounded-full hover:bg-white/15">🎙️</button>
            )}
          </div>
        )}
      </form>

      <AnimatePresence>
        {lightbox && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setLightbox(null)} className="fixed inset-0 z-[90] grid place-items-center bg-black/90 p-6">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <motion.img initial={{ scale: 0.9 }} animate={{ scale: 1 }} src={lightbox} alt="" className="max-h-full max-w-full rounded-2xl" />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function ToolButton({ children, label, onClick, active }: { children: React.ReactNode; label: string; onClick: () => void; active?: boolean }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick}
      className={`grid h-10 w-9 place-items-center rounded-xl text-lg transition hover:bg-white/10 ${active ? 'bg-white/10' : ''}`}>
      {children}
    </button>
  );
}

/** Private photos and voice notes are stored privately and opened with a short-lived signed link. */
function useMedia(url: string) {
  const [src, setSrc] = useState(url.startsWith('sb:') ? '' : url);
  useEffect(() => {
    if (url.startsWith('sb:')) resolveMedia(url).then(setSrc).catch(() => setSrc(''));
    else setSrc(url);
  }, [url]);
  return src;
}

function Bubble({ m, mine, onImage }: { m: Msg; mine: boolean; onImage: (u: string) => void }) {
  const media = useMedia(m.kind === 'image' || m.kind === 'voice' ? m.body : '');
  const base = mine ? 'rounded-2xl rounded-br-md bg-gradient-to-br from-rose to-[#b44cff] text-white' : 'glass rounded-2xl rounded-bl-md';
  const faded = m.pending ? 'opacity-70' : m.failed ? 'opacity-50' : '';
  if (m.kind === 'sticker') return <div className={`text-5xl leading-tight ${faded}`}>{m.body}</div>;
  if (m.kind === 'image' || m.kind === 'gif') {
    return (
      <button onClick={() => onImage(m.kind === 'gif' ? m.body : media)} className={`overflow-hidden rounded-2xl ring-1 ring-white/10 ${faded}`}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {(m.kind === 'gif' || media) ? <img src={m.kind === 'gif' ? m.body : media} alt={m.kind === 'gif' ? 'GIF' : 'Photo'} loading="lazy" className="max-h-64 w-auto max-w-full object-cover" /> : <span className="block h-40 w-52 animate-pulse bg-white/5" />}
      </button>
    );
  }
  if (m.kind === 'voice') {
    return (
      <div className={`${base} ${faded} px-2 py-1.5`}>
        <audio controls preload="metadata" src={media || undefined} className="h-9 w-56 max-w-full" />
      </div>
    );
  }
  return <div className={`${base} ${faded} whitespace-pre-wrap break-words px-3.5 py-2 text-[15px] leading-snug`}>{m.body}</div>;
}

function GifPicker({ onPick }: { onPick: (url: string) => void }) {
  const [q, setQ] = useState('');
  const [data, setData] = useState<{ enabled: boolean; gifs: { id: string; url: string; preview: string }[] } | null>(null);
  useEffect(() => {
    const t = setTimeout(() => {
      api<typeof data>(`/gifs?q=${encodeURIComponent(q)}`).then(setData).catch(() => setData({ enabled: false, gifs: [] }));
    }, 300);
    return () => clearTimeout(t);
  }, [q]);
  if (data && !data.enabled) {
    return (
      <div className="p-4 text-center text-xs text-haze">
        GIF search needs a free GIPHY key. Add <code className="rounded bg-white/10 px-1">GIPHY_API_KEY</code> to the server&apos;s environment and restart. Stickers work right now 🧸
      </div>
    );
  }
  return (
    <div className="p-3">
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search GIPHY…" className="mb-2 w-full rounded-xl bg-white/5 px-3 py-2 text-sm outline-none" />
      <div className="grid max-h-52 grid-cols-3 gap-1.5 overflow-y-auto scroll-thin">
        {data?.gifs.map((g) => (
          // eslint-disable-next-line @next/next/no-img-element
          <button key={g.id} onClick={() => onPick(g.url)} className="overflow-hidden rounded-lg"><img src={g.preview} alt="" className="h-20 w-full object-cover" /></button>
        ))}
      </div>
      <div className="mt-1 text-right text-[10px] text-haze/60">Powered by GIPHY</div>
    </div>
  );
}
