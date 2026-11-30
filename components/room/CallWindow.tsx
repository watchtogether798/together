'use client';
import { useEffect, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import { AnimatePresence, motion, useDragControls } from 'framer-motion';
import { useCall } from './CallProvider';
import { useRoom } from './RoomProvider';
import { Avatar, Button, IconButton } from '@/components/ui';

function Video({ stream, muted, mirror, className = '', volume = 1, sinkId, videoRef }: {
  stream: MediaStream | null; muted?: boolean; mirror?: boolean; className?: string; volume?: number; sinkId?: string;
  videoRef?: React.RefObject<HTMLVideoElement | null>;
}) {
  const own = useRef<HTMLVideoElement>(null);
  const ref = videoRef || own;
  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    if (v.srcObject !== stream) v.srcObject = stream;
    v.play().catch(() => {});
  }, [stream, ref]);
  useEffect(() => { if (ref.current) ref.current.volume = volume; }, [volume, ref]);
  useEffect(() => {
    const v = ref.current as HTMLVideoElement & { setSinkId?: (id: string) => Promise<void> };
    if (v?.setSinkId && sinkId !== undefined) v.setSinkId(sinkId).catch(() => {});
  }, [sinkId, ref]);
  return <video ref={ref} autoPlay playsInline muted={muted} className={`${className} ${mirror ? '-scale-x-100' : ''}`} />;
}

const QUALITY = { 3: ['Excellent', 'text-emerald-300'], 2: ['Okay', 'text-amber-300'], 1: ['Poor', 'text-rose'] } as const;

/** The floating call window: drag it anywhere, resize from the corner, pop it out or shrink it. */
export function CallWindow() {
  const call = useCall();
  const { me, partner } = useRoom();
  const bounds = useRef<HTMLDivElement>(null);
  const remoteVideo = useRef<HTMLVideoElement>(null);
  const drag = useDragControls();
  const [width, setWidth] = useState(340);
  const [mini, setMini] = useState(false);
  const [hover, setHover] = useState(false);
  const [volume, setVolume] = useState(1);
  const [outputs, setOutputs] = useState<MediaDeviceInfo[]>([]);
  const [sink, setSink] = useState<string | undefined>(undefined);
  const [showSettings, setShowSettings] = useState(false);

  useEffect(() => {
    setWidth(innerWidth < 640 ? 170 : 340);
  }, []);
  useEffect(() => {
    if (!call.inCall || !('setSinkId' in HTMLMediaElement.prototype)) return;
    navigator.mediaDevices.enumerateDevices().then((d) => setOutputs(d.filter((x) => x.kind === 'audiooutput'))).catch(() => {});
  }, [call.inCall]);

  function startResize(e: RPointerEvent) {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX, startW = width;
    const move = (ev: PointerEvent) => setWidth(Math.max(160, Math.min(innerWidth * 0.9, 760, startW + (ev.clientX - startX))));
    const up = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); };
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
  }

  async function pip() {
    const v = remoteVideo.current;
    if (!v) return;
    try {
      if (document.pictureInPictureElement) await document.exitPictureInPicture();
      else await v.requestPictureInPicture();
    } catch {
      setMini(true);
    }
  }

  if (!call.inCall) {
    // Partner is waiting in the call: show a gentle invite.
    return (
      <AnimatePresence>
        {call.partnerInCall && (
          <motion.div
            initial={{ opacity: 0, y: 30 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 30 }}
            className="glass-strong fixed bottom-24 left-1/2 z-50 flex -translate-x-1/2 items-center gap-3 rounded-full py-2 pl-2 pr-2 shadow-2xl md:bottom-6"
          >
            <motion.span animate={{ scale: [1, 1.08, 1] }} transition={{ repeat: Infinity, duration: 1.2 }}><Avatar user={partner} size={40} /></motion.span>
            <span className="pr-1 text-sm">{partner.name} is in the call</span>
            <Button className="px-4 py-2" onClick={() => call.join(true)}>📹 Join</Button>
            <Button variant="glass" className="px-4 py-2" onClick={() => call.join(false)}>🎙️</Button>
          </motion.div>
        )}
      </AnimatePresence>
    );
  }

  const partnerCamOn = !!call.partnerMedia?.video && !!call.remote?.getVideoTracks().length;
  const height = Math.round(width * 0.75);
  const status =
    call.conn === 'waiting' ? `Waiting for ${partner.name}…` :
    call.conn === 'connecting' ? 'Connecting…' :
    call.conn === 'reconnecting' ? 'Reconnecting…' :
    call.conn === 'failed' ? 'Connection failed' : null;

  return (
    <div ref={bounds} className="pointer-events-none fixed inset-2 z-50">
      <motion.div
        drag dragControls={drag} dragListener={false} dragMomentum={false} dragConstraints={bounds} dragElastic={0.05}
        initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }}
        onHoverStart={() => setHover(true)} onHoverEnd={() => { setHover(false); setShowSettings(false); }}
        className="pointer-events-auto absolute bottom-20 right-2 md:bottom-4 md:right-[400px]"
        style={{ width: mini ? 'auto' : width, touchAction: 'none' }}
      >
        {mini ? (
          <div onPointerDown={(e) => drag.start(e)} className="glass-strong flex cursor-grab items-center gap-2 rounded-full p-1.5 pr-2 shadow-2xl active:cursor-grabbing">
            <Avatar user={partner} size={36} online={call.conn === 'connected'} />
            {/* keep audio flowing while minimized */}
            <Video stream={call.remote} className="hidden" volume={volume} sinkId={sink} videoRef={remoteVideo} />
            <IconButton label={call.mic ? 'Mute' : 'Unmute'} active={!call.mic} onClick={call.toggleMic}>{call.mic ? '🎙️' : '🔇'}</IconButton>
            <IconButton label="Expand call" onClick={() => setMini(false)}>⤢</IconButton>
            <IconButton label="Hang up" danger onClick={call.leave}>✕</IconButton>
          </div>
        ) : (
          <div
            onPointerDown={(e) => { if ((e.target as HTMLElement).closest('button,input,select')) return; drag.start(e); }}
            className="glass-strong relative cursor-grab overflow-hidden rounded-3xl shadow-[0_30px_80px_-20px_rgba(0,0,0,.8)] active:cursor-grabbing"
            style={{ height }}
          >
            {/* Partner */}
            <Video stream={call.remote} volume={volume} sinkId={sink} videoRef={remoteVideo} className={`absolute inset-0 h-full w-full object-cover ${partnerCamOn ? '' : 'opacity-0'}`} />
            {!partnerCamOn && (
              <div className="absolute inset-0 grid place-items-center bg-gradient-to-br from-plum to-night">
                <div className="text-center">
                  <motion.div animate={call.conn === 'connected' ? { scale: [1, 1.06, 1] } : {}} transition={{ repeat: Infinity, duration: 2 }}>
                    <Avatar user={partner} size={Math.min(96, width * 0.28)} />
                  </motion.div>
                  {width > 220 && <p className="mt-2 text-xs text-haze">{call.partnerInCall ? (call.partnerMedia?.video ? '' : 'Voice only') : ''}</p>}
                </div>
              </div>
            )}

            {/* Me */}
            <div className="absolute bottom-3 right-3 aspect-[4/3] w-[30%] overflow-hidden rounded-xl bg-night ring-1 ring-white/20">
              {call.cam && call.local?.getVideoTracks().length ? (
                <Video stream={call.local} muted mirror className="h-full w-full object-cover" />
              ) : (
                <div className="grid h-full w-full place-items-center"><Avatar user={me} size={Math.max(22, width * 0.09)} /></div>
              )}
            </div>

            {/* Status */}
            <div className="absolute left-3 top-3 flex items-center gap-2">
              {status && <span className="glass rounded-full px-2.5 py-1 text-[11px]">{status}</span>}
              {call.quality && (
                <span className={`glass flex items-center gap-1 rounded-full px-2 py-1 text-[11px] ${QUALITY[call.quality.level][1]}`} title={`${call.quality.rtt} ms · ${call.quality.loss}% loss`}>
                  <span className="flex items-end gap-[2px]">
                    {[1, 2, 3].map((b) => <span key={b} className={`w-[3px] rounded-sm ${b <= call.quality!.level ? 'bg-current' : 'bg-white/20'}`} style={{ height: 3 + b * 3 }} />)}
                  </span>
                  {width > 260 && QUALITY[call.quality.level][0]}
                </span>
              )}
              {call.partnerMedia && !call.partnerMedia.audio && <span className="glass rounded-full px-2 py-1 text-[11px]">🔇 {partner.name}</span>}
            </div>

            {/* Controls */}
            <AnimatePresence>
              {(hover || width < 260 || call.conn !== 'connected') && (
                <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 8 }}
                  className="absolute inset-x-0 bottom-0 flex flex-wrap items-center justify-center gap-1.5 bg-gradient-to-t from-black/80 to-transparent px-2 pb-3 pt-8">
                  <IconButton label={call.mic ? 'Mute microphone' : 'Unmute microphone'} active={!call.mic} onClick={call.toggleMic}>{call.mic ? '🎙️' : '🔇'}</IconButton>
                  <IconButton label={call.cam ? 'Turn camera off' : 'Turn camera on'} active={!call.cam} onClick={call.toggleCam}>{call.cam ? '📹' : '🚫'}</IconButton>
                  {call.canFlip && call.cam && <IconButton label="Switch camera" onClick={call.flip}>🔄</IconButton>}
                  {width > 240 && <IconButton label="Speaker settings" onClick={() => setShowSettings((v) => !v)}>🔊</IconButton>}
                  {width > 240 && 'pictureInPictureEnabled' in document && <IconButton label="Picture in picture" onClick={pip}>⧉</IconButton>}
                  <IconButton label="Minimize" onClick={() => setMini(true)}>–</IconButton>
                  <IconButton label="Hang up" danger onClick={call.leave}>✕</IconButton>
                </motion.div>
              )}
            </AnimatePresence>

            {showSettings && (
              <div className="glass-strong absolute bottom-16 left-1/2 w-56 -translate-x-1/2 space-y-2 rounded-2xl p-3 text-xs">
                <label className="block">
                  <span className="text-haze">{partner.name}&apos;s volume</span>
                  <input type="range" min={0} max={1} step={0.05} value={volume} onChange={(e) => setVolume(Number(e.target.value))} className="slider w-full" style={{ ['--p' as string]: `${volume * 100}%` }} />
                </label>
                {outputs.length > 1 && (
                  <label className="block">
                    <span className="text-haze">Speaker</span>
                    <select value={sink} onChange={(e) => setSink(e.target.value)} className="mt-1 w-full rounded-lg bg-white/10 p-1.5">
                      {outputs.map((o) => <option key={o.deviceId} value={o.deviceId} className="bg-night">{o.label || 'Speaker'}</option>)}
                    </select>
                  </label>
                )}
              </div>
            )}

            {/* Resize handle */}
            <div onPointerDown={startResize} className="absolute bottom-0 right-0 h-6 w-6 cursor-nwse-resize" title="Drag to resize">
              <span className="absolute bottom-1.5 right-1.5 h-2.5 w-2.5 border-b-2 border-r-2 border-white/50" />
            </div>
          </div>
        )}
      </motion.div>
    </div>
  );
}
