'use client';
// The app's data layer. The screens call api('/path') just like they called the old server;
// each route is answered by Supabase (Auth, Postgres with row-level security, Storage).
import { sb, siteUrl, SUPABASE_URL } from './supabase';

export type User = { id: string; email?: string; name: string; avatar: string | null; guest?: boolean };
export type Couple = {
  id: string;
  paired: boolean;
  /** The person who created the room leads: their partner's screen follows them. */
  isHost: boolean;
  partner: User | null;
  inviteCode: string | null;
  inviteExpiresAt: number | null;
  togetherSince: string | null;
  anniversary: string | null;
  theme: string;
};
export type Me = { user: User | null; couple?: Couple | null; needsConfirm?: boolean };

export class ApiError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

type CoupleRow = {
  id: string; user_a: string; user_b: string | null; invite_code: string | null; invite_expires_at: string | null;
  together_since: string | null; anniversary: string | null; theme: string;
};
type ProfileRow = { id: string; name: string; avatar_url: string | null };
export type MessageRow = {
  id: number; couple_id: string; sender_id: string; kind: string; body: string;
  reactions: Record<string, string[]>; temp_id: string | null; created_at: string; read_at: string | null;
};

const toUser = (p: ProfileRow | null, email?: string): User | null => (p ? { id: p.id, name: p.name, avatar: p.avatar_url, email } : null);
export const messageView = (m: MessageRow) => ({
  id: m.id, senderId: m.sender_id, kind: m.kind, body: m.body, reactions: m.reactions || {},
  createdAt: Date.parse(m.created_at), readAt: m.read_at ? Date.parse(m.read_at) : null, tempId: m.temp_id || undefined,
});
const fail = (e: { message: string } | null) => { if (e) throw new ApiError(friendly(e.message)); };
function friendly(msg: string) {
  if (/Invalid login credentials/i.test(msg)) return 'Wrong email or password';
  if (/Email not confirmed/i.test(msg)) return 'Please confirm your email first. Check your inbox 💌';
  if (/already registered/i.test(msg)) return 'An account with this email already exists';
  if (/Failed to fetch|NetworkError/i.test(msg)) return "Can't reach TOGETHER. Check your internet connection.";
  return msg;
}

async function uid() {
  const { data } = await sb().auth.getSession();
  return data.session?.user.id || null;
}
async function myCouple(userId: string): Promise<CoupleRow | null> {
  const { data } = await sb().from('couples').select('*').or(`user_a.eq.${userId},user_b.eq.${userId}`).order('created_at', { ascending: false }).limit(1);
  return (data?.[0] as CoupleRow) || null;
}
async function coupleView(c: CoupleRow | null, userId: string): Promise<Couple | null> {
  if (!c) return null;
  const pid = c.user_a === userId ? c.user_b : c.user_a;
  let partner: User | null = null;
  if (pid) {
    const { data } = await sb().from('profiles').select('id,name,avatar_url').eq('id', pid).maybeSingle();
    partner = toUser(data as ProfileRow | null);
  }
  return {
    id: c.id, paired: !!c.user_b, isHost: c.user_a === userId, partner,
    inviteCode: c.user_b ? null : c.invite_code,
    inviteExpiresAt: c.user_b || !c.invite_expires_at ? null : Date.parse(c.invite_expires_at),
    togetherSince: c.together_since, anniversary: c.anniversary, theme: c.theme,
  };
}
export async function needCouple() {
  const id = await uid();
  if (!id) throw new ApiError('Please log in', 401);
  const c = await myCouple(id);
  if (!c?.user_b) throw new ApiError('Pair with your partner first', 403);
  return { userId: id, couple: c };
}

type Body = Record<string, unknown>;
export async function api<T = unknown>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const method = opts.method || (opts.body ? 'POST' : 'GET');
  const body = (opts.body || {}) as Body;
  const [route, query] = path.split('?');
  const qs = new URLSearchParams(query || '');
  // "/invite/K7M2QX9A/accept" → key "POST /invite/:id/accept", param "K7M2QX9A"
  const parts = route.split('/').filter(Boolean);
  const hasParam = ['invite', 'library', 'bookmarks'].includes(parts[0]) && parts.length > 1;
  const key = `${method} /${parts.map((p, i) => (i === 1 && hasParam ? ':id' : p)).join('/')}`;
  const param = hasParam ? decodeURIComponent(parts[1]) : '';
  const s = sb();

  switch (key) {
    // ---------- auth ----------
    case 'POST /auth/signup': {
      const email = String(body.email || '').trim().toLowerCase();
      const name = String(body.name || '').trim().slice(0, 40);
      if (!name) throw new ApiError('Please tell us your name');
      if (String(body.password || '').length < 8) throw new ApiError('Password must be at least 8 characters');
      const next = typeof body.next === 'string' ? body.next : '/pair';
      const { data, error } = await s.auth.signUp({
        email, password: String(body.password), options: { data: { name }, emailRedirectTo: siteUrl(next) },
      });
      fail(error);
      if (data.user && !data.user.identities?.length) throw new ApiError('An account with this email already exists');
      return { needsConfirm: !data.session } as T;
    }
    // Your partner can join without an account: just a name (Supabase anonymous sign-in).
    case 'POST /auth/guest': {
      const name = String(body.name || '').trim().slice(0, 40);
      if (!name) throw new ApiError('Please type your name');
      const { data: cur } = await s.auth.getSession();
      if (!cur.session) {
        const { error } = await s.auth.signInAnonymously({ options: { data: { name } } });
        fail(error);
      }
      return { ok: true } as T;
    }
    case 'POST /auth/login': {
      const { error } = await s.auth.signInWithPassword({ email: String(body.email || '').trim().toLowerCase(), password: String(body.password || '') });
      fail(error);
      return { ok: true } as T;
    }
    case 'POST /auth/logout': {
      await s.auth.signOut();
      return { ok: true } as T;
    }
    case 'GET /me': {
      const { data } = await s.auth.getSession();
      const u = data.session?.user;
      if (!u) return { user: null } as T;
      const { data: p } = await s.from('profiles').select('id,name,avatar_url').eq('id', u.id).maybeSingle();
      const user = toUser(p as ProfileRow, u.email);
      if (user) user.guest = !!u.is_anonymous;
      return { user, couple: await coupleView(await myCouple(u.id), u.id) } as T;
    }
    case 'PATCH /me': {
      const id = await uid();
      if (!id) throw new ApiError('Please log in', 401);
      const name = String(body.name || '').trim().slice(0, 40);
      const { data, error } = await s.from('profiles').update({ name }).eq('id', id).select('id,name,avatar_url').single();
      fail(error);
      return { user: toUser(data as ProfileRow) } as T;
    }

    // ---------- pairing ----------
    case 'POST /couple/invite': {
      const { data, error } = await s.rpc('create_invite');
      fail(error);
      return { couple: await coupleView(data as CoupleRow, (await uid())!) } as T;
    }
    case 'POST /couple/unpair': {
      const { error } = await s.rpc('unpair');
      fail(error);
      return { ok: true } as T;
    }
    case 'GET /invite/:id': {
      const { data, error } = await s.rpc('invite_info', { code: param });
      fail(error);
      return { inviter: data } as T;
    }
    case 'POST /invite/:id/accept': {
      const { error } = await s.rpc('accept_invite', { code: param });
      fail(error);
      return { ok: true } as T;
    }
    case 'PATCH /couple': {
      const { userId, couple } = await needCouple();
      const patch: Record<string, unknown> = {};
      if ('togetherSince' in body) patch.together_since = body.togetherSince || null;
      if ('anniversary' in body) patch.anniversary = body.anniversary || null;
      if (body.theme) patch.theme = body.theme;
      const { data, error } = await s.from('couples').update(patch).eq('id', couple.id).select('*').single();
      fail(error);
      return { couple: await coupleView(data as CoupleRow, userId) } as T;
    }

    // ---------- chat ----------
    case 'GET /messages': {
      const { couple } = await needCouple();
      let q = s.from('messages').select('*').eq('couple_id', couple.id).order('id', { ascending: false }).limit(50);
      const before = Number(qs.get('before'));
      if (before) q = q.lt('id', before);
      const { data, error } = await q;
      fail(error);
      return { messages: (data as MessageRow[]).reverse().map(messageView) } as T;
    }

    // ---------- library ----------
    case 'GET /library': {
      const { couple } = await needCouple();
      const { data, error } = await s.from('library').select('*').eq('couple_id', couple.id).order('id', { ascending: false }).limit(300);
      fail(error);
      const rows = data as { list: string }[];
      return {
        playlist: rows.filter((r) => r.list === 'playlist').reverse(),
        favorite: rows.filter((r) => r.list === 'favorite'),
        history: rows.filter((r) => r.list === 'history').slice(0, 50),
      } as T;
    }
    case 'POST /library': {
      const { couple } = await needCouple();
      const title = String(body.title || '').trim().slice(0, 120);
      if (!title) throw new ApiError('Add a title');
      const { error } = await s.from('library').insert({
        couple_id: couple.id, list: body.list, title, source: cleanUrl(body.source), poster: cleanUrl(body.poster),
      });
      fail(error);
      return { ok: true } as T;
    }
    case 'DELETE /library/:id': {
      const { error } = await s.from('library').delete().eq('id', Number(param));
      fail(error);
      return { ok: true } as T;
    }

    // ---------- daily question ----------
    case 'GET /daily': {
      const { couple } = await needCouple();
      const { data, error } = await s.rpc('get_daily');
      fail(error);
      const d = data as { day: string; mine: string | null; partner: string | null; partnerAnswered: boolean };
      return { ...d, question: questionFor(d.day, couple.id) } as T;
    }
    case 'POST /daily': {
      const { userId, couple } = await needCouple();
      const answer = String(body.answer || '').trim().slice(0, 1000);
      if (!answer) throw new ApiError('Write an answer first');
      const day = new Date().toISOString().slice(0, 10);
      const { error } = await s.from('answers').upsert({ couple_id: couple.id, user_id: userId, day, answer });
      fail(error);
      return { ok: true } as T;
    }

    // ---------- bookmarks ----------
    case 'GET /bookmarks': {
      const { couple } = await needCouple();
      const { data, error } = await s.from('bookmarks').select('*').eq('couple_id', couple.id).order('id', { ascending: false }).limit(60);
      fail(error);
      const rows = data as { kind: string }[];
      return { bookmarks: rows.filter((r) => r.kind === 'bookmark'), recent: rows.filter((r) => r.kind === 'recent').slice(0, 12) } as T;
    }
    case 'POST /bookmarks': {
      const { couple } = await needCouple();
      const url = cleanUrl(body.url);
      if (!url || url.startsWith('sb:')) throw new ApiError('Invalid address');
      const kind = body.kind === 'recent' ? 'recent' : 'bookmark';
      await s.from('bookmarks').delete().eq('couple_id', couple.id).eq('kind', kind).eq('url', url);
      const { error } = await s.from('bookmarks').insert({ couple_id: couple.id, kind, url, title: String(body.title || new URL(url).hostname).slice(0, 80) });
      fail(error);
      return { ok: true } as T;
    }
    case 'DELETE /bookmarks/:id': {
      const { error } = await s.from('bookmarks').delete().eq('id', Number(param));
      fail(error);
      return { ok: true } as T;
    }

    // ---------- calls & GIFs ----------
    case 'GET /ice': {
      const iceServers: RTCIceServer[] = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];
      const turn = process.env.NEXT_PUBLIC_TURN_URL;
      if (turn) iceServers.push({ urls: turn.split(','), username: process.env.NEXT_PUBLIC_TURN_USERNAME, credential: process.env.NEXT_PUBLIC_TURN_CREDENTIAL });
      return { iceServers } as T;
    }
    case 'GET /gifs': {
      const k = process.env.NEXT_PUBLIC_GIPHY_KEY;
      if (!k) return { enabled: false, gifs: [] } as T;
      const term = (qs.get('q') || '').slice(0, 50);
      const url = term
        ? `https://api.giphy.com/v1/gifs/search?api_key=${k}&q=${encodeURIComponent(term)}&limit=24&rating=pg-13`
        : `https://api.giphy.com/v1/gifs/trending?api_key=${k}&limit=24&rating=pg-13`;
      const data = await fetch(url).then((r) => r.json()).catch(() => ({ data: [] }));
      return {
        enabled: true,
        gifs: (data.data || []).map((g: { id: string; images: { fixed_height: { url: string }; fixed_height_small: { url: string } } }) => ({
          id: g.id, url: g.images.fixed_height.url, preview: g.images.fixed_height_small.url,
        })),
      } as T;
    }
  }
  throw new ApiError(`Unknown request ${key}`, 404);
}

function cleanUrl(v: unknown): string | null {
  if (!v) return null;
  const s = String(v).trim().slice(0, 2000);
  if (s.startsWith('sb:')) return s;
  try {
    const u = new URL(s);
    return ['http:', 'https:'].includes(u.protocol) ? u.toString() : null;
  } catch {
    return null;
  }
}

/** Upload a file with progress straight to Supabase Storage. */
export async function upload(
  file: Blob,
  kind: 'image' | 'voice' | 'video' | 'avatar',
  name: string,
  onProgress?: (pct: number) => void,
): Promise<{ url: string; user?: User }> {
  const { data } = await sb().auth.getSession();
  const session = data.session;
  if (!session) throw new Error('Please log in');
  if (file.size > (kind === 'avatar' ? 5e6 : 50e6)) throw new Error(kind === 'video' ? 'Movie files can be up to 50 MB on the free plan. Paste a video link instead.' : 'That file is too big');
  const ext = (name.match(/\.[a-z0-9]{1,5}$/i)?.[0] || '').toLowerCase();
  // Phones sometimes leave the type empty; iPhones won't play a video stored without one.
  const byExt: Record<string, string> = { '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif', '.heic': 'image/heic', '.m4a': 'audio/mp4', '.webm_audio': 'audio/webm' };
  const contentType = file.type || byExt[ext] || (kind === 'video' ? 'video/mp4' : 'application/octet-stream');
  const rand = crypto.randomUUID();
  let bucket = 'media';
  let path: string;
  if (kind === 'avatar') {
    bucket = 'avatars';
    path = `${session.user.id}/${rand}${ext}`;
  } else {
    const { couple } = await needCouple();
    path = `${couple.id}/${rand}${ext}`;
  }
  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${SUPABASE_URL}/storage/v1/object/${bucket}/${path}`);
    xhr.setRequestHeader('Authorization', `Bearer ${session.access_token}`);
    xhr.setRequestHeader('apikey', process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '');
    xhr.setRequestHeader('Content-Type', contentType);
    xhr.setRequestHeader('x-upsert', 'false');
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(Math.round((e.loaded / e.total) * 100));
    xhr.onload = () => (xhr.status < 300 ? resolve() : reject(new Error(/exceeded|too large/i.test(xhr.responseText) ? 'That file is too big' : 'Upload failed')));
    xhr.onerror = () => reject(new Error('Upload failed. Check your connection.'));
    xhr.send(file);
  });
  if (kind === 'avatar') {
    const url = sb().storage.from('avatars').getPublicUrl(path).data.publicUrl;
    const { data: p, error } = await sb().from('profiles').update({ avatar_url: url }).eq('id', session.user.id).select('id,name,avatar_url').single();
    if (error) throw new Error(error.message);
    return { url, user: toUser(p as ProfileRow)! };
  }
  return { url: `sb:${path}` };
}

export const fmtTime = (t: number) => {
  t = Math.max(0, Math.floor(t || 0));
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
  return (h ? `${h}:${String(m).padStart(2, '0')}` : `${m}`) + `:${String(s).padStart(2, '0')}`;
};

// ---------- daily questions (same question for both partners each day) ----------
const QUESTIONS = [
  'What was your very first impression of me?',
  "What's a small thing I do that makes you feel loved?",
  'If we could teleport anywhere together tonight, where would we go?',
  "What's one memory of us you replay in your head the most?",
  "What's something you've never told me but want to?",
  'What song reminds you of us, and why?',
  'Describe our perfect lazy Sunday together.',
  "What's the first thing you want to do when we're finally in the same city?",
  "What's a movie you think describes our relationship?",
  'What do you miss most about me right now?',
  "What's a dream you have for us five years from now?",
  'Which of my habits secretly makes you smile?',
  'If we had a couple name, what would it be?',
  'What made you realise you loved me?',
  "What's a food we have to try together?",
  'What three words describe us as a couple?',
  "When do you feel closest to me, even when we're apart?",
  "What's something new you'd love us to learn together?",
  'What would our dream home look like?',
  "What's your favourite photo of us and why?",
  "What's something you're proud of me for?",
  'If you could relive one day with me, which would it be?',
  "What's the funniest moment we've had together?",
  'What do you want our next date night to be?',
  'How can I support you better this week?',
  "What's a tradition you'd like us to start?",
  "What's one thing on your bucket list you'd want to do with me?",
  'What is your love language, and has it changed?',
  'Write me a one-line love letter.',
];
function questionFor(day: string, coupleId: string) {
  let h = Math.floor(Date.parse(day) / 864e5);
  for (const ch of coupleId) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return QUESTIONS[h % QUESTIONS.length];
}
