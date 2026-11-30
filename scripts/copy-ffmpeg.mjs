// Copies ffmpeg.wasm's small browser loader into public/ so the site serves it itself.
// (Next.js can't bundle its web worker; the heavy converter core loads from a CDN on demand.)
import fs from 'node:fs';
import path from 'node:path';
const from = path.resolve('node_modules/@ffmpeg/ffmpeg/dist/esm');
const to = path.resolve('public/ffmpeg');
fs.rmSync(to, { recursive: true, force: true });
fs.mkdirSync(to, { recursive: true });
for (const f of fs.readdirSync(from)) if (f.endsWith('.js')) fs.copyFileSync(path.join(from, f), path.join(to, f));
console.log('ffmpeg loader copied to public/ffmpeg');
