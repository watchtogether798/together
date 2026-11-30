'use client';
// WebRTC video/voice call between the two partners, using the "perfect negotiation" pattern
// so either side can join, rejoin, add a camera or reconnect without glare.
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useRoom, type CallMember } from './RoomProvider';
import { useApp } from '@/components/Providers';
import { api } from '@/lib/api';

type Member = CallMember & { sid?: string };
type Conn = 'idle' | 'waiting' | 'connecting' | 'connected' | 'reconnecting' | 'failed';
type Quality = { level: 1 | 2 | 3; rtt: number; loss: number } | null;

type CallCtx = {
  inCall: boolean;
  members: Member[];
  partnerInCall: boolean;
  partnerMedia: Member | null;
  local: MediaStream | null;
  remote: MediaStream | null;
  mic: boolean;
  cam: boolean;
  conn: Conn;
  quality: Quality;
  canFlip: boolean;
  join: (video: boolean) => Promise<void>;
  leave: () => void;
  toggleMic: () => void;
  toggleCam: () => Promise<void>;
  flip: () => Promise<void>;
};
const Ctx = createContext<CallCtx>(null as unknown as CallCtx);
export const useCall = () => useContext(Ctx);

function mediaError(e: unknown): string {
  const name = (e as DOMException)?.name;
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'Camera/mic permission was blocked. Allow it in your browser’s address bar, then try again.';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No camera or microphone was found on this device.';
  if (name === 'NotReadableError') return 'Your camera or mic is being used by another app. Close it and try again.';
  if (!navigator.mediaDevices) return 'Calls need a secure (https) connection on this device.';
  return 'Could not start your camera or microphone.';
}

export function CallProvider({ children }: { children: ReactNode }) {
  const { socket, me, partner, initialCall, ready, isHost, started } = useRoom();
  const { toast } = useApp();
  const [members, setMembers] = useState<Member[]>(initialCall);
  const [inCall, setInCall] = useState(false);
  const [local, setLocal] = useState<MediaStream | null>(null);
  const [remote, setRemote] = useState<MediaStream | null>(null);
  const [mic, setMic] = useState(true);
  const [cam, setCam] = useState(true);
  const [conn, setConn] = useState<Conn>('idle');
  const [quality, setQuality] = useState<Quality>(null);
  const [canFlip, setCanFlip] = useState(false);

  const pc = useRef<RTCPeerConnection | null>(null);
  const localRef = useRef<MediaStream | null>(null);
  const inCallRef = useRef(false);
  const makingOffer = useRef(false);
  const ignoreOffer = useRef(false);
  const polite = me.id > partner.id;
  const sid = useRef(Math.random().toString(36).slice(2));
  const partnerSid = useRef<string | undefined>(undefined);
  const graceTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const ice = useRef<RTCConfiguration | null>(null);
  const facing = useRef<'user' | 'environment'>('user');

  useEffect(() => setMembers(initialCall), [initialCall]);

  const closePc = useCallback(() => {
    pc.current?.close();
    pc.current = null;
    setRemote(null);
    setQuality(null);
    if (inCallRef.current) setConn('waiting');
  }, []);

  const createPc = useCallback(async () => {
    if (pc.current) return pc.current;
    if (!ice.current) {
      try { ice.current = await api<RTCConfiguration>('/ice'); } catch { ice.current = { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] }; }
    }
    if (pc.current) return pc.current;
    const p = new RTCPeerConnection({ iceServers: ice.current.iceServers });
    pc.current = p;
    setConn('connecting');
    const stream = new MediaStream();
    setRemote(stream);
    p.ontrack = (e) => {
      stream.addTrack(e.track);
      setRemote(new MediaStream(stream.getTracks()));
      e.track.onended = () => setRemote(new MediaStream(stream.getTracks().filter((t) => t.readyState === 'live')));
    };
    p.onicecandidate = (e) => e.candidate && socket.emit('rtc:signal', { candidate: e.candidate });
    p.onnegotiationneeded = async () => {
      try {
        makingOffer.current = true;
        await p.setLocalDescription();
        socket.emit('rtc:signal', { description: p.localDescription });
      } catch {} finally {
        makingOffer.current = false;
      }
    };
    let dropTimer: ReturnType<typeof setTimeout> | undefined;
    p.onconnectionstatechange = () => {
      const s = p.connectionState;
      if (s === 'connected') { setConn('connected'); clearTimeout(dropTimer); }
      if (s === 'disconnected') {
        setConn('reconnecting');
        dropTimer = setTimeout(() => p.connectionState !== 'connected' && p.restartIce(), 3000);
      }
      if (s === 'failed') { setConn('reconnecting'); p.restartIce(); }
    };
    for (const t of localRef.current?.getTracks() || []) p.addTrack(t, localRef.current!);
    return p;
  }, [socket]);

  // Signaling
  useEffect(() => {
    const onSignal = async ({ description, candidate }: { description?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit }) => {
      if (!inCallRef.current) return;
      const p = pc.current || (await createPc());
      try {
        if (description) {
          const collision = description.type === 'offer' && (makingOffer.current || p.signalingState !== 'stable');
          ignoreOffer.current = !polite && collision;
          if (ignoreOffer.current) return;
          await p.setRemoteDescription(description);
          if (description.type === 'offer') {
            await p.setLocalDescription();
            socket.emit('rtc:signal', { description: p.localDescription });
          }
        } else if (candidate) {
          try { await p.addIceCandidate(candidate); } catch (e) { if (!ignoreOffer.current) throw e; }
        }
      } catch (e) {
        console.warn('signal error', e);
      }
    };
    const onCallState = (list: Member[]) => setMembers(list);
    socket.on('rtc:signal', onSignal);
    socket.on('call:state', onCallState);
    return () => { socket.off('rtc:signal', onSignal); socket.off('call:state', onCallState); };
  }, [socket, createPc, polite]);

  // React to the partner joining / leaving the call.
  const partnerMedia = members.find((m) => m.userId === partner.id) || null;
  const partnerInCall = !!partnerMedia;
  useEffect(() => {
    if (!inCall) return;
    if (partnerMedia) {
      clearTimeout(graceTimer.current);
      if (partnerSid.current && partnerMedia.sid !== partnerSid.current) closePc(); // they rejoined fresh
      partnerSid.current = partnerMedia.sid;
      if (!pc.current) createPc();
    } else if (pc.current) {
      // Give a brief network blip a chance before hanging up.
      graceTimer.current = setTimeout(() => { closePc(); partnerSid.current = undefined; }, 8000);
    } else setConn('waiting');
  }, [inCall, partnerMedia, createPc, closePc]);

  // After our own socket reconnects, tell the server we're still in the call.
  useEffect(() => {
    if (ready && inCallRef.current) {
      const s = localRef.current;
      socket.emit('call:join', { video: !!s?.getVideoTracks()[0]?.enabled, audio: !!s?.getAudioTracks()[0]?.enabled, sid: sid.current });
    }
  }, [ready, socket]);

  // Connection quality from WebRTC stats
  useEffect(() => {
    if (conn !== 'connected') return;
    let lastLost = 0, lastRecv = 0;
    const id = setInterval(async () => {
      const p = pc.current;
      if (!p) return;
      const stats = await p.getStats();
      let rtt = 0, lost = 0, recv = 0;
      stats.forEach((r) => {
        if (r.type === 'candidate-pair' && r.state === 'succeeded' && r.nominated && r.currentRoundTripTime) rtt = r.currentRoundTripTime * 1000;
        if (r.type === 'inbound-rtp') { lost += r.packetsLost || 0; recv += r.packetsReceived || 0; }
      });
      const dLost = lost - lastLost, dRecv = recv - lastRecv;
      lastLost = lost; lastRecv = recv;
      const loss = dRecv + dLost > 0 ? (dLost / (dRecv + dLost)) * 100 : 0;
      const level = rtt < 180 && loss < 2 ? 3 : rtt < 400 && loss < 7 ? 2 : 1;
      setQuality({ level, rtt: Math.round(rtt), loss: Math.round(loss * 10) / 10 });
    }, 2000);
    return () => clearInterval(id);
  }, [conn]);

  const join = useCallback(async (video: boolean) => {
    let stream: MediaStream;
    const audio = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio,
        video: video ? { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: facing.current } : false,
      });
    } catch (e) {
      if (video) {
        // Fall back to a voice call if only the camera failed.
        try {
          stream = await navigator.mediaDevices.getUserMedia({ audio });
          toast(`${mediaError(e)} Joining with voice only.`, '🎙️');
          video = false;
        } catch (e2) {
          toast(mediaError(e2), '⚠️');
          return;
        }
      } else {
        toast(mediaError(e), '⚠️');
        return;
      }
    }
    localRef.current = stream;
    setLocal(stream);
    setMic(true);
    setCam(video);
    inCallRef.current = true;
    setInCall(true);
    setConn('waiting');
    navigator.mediaDevices.enumerateDevices().then((d) => setCanFlip(d.filter((x) => x.kind === 'videoinput').length > 1)).catch(() => {});
    socket.emit('call:join', { video, audio: true, sid: sid.current });
  }, [socket, toast]);

  // You lead: when you start a call, your partner joins automatically (once per call,
  // so a "Don't allow" on the camera prompt doesn't make it ask again and again).
  const autoJoinedFor = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (isHost || !started || inCall || !partnerMedia) return;
    const key = partnerMedia.sid || 'call';
    if (autoJoinedFor.current === key) return;
    autoJoinedFor.current = key;
    join(partnerMedia.video);
  }, [isHost, started, inCall, partnerMedia, join]);

  const leave = useCallback(() => {
    localRef.current?.getTracks().forEach((t) => t.stop());
    localRef.current = null;
    setLocal(null);
    inCallRef.current = false;
    setInCall(false);
    clearTimeout(graceTimer.current);
    pc.current?.close();
    pc.current = null;
    partnerSid.current = undefined;
    setRemote(null);
    setConn('idle');
    setQuality(null);
    sid.current = Math.random().toString(36).slice(2);
    socket.emit('call:leave');
  }, [socket]);

  // Hang up cleanly when leaving the page.
  useEffect(() => () => { localRef.current?.getTracks().forEach((t) => t.stop()); pc.current?.close(); }, []);

  const toggleMic = useCallback(() => {
    const t = localRef.current?.getAudioTracks()[0];
    if (!t) return;
    t.enabled = !t.enabled;
    setMic(t.enabled);
    socket.emit('call:media', { audio: t.enabled, video: !!localRef.current?.getVideoTracks()[0]?.enabled });
  }, [socket]);

  const toggleCam = useCallback(async () => {
    const s = localRef.current;
    if (!s) return;
    let t = s.getVideoTracks()[0];
    if (!t) {
      // Voice call → add a camera now (renegotiates automatically).
      try {
        const v = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: facing.current } });
        t = v.getVideoTracks()[0];
        s.addTrack(t);
        pc.current?.addTrack(t, s);
        setLocal(new MediaStream(s.getTracks()));
      } catch (e) {
        toast(mediaError(e), '⚠️');
        return;
      }
    } else t.enabled = !t.enabled;
    setCam(t.enabled);
    socket.emit('call:media', { video: t.enabled, audio: !!s.getAudioTracks()[0]?.enabled });
  }, [socket, toast]);

  const flip = useCallback(async () => {
    const s = localRef.current;
    const old = s?.getVideoTracks()[0];
    if (!s || !old) return;
    facing.current = facing.current === 'user' ? 'environment' : 'user';
    try {
      const v = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing.current } });
      const t = v.getVideoTracks()[0];
      await pc.current?.getSenders().find((x) => x.track === old)?.replaceTrack(t);
      s.removeTrack(old);
      old.stop();
      s.addTrack(t);
      setLocal(new MediaStream(s.getTracks()));
    } catch (e) {
      toast(mediaError(e), '⚠️');
    }
  }, [toast]);

  return (
    <Ctx.Provider value={{ inCall, members, partnerInCall, partnerMedia, local, remote, mic, cam, conn, quality, canFlip, join, leave, toggleMic, toggleCam, flip }}>
      {children}
    </Ctx.Provider>
  );
}
