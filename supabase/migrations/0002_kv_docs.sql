-- Phone ↔ tablet sync. Each of the app's stores (notes, calendar events, timer
-- chains, study log, category names) is one JSON document per user. The app
-- merges documents item by item, so two devices never overwrite each other.
-- Paste this whole file into Supabase → SQL Editor → Run.

create table if not exists public.kv_docs (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  key text not null,
  value jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, key)
);

create or replace function public.kv_docs_touch()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists kv_docs_touch on public.kv_docs;
create trigger kv_docs_touch before insert or update on public.kv_docs
  for each row execute function public.kv_docs_touch();

alter table public.kv_docs enable row level security;

-- New Supabase projects no longer grant table access by default; signed-in users need it
-- (row-level security below still limits them to their own rows).
grant select, insert, update, delete on public.kv_docs to authenticated;

drop policy if exists "own docs" on public.kv_docs;
create policy "own docs" on public.kv_docs for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- The other device hears about a change within a second instead of at its next sync.
do $$
begin
  alter publication supabase_realtime add table public.kv_docs;
exception when duplicate_object then null;
end;
$$;
