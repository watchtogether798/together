# TOGETHER ❤️

A private digital home for long-distance couples. Watch movies in sync, video call, chat, and keep little rituals together.

## Run it

```bash
cd together
npm install
npm run dev
```

Open http://localhost:3000. To try it as two people on one computer, open the second account at http://127.0.0.1:3000. It's a different address, so it keeps separate logins.

Production:

```bash
npm run build
npm start
```

## What's inside

| Area | What it does |
|---|---|
| **Accounts** | Email + password sign-up and login (scrypt-hashed passwords, httpOnly session cookies, rate-limited), profile photos |
| **Pairing** | Invite code / link, valid 7 days and usable once. One private room per couple. Only the two partners can join its socket room, read its messages or open its uploads |
| **Synced player** | MP4, WebM, HLS (.m3u8) and YouTube (official IFrame API). The server holds the one true state, and clients correct for clock offset, so late joiners land on the same second. Drift is fixed by gently changing speed, or by a jump if it's large. Simultaneous presses: the stale one is rejected and resynced. Volume is per person. Shows "Tap to join" when the browser blocks autoplay |
| **Uploads** | Stream big movie files straight to disk, with Range support for seeking. Photos and voice notes in chat |
| **Call** | WebRTC video/voice (perfect negotiation): mic, camera, camera flip, speaker volume and output device, picture-in-picture, minimise, drag and resize, a live quality meter, automatic ICE restarts and rejoin after drops |
| **Chat** | Text, emoji, stickers, GIFs (GIPHY), photos, voice notes, reactions, typing dots, ✓/✓✓ read receipts, history with "load earlier" |
| **Us** | Relationship timer, anniversary countdown, daily question (answers hidden until you've both answered), random movie picker, playlist, favourites, watch history, hugs/kisses, five date-night themes |
| **Streaming hub** | A browser with address bar, back/forward/reload/home, bookmarks, recents and shortcuts for Netflix, Prime Video, Disney+ and YouTube, plus a 3-2-1 countdown and "Open it too" |

## Netflix, Prime Video and Disney+

These services only play on their official sites, signed in to your own account (DRM). No website can embed them, and an Electron "browser" can't play Netflix either without the DRM module. So:

1. Both partners install the extension in Chrome or Edge: `chrome://extensions` → **Developer mode** → **Load unpacked** → choose `together/extension`.
2. Keep your TOGETHER room open (for the call and chat), and open the service from the **Streaming** tab.
3. Play the same episode. Play, pause and seek are relayed through your room. The extension only sends play/pause/seek commands and never reads or copies the video.

If you deploy to your own domain, add it to `bridge.js`'s `matches` in `extension/manifest.json`.

## Settings (environment variables)

| Variable | Why |
|---|---|
| `PORT` | Server port (default 3000) |
| `DATA_DIR` | Where the SQLite database and uploads live (default `./data`). Use a persistent disk when deploying |
| `TURN_URL`, `TURN_USERNAME`, `TURN_CREDENTIAL` | **Strongly recommended for real long-distance calls.** Without TURN, calls fail on some mobile and office networks. Use e.g. Metered, Twilio or your own coturn. `TURN_URL` can be a comma-separated list |
| `GIPHY_API_KEY` | Free key from developers.giphy.com to turn on GIF search (stickers work without it) |

## Deploying

TOGETHER is a single Node server (Next.js + Express + Socket.IO + SQLite). It needs a host that keeps a long-running process with WebSockets and a persistent disk, such as Render, Railway or Fly.io. Vercel won't work. Build with `npm install && npm run build`, start with `npm start`, mount a disk at `DATA_DIR`, and serve it over HTTPS (cameras need it).

## Not done yet

- **Email verification and password reset.** These need an email provider such as Resend or Postmark.
- **Supabase/Firebase.** You asked to see it working first, so this uses a self-hosted backend. The API layer (`server/`) is small, so moving it to Supabase later is straightforward.
