'use client';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { getSocket, type Socket } from '@/lib/socket';
import { useApp } from '@/components/Providers';
import type { Couple, User } from '@/lib/api';

export type PlayerState = {
  source: string | null;
  kind: 'file' | 'hls' | 'youtube' | null;
  title: string | null;
  poster: string | null;
  playing: boolean;
  position: number;
  updatedAt: number;
  rev: number;
  by: string | null;
  reason?: string;
  byName?: string;
};
export type CallMember = { userId: string; video: boolean; audio: boolean };
export type LoveEvent = { id: number; kind: string; emoji?: string; from?: string };

type RoomCtx = {
  socket: Socket;
  me: User;
  partner: User;
  couple: Couple;
  connected: boolean;
  ready: boolean;
  partnerOnline: boolean;
  partnerLastSeen: number | null;
  initialPlayer: PlayerState | null;
  /** Always the newest shared player state (used when the player remounts). */
  latestPlayer: { current: PlayerState | null };
  initialCall: CallMember[];
  /** Server clock "now" in ms, corrected for this device's clock offset. */
  serverNow: () => number;
  love: LoveEvent[];
  sendLove: (kind: string, emoji?: string) => void;
  tab: Tab;
  setTab: (t: Tab) => void;
  chatOpen: boolean;
  setChatOpen: (v: boolean) => void;
  /** The host (who created the room) leads; the partner's screen follows. */
  isHost: boolean;
  /** Partner has tapped "start" (browsers need one tap before sound and video can play). */
  started: boolean;
  setStarted: (v: boolean) => void;
};
export type Tab = 'watch' | 'stream' | 'us' | 'chat';

const Ctx = createContext<RoomCtx>(null as unknown as RoomCtx);
export const useRoom = () => useContext(Ctx);

export function RoomProvider({ children }: { children: ReactNode }) {
  const { me, setMe, toast } = useApp();
  const socket = getSocket();
  const [connected, setConnected] = useState(socket.connected);
  const [ready, setReady] = useState(false);
  const [partnerOnline, setPartnerOnline] = useState(false);
  const [partnerLastSeen, setPartnerLastSeen] = useState<number | null>(null);
  const [initialPlayer, setInitialPlayer] = useState<PlayerState | null>(null);
  const [initialCall, setInitialCall] = useState<CallMember[]>([]);
  const [love, setLove] = useState<LoveEvent[]>([]);
  const [tab, setTab] = useState<Tab>('watch');
  const [chatOpen, setChatOpen] = useState(true);
  const [started, setStarted] = useState(false);
  const offset = useRef(0);
  const latestPlayer = useRef<PlayerState | null>(null);
  const meRef = useRef(me);
  meRef.current = me;

  const pushLove = useCallback((e: Omit<LoveEvent, 'id'>) => {
    const id = Math.random();
    setLove((l) => [...l.slice(-6), { ...e, id }]);
    setTimeout(() => setLove((l) => l.filter((x) => x.id !== id)), 4200);
  }, []);

  useEffect(() => {
    // Estimate the clock offset with a few round trips and keep the most precise sample.
    async function syncClock() {
      let best = { rtt: Infinity, off: 0 };
      for (let i = 0; i < 5; i++) {
        const t0 = Date.now();
        const server: number = await new Promise((res) => socket.timeout(3000).emit('time', null, (_e: unknown, t: number) => res(t ?? t0)));
        const t1 = Date.now();
        if (t1 - t0 < best.rtt) best = { rtt: t1 - t0, off: server - (t0 + t1) / 2 };
      }
      offset.current = best.off;
    }

    const onConnect = () => setConnected(true);
    const onDisconnect = () => { setConnected(false); setReady(false); };
    const onReady = (d: { paired: boolean; partnerOnline: boolean; partnerLastSeen: number | null; player: PlayerState; call: CallMember[] }) => {
      if (!d.paired) return;
      setPartnerOnline(d.partnerOnline);
      setPartnerLastSeen(d.partnerLastSeen);
      setInitialPlayer(d.player);
      latestPlayer.current = d.player;
      setInitialCall(d.call);
      setReady(true);
      syncClock();
    };
    const onPresence = (d: { online: boolean; lastSeen?: number }) => {
      setPartnerOnline(d.online);
      if (d.lastSeen) setPartnerLastSeen(d.lastSeen);
      const name = meRef.current?.couple?.partner?.name || 'Your partner';
      if (d.online) {
        pushLove({ kind: 'arrive', from: name });
        toast(`${name} is here`, '💞');
      } else toast(`${name} went offline`, '🌙');
    };
    const onProfile = (u: User) => {
      const cur = meRef.current;
      if (!cur?.user || !cur.couple) return;
      if (u.id === cur.user.id) setMe({ ...cur, user: u });
      else setMe({ ...cur, couple: { ...cur.couple, partner: u } });
    };
    const onCouple = (c: Partial<Couple>) => {
      const cur = meRef.current;
      if (cur?.couple) setMe({ ...cur, couple: { ...cur.couple, ...c } });
    };
    const onLove = (d: { kind: string; from: string }) => {
      pushLove(d);
      const text = { hug: 'sent you a big warm hug', kiss: 'sent you a kiss', heart: 'sent you their heart', miss: 'misses you' }[d.kind];
      if (text) toast(`${d.from} ${text}`, { hug: '🫂', kiss: '😘', heart: '❤️', miss: '🥺' }[d.kind]);
    };
    const onReact = (d: { emoji: string }) => pushLove({ kind: 'react', emoji: d.emoji });
    const onPlayer = (p: PlayerState) => { latestPlayer.current = p; };

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('ready', onReady);
    socket.on('presence', onPresence);
    socket.on('profile', onProfile);
    socket.on('couple', onCouple);
    socket.on('love', onLove);
    socket.on('react', onReact);
    socket.on('player:state', onPlayer);
    // Reconnect so the server sends a fresh 'ready' snapshot to these listeners.
    if (socket.connected) socket.disconnect();
    socket.connect();
    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('ready', onReady);
      socket.off('presence', onPresence);
      socket.off('profile', onProfile);
      socket.off('couple', onCouple);
      socket.off('love', onLove);
      socket.off('react', onReact);
      socket.off('player:state', onPlayer);
    };
  }, [socket, pushLove, toast, setMe]);

  const sendLove = useCallback((kind: string, emoji?: string) => {
    if (kind === 'react' && emoji) {
      socket.emit('react', emoji);
      pushLove({ kind: 'react', emoji });
    } else {
      socket.emit('love', kind);
      pushLove({ kind, from: 'You' });
    }
  }, [socket, pushLove]);

  const serverNow = useCallback(() => Date.now() + offset.current, []);

  if (!me?.user || !me.couple?.partner) return null;
  return (
    <Ctx.Provider
      value={{
        socket, me: me.user, partner: me.couple.partner, couple: me.couple, connected, ready,
        partnerOnline, partnerLastSeen, initialPlayer, latestPlayer, initialCall, serverNow, love, sendLove,
        tab, setTab, chatOpen, setChatOpen,
        isHost: !!me.couple.isHost, started, setStarted,
      }}
    >
      {children}
    </Ctx.Provider>
  );
}
