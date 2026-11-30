'use client';
// A small TOGETHER window that floats on top of Netflix / Prime / Disney+ (Chrome & Edge on
// computers, via the Document Picture-in-Picture API). It shows your partner's call, the
// "Pause for both" and "3-2-1" buttons, hearts and a mini chat, so you never leave the movie.
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useRoom } from './RoomProvider';
import { useCall } from './CallProvider';
import { Avatar } from '@/components/ui';

declare global {
  interface Window {
    documentPictureInPicture?: { requestWindow(opts: { width: number; height: number }): Promise<Window>; window: Window | null };
    /** Present when TOGETHER runs inside its Android app. */
    TogetherAndroid?: { openService(name: string, url: string): void; closeBubble(): void };
  }
}

type Service = { name: string; url: string };
type FloatCtx = {
  supported: boolean;
  isOpen: boolean;
  /** Opens the floating window (needs a click) and, if given, the streaming service in a new tab. */
  open: (service?: Service) => Promise<boolean>;
  close: () => void;
};
const Ctx = createContext<FloatCtx>({ supported: false, isOpen: false, open: async () => false, close: () => {} });
export const useFloat = () => useContext(Ctx);

/** Copies the page's styles and fonts into the floating window so it looks the same. */
function copyStyles(target: Document) {
  for (const sheet of Array.from(document.styleSheets)) {
    try {
      const style = target.createElement('style');
      style.textContent = Array.from(sheet.cssRules).map((r) => r.cssText).join('\n');
      target.head.appendChild(style);
    } catch {
      if (sheet.href) {
        const link = target.createElement('link');
        link.rel = 'stylesheet';
        link.href = sheet.href;
        target.head.appendChild(link);
      }
    }
  }
  target.documentElement.className = document.documentElement.className;
  target.documentElement.dataset.theme = document.documentElement.dataset.theme || 'starry';
  target.title = 'TOGETHER ❤️';
}

export function FloatProvider({ children }: { children: ReactNode }) {
  const [pip, setPip] = useState<Window | null>(null);
  const [pending, setPending] = useState<Service | null>(null);
  const supported = typeof window !== 'undefined' && 'documentPictureInPicture' in window && !window.TogetherAndroid;

  const close = useCallback(() => { pip?.close(); setPip(null); }, [pip]);

  const open = useCallback(async (service?: Service) => {
    // In the Android app: open the Netflix/Prime/Disney+ app and float the TOGETHER bubble over it.
    if (window.TogetherAndroid) {
      if (service) window.TogetherAndroid.openService(service.name, service.url);
      return true;
    }
    if (!window.documentPictureInPicture) {
      if (service) window.open(service.url, '_blank', 'noopener');
      return false;
    }
    let w = window.documentPictureInPicture.window;
    if (!w) {
      try {
        w = await window.documentPictureInPicture.requestWindow({ width: 340, height: 470 });
      } catch {
        if (service) window.open(service.url, '_blank', 'noopener');
        return false;
      }
      copyStyles(w.document);
      w.document.body.className = 'min-h-full bg-ink text-moon';
      w.addEventListener('pagehide', () => { setPip(null); setPending(null); });
      setPip(w);
    }
    if (service) {
      // Opening the service may be blocked as a pop-up after the window opened;
      // in that case the floating window shows its own "Open Netflix" button.
      const tab = window.open(service.url, '_blank');
      setPending(tab ? null : service);
    }
    return true;
  }, []);

  return (
    <Ctx.Provider value={{ supported, isOpen: !!pip, open, close }}>
      {children}
      {pip && createPortal(<FloatContent pending={pending} clearPending={() => setPending(null)} onClose={close} />, pip.document.body)}
    </Ctx.Provider>
  );
}

type Msg = { id: number; senderId: string; kind: string; body: string };

export function FloatContent({ pending, clearPending, onClose }: { pending: Service | null; clearPending: () => void; onClose: () => void }) {
  const { socket, me, partner, partnerOnline, sendLove } = useRoom();
  const call = useCall();
  const videoRef = useRef<HTMLVideoElement>(null);
  const [count, setCount] = useState<string | null>(null);
  const [alert, setAlert] = useState<string | null>(null);
  const [last, setLast] = useState<Msg | null>(null);
  const [text, setText] = useState('');
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);

  // Partner's camera
  useEffect(() => {
    const v = videoRef.current;
    if (v && v.srcObject !== call.remote) v.srcObject = call.remote;
    v?.play().catch(() => {});
  }, [call.remote]);

  // Countdown, pause alerts and the latest message also show up here, on top of the movie.
  useEffect(() => {
    const onCountdown = () => {
      timers.current.forEach(clearTimeout);
      ['3', '2', '1', 'Play!'].forEach((s, i) => timers.current.push(setTimeout(() => setCount(s), i * 1000)));
      timers.current.push(setTimeout(() => setCount(null), 4600));
    };
    const onAlert = (d: { kind: string; byName: string }) => {
      if (d.kind === 'pause') {
        setAlert(`${d.byName} paused. Pause yours too`);
        setTimeout(() => setAlert(null), 6000);
      }
    };
    const onMsg = (m: Msg) => setLast(m);
    socket.on('stream:countdown', onCountdown);
    socket.on('stream:alert', onAlert);
    socket.on('chat:new', onMsg);
    return () => {
      socket.off('stream:countdown', onCountdown);
      socket.off('stream:alert', onAlert);
      socket.off('chat:new', onMsg);
    };
  }, [socket]);

  const partnerCamOn = !!call.partnerMedia?.video && !!call.remote?.getVideoTracks().length;

  function send() {
    const t = text.trim();
    if (!t) return;
    socket.emit('chat:send', { kind: 'text', body: t, tempId: Math.random().toString(36).slice(2) });
    setText('');
  }

  return (
    <div className="flex h-screen flex-col gap-2 p-2.5" style={{ background: 'radial-gradient(400px 300px at 80% -10%, var(--theme-a), transparent 70%), #07060d' }}>
      {/* Partner */}
      <div className="relative aspect-[4/3] w-full overflow-hidden rounded-2xl bg-night ring-1 ring-white/10">
        <video ref={videoRef} autoPlay playsInline className={`h-full w-full object-cover ${partnerCamOn ? '' : 'hidden'}`} />
        {!partnerCamOn && (
          <div className="grid h-full place-items-center text-center">
            <div>
              <Avatar user={partner} size={64} online={partnerOnline} />
              <div className="mt-2 text-sm text-haze">{call.inCall ? (call.partnerInCall ? 'Voice only' : `Waiting for ${partner.name}…`) : partner.name}</div>
            </div>
          </div>
        )}
        <div className="absolute bottom-2 left-2 right-2 flex justify-center gap-1.5">
          {!call.inCall ? (
            <>
              <button onClick={() => call.join(true)} className="btn-love rounded-full px-3 py-1.5 text-xs font-semibold">📹 Video call</button>
              <button onClick={() => call.join(false)} className="glass rounded-full px-3 py-1.5 text-xs font-semibold">📞 Voice</button>
            </>
          ) : (
            <>
              <button onClick={call.toggleMic} className="glass rounded-full px-3 py-1.5 text-xs">{call.mic ? '🎙️ Mute' : '🔇 Unmute'}</button>
              <button onClick={call.toggleCam} className="glass rounded-full px-3 py-1.5 text-xs">{call.cam ? '📹 Cam off' : '🚫 Cam on'}</button>
              <button onClick={call.leave} className="rounded-full bg-rose px-3 py-1.5 text-xs font-semibold text-white">End</button>
            </>
          )}
        </div>
        {count && <div className="absolute inset-0 grid place-items-center bg-black/75 font-serif text-7xl italic text-blush">{count}</div>}
        {alert && <div className="absolute inset-x-0 top-0 bg-rose px-3 py-2 text-center text-sm font-semibold text-white">⏸ {alert}</div>}
      </div>

      {pending && (
        <button onClick={() => { window.open(pending.url, '_blank'); clearPending(); }} className="btn-love w-full rounded-xl py-2.5 text-sm font-semibold">
          Open {pending.name}
        </button>
      )}

      {/* Movie controls for both of you */}
      <div className="grid grid-cols-2 gap-2">
        <button onClick={() => socket.emit('stream:alert', { kind: 'pause' })} className="glass rounded-xl py-2.5 text-sm font-semibold">⏸ Pause both</button>
        <button onClick={() => socket.emit('stream:countdown')} className="btn-love rounded-xl py-2.5 text-sm font-semibold">▶ 3-2-1 Play</button>
      </div>
      <div className="flex justify-between">
        {['❤️', '😘', '😂', '😭', '🔥'].map((e) => (
          <button key={e} onClick={() => sendLove('react', e)} className="rounded-lg px-2 py-1 text-xl hover:bg-white/10" aria-label={`Send ${e}`}>{e}</button>
        ))}
        <button onClick={() => sendLove('hug')} className="rounded-lg px-2 py-1 text-xl hover:bg-white/10" aria-label="Send a hug">🫂</button>
      </div>

      {/* Mini chat */}
      <div className="mt-auto space-y-1.5">
        {last && (
          <div className={`truncate rounded-xl px-3 py-1.5 text-xs ${last.senderId === me.id ? 'bg-white/5 text-haze' : 'bg-rose/20'}`}>
            <b>{last.senderId === me.id ? 'You' : partner.name}:</b> {last.kind === 'text' || last.kind === 'sticker' ? last.body : last.kind === 'voice' ? '🎙️ voice note' : '📷 photo'}
          </div>
        )}
        <form onSubmit={(e) => { e.preventDefault(); send(); }} className="flex gap-1.5">
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder={`Message ${partner.name}…`} maxLength={500}
            className="min-w-0 flex-1 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm outline-none focus:border-blush/50" />
          <button type="submit" className="btn-love rounded-xl px-3 text-sm">➤</button>
        </form>
        <button onClick={onClose} className="w-full text-center text-[11px] text-haze/70 hover:text-haze">Close mini window</button>
      </div>
    </div>
  );
}
