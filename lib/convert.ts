'use client';
// Makes any video file playable for both partners, right inside the browser (nothing leaves the
// device while converting). MP4 / WebM that already play are used as they are; everything else
// (MKV, AVI, MOV, WMV, FLV, 3GP, MPG, TS…) is converted to MP4 with ffmpeg.wasm.
import type { FFmpeg } from '@ffmpeg/ffmpeg';
import { BASE_PATH } from './supabase';

const CORE = 'https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.10/dist/esm';
export const VIDEO_ACCEPT =
  'video/*,.mkv,.avi,.mov,.wmv,.flv,.m4v,.3gp,.3g2,.ts,.mts,.m2ts,.mpg,.mpeg,.vob,.ogv,.f4v,.rm,.rmvb,.asf,.divx';
const READY_AS_IS = /\.(mp4|m4v|webm)$/i;
const VIDEO_EXT = /\.(mp4|m4v|webm|mkv|avi|mov|wmv|flv|3gp|3g2|ts|mts|m2ts|mpg|mpeg|vob|ogv|f4v|rm|rmvb|asf|divx)$/i;

/** Phones sometimes report an empty type, so also go by the file name. */
export const isVideoFile = (f: File) => f.type.startsWith('video/') || VIDEO_EXT.test(f.name);

/** True if this browser can actually decode and show the video. */
export function canPlay(file: Blob, timeoutMs = 8000): Promise<boolean> {
  return new Promise((resolve) => {
    const v = document.createElement('video');
    const url = URL.createObjectURL(file);
    let done = false;
    const finish = (ok: boolean) => {
      if (done) return;
      done = true;
      v.removeAttribute('src');
      v.load();
      URL.revokeObjectURL(url);
      resolve(ok);
    };
    v.muted = true;
    v.preload = 'auto';
    v.onloadeddata = () => finish(v.videoWidth > 0 && v.readyState >= 2);
    v.onerror = () => finish(false);
    setTimeout(() => finish(false), timeoutMs);
    v.src = url;
  });
}

let loading: Promise<FFmpeg> | null = null;
function getFFmpeg(onStage: (s: string) => void): Promise<FFmpeg> {
  if (!loading) {
    loading = (async () => {
      onStage('Getting the video converter ready (first time only)…');
      // The loader is served by this site (public/ffmpeg, copied at build time) and loaded at runtime,
      // because Next.js can't bundle its web worker.
      const loaderUrl = `${BASE_PATH}/ffmpeg/index.js`;
      const mod = (await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ loaderUrl)) as { FFmpeg: new () => FFmpeg };
      const ff = new mod.FFmpeg();
      await ff.load({
        coreURL: await toBlobURL(`${CORE}/ffmpeg-core.js`, 'text/javascript'),
        wasmURL: await toBlobURL(`${CORE}/ffmpeg-core.wasm`, 'application/wasm'),
      });
      return ff;
    })().catch((e) => {
      loading = null;
      throw e;
    });
  }
  return loading;
}

async function toBlobURL(url: string, type: string) {
  const res = await fetch(url);
  if (!res.ok) throw new Error('Could not download the video converter. Check your internet connection.');
  return URL.createObjectURL(new Blob([await res.arrayBuffer()], { type }));
}

/**
 * Returns a file both partners can play: the original if it's already a playable MP4/WebM,
 * otherwise an MP4. Tries a fast "repackage" first (seconds), and only re-encodes if needed.
 */
export async function makePlayable(
  file: File,
  onStage: (stage: string) => void,
  onProgress: (pct: number) => void,
): Promise<File> {
  onStage('Checking your video…');
  if (READY_AS_IS.test(file.name) && (await canPlay(file))) return file;

  const ff = await getFFmpeg(onStage);
  const ext = (file.name.match(/\.([a-z0-9]{1,5})$/i)?.[1] || 'video').toLowerCase();
  const input = `input.${ext}`;
  const base = file.name.replace(/\.[^.]+$/, '') || 'video';
  const onProg = ({ progress }: { progress: number }) => onProgress(Math.max(0, Math.min(100, Math.round(progress * 100))));
  ff.on('progress', onProg);
  try {
    onStage('Reading your video…');
    await ff.writeFile(input, new Uint8Array(await file.arrayBuffer()));

    // 1) Fast: keep the picture and sound as they are, just put them in an MP4 box.
    onStage('Converting (quick)…');
    onProgress(0);
    let out: File | null = null;
    if ((await ff.exec(['-i', input, '-map', '0:v:0', '-map', '0:a:0?', '-c', 'copy', '-movflags', '+faststart', 'quick.mp4'])) === 0) {
      const data = (await ff.readFile('quick.mp4')) as Uint8Array;
      const candidate = new File([new Uint8Array(data)], `${base}.mp4`, { type: 'video/mp4' });
      if (candidate.size > 0 && (await canPlay(candidate))) out = candidate;
      await ff.deleteFile('quick.mp4').catch(() => {});
    }

    // 2) Full: re-encode to H.264 + AAC (plays on every phone and computer), max 720p.
    if (!out) {
      onStage('Converting so every phone can play it… this can take a while');
      onProgress(0);
      const code = await ff.exec([
        '-i', input, '-map', '0:v:0', '-map', '0:a:0?',
        '-vf', "scale='min(1280,iw)':-2",
        '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '27', '-pix_fmt', 'yuv420p',
        '-c:a', 'aac', '-b:a', '128k', '-ac', '2',
        '-movflags', '+faststart', 'full.mp4',
      ]);
      if (code !== 0) throw new Error("Sorry, this video file couldn't be converted. It may be damaged or protected.");
      const data = (await ff.readFile('full.mp4')) as Uint8Array;
      out = new File([new Uint8Array(data)], `${base}.mp4`, { type: 'video/mp4' });
      await ff.deleteFile('full.mp4').catch(() => {});
    }
    return out;
  } finally {
    ff.off('progress', onProg);
    await ff.deleteFile(input).catch(() => {});
  }
}
