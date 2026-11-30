-- TOGETHER ❤️ on Supabase: tables, row-level security, RPCs, realtime and storage.
-- Every table is locked down so only the two partners of a couple can see their data.

-- ---------------------------------------------------------------- profiles
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null default 'Someone' check (char_length(name) between 1 and 40),
  avatar_url text,
  created_at timestamptz not null default now()
);

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, name)
  values (new.id, left(coalesce(nullif(trim(new.raw_user_meta_data->>'name'), ''), 'Someone'), 40));
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------- couples
create table public.couples (
  id uuid primary key default gen_random_uuid(),
  user_a uuid not null references auth.users(id) on delete cascade,
  user_b uuid references auth.users(id) on delete set null,
  invite_code text unique,
  invite_expires_at timestamptz,
  together_since date,
  anniversary date,
  theme text not null default 'starry' check (theme in ('starry','sunset','rose','aurora','midnight')),
  created_at timestamptz not null default now()
);
create index couples_user_a on public.couples(user_a);
create index couples_user_b on public.couples(user_b);

-- The couple the current user belongs to (paired or still inviting).
create or replace function public.my_couple_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select id from public.couples where user_a = auth.uid() or user_b = auth.uid() order by created_at desc limit 1
$$;
create or replace function public.is_member(c uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.couples where id = c and (user_a = auth.uid() or user_b = auth.uid()))
$$;
create or replace function public.my_partner_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select case when user_a = auth.uid() then user_b else user_a end
  from public.couples where id = public.my_couple_id()
$$;
create or replace function public.is_paired_member(c uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.couples where id = c and user_b is not null and (user_a = auth.uid() or user_b = auth.uid()))
$$;

alter table public.profiles enable row level security;
create policy "see self and partner" on public.profiles for select to authenticated
  using (id = auth.uid() or id = public.my_partner_id());
create policy "edit self" on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

alter table public.couples enable row level security;
create policy "members read" on public.couples for select to authenticated using (user_a = auth.uid() or user_b = auth.uid());
-- Only dates and theme are editable directly; pairing goes through the RPCs below.
create policy "members update" on public.couples for update to authenticated
  using (user_b is not null and (user_a = auth.uid() or user_b = auth.uid()))
  with check (user_b is not null and (user_a = auth.uid() or user_b = auth.uid()));
revoke update on public.couples from authenticated;
grant update (together_since, anniversary, theme) on public.couples to authenticated;

create or replace function public.create_invite() returns public.couples
language plpgsql security definer set search_path = '' as $$
declare c public.couples; code text;
begin
  if auth.uid() is null then raise exception 'Please log in'; end if;
  select * into c from public.couples where user_a = auth.uid() or user_b = auth.uid() order by created_at desc limit 1;
  if c.user_b is not null then raise exception 'You are already paired'; end if;
  code := upper(substr(translate(encode(extensions.gen_random_bytes(12), 'base64'), '+/=01OIl', ''), 1, 8));
  if c.id is null then
    insert into public.couples (user_a, invite_code, invite_expires_at) values (auth.uid(), code, now() + interval '7 days') returning * into c;
  else
    update public.couples set invite_code = code, invite_expires_at = now() + interval '7 days' where id = c.id returning * into c;
  end if;
  return c;
end $$;

-- What someone holding an invite link may see: the inviter's name and photo, nothing else.
create or replace function public.invite_info(code text) returns json
language plpgsql stable security definer set search_path = '' as $$
declare c public.couples; p public.profiles;
begin
  select * into c from public.couples where invite_code = upper(code);
  if c.id is null or c.user_b is not null then raise exception 'This invite link is not valid'; end if;
  if c.invite_expires_at < now() then raise exception 'This invite has expired. Ask your partner for a new one.'; end if;
  select * into p from public.profiles where id = c.user_a;
  return json_build_object('id', p.id, 'name', p.name, 'avatar', p.avatar_url);
end $$;
grant execute on function public.invite_info(text) to anon, authenticated;

create or replace function public.accept_invite(code text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare c public.couples; mine public.couples;
begin
  if auth.uid() is null then raise exception 'Please log in'; end if;
  select * into c from public.couples where invite_code = upper(code) for update;
  if c.id is null or c.user_b is not null then raise exception 'This invite link is not valid'; end if;
  if c.invite_expires_at < now() then raise exception 'This invite has expired. Ask your partner for a new one.'; end if;
  if c.user_a = auth.uid() then raise exception 'That''s your own invite. Send it to your partner 💌'; end if;
  select * into mine from public.couples where user_a = auth.uid() or user_b = auth.uid() order by created_at desc limit 1;
  if mine.user_b is not null then raise exception 'You are already paired with someone'; end if;
  if mine.id is not null then delete from public.couples where id = mine.id; end if;
  update public.couples set user_b = auth.uid(), invite_code = null, invite_expires_at = null where id = c.id;
  return c.id;
end $$;

-- ---------------------------------------------------------------- messages
create table public.messages (
  id bigint generated always as identity primary key,
  couple_id uuid not null references public.couples(id) on delete cascade,
  sender_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  kind text not null check (kind in ('text','image','gif','sticker','voice')),
  body text not null check (char_length(body) between 1 and 4000),
  reactions jsonb not null default '{}',
  temp_id text,
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index messages_couple on public.messages(couple_id, id);
alter table public.messages enable row level security;
create policy "members read" on public.messages for select to authenticated using (public.is_paired_member(couple_id));
create policy "members send" on public.messages for insert to authenticated
  with check (sender_id = auth.uid() and public.is_paired_member(couple_id));

create or replace function public.mark_read(up_to bigint) returns void
language sql security definer set search_path = '' as $$
  update public.messages set read_at = now()
  where couple_id = public.my_couple_id() and sender_id <> auth.uid() and id <= up_to and read_at is null
$$;

create or replace function public.toggle_reaction(msg bigint, emoji text) returns void
language plpgsql security definer set search_path = '' as $$
declare r jsonb; who jsonb; me text := auth.uid()::text;
begin
  if emoji not in ('❤️','😂','😮','😢','🔥','👍','😘','🥺') then return; end if;
  select reactions into r from public.messages where id = msg and couple_id = public.my_couple_id() for update;
  if r is null then return; end if;
  who := coalesce(r->emoji, '[]'::jsonb);
  if who ? me then who := who - me; else who := who || to_jsonb(me); end if;
  if jsonb_array_length(who) = 0 then r := r - emoji; else r := jsonb_set(r, array[emoji], who); end if;
  update public.messages set reactions = r where id = msg;
end $$;

-- ---------------------------------------------------------------- synced player (server is the single source of truth)
create table public.player_state (
  couple_id uuid primary key references public.couples(id) on delete cascade,
  source text, kind text, title text, poster text,
  playing boolean not null default false,
  position double precision not null default 0,
  updated_at timestamptz not null default now(),
  changed_at timestamptz not null default now(),
  rev integer not null default 0,
  by_user uuid,
  reason text
);
alter table public.player_state enable row level security;
create policy "members read" on public.player_state for select to authenticated using (public.is_member(couple_id));

create or replace function public.server_now() returns double precision
language sql stable as $$ select extract(epoch from clock_timestamp()) * 1000 $$;

create or replace function public.player_load(p_source text, p_kind text, p_title text, p_poster text) returns public.player_state
language plpgsql security definer set search_path = '' as $$
declare c uuid := public.my_couple_id(); s public.player_state;
begin
  if not public.is_paired_member(c) then raise exception 'Pair with your partner first'; end if;
  if p_kind not in ('file','hls','youtube') or coalesce(p_source, '') = '' then raise exception 'Bad source'; end if;
  insert into public.player_state as ps (couple_id, source, kind, title, poster, playing, position, updated_at, changed_at, rev, by_user, reason)
  values (c, left(p_source, 2000), p_kind, left(coalesce(p_title, 'Movie night'), 120), left(p_poster, 2000), false, 0, clock_timestamp(), clock_timestamp(), 1, auth.uid(), 'load')
  on conflict (couple_id) do update set source = excluded.source, kind = excluded.kind, title = excluded.title, poster = excluded.poster,
    playing = false, position = 0, updated_at = clock_timestamp(), changed_at = clock_timestamp(), rev = ps.rev + 1, by_user = auth.uid(), reason = 'load'
  returning * into s;
  insert into public.library (couple_id, list, title, source, poster, added_by) values (c, 'history', s.title, s.source, s.poster, auth.uid());
  return s;
end $$;

-- Conflict guard: a command based on an older state, arriving right after your partner's, is dropped.
create or replace function public.player_cmd(p_action text, p_position double precision, p_rev integer) returns public.player_state
language plpgsql security definer set search_path = '' as $$
declare c uuid := public.my_couple_id(); s public.player_state; pos double precision;
begin
  if not public.is_paired_member(c) then raise exception 'Pair with your partner first'; end if;
  select * into s from public.player_state where couple_id = c for update;
  if s.source is null or p_action not in ('play','pause','seek') then return s; end if;
  if p_rev < s.rev and clock_timestamp() - s.changed_at < interval '800 milliseconds' and s.by_user <> auth.uid() then
    s.reason := 'conflict';
    return s;
  end if;
  pos := greatest(0, coalesce(p_position, s.position));
  update public.player_state set
    position = pos, updated_at = clock_timestamp(), changed_at = clock_timestamp(),
    playing = case p_action when 'play' then true when 'pause' then false else playing end,
    rev = rev + 1, by_user = auth.uid(), reason = p_action
  where couple_id = c returning * into s;
  return s;
end $$;

create or replace function public.player_clear() returns void
language sql security definer set search_path = '' as $$
  update public.player_state set source = null, kind = null, title = null, poster = null, playing = false, position = 0,
    rev = rev + 1, by_user = auth.uid(), reason = 'clear', updated_at = clock_timestamp(), changed_at = clock_timestamp()
  where couple_id = public.my_couple_id() and public.is_paired_member(couple_id)
$$;

-- ---------------------------------------------------------------- library: playlist, favourites, history
create table public.library (
  id bigint generated always as identity primary key,
  couple_id uuid not null references public.couples(id) on delete cascade,
  list text not null check (list in ('playlist','favorite','history')),
  title text not null check (char_length(title) between 1 and 120),
  source text, poster text,
  added_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
create index library_couple on public.library(couple_id, list);
alter table public.library enable row level security;
create policy "members read" on public.library for select to authenticated using (public.is_paired_member(couple_id));
create policy "members add" on public.library for insert to authenticated
  with check (public.is_paired_member(couple_id) and list in ('playlist','favorite') and added_by = auth.uid());
create policy "members remove" on public.library for delete to authenticated using (public.is_paired_member(couple_id));

-- ---------------------------------------------------------------- daily question
create table public.answers (
  couple_id uuid not null references public.couples(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  day date not null default (now() at time zone 'utc')::date,
  answer text not null check (char_length(answer) between 1 and 1000),
  primary key (couple_id, user_id, day)
);
alter table public.answers enable row level security;
-- You can read only your own answers directly; get_daily reveals your partner's once you've answered.
create policy "own read" on public.answers for select to authenticated using (user_id = auth.uid());
create policy "own write" on public.answers for insert to authenticated with check (user_id = auth.uid() and public.is_paired_member(couple_id));
create policy "own update" on public.answers for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

create or replace function public.get_daily() returns json
language plpgsql stable security definer set search_path = '' as $$
declare c uuid := public.my_couple_id(); d date := (now() at time zone 'utc')::date; mine text; theirs text;
begin
  if not public.is_paired_member(c) then raise exception 'Pair with your partner first'; end if;
  select answer into mine from public.answers where couple_id = c and user_id = auth.uid() and day = d;
  select answer into theirs from public.answers where couple_id = c and user_id <> auth.uid() and day = d;
  return json_build_object('day', d, 'mine', mine, 'partnerAnswered', theirs is not null,
    'partner', case when mine is not null then theirs end);
end $$;

-- ---------------------------------------------------------------- browser bookmarks & recents
create table public.bookmarks (
  id bigint generated always as identity primary key,
  couple_id uuid not null references public.couples(id) on delete cascade,
  kind text not null check (kind in ('bookmark','recent')),
  title text not null, url text not null check (url ~ '^https?://'),
  created_at timestamptz not null default now()
);
alter table public.bookmarks enable row level security;
create policy "members all" on public.bookmarks for all to authenticated
  using (public.is_paired_member(couple_id)) with check (public.is_paired_member(couple_id));

-- ---------------------------------------------------------------- realtime
alter publication supabase_realtime add table public.messages, public.player_state, public.library, public.couples, public.answers, public.bookmarks, public.profiles;
alter table public.player_state replica identity full;
alter table public.messages replica identity full;

-- Private broadcast/presence channels named "couple:<id>" are open only to that couple.
create policy "couple channel read" on realtime.messages for select to authenticated
  using (realtime.topic() like 'couple:%' and public.is_paired_member(nullif(split_part(realtime.topic(), ':', 2), '')::uuid));
create policy "couple channel write" on realtime.messages for insert to authenticated
  with check (realtime.topic() like 'couple:%' and public.is_paired_member(nullif(split_part(realtime.topic(), ':', 2), '')::uuid));

-- ---------------------------------------------------------------- storage
insert into storage.buckets (id, name, public, file_size_limit) values ('avatars', 'avatars', true, 5242880)
  on conflict (id) do nothing;
insert into storage.buckets (id, name, public, file_size_limit) values ('media', 'media', false, 52428800)
  on conflict (id) do nothing;

create policy "avatar upload own folder" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "avatar replace own" on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "couple media read" on storage.objects for select to authenticated
  using (bucket_id = 'media' and public.is_paired_member(nullif((storage.foldername(name))[1], '')::uuid));
create policy "couple media upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'media' and public.is_paired_member(nullif((storage.foldername(name))[1], '')::uuid));
