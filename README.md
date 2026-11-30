# TOGETHER ❤️

A private digital home for long-distance couples. Watch movies in sync, video call, chat, and keep little rituals together.

**Live:** https://watchtogether798.github.io/together/

## How it's built

- **Website:** Next.js (static export) + Tailwind + Framer Motion, hosted on **GitHub Pages**. Every push to `main` redeploys (`.github/workflows/deploy.yml`).
- **Backend:** **Supabase**
  - Auth: email + password with email confirmation
  - Postgres with row-level security: only the two partners of a couple can read their data
  - Realtime: synced player, chat, presence, call signaling over a private `couple:<id>` channel
  - Storage: private photos, voice notes and small movie files via signed links; public avatars
- **Calls:** WebRTC, peer-to-peer between the two partners.
- **Netflix / Prime / Disney+:** the browser extension in `extension/` relays play, pause and seek through your open room tab. It never touches the protected video.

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

## Extension

Both partners: `chrome://extensions` → Developer mode → **Load unpacked** → choose the `extension` folder. Keep your TOGETHER room tab open while you watch.

## Free-plan limits

- Uploaded files can be up to 50 MB each. Use links (YouTube, MP4, HLS) for full movies.
- A Supabase project pauses after a week without use. Restore it from the Supabase dashboard.
