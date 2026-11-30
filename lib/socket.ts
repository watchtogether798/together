'use client';
// A small Socket.IO-style wrapper around Supabase Realtime, so the room code can keep using
// socket.on / socket.emit. Under the hood:
//  • Saved things (chat, player state, library…) go to Postgres and come back as change events.
//  • Live-only things (typing, hugs, call signaling, presence) go over a private broadcast
//    channel "couple:<id>" that only the two partners are allowed to join.
import type { RealtimeChannel } from '@supabase/supabase-js';
import { sb } from './supabase';
import { messageView, type MessageRow } from './api';

type Fn = (...args: any[]) => void; // eslint-disable-line @typescript-eslint/no-explicit-any
type PlayerRow = {
  couple_id: string; source: string | null; kind: string | null; title: string | null; poster: string | null;
  playing: boolean; position: number; updated_at: string; rev: number; by_user: string | null; reason: string | null;
};
type CallMeta = { video: boolean; audio: boolean; sid: string } | null;

const BROADCAST = new Set(['chat:typing', 'love', 'react', 'player:status', 'rtc:signal', 'stream:open', 'stream:ready', 'stream:alert', 'stream:countdown', 'follow:tab']);

class CoupleSocket {
  connected = false;
  private handlers = new Map<string, Set<Fn>>();
  private channel: RealtimeChannel | null = null;
  private userChannel: RealtimeChannel | null = null;
  private me = '';
  private partner = '';
  private coupleId = '';
  private names = new Map<string, string>();
  private call: CallMeta = null;
  private partnerOnline = false;
  private partnerLastSeen: number | null = null;
  private stopped = true;
  /** Each start() gets a number; an older, slower start() stops when a newer one has begun. */
  private gen = 0;
  private retry: ReturnType<typeof setTimeout> | undefined;

  on(ev: string, fn: Fn) { (this.handlers.get(ev) || this.handlers.set(ev, new Set()).get(ev)!).add(fn); return this; }
  off(ev: string, fn?: Fn) { if (fn) this.handlers.get(ev)?.delete(fn); else this.handlers.delete(ev); return this; }
  once(ev: string, fn: Fn) { const w = (...a: unknown[]) => { this.off(ev, w); fn(...a); }; return this.on(ev, w); }
  private fire(ev: string, ...args: unknown[]) { for (const fn of [...(this.handlers.get(ev) || [])]) { try { fn(...args); } catch (e) { console.error(e); } } }

  timeout(_ms: number) {
    return { emit: (ev: string, data: unknown, ack?: Fn) => this.emit(ev, data, (res: unknown) => ack?.(null, res), (err: unknown) => ack?.(err)) };
  }

  connect() {
    this.stopped = false;
    this.start();
    return this;
  }

  disconnect() {
    this.stopped = true;
    clearTimeout(this.retry);
    this.teardown();
    return this;
  }

  private teardown() {
    const s = sb();
    if (this.channel) s.removeChannel(this.channel);
    if (this.userChannel) s.removeChannel(this.userChannel);
    this.channel = this.userChannel = null;
    if (this.connected) { this.connected = false; this.fire('disconnect'); }
  }

  private scheduleRetry() {
    clearTimeout(this.retry);
    if (!this.stopped) this.retry = setTimeout(() => this.start(), 2500);
  }

  private async start() {
    const gen = ++this.gen;
    const stale = () => gen !== this.gen || this.stopped;
    this.teardown();
    const s = sb();
    const { data: sess } = await s.auth.getSession();
    const user = sess.session?.user;
    if (!user || stale()) return;
    await s.realtime.setAuth(sess.session!.access_token);
    if (stale()) return;
    this.me = user.id;
    const { data: rows, error } = await s.from('couples').select('*').or(`user_a.eq.${user.id},user_b.eq.${user.id}`).order('created_at', { ascending: false }).limit(1);
    if (error) return this.scheduleRetry();
    const c = rows?.[0];
    if (stale()) return;
    // Supabase reuses a channel with the same name, so fully remove any leftover one first.
    const topics = new Set([`realtime:pairing-${user.id}`, ...(c ? [`realtime:couple:${c.id}`] : [])]);
    for (const old of s.getChannels()) if (topics.has(old.topic)) await s.removeChannel(old);
    if (stale()) return;

    // Not paired yet: just listen for the partner accepting the invite.
    if (!c?.user_b) {
      this.userChannel = s.channel(`pairing-${user.id}`)
        .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'couples', filter: `user_a=eq.${user.id}` }, (p) => {
          if ((p.new as { user_b: string | null }).user_b) this.fire('paired');
        })
        .subscribe();
      this.connected = true;
      this.fire('connect');
      this.fire('ready', { paired: false });
      return;
    }

    this.coupleId = c.id;
    this.partner = c.user_a === user.id ? c.user_b : c.user_a;
    const { data: profiles } = await s.from('profiles').select('id,name').in('id', [c.user_a, c.user_b]);
    for (const p of profiles || []) this.names.set(p.id, p.name);
    if (stale()) return;
    const cid = c.id;
    const ch = s.channel(`couple:${cid}`, { config: { private: true, broadcast: { self: false }, presence: { key: user.id } } });
    this.channel = ch;

    ch.on('broadcast', { event: '*' }, ({ event, payload }) => this.fire(event, payload));

    ch.on('presence', { event: 'sync' }, () => {
      const state = ch.presenceState<{ call: CallMeta }>();
      const online = !!state[this.partner]?.length;
      if (online !== this.partnerOnline) {
        this.partnerOnline = online;
        if (!online) this.partnerLastSeen = Date.now();
        this.fire('presence', { userId: this.partner, online, lastSeen: online ? undefined : this.partnerLastSeen });
      }
      this.fire('call:state', this.callMembers());
    });

    const db = (table: string, filter: string, fn: (p: { eventType: string; new: Record<string, unknown> }) => void) =>
      ch.on('postgres_changes', { event: '*', schema: 'public', table, filter }, fn as never);

    db('messages', `couple_id=eq.${cid}`, (p) => {
      const m = p.new as unknown as MessageRow;
      if (!m?.id) return;
      if (p.eventType === 'INSERT') this.fire('chat:new', messageView(m));
      if (p.eventType === 'UPDATE') {
        this.fire('chat:reaction', { id: m.id, reactions: m.reactions || {} });
        if (m.read_at && m.sender_id === this.me) this.fire('chat:read', { upTo: m.id, at: Date.parse(m.read_at) });
      }
    });
    db('player_state', `couple_id=eq.${cid}`, (p) => { if (p.new?.couple_id) this.fire('player:state', this.playerView(p.new as unknown as PlayerRow)); });
    db('library', `couple_id=eq.${cid}`, () => this.fire('library'));
    db('answers', `couple_id=eq.${cid}`, () => this.fire('daily'));
    db('bookmarks', `couple_id=eq.${cid}`, () => this.fire('bookmarks'));
    db('couples', `id=eq.${cid}`, (p) => this.fire('couple', {
      togetherSince: p.new.together_since, anniversary: p.new.anniversary, theme: p.new.theme,
    }));
    db('profiles', `id=in.(${c.user_a},${c.user_b})`, (p) => {
      const r = p.new as { id: string; name: string; avatar_url: string | null };
      this.names.set(r.id, r.name);
      this.fire('profile', { id: r.id, name: r.name, avatar: r.avatar_url });
    });

    ch.subscribe(async (status) => {
      if (status === 'SUBSCRIBED') {
        await ch.track({ call: this.call, at: Date.now() });
        const { data: ps } = await s.from('player_state').select('*').eq('couple_id', cid).maybeSingle();
        this.connected = true;
        this.fire('connect');
        this.fire('ready', {
          paired: true,
          partnerOnline: this.partnerOnline,
          partnerLastSeen: this.partnerLastSeen,
          player: ps ? this.playerView(ps as PlayerRow) : this.playerView(null),
          call: this.callMembers(),
        });
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
        if (this.connected) { this.connected = false; this.fire('disconnect'); }
        if (this.channel === ch) this.scheduleRetry();
      }
    });
  }

  private callMembers() {
    const state = this.channel?.presenceState<{ call: CallMeta }>() || {};
    const out: { userId: string; video: boolean; audio: boolean; sid: string }[] = [];
    for (const [userId, metas] of Object.entries(state)) {
      const call = metas[metas.length - 1]?.call;
      if (call) out.push({ userId, ...call });
    }
    return out;
  }

  private playerView(r: PlayerRow | null) {
    if (!r) return { source: null, kind: null, title: null, poster: null, playing: false, position: 0, updatedAt: Date.now(), rev: 0, by: null };
    return {
      source: r.source, kind: r.kind, title: r.title, poster: r.poster, playing: r.playing, position: r.position,
      updatedAt: Date.parse(r.updated_at), rev: r.rev, by: r.by_user, reason: r.reason || undefined, byName: r.by_user ? this.names.get(r.by_user) : undefined,
    };
  }

  private async rpc(fn: string, args: Record<string, unknown> = {}) {
    const { data, error } = await sb().rpc(fn, args);
    if (error) throw error;
    return data;
  }

  /** Socket.IO-style emit; `ok`/`err` are the acknowledgement callbacks. */
  emit(ev: string, data?: unknown, ok?: Fn, err?: Fn) {
    const d = (data || {}) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
    const run = async () => {
      if (BROADCAST.has(ev)) {
        await this.channel?.send({ type: 'broadcast', event: ev, payload: ev === 'love' ? { kind: data, from: this.names.get(this.me) } : ev === 'react' ? { emoji: data } : ev === 'chat:typing' ? { typing: !!data } : ev === 'stream:ready' ? { ready: !!data } : { ...d, byName: this.names.get(this.me) } });
        if (ev === 'stream:countdown') this.fire(ev, { byName: this.names.get(this.me) });
        return;
      }
      switch (ev) {
        case 'time': return ok?.(await this.rpc('server_now'));
        case 'chat:send': {
          const { error } = await sb().from('messages').insert({ couple_id: this.coupleId, kind: d.kind, body: d.body, temp_id: d.tempId });
          if (error) throw error;
          return ok?.({ ok: true });
        }
        case 'chat:read': return void (await this.rpc('mark_read', { up_to: Number(data) }));
        case 'chat:react': return void (await this.rpc('toggle_reaction', { msg: d.id, emoji: d.emoji }));
        case 'player:load': {
          const s = await this.rpc('player_load', { p_source: d.source, p_kind: d.kind, p_title: d.title, p_poster: d.poster || null });
          return this.fire('player:state', this.playerView(s as PlayerRow));
        }
        case 'player:cmd': {
          const s = (await this.rpc('player_cmd', { p_action: d.action, p_position: d.position, p_rev: d.rev })) as PlayerRow;
          return this.fire('player:state', this.playerView(s));
        }
        case 'player:clear': return void (await this.rpc('player_clear'));
        case 'call:join': this.call = { video: !!d.video, audio: !!d.audio, sid: String(d.sid || '') }; break;
        case 'call:media': if (this.call) this.call = { ...this.call, video: !!d.video, audio: !!d.audio }; break;
        case 'call:leave': this.call = null; break;
        default: return;
      }
      // call:* → update our presence so the partner sees who is in the call
      await this.channel?.track({ call: this.call, at: Date.now() });
    };
    run().catch((e) => { console.warn(ev, e); err?.(e); });
    return this;
  }
}

let socket: CoupleSocket | null = null;

/** One shared realtime connection for the signed-in user. */
export function getSocket(): CoupleSocket {
  if (!socket) socket = new CoupleSocket().connect();
  return socket;
}

export function resetSocket() {
  socket?.disconnect();
  socket = null;
}

export type Socket = CoupleSocket;
