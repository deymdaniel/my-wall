create schema if not exists wall_private;
revoke all on schema wall_private from public, anon, authenticated;

create table public.posts (
  id uuid primary key default gen_random_uuid(),
  author_name text not null default 'A neighbor' check (char_length(author_name) between 1 and 60),
  message text not null default '' check (char_length(message) <= 280),
  photo_path text unique check (photo_path ~ '^posts/[0-9a-f-]{36}[.]webp$'),
  photo_alt text check (char_length(photo_alt) between 1 and 120),
  created_at timestamptz not null default now(),
  check (message ~ '[^[:space:]]' or photo_path is not null),
  check (photo_alt is null or photo_path is not null)
);

create index posts_recent_idx on public.posts (created_at desc, id desc);

alter table public.posts enable row level security;
revoke all on public.posts from public, anon, authenticated;
grant select on public.posts to anon, authenticated;
grant select, insert on public.posts to service_role;
create policy "Any visitor can read posts" on public.posts
  for select to anon, authenticated using (true);

alter publication supabase_realtime add table public.posts;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('wall-photos', 'wall-photos', true, 614400, array['image/webp']);

-- Only the server-side key can write objects. The public bucket serves files by URL.

create table wall_private.post_attempts (
  client_hash text not null,
  attempted_at timestamptz not null,
  has_photo boolean not null
);

create index post_attempts_by_time on wall_private.post_attempts (attempted_at);
create index post_attempts_by_client on wall_private.post_attempts (client_hash, attempted_at);

create function public.reserve_wall_post(client_key text, with_photo boolean)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  attempt_time timestamptz;
begin
  -- Keep counts and the insert atomic across concurrent serverless instances.
  perform pg_advisory_xact_lock(40935070);
  attempt_time := clock_timestamp();
  delete from wall_private.post_attempts where attempted_at < attempt_time - interval '1 hour';

  if (select count(*) from wall_private.post_attempts) >= 100
    or (select count(*) from wall_private.post_attempts
        where client_hash = client_key) >= 20
    or (select count(*) from wall_private.post_attempts
        where client_hash = client_key and attempted_at > attempt_time - interval '1 minute') >= 5
    or (with_photo and (select count(*) from wall_private.post_attempts where has_photo) >= 24)
    or (with_photo and (select count(*) from public.posts where photo_path is not null) >= 400)
  then
    return false;
  end if;

  insert into wall_private.post_attempts values (client_key, attempt_time, with_photo);
  return true;
end;
$$;

revoke all on function public.reserve_wall_post(text, boolean) from public, anon, authenticated;
grant execute on function public.reserve_wall_post(text, boolean) to service_role;

insert into public.posts (author_name, message, created_at)
values
  ('Wall keeper', 'The first pin is in. If you’re passing through, leave a little something for the next person.', now() - interval '2 minutes'),
  ('Wall keeper', 'A question for the wall: what’s one small thing that made your day better?', now() - interval '1 minute');
