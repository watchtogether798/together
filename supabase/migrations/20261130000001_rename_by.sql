-- "by" is a reserved word in PL/pgSQL record access; rename the column.
do $do$ begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'player_state' and column_name = 'by') then
    alter table public.player_state rename column "by" to by_user;
  end if;
end $do$;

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
