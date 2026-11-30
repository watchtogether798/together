'use client';
// Player engines behind one small interface: HTML5 <video> (MP4/WebM/HLS) and the official YouTube IFrame API.
import type Hls from 'hls.js';
import { resolveMedia } from './supabase';

export interface Engine {
  time(): number;
  duration(): number;
  paused(): boolean;
  buffering(): boolean;
  play(): Promise<boolean>; // false when the browser blocked autoplay
  pause(): void;
  seek(t: number): void;
  setRate(r: number): void;
  setVolume(v: number): void; // 0..1, local only
  destroy(): void;
}

export function detectSource(raw: string): { kind: 'file' | 'hls' | 'youtube'; source: string } | null {
  const url = raw.trim();
  if (!url) return null;
  const yt = /(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([\w-]{11})/.exec(url);
  if (yt) return { kind: 'youtube', source: yt[1] };
  if (url.startsWith('sb:')) return { kind: 'file', source: url };
  try {
    const u = new URL(url);
    if (!['http:', 'https:'].includes(u.protocol)) return null;
    if (/\.m3u8($|\?)/i.test(u.pathname + u.search)) return { kind: 'hls', source: u.toString() };
    return { kind: 'file', source: u.toString() };
  } catch {
    return null;
  }
}

export async function htmlEngine(video: HTMLVideoElement, kind: 'file' | 'hls', source: string): Promise<Engine> {
  let hls: Hls | null = null;
  // Several engines can briefly share one <video> (fast source switches, React re-mounts).
  // Only the newest one "owns" it, and an older one must never tear down the newer one's source.
  const owner = Math.random().toString(36).slice(2);
  video.dataset.owner = owner;
  if (kind === 'hls' && !video.canPlayType('application/vnd.apple.mpegurl')) {
    const { default: HlsCtor } = await import('hls.js');
    if (video.dataset.owner !== owner) throw new Error('superseded');
    if (HlsCtor.isSupported()) {
      hls = new HlsCtor({ maxBufferLength: 30 });
      hls.loadSource(source);
      hls.attachMedia(video);
    } else video.src = source;
  } else {
    const src = await resolveMedia(source);
    if (video.dataset.owner !== owner) throw new Error('superseded');
    video.src = src;
  }
  video.preload = 'auto';
  return {
    time: () => video.currentTime || 0,
    duration: () => (Number.isFinite(video.duration) ? video.duration : 0),
    paused: () => video.paused,
    buffering: () => !video.paused && video.readyState < 3,
    play: async () => {
      try {
        await video.play();
        return true;
      } catch (e) {
        return (e as DOMException).name !== 'NotAllowedError';
      }
    },
    pause: () => video.pause(),
    seek: (t) => { video.currentTime = Math.max(0, t); },
    setRate: (r) => { if (video.playbackRate !== r) video.playbackRate = r; },
    setVolume: (v) => { video.volume = v; video.muted = v === 0; },
    destroy: () => {
      if (video.dataset.owner !== owner) { hls?.stopLoad(); return; }
      hls?.destroy();
      video.removeAttribute('src');
      video.load();
    },
  };
}

// ---------- YouTube ----------
type YTPlayer = {
  getCurrentTime(): number; getDuration(): number; getPlayerState(): number;
  playVideo(): void; pauseVideo(): void; seekTo(s: number, allow: boolean): void;
  setPlaybackRate(r: number): void; setVolume(v: number): void; unMute(): void; mute(): void; destroy(): void;
  getVideoData(): { title: string };
};
declare global {
  interface Window {
    YT?: { Player: new (el: HTMLElement, opts: object) => YTPlayer };
    onYouTubeIframeAPIReady?: () => void;
  }
}

let ytLoading: Promise<void> | null = null;
function loadYT(): Promise<void> {
  if (window.YT?.Player) return Promise.resolve();
  if (!ytLoading) {
    ytLoading = new Promise((resolve, reject) => {
      window.onYouTubeIframeAPIReady = () => resolve();
      const s = document.createElement('script');
      s.src = 'https://www.youtube.com/iframe_api';
      s.onerror = () => { ytLoading = null; reject(new Error('Could not load YouTube')); };
      document.head.appendChild(s);
    });
  }
  return ytLoading;
}

export async function youtubeEngine(host: HTMLElement, videoId: string, onTitle?: (t: string) => void): Promise<Engine> {
  await loadYT();
  const mount = document.createElement('div');
  host.appendChild(mount);
  const player: YTPlayer = await new Promise((resolve) => {
    const p = new window.YT!.Player(mount, {
      videoId,
      width: '100%',
      height: '100%',
      playerVars: { controls: 0, disablekb: 1, modestbranding: 1, rel: 0, playsinline: 1, iv_load_policy: 3, fs: 0 },
      events: {
        onReady: () => {
          resolve(p);
          try { onTitle?.(p.getVideoData().title); } catch {}
        },
      },
    });
  });
  // YT states: -1 unstarted, 0 ended, 1 playing, 2 paused, 3 buffering, 5 cued
  return {
    time: () => player.getCurrentTime() || 0,
    duration: () => player.getDuration() || 0,
    paused: () => ![1, 3].includes(player.getPlayerState()),
    buffering: () => player.getPlayerState() === 3,
    play: async () => {
      player.playVideo();
      await new Promise((r) => setTimeout(r, 1200));
      return [1, 3].includes(player.getPlayerState());
    },
    pause: () => player.pauseVideo(),
    seek: (t) => player.seekTo(Math.max(0, t), true),
    setRate: () => {}, // YouTube only allows fixed rates, so drift is fixed by seeking
    setVolume: (v) => { if (v === 0) player.mute(); else { player.unMute(); player.setVolume(Math.round(v * 100)); } },
    destroy: () => { try { player.destroy(); } catch {} mount.remove(); },
  };
}
