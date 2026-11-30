'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { useRoom, type PlayerState } from './RoomProvider';
import { useApp } from '@/components/Providers';
import { Avatar, Button, Field, IconButton } from '@/components/ui';
import { api, fmtTime, upload } from '@/lib/api';
import { detectSource, htmlEngine, youtubeEngine, type Engine } from '@/lib/engines';
import { isVideoFile, makePlayable, VIDEO_ACCEPT } from '@/lib/convert';

// Free, openly licensed Blender films (Creative Commons), hosted by the Internet Archive.
const CLASSICS = [
  { title: 'Big Buck Bunny', source: 'https://archive.org/download/BigBuckBunny_124/Content/big_buck_bunny_720p_surround.mp4', poster: 'https://archive.org/services/img/BigBuckBunny_124' },
  { title: 'Sintel', source: 'https://archive.org/download/Sintel/sintel-2048-surround.mp4', poster: 'https://archive.org/services/img/Sintel' },
  { title: 'Tears of Steel', source: 'https://archive.org/download/Tears-of-Steel/tears_of_steel_720p.mp4', poster: 'https://archive.org/services/img/Tears-of-Steel' },
  { title: 'Elephants Dream', source: 'https://archive.org/download/ElephantsDream/ed_hd.mp4', poster: 'https://archive.org/services/img/ElephantsDream' },
];
const REACTS = ['❤️', '😂', '😭', '😱', '🔥', '😘'];
type Status = 'watching' | 'paused' | 'buffering' | 'tap' | 'away' | 'idle';
const STATUS_LABEL: Record<Status, string> = {
  watching: 'Watching', paused: 'Paused', buffering: 'Buffering…', tap: 'Needs to tap play', away: 'Looking away', idle: 'Picking a movie',
};

export function WatchPanel() {
  const { socket, me, partner, partnerOnline, initialPlayer, latestPlayer, serverNow, sendLove } = useRoom();
  const { toast } = useApp();
  const [state, setState] = useState<PlayerState | null>(() => latestPlayer.current ?? initialPlayer);
  const stRef = useRef<PlayerState | null>(latestPlayer.current ?? initialPlayer);
  const engineRef = useRef<Engine | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const ytRef = useRef<HTMLDivElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const [engineReady, setEngineReady] = useState(false);
  const [needsTap, setNeedsTap] = useState(false);
  const [cur, setCur] = useState(0);
  const [dur, setDur] = useState(0);
  const [volume, setVolume] = useState(1);
  const [controls, setControls] = useState(true);
  const [theater, setTheater] = useState(false);
  const [picking, setPicking] = useState(false);
  const [ytTitle, setYtTitle] = useState<string | null>(null);
  const [myStatus, setMyStatus] = useState<Status>('idle');
  const [partnerStatus, setPartnerStatus] = useState<Status | null>(null);
  const [error, setError] = useState('');
  // While dragging the seek bar we show the drag position and only seek when you let go.
  const [scrub, setScrub] = useState<number | null>(null);
  const seekBar = useRef<HTMLInputElement>(null);
  const scrubRef = useRef<number | null>(null);
  scrubRef.current = scrub;
  const hideTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const expected = useCallback((s: PlayerState) => {
    const t = s.playing ? s.position + (serverNow() - s.updatedAt) / 1000 : s.position;
    const d = engineRef.current?.duration() || 0;
    return d ? Math.min(t, d - 0.25) : t;
  }, [serverNow]);

  /** Bring the local player in line with the shared state. */
  const apply = useCallback(async () => {
    const e = engineRef.current, s = stRef.current;
    if (!e || !s?.source) return;
    const target = expected(s);
    if (s.playing) {
      if (Math.abs(e.time() - target) > 0.6) e.seek(target);
      const atEnd = e.duration() > 0 && target >= e.duration() - 0.5;
      if (e.paused() && !atEnd) {
        const ok = await e.play();
        setNeedsTap(!ok);
      }
    } else {
      if (!e.paused()) e.pause();
      if (Math.abs(e.time() - s.position) > 0.3) e.seek(s.position);
      setNeedsTap(false);
    }
  }, [expected]);

  // Late joiners and reconnects get a fresh snapshot from the server.
  useEffect(() => {
    if (initialPlayer) {
      stRef.current = initialPlayer;
      setState(initialPlayer);
      apply();
    }
  }, [initialPlayer, apply]);

  // Shared state changes from the server
  useEffect(() => {
    const onState = (s: PlayerState) => {
      const prev = stRef.current;
      stRef.current = s;
      setState(s);
      if (prev?.source === s.source) apply();
      const byPartner = s.by !== me.id && s.byName;
      if (s.reason === 'conflict') toast(`${partner.name} pressed at the same moment. Synced to theirs`, '🔁');
      else if (byPartner) {
        if (s.reason === 'play') toast(`${s.byName} pressed play`, '▶️');
        if (s.reason === 'pause') toast(`${s.byName} paused the movie at ${fmtTime(s.position)}`, '⏸️');
        if (s.reason === 'seek') toast(`${s.byName} jumped to ${fmtTime(s.position)}`, '⏩');
        if (s.reason === 'load') toast(`${s.byName} picked “${s.title}”`, '🎬');
      }
      if (s.reason === 'clear') setPicking(false);
    };
    const onStatus = (d: { status: Status }) => setPartnerStatus(d.status);
    socket.on('player:state', onState);
    socket.on('player:status', onStatus);
    return () => { socket.off('player:state', onState); socket.off('player:status', onStatus); };
  }, [socket, apply, me.id, partner.name, toast]);

  // Create the right engine whenever the source changes.
  useEffect(() => {
    const s = stRef.current;
    setEngineReady(false);
    setError('');
    setYtTitle(null);
    if (!s?.source || !s.kind) return;
    let cancelled = false;
    let engine: Engine | null = null;
    (async () => {
      try {
        if (s.kind === 'youtube') engine = await youtubeEngine(ytRef.current!, s.source!, setYtTitle);
        else engine = await htmlEngine(videoRef.current!, s.kind as 'file' | 'hls', s.source!);
      } catch (e) {
        if (!cancelled && (e as Error).message !== 'superseded') setError((e as Error).message);
        return;
      }
      if (cancelled) return engine.destroy();
      engineRef.current = engine;
      engine.setVolume(volume);
      setEngineReady(true);
      apply();
    })();
    return () => {
      cancelled = true;
      if (engine) engine.destroy(); // only the engine this run created
      if (engineRef.current === engine) engineRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state?.source, state?.kind]);

  // Gentle drift correction: nudge speed for small drift, jump for big drift.
  useEffect(() => {
    const id = setInterval(() => {
      const e = engineRef.current, s = stRef.current;
      if (!e || !s?.source) return;
      setCur(e.time());
      setDur(e.duration());
      if (s.playing && !needsTap) {
        const drift = e.time() - expected(s);
        if (Math.abs(drift) > 1.2) { e.seek(expected(s)); e.setRate(1); }
        else if (Math.abs(drift) > 0.25) e.setRate(drift > 0 ? 0.95 : 1.05);
        else e.setRate(1);
        if (e.paused() && !(e.duration() && expected(s) >= e.duration() - 0.5)) apply();
      } else if (!s.playing && !e.paused()) e.pause();
    }, 1000);
    return () => clearInterval(id);
  }, [expected, apply, needsTap]);

  // Smooth progress bar
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const e = engineRef.current;
      if (e) setCur(e.time());
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  // Tell your partner what you're doing.
  useEffect(() => {
    let last = '';
    let lastAt = 0;
    const id = setInterval(() => {
      const e = engineRef.current, s = stRef.current;
      const st: Status = !s?.source ? 'idle' : needsTap ? 'tap' : document.hidden ? 'away' : !e ? 'buffering' : e.buffering() ? 'buffering' : e.paused() ? 'paused' : 'watching';
      setMyStatus(st);
      if (st !== last || Date.now() - lastAt > 5000) {
        socket.emit('player:status', { status: st, position: e?.time() || 0 });
        last = st;
        lastAt = Date.now();
      }
    }, 1000);
    return () => clearInterval(id);
  }, [socket, needsTap]);

  useEffect(() => {
    const saved = Number(localStorage.getItem('together-volume'));
    if (saved >= 0 && saved <= 1 && localStorage.getItem('together-volume') !== null) setVolume(saved);
  }, []);

  function cmd(action: 'play' | 'pause' | 'seek', position?: number) {
    const s = stRef.current, e = engineRef.current;
    if (!s?.source || !e) return;
    const pos = position ?? e.time();
    stRef.current = { ...s, playing: action === 'play' ? true : action === 'pause' ? false : s.playing, position: pos, updatedAt: serverNow() };
    setState(stRef.current);
    apply();
    socket.emit('player:cmd', { action, position: pos, rev: s.rev });
  }
  const toggle = () => (stRef.current?.playing ? cmd('pause') : cmd('play'));

  async function tapToJoin() {
    const e = engineRef.current;
    if (!e) return;
    setNeedsTap(false);
    const ok = await e.play();
    if (!ok) setNeedsTap(true);
    else apply();
  }

  // The partner's one "Tap to start" also unlocks this player, so they never see a second button.
  useEffect(() => {
    const onStart = () => { if (stRef.current?.playing) tapToJoin(); else apply(); };
    addEventListener('together:start', onStart);
    return () => removeEventListener('together:start', onStart);
  });

  function setVol(v: number) {
    setVolume(v);
    engineRef.current?.setVolume(v);
    localStorage.setItem('together-volume', String(v));
  }

  function stopForBoth() {
    if (!window.confirm(`Stop “${ytTitle || stRef.current?.title || 'this video'}” for both of you?`)) return;
    socket.emit('player:clear');
  }

  function poke() {
    setControls(true);
    clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => stRef.current?.playing && setControls(false), 2600);
  }

  async function toggleTheater() {
    const next = !theater;
    setTheater(next);
    try {
      if (next && !document.fullscreenElement) await document.documentElement.requestFullscreen();
      if (!next && document.fullscreenElement) await document.exitFullscreen();
    } catch {
      // iOS Safari: no page fullscreen, the theater overlay still fills the screen
    }
  }
  useEffect(() => {
    const onFs = () => { if (!document.fullscreenElement) setTheater(false); };
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  // Keyboard: space = play/pause, arrows = ±10s, f = fullscreen
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (['INPUT', 'TEXTAREA'].includes(t.tagName) || t.isContentEditable || !stRef.current?.source) return;
      if (e.code === 'Space') { e.preventDefault(); toggle(); }
      if (e.key === 'ArrowRight') cmd('seek', (engineRef.current?.time() || 0) + 10);
      if (e.key === 'ArrowLeft') cmd('seek', Math.max(0, (engineRef.current?.time() || 0) - 10));
      if (e.key === 'f') toggleTheater();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  });

  async function saveTo(list: 'favorite' | 'playlist') {
    const s = stRef.current;
    if (!s?.source) return;
    try {
      await api('/library', { body: { list, title: ytTitle || s.title, source: s.kind === 'youtube' ? `https://youtu.be/${s.source}` : s.source, poster: s.poster } });
      toast(list === 'favorite' ? 'Saved to your favourites' : 'Added to your playlist', list === 'favorite' ? '⭐' : '🍿');
    } catch (e) {
      toast((e as Error).message, '⚠️');
    }
  }

  // The native 'change' event fires once, when the drag (or key press) is finished.
  useEffect(() => {
    const el = seekBar.current;
    if (!el) return;
    const commit = () => {
      const v = scrubRef.current ?? Number(el.value);
      setScrub(null);
      cmd('seek', v);
    };
    el.addEventListener('change', commit);
    return () => el.removeEventListener('change', commit);
  });

  const title = ytTitle || state?.title || 'Movie night';
  const showControls = !theater || controls || !state?.playing;
  const pct = dur ? ((scrub ?? cur) / dur) * 100 : 0;

  if (!state?.source) {
    return (
      <div className="mx-auto w-full max-w-4xl">
        <SourcePicker onPicked={() => {}} />
      </div>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-4">
      {/* Now playing */}
      <div className="flex flex-wrap items-center gap-4">
        <div className="h-16 w-12 shrink-0 overflow-hidden rounded-xl bg-gradient-to-br from-rose/50 to-violet/50 ring-1 ring-white/10">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {state.poster && <img src={state.poster} alt="" className="h-full w-full object-cover" />}
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-[11px] uppercase tracking-[0.25em] text-haze">Now watching together</div>
          <h2 className="truncate font-serif text-2xl italic md:text-3xl">{title}</h2>
        </div>
        <div className="flex w-full flex-wrap gap-2 sm:w-auto">
          <StatusPill user={me} status={myStatus} />
          <StatusPill user={partner} status={partnerOnline ? partnerStatus || 'idle' : null} />
        </div>
        <div className="flex w-full gap-2 sm:w-auto">
          <Button variant="glass" className="flex-1 px-4 py-2.5 sm:flex-none" onClick={() => setPicking(true)}>🎞️ Change video</Button>
          <Button variant="glass" className="flex-1 px-4 py-2.5 sm:flex-none" onClick={stopForBoth}>⏹ Stop</Button>
        </div>
      </div>

      {/* Player */}
      <div
        ref={boxRef}
        onMouseMove={poke}
        onTouchStart={poke}
        className={
          theater
            ? 'fixed inset-0 z-40 bg-black'
            : 'ring-glow relative aspect-video w-full overflow-hidden rounded-[28px] bg-black'
        }
      >
        {state.kind === 'youtube' ? (
          <div ref={ytRef} className="pointer-events-none absolute inset-0 [&_iframe]:h-full [&_iframe]:w-full" />
        ) : (
          <video ref={videoRef} playsInline className="absolute inset-0 h-full w-full object-contain" onWaiting={() => setMyStatus('buffering')} />
        )}
        <button aria-label={state.playing ? 'Pause' : 'Play'} className="absolute inset-0 h-full w-full cursor-default" onClick={toggle} onDoubleClick={toggleTheater} />

        <AnimatePresence>
          {(!engineReady || error) && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="absolute inset-0 grid place-items-center bg-black/70 text-center">
              {error ? (
                <div className="max-w-sm p-6">
                  <div className="text-4xl">🎞️</div>
                  <p className="mt-3 text-sm text-haze">{error}</p>
                  <Button variant="glass" className="mt-4" onClick={() => setPicking(true)}>Pick something else</Button>
                </div>
              ) : (
                <motion.div animate={{ scale: [1, 1.2, 1] }} transition={{ repeat: Infinity, duration: 1.3 }} className="text-5xl">❤️</motion.div>
              )}
            </motion.div>
          )}
          {needsTap && (
            <motion.button
              initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              onClick={tapToJoin}
              className="absolute inset-0 grid place-items-center bg-black/60"
            >
              <span className="btn-love rounded-full px-7 py-4 text-lg font-semibold">▶ Tap to join {partner.name}</span>
            </motion.button>
          )}
          {engineReady && !state.playing && !needsTap && (
            <motion.div
              initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              className="pointer-events-none absolute inset-0 grid place-items-center bg-gradient-to-t from-black/70 via-black/10 to-black/30"
            >
              <div className="text-center">
                <div className="glass mx-auto grid h-20 w-20 place-items-center rounded-full text-3xl">▶</div>
                {state.by && state.by !== me.id && state.reason === 'pause' && (
                  <p className="mt-3 text-sm text-white/80">{partner.name} paused</p>
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Fullscreen: a top bar with the title, Change video and Exit */}
        {theater && (
          <motion.div
            animate={{ opacity: showControls ? 1 : 0, y: showControls ? 0 : -12 }}
            className={`absolute inset-x-0 top-0 flex items-center gap-2 bg-gradient-to-b from-black/85 to-transparent px-4 pb-10 pt-[max(1rem,env(safe-area-inset-top))] md:px-6 ${showControls ? '' : 'pointer-events-none'}`}
          >
            <div className="min-w-0 flex-1 truncate font-serif text-xl italic">{title}</div>
            <Button variant="glass" className="px-4 py-2" onClick={() => setPicking(true)}>🎞️ Change video</Button>
            <Button variant="glass" className="px-4 py-2" onClick={toggleTheater}>✕ Exit fullscreen</Button>
          </motion.div>
        )}

        {/* Controls (always visible, except they tuck away in fullscreen until you move the mouse or tap) */}
        <motion.div
          animate={{ opacity: showControls ? 1 : 0, y: showControls ? 0 : 12 }}
          className={`absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 to-transparent px-4 pb-4 pt-12 md:px-6 ${showControls ? '' : 'pointer-events-none'}`}
        >
          <input
            ref={seekBar}
            type="range" min={0} max={dur || 0} step={0.1} value={scrub ?? Math.min(cur, dur || 0)}
            onChange={(e) => setScrub(Number(e.target.value))}
            className="slider w-full" style={{ ['--p' as string]: `${pct}%` }} aria-label="Seek"
          />
          <div className="mt-2 flex items-center gap-2 text-sm">
            <IconButton label={state.playing ? 'Pause' : 'Play'} active onClick={toggle}>{state.playing ? '❚❚' : '▶'}</IconButton>
            <IconButton label="Back 10 seconds" className="max-sm:hidden" onClick={() => cmd('seek', Math.max(0, cur - 10))}>↺</IconButton>
            <IconButton label="Forward 10 seconds" className="max-sm:hidden" onClick={() => cmd('seek', cur + 10)}>↻</IconButton>
            <span className="ml-1 font-mono text-xs tabular-nums text-white/80">{fmtTime(cur)} / {fmtTime(dur)}</span>
            <div className="ml-2 hidden items-center gap-2 sm:flex">
              <button aria-label="Mute" onClick={() => setVol(volume ? 0 : 1)} className="text-lg">{volume === 0 ? '🔇' : volume < 0.5 ? '🔉' : '🔊'}</button>
              <input
                type="range" min={0} max={1} step={0.05} value={volume} onChange={(e) => setVol(Number(e.target.value))}
                className="slider w-24" style={{ ['--p' as string]: `${volume * 100}%` }} aria-label="Your volume (only on your side)"
                title="Your volume (only changes it for you)"
              />
            </div>
            <div className="flex-1" />
            <div className="hidden gap-1 md:flex">
              {REACTS.map((r) => (
                <button key={r} onClick={() => sendLove('react', r)} className="rounded-full px-1.5 py-1 text-xl transition hover:scale-125" aria-label={`React ${r}`}>{r}</button>
              ))}
            </div>
            <IconButton label="Save to favourites" className="max-sm:hidden" onClick={() => saveTo('favorite')}>⭐</IconButton>
            <IconButton label="Change movie" onClick={() => setPicking(true)}>🎞️</IconButton>
            <IconButton label={theater ? 'Exit fullscreen' : 'Fullscreen'} onClick={toggleTheater}>{theater ? '⤡' : '⤢'}</IconButton>
          </div>
        </motion.div>
      </div>

      {/* Reactions on phones (on bigger screens they sit in the control bar) */}
      <div className="flex justify-center gap-1 md:hidden">
        {REACTS.map((r) => (
          <button key={r} onClick={() => sendLove('react', r)} className="glass rounded-full px-2.5 py-1.5 text-2xl active:scale-90" aria-label={`React ${r}`}>{r}</button>
        ))}
      </div>

      <p className="hidden text-center text-xs text-haze md:block">
        Space to play/pause · ← → to skip 10s · F for fullscreen · Volume only changes it for you
      </p>

      <AnimatePresence>
        {picking && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4 backdrop-blur-sm" onClick={() => setPicking(false)}>
            <motion.div initial={{ y: 30, scale: 0.97 }} animate={{ y: 0, scale: 1 }} exit={{ y: 20, opacity: 0 }} className="max-h-[90vh] w-full max-w-3xl overflow-auto scroll-thin" onClick={(e) => e.stopPropagation()}>
              <SourcePicker onPicked={() => setPicking(false)} onClear={() => { socket.emit('player:clear'); setPicking(false); }} />
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function StatusPill({ user, status }: { user: { name: string; avatar: string | null }; status: Status | null }) {
  const color = status === 'watching' ? 'bg-emerald-400' : status === 'buffering' || status === 'tap' ? 'bg-amber-400' : status ? 'bg-sky-300' : 'bg-zinc-500';
  return (
    <div className="glass flex items-center gap-2 rounded-full py-1 pl-1 pr-3 text-xs">
      <Avatar user={user} size={24} />
      <span className={`h-1.5 w-1.5 rounded-full ${color}`} />
      <span className="text-white/85">{status ? STATUS_LABEL[status] : 'Offline'}</span>
    </div>
  );
}

type LibItem = { id: number; title: string; source: string | null; poster: string | null };

export function SourcePicker({ onPicked, onClear }: { onPicked: () => void; onClear?: () => void }) {
  const { socket, partner } = useRoom();
  const { toast } = useApp();
  const [link, setLink] = useState('');
  const [title, setTitle] = useState('');
  const [poster, setPoster] = useState('');
  const [progress, setProgress] = useState<number | null>(null);
  const [stage, setStage] = useState('Uploading…');
  const [playlist, setPlaylist] = useState<LibItem[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const load = () => api<{ playlist: LibItem[]; favorite: LibItem[] }>('/library').then((r) => setPlaylist([...r.playlist, ...r.favorite].filter((x) => x.source))).catch(() => {});
    load();
    socket.on('library', load);
    return () => { socket.off('library', load); };
  }, [socket]);

  function start(raw: string, t?: string, p?: string | null) {
    const d = detectSource(raw);
    if (!d) return toast("That link doesn't look like a video address", '🤔');
    const autoPoster = d.kind === 'youtube' ? `https://i.ytimg.com/vi/${d.source}/hqdefault.jpg` : null;
    socket.emit('player:load', {
      ...d,
      title: t?.trim() || (d.kind === 'youtube' ? 'YouTube video' : decodeURIComponent(raw.split('/').pop()?.split('?')[0] || 'Movie night').replace(/\.[a-z0-9]+$/i, '')),
      poster: p?.trim() || autoPoster,
    });
    onPicked();
  }

  async function onFile(f: File) {
    if (!isVideoFile(f)) return toast('Please choose a video file', '🎞️');
    setProgress(0);
    try {
      // Any format works: if it won't play everywhere, it's converted to MP4 on this device first.
      const playable = await makePlayable(f, setStage, setProgress);
      setStage('Uploading…');
      setProgress(0);
      const { url } = await upload(playable, 'video', playable.name, setProgress);
      start(url, f.name.replace(/\.[a-z0-9]+$/i, ''));
    } catch (e) {
      toast((e as Error).message, '⚠️');
    }
    setProgress(null);
    setStage('Uploading…');
  }

  return (
    <div className="glass-strong ring-glow rounded-[32px] p-6 md:p-8">
      <div className="mb-6 text-center">
        <div className="text-[11px] uppercase tracking-[0.3em] text-haze">Tonight&apos;s feature</div>
        <h2 className="mt-2 font-serif text-4xl italic">What are we watching, love?</h2>
        <p className="mt-2 text-sm text-haze">Whatever you pick opens for {partner.name} too, in perfect sync.</p>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <div className="glass rounded-3xl p-5">
          <h3 className="font-semibold">🔗 Paste a link</h3>
          <p className="mb-3 mt-1 text-xs text-haze">YouTube, MP4, WebM or HLS (.m3u8) that you&apos;re allowed to stream</p>
          <div className="space-y-2">
            <Field value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://…" onKeyDown={(e) => e.key === 'Enter' && start(link, title, poster)} />
            <Field value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Title (optional)" />
            <Field value={poster} onChange={(e) => setPoster(e.target.value)} placeholder="Poster image URL (optional)" />
            <Button className="w-full" onClick={() => start(link, title, poster)} disabled={!link.trim()}>Watch together</Button>
          </div>
        </div>

        <div className="glass flex flex-col rounded-3xl p-5">
          <h3 className="font-semibold">📁 Upload a movie</h3>
          <p className="mb-3 mt-1 text-xs text-haze">Any video file: MP4, MKV, AVI, MOV, WMV and more. If needed it&apos;s converted on your device first. Stored privately, only you two can play it (up to 50 MB).</p>
          <input ref={fileRef} type="file" accept={VIDEO_ACCEPT} hidden onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} />
          <button
            onClick={() => fileRef.current?.click()}
            disabled={progress !== null}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) onFile(f); }}
            className="grid flex-1 place-items-center rounded-2xl border-2 border-dashed border-white/15 p-6 text-sm text-haze transition hover:border-blush/50 hover:bg-white/5"
          >
            {progress === null ? (
              <span><span className="block text-3xl">⬆️</span>Drop a file here or click to choose</span>
            ) : (
              <span className="w-full">
                <span className="block text-moon">{stage} {progress > 0 && `${progress}%`}</span>
                <span className="mt-3 block h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                  <motion.span className="block h-full bg-blush" animate={{ width: `${progress}%` }} />
                </span>
              </span>
            )}
          </button>
        </div>
      </div>

      {playlist.length > 0 && (
        <div className="mt-6">
          <h3 className="mb-3 text-sm font-semibold text-haze">From your playlist & favourites</h3>
          <div className="flex gap-3 overflow-x-auto pb-2 no-scrollbar">
            {playlist.map((m) => (
              <PosterCard key={m.id} title={m.title} poster={m.poster} onClick={() => start(m.source!, m.title, m.poster)} />
            ))}
          </div>
        </div>
      )}

      <div className="mt-6">
        <h3 className="mb-3 text-sm font-semibold text-haze">Free open movies to try right now</h3>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {CLASSICS.map((m) => (
            <PosterCard key={m.title} title={m.title} poster={m.poster} onClick={() => start(m.source, m.title, m.poster)} wide />
          ))}
        </div>
      </div>

      {onClear && (
        <button onClick={onClear} className="mx-auto mt-6 block text-xs text-haze hover:text-blush">Stop the movie for both of us</button>
      )}
    </div>
  );
}

function PosterCard({ title, poster, onClick, wide }: { title: string; poster: string | null; onClick: () => void; wide?: boolean }) {
  return (
    <button onClick={onClick} className={`group relative shrink-0 overflow-hidden rounded-2xl text-left ring-1 ring-white/10 transition hover:-translate-y-1 hover:ring-blush/50 ${wide ? 'aspect-video w-full' : 'aspect-[2/3] w-32'}`}>
      {poster ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={poster} alt="" className="absolute inset-0 h-full w-full object-cover transition group-hover:scale-105" />
      ) : (
        <span className="absolute inset-0 bg-gradient-to-br from-rose/40 to-violet/50" />
      )}
      <span className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/20 to-transparent" />
      <span className="absolute bottom-2 left-3 right-3 text-sm font-semibold leading-tight">{title}</span>
      <span className="absolute right-2 top-2 grid h-8 w-8 place-items-center rounded-full bg-white/90 text-xs text-ink opacity-0 transition group-hover:opacity-100">▶</span>
    </button>
  );
}
