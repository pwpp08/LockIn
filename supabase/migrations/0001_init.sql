-- Study app: initial schema (PLAN.md §3.2).
-- Every row belongs to the signed-in user; sync is last-write-wins per row via updated_at,
-- and deletes are soft (deleted = true) so the other device learns about them.

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create table public.notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null default '',
  color text not null default 'surface' check (color in ('surface', 'pink', 'olive', 'slate')),
  is_day_note boolean not null default false,
  day date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted boolean not null default false
);

create table public.blocks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  note_id uuid not null references public.notes (id) on delete cascade,
  position text not null,
  type text not null check (type in ('text', 'heading', 'task')),
  text text not null default '',
  checked boolean not null default false,
  checked_at timestamptz,
  priority smallint not null default 2 check (priority between 1 and 3),
  day date,
  updated_at timestamptz not null default now(),
  deleted boolean not null default false
);

create table public.chains (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null,
  wait_for_tap boolean not null default false,
  segments jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now(),
  deleted boolean not null default false
);

create table public.study_log (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  chain_id uuid references public.chains (id) on delete set null,
  segment_label text not null,
  kind text not null check (kind in ('study', 'break')),
  started_at timestamptz not null,
  ended_at timestamptz not null
);

create table public.lock_rules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null,
  packages text[] not null default '{}',
  mode text not null check (mode in ('from_morning', 'free_minutes')),
  start_time time,
  free_minutes integer check (free_minutes is null or free_minutes >= 0),
  weekdays smallint[] not null default '{1,2,3,4,5,6,7}',
  enabled boolean not null default true,
  updated_at timestamptz not null default now(),
  deleted boolean not null default false
);

create table public.unlock_log (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  rule_id uuid references public.lock_rules (id) on delete set null,
  kind text not null check (kind in ('emergency', 'done')),
  at timestamptz not null default now()
);

-- Sync pulls "everything changed since X" per table.
create index notes_user_updated on public.notes (user_id, updated_at);
create index blocks_user_updated on public.blocks (user_id, updated_at);
create index blocks_note on public.blocks (note_id);
create index blocks_user_day on public.blocks (user_id, day) where day is not null;
create index chains_user_updated on public.chains (user_id, updated_at);
create index study_log_user_started on public.study_log (user_id, started_at);
create index lock_rules_user_updated on public.lock_rules (user_id, updated_at);
create index unlock_log_user_at on public.unlock_log (user_id, at);

create trigger notes_touch before update on public.notes
  for each row execute function public.touch_updated_at();
create trigger blocks_touch before update on public.blocks
  for each row execute function public.touch_updated_at();
create trigger chains_touch before update on public.chains
  for each row execute function public.touch_updated_at();
create trigger lock_rules_touch before update on public.lock_rules
  for each row execute function public.touch_updated_at();

-- Row-level security: each user sees and changes only their own rows.
do $$
declare
  t text;
begin
  foreach t in array array['notes', 'blocks', 'chains', 'study_log', 'lock_rules', 'unlock_log'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format(
      'create policy "own rows" on public.%I for all to authenticated
         using ((select auth.uid()) = user_id)
         with check ((select auth.uid()) = user_id)',
      t
    );
  end loop;
end;
$$;
