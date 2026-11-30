'use client';
import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { useRoom } from './RoomProvider';
import { useApp } from '@/components/Providers';
import { Avatar, Button, Card, Field } from '@/components/ui';
import { api } from '@/lib/api';
import { detectSource } from '@/lib/engines';

type Item = { id: number; title: string; source: string | null; poster: string | null; created_at: number };
type Library = { playlist: Item[]; favorite: Item[]; history: Item[] };
type Daily = { question: string; mine: string | null; partner: string | null; partnerAnswered: boolean };

export const THEMES = [
  { id: 'starry', name: 'Starry night', swatch: 'from-[#2a1446] to-[#0b1640]' },
  { id: 'sunset', name: 'Sunset date', swatch: 'from-[#4a1830] to-[#5a2a10]' },
  { id: 'rose', name: 'Rose garden', swatch: 'from-[#5c1240] to-[#1f0b2e]' },
  { id: 'aurora', name: 'Aurora', swatch: 'from-[#0d3a3f] to-[#2d0f45]' },
  { id: 'midnight', name: 'Midnight blue', swatch: 'from-[#141a4a] to-[#050816]' },
];

function useNow(ms = 1000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(id); }, [ms]);
  return now;
}

function since(date: string, now: number) {
  const start = new Date(`${date}T00:00:00`);
  const n = new Date(now);
  let years = n.getFullYear() - start.getFullYear();
  let months = n.getMonth() - start.getMonth();
  let days = n.getDate() - start.getDate();
  if (days < 0) { months -= 1; days += new Date(n.getFullYear(), n.getMonth(), 0).getDate(); }
  if (months < 0) { years -= 1; months += 12; }
  const totalDays = Math.floor((now - start.getTime()) / 864e5);
  const secs = Math.floor((now - start.getTime()) / 1000) % 86400;
  return { years, months, days, totalDays, h: Math.floor(secs / 3600), m: Math.floor((secs % 3600) / 60), s: secs % 60 };
}

function nextAnniversary(date: string, now: number) {
  const d = new Date(`${date}T00:00:00`);
  const n = new Date(now);
  let next = new Date(n.getFullYear(), d.getMonth(), d.getDate());
  if (next.getTime() + 864e5 <= now) next = new Date(n.getFullYear() + 1, d.getMonth(), d.getDate());
  const diff = next.getTime() - now;
  return { date: next, years: next.getFullYear() - d.getFullYear(), d: Math.floor(diff / 864e5), h: Math.floor((diff % 864e5) / 36e5), m: Math.floor((diff % 36e5) / 6e4), s: Math.floor((diff % 6e4) / 1000), today: diff <= 0 };
}

export function UsPanel({ onWatch }: { onWatch: () => void }) {
  const { socket, me, partner, couple, sendLove } = useRoom();
  const { setMe, me: app, toast } = useApp();
  const now = useNow();
  const [lib, setLib] = useState<Library>({ playlist: [], favorite: [], history: [] });
  const [daily, setDaily] = useState<Daily | null>(null);
  const [answer, setAnswer] = useState('');
  const [editDates, setEditDates] = useState(false);
  const [since0, setSince0] = useState(couple.togetherSince || '');
  const [anni0, setAnni0] = useState(couple.anniversary || '');
  const [adding, setAdding] = useState<null | 'playlist' | 'favorite'>(null);
  const [newItem, setNewItem] = useState({ title: '', source: '', poster: '' });
  const [pick, setPick] = useState<Item | null>(null);
  const [spinning, setSpinning] = useState(false);

  useEffect(() => {
    const loadLib = () => api<Library>('/library').then(setLib).catch(() => {});
    const loadDaily = () => api<Daily>('/daily').then(setDaily).catch(() => {});
    loadLib(); loadDaily();
    socket.on('library', loadLib);
    socket.on('daily', loadDaily);
    return () => { socket.off('library', loadLib); socket.off('daily', loadDaily); };
  }, [socket]);

  async function saveCouple(body: Record<string, string | null>) {
    try {
      const r = await api<{ couple: typeof couple }>('/couple', { method: 'PATCH', body });
      setMe({ ...app!, couple: r.couple });
    } catch (e) {
      toast((e as Error).message, '⚠️');
    }
  }

  async function addItem() {
    if (!newItem.title.trim() || !adding) return;
    await api('/library', { body: { list: adding, ...newItem } }).catch((e) => toast(e.message, '⚠️'));
    setNewItem({ title: '', source: '', poster: '' });
    setAdding(null);
  }

  function randomPick() {
    const pool = [...lib.playlist, ...lib.favorite];
    if (!pool.length) return toast('Add a few movies to your playlist first', '🍿');
    setSpinning(true);
    let n = 0;
    const id = setInterval(() => {
      setPick(pool[Math.floor(Math.random() * pool.length)]);
      if (++n > 14) { clearInterval(id); setSpinning(false); }
    }, 90 + n * 8);
  }

  function watch(item: Item) {
    if (!item.source) return toast(`“${item.title}” has no link. Open it on your streaming service from the Streaming tab`, '📺');
    const d = detectSource(item.source);
    if (!d) return toast('That link cannot be played here. Try the Streaming tab', '📺');
    socket.emit('player:load', { ...d, title: item.title, poster: item.poster });
    onWatch();
  }

  const t = couple.togetherSince ? since(couple.togetherSince, now) : null;
  const a = couple.anniversary ? nextAnniversary(couple.anniversary, now) : null;

  return (
    <div className="mx-auto grid w-full max-w-6xl gap-4 lg:grid-cols-3">
      {/* Us */}
      <Card className="relative overflow-hidden lg:col-span-2">
        <div className="absolute -right-10 -top-10 h-48 w-48 rounded-full bg-rose/20 blur-3xl" />
        <div className="flex items-center gap-4">
          <div className="flex -space-x-3"><Avatar user={me} size={56} /><Avatar user={partner} size={56} /></div>
          <div>
            <div className="text-[11px] uppercase tracking-[0.25em] text-haze">Our story</div>
            <h2 className="font-serif text-3xl italic">{me.name} & {partner.name}</h2>
          </div>
          <button onClick={() => setEditDates((v) => !v)} className="ml-auto text-xs text-haze hover:text-moon">{editDates ? 'Close' : 'Edit dates'}</button>
        </div>

        <AnimatePresence>
          {editDates && (
            <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
              <div className="mt-5 grid gap-3 sm:grid-cols-3">
                <Field label="Together since" type="date" value={since0} onChange={(e) => setSince0(e.target.value)} />
                <Field label="Anniversary" type="date" value={anni0} onChange={(e) => setAnni0(e.target.value)} />
                <Button className="self-end" onClick={async () => { await saveCouple({ togetherSince: since0 || null, anniversary: anni0 || null }); setEditDates(false); toast('Saved for both of you', '💞'); }}>Save</Button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <div className="mt-6 grid gap-4 sm:grid-cols-2">
          <div className="rounded-2xl bg-black/25 p-5">
            <div className="text-xs uppercase tracking-wider text-haze">Together for</div>
            {t ? (
              <>
                <div className="mt-2 font-serif text-4xl italic">{t.totalDays.toLocaleString()} days</div>
                <div className="mt-1 text-sm text-haze">
                  {t.years > 0 && `${t.years}y `}{t.months}m {t.days}d · <span className="font-mono tabular-nums">{String(t.h).padStart(2, '0')}:{String(t.m).padStart(2, '0')}:{String(t.s).padStart(2, '0')}</span>
                </div>
              </>
            ) : <button onClick={() => setEditDates(true)} className="mt-3 text-sm text-blush">Set the day it all started →</button>}
          </div>
          <div className="rounded-2xl bg-black/25 p-5">
            <div className="text-xs uppercase tracking-wider text-haze">Next anniversary</div>
            {a ? (
              a.today ? <div className="mt-2 font-serif text-3xl italic">Happy anniversary! 🥂</div> : (
                <>
                  <div className="mt-2 flex items-baseline gap-3 font-mono tabular-nums">
                    {[['d', a.d], ['h', a.h], ['m', a.m], ['s', a.s]].map(([l, v]) => (
                      <span key={l as string}><span className="text-3xl text-moon">{v}</span><span className="text-xs text-haze">{l}</span></span>
                    ))}
                  </div>
                  <div className="mt-1 text-sm text-haze">{a.years > 0 ? `Year ${a.years} · ` : ''}{a.date.toLocaleDateString([], { month: 'long', day: 'numeric' })}</div>
                </>
              )
            ) : <button onClick={() => setEditDates(true)} className="mt-3 text-sm text-blush">Add your anniversary →</button>}
          </div>
        </div>
      </Card>

      {/* Love taps */}
      <Card>
        <div className="text-[11px] uppercase tracking-[0.25em] text-haze">Send something</div>
        <h3 className="mt-1 text-xl font-semibold">Across the miles</h3>
        <div className="mt-4 grid grid-cols-2 gap-2">
          {[['hug', '🫂', 'A hug'], ['kiss', '😘', 'A kiss'], ['heart', '💖', 'My heart'], ['miss', '🥺', 'I miss you']].map(([k, e, l]) => (
            <motion.button key={k} whileTap={{ scale: 0.92 }} onClick={() => sendLove(k)} className="glass rounded-2xl p-4 text-center transition hover:bg-white/10">
              <div className="text-3xl">{e}</div>
              <div className="mt-1 text-xs text-haze">{l}</div>
            </motion.button>
          ))}
        </div>
      </Card>

      {/* Daily question */}
      <Card className="lg:col-span-2">
        <div className="text-[11px] uppercase tracking-[0.25em] text-haze">Today&apos;s question</div>
        <h3 className="mt-2 font-serif text-2xl italic md:text-3xl">{daily?.question || '…'}</h3>
        {daily && !daily.mine && (
          <div className="mt-4 flex gap-2">
            <input value={answer} onChange={(e) => setAnswer(e.target.value)} maxLength={1000} placeholder="Your answer stays hidden until you've both answered…"
              className="flex-1 rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-sm outline-none focus:border-blush/50"
              onKeyDown={(e) => e.key === 'Enter' && answer.trim() && api('/daily', { body: { answer } }).then(() => setAnswer(''))} />
            <Button disabled={!answer.trim()} onClick={() => api('/daily', { body: { answer } }).then(() => setAnswer(''))}>Answer</Button>
          </div>
        )}
        {daily?.mine && (
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <div className="rounded-2xl bg-black/25 p-4"><div className="mb-1 flex items-center gap-2 text-xs text-haze"><Avatar user={me} size={20} /> You</div><p className="text-sm">{daily.mine}</p></div>
            <div className="rounded-2xl bg-black/25 p-4">
              <div className="mb-1 flex items-center gap-2 text-xs text-haze"><Avatar user={partner} size={20} /> {partner.name}</div>
              <p className="text-sm">{daily.partner || <span className="text-haze">Waiting for {partner.name} to answer… 🤫</span>}</p>
            </div>
          </div>
        )}
        {daily && !daily.mine && daily.partnerAnswered && <p className="mt-2 text-xs text-blush">{partner.name} already answered. Answer to see theirs 👀</p>}
      </Card>

      {/* Random picker */}
      <Card>
        <div className="text-[11px] uppercase tracking-[0.25em] text-haze">Can&apos;t decide?</div>
        <h3 className="mt-1 text-xl font-semibold">Random movie picker</h3>
        <div className="mt-4 grid h-24 place-items-center rounded-2xl bg-black/25 px-3 text-center">
          <AnimatePresence mode="popLayout">
            <motion.div key={pick?.id ?? 'none'} initial={{ y: 20, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: -20, opacity: 0 }} transition={{ duration: 0.08 }} className="font-serif text-2xl italic">
              {pick ? pick.title : '🎲'}
            </motion.div>
          </AnimatePresence>
        </div>
        <div className="mt-3 flex gap-2">
          <Button className="flex-1" onClick={randomPick} loading={spinning}>Spin</Button>
          {pick && !spinning && <Button variant="glass" onClick={() => watch(pick)}>Watch</Button>}
        </div>
      </Card>

      {/* Playlist & favourites */}
      {(['playlist', 'favorite'] as const).map((list) => (
        <Card key={list} className="lg:col-span-1">
          <div className="flex items-center justify-between">
            <h3 className="text-lg font-semibold">{list === 'playlist' ? '🍿 Our playlist' : '⭐ Favourite movies'}</h3>
            <button onClick={() => setAdding(adding === list ? null : list)} className="text-sm text-blush">{adding === list ? 'Cancel' : '+ Add'}</button>
          </div>
          <AnimatePresence>
            {adding === list && (
              <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
                <div className="mt-3 space-y-2">
                  <Field placeholder="Title" value={newItem.title} onChange={(e) => setNewItem({ ...newItem, title: e.target.value })} />
                  <Field placeholder="Link to play (optional)" value={newItem.source} onChange={(e) => setNewItem({ ...newItem, source: e.target.value })} />
                  <Field placeholder="Poster image URL (optional)" value={newItem.poster} onChange={(e) => setNewItem({ ...newItem, poster: e.target.value })} />
                  <Button className="w-full" onClick={addItem} disabled={!newItem.title.trim()}>Add</Button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
          <ul className="mt-3 max-h-72 space-y-1 overflow-y-auto scroll-thin">
            {lib[list].length === 0 && <li className="py-6 text-center text-sm text-haze">Nothing yet. Add your first one together.</li>}
            {lib[list].map((m) => <LibRow key={m.id} m={m} onWatch={() => watch(m)} onRemove={() => api(`/library/${m.id}`, { method: 'DELETE' })} />)}
          </ul>
        </Card>
      ))}

      {/* History */}
      <Card>
        <h3 className="text-lg font-semibold">🕰️ Watched together</h3>
        <ul className="mt-3 max-h-72 space-y-1 overflow-y-auto scroll-thin">
          {lib.history.length === 0 && <li className="py-6 text-center text-sm text-haze">Your first movie night will show up here.</li>}
          {lib.history.map((m) => (
            <LibRow key={m.id} m={m} sub={new Date(m.created_at).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })} onWatch={() => watch(m)} />
          ))}
        </ul>
      </Card>

      {/* Themes */}
      <Card className="lg:col-span-3">
        <h3 className="text-lg font-semibold">✨ Date-night theme</h3>
        <p className="text-sm text-haze">Changes the sky for both of you.</p>
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-5">
          {THEMES.map((th) => (
            <button key={th.id} onClick={() => saveCouple({ theme: th.id })}
              className={`rounded-2xl p-1 transition ${couple.theme === th.id ? 'ring-2 ring-blush' : 'ring-1 ring-white/10 hover:ring-white/30'}`}>
              <div className={`h-16 rounded-xl bg-gradient-to-br ${th.swatch}`} />
              <div className="py-2 text-xs">{th.name}</div>
            </button>
          ))}
        </div>
      </Card>
    </div>
  );
}

function LibRow({ m, onWatch, onRemove, sub }: { m: Item; onWatch: () => void; onRemove?: () => void; sub?: string }) {
  return (
    <li className="group flex items-center gap-3 rounded-xl p-2 hover:bg-white/5">
      <div className="h-12 w-9 shrink-0 overflow-hidden rounded-lg bg-gradient-to-br from-rose/40 to-violet/40">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {m.poster && <img src={m.poster} alt="" className="h-full w-full object-cover" />}
      </div>
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-medium">{m.title}</div>
        {sub && <div className="text-xs text-haze">{sub}</div>}
      </div>
      {m.source && <button onClick={onWatch} className="rounded-full bg-white/10 px-3 py-1 text-xs opacity-0 transition group-hover:opacity-100 pointer-coarse:opacity-100">▶ Watch</button>}
      {onRemove && <button onClick={onRemove} aria-label="Remove" className="px-1 text-haze opacity-0 transition hover:text-rose group-hover:opacity-100 pointer-coarse:opacity-100">✕</button>}
    </li>
  );
}
