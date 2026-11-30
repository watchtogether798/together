-- The host (the person who created the room) can unpair, e.g. when their partner joined as a
-- guest and later lost access on their phone. Then the host sends a fresh invite link.
create or replace function public.unpair() returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.couples set user_b = null where user_a = auth.uid() and user_b is not null;
end $$;
