# TOGETHER ❤️

A private digital home for long-distance couples. Watch movies in sync, video call, chat, and keep little rituals together.

**Live:** https://watchtogether798.github.io/together/

## How it's built

- **Website:** Next.js (static export) + Tailwind + Framer Motion, hosted on **GitHub Pages**. Every push to `main` redeploys (`.github/workflows/deploy.yml`).
- **Backend:** **Supabase**
  - Auth: email + password (no confirmation email, so partners get straight in)
  - Postgres with row-level security: only the two partners of a couple can read their data
  - Realtime: synced player, chat, presence, call signaling over a private `couple:<id>` channel
  - Storage: private photos, voice notes and small movie files via signed links; public avatars
- **Calls:** WebRTC, peer-to-peer between the two partners.
- **Netflix / Prime / Disney+:** no extension needed. Each partner plays it on their own account; the "Netflix" tab gives you a ready check, a shared 3-2-1 countdown, and "Pause for both" alerts (flash + vibration + chime).
- **Any video format:** uploads in MKV, AVI, MOV, WMV, FLV, 3GP, MPG and more are converted to MP4 on the device with ffmpeg.wasm before uploading (`lib/convert.ts`). The loader is copied into `public/ffmpeg` at build time; the converter core loads from a CDN on first use.
- **Floating mini window:** on Chrome/Edge computers, opening Netflix/Prime/Disney+ also opens a small TOGETHER window that stays on top of the movie (Document Picture-in-Picture): call, Pause both, 3-2-1, hearts and mini chat (`components/room/FloatWindow.tsx`). Those services refuse to be embedded in other pages (`X-Frame-Options`), so they open in their own tab.
- **Phones:** works in mobile browsers and can be added to the home screen like an app.
- **You lead, your partner follows:** your partner joins from your invite link with just a name (Supabase anonymous sign-in, no account). After one "Tap to start", their room follows yours: tabs, the movie, play/pause/seek, calls (auto-join), and a one-tap "Open Netflix" prompt. If they lose access on their phone, unpair in Settings and send a new invite.

The full database setup (tables, policies, functions, realtime, storage) is in `supabase/migrations/`.

## Configuration

GitHub → Settings → Secrets and variables → Actions → **Variables**:

| Variable | What |
|---|---|
| `SUPABASE_URL` | Project URL |
| `SUPABASE_ANON_KEY` | The **publishable** key (safe to be public; RLS protects the data) |
| `GIPHY_KEY` | *(optional)* Enables GIF search |
| `TURN_URL`, `TURN_USERNAME`, `TURN_CREDENTIAL` | *(optional, recommended)* TURN relay for calls on strict networks |

## Run locally

Create `.env.local` with `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`, then:

```bash
npm install
npm run dev
```

## Free-plan limits

- Uploaded files can be up to 50 MB each. Use links (YouTube, MP4, HLS) for full movies.
- A Supabase project pauses after a week without use. Restore it from the Supabase dashboard.
