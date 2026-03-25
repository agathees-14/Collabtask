create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null,
  email text not null unique,
  role text not null check (role in ('senior', 'junior')),
  created_at timestamptz not null default now()
);

create table if not exists public.teams (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.team_members (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null check (role in ('senior', 'junior')),
  status text not null default 'active' check (status in ('active', 'invited', 'inactive')),
  joined_at timestamptz not null default now(),
  unique(team_id, user_id)
);

create table if not exists public.invites (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  email text not null,
  token text not null unique,
  invited_by uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'revoked')),
  accepted_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  accepted_at timestamptz
);

create table if not exists public.tasks (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(id) on delete cascade,
  title text not null,
  description text,
  category text default 'Development',
  priority text not null default 'medium' check (priority in ('low', 'medium', 'high')),
  stage text not null default 'todo' check (stage in ('todo', 'in-progress', 'review', 'done')),
  accept_status text not null default 'pending' check (accept_status in ('pending', 'accepted', 'rejected')),
  reject_reason text,
  due_date date,
  assigned_by uuid not null references public.profiles(id) on delete cascade,
  assignee_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.task_notes (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks(id) on delete cascade,
  author_id uuid not null references public.profiles(id) on delete cascade,
  note text not null,
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;
alter table public.teams enable row level security;
alter table public.team_members enable row level security;
alter table public.invites enable row level security;
alter table public.tasks enable row level security;
alter table public.task_notes enable row level security;

drop policy if exists "profiles_read_all_auth" on public.profiles;
create policy "profiles_read_all_auth" on public.profiles for select to authenticated using (true);

drop policy if exists "profiles_insert_self" on public.profiles;
create policy "profiles_insert_self" on public.profiles for insert to authenticated with check (id = auth.uid());

drop policy if exists "profiles_update_self" on public.profiles;
create policy "profiles_update_self" on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

drop policy if exists "teams_select_owner_or_member" on public.teams;
create policy "teams_select_owner_or_member" on public.teams for select to authenticated
using (
  owner_id = auth.uid() or exists (
    select 1 from public.team_members tm where tm.team_id = id and tm.user_id = auth.uid()
  )
);

drop policy if exists "teams_insert_owner" on public.teams;
create policy "teams_insert_owner" on public.teams for insert to authenticated with check (owner_id = auth.uid());

drop policy if exists "teams_update_owner" on public.teams;
create policy "teams_update_owner" on public.teams for update to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());

drop policy if exists "team_members_select_self_or_owner" on public.team_members;
create policy "team_members_select_self_or_owner" on public.team_members for select to authenticated
using (
  user_id = auth.uid() or exists (
    select 1 from public.teams t where t.id = team_id and t.owner_id = auth.uid()
  )
);

drop policy if exists "team_members_insert_owner_or_self" on public.team_members;
create policy "team_members_insert_owner_or_self" on public.team_members for insert to authenticated
with check (
  user_id = auth.uid() or exists (
    select 1 from public.teams t where t.id = team_id and t.owner_id = auth.uid()
  )
);

drop policy if exists "team_members_update_self_or_owner" on public.team_members;
create policy "team_members_update_self_or_owner" on public.team_members for update to authenticated
using (
  user_id = auth.uid() or exists (
    select 1 from public.teams t where t.id = team_id and t.owner_id = auth.uid()
  )
)
with check (
  user_id = auth.uid() or exists (
    select 1 from public.teams t where t.id = team_id and t.owner_id = auth.uid()
  )
);

drop policy if exists "invites_select_owner_or_invited_user" on public.invites;
create policy "invites_select_owner_or_invited_user" on public.invites for select to authenticated
using (
  exists (
    select 1 from public.teams t where t.id = team_id and t.owner_id = auth.uid()
  ) or lower(email) = lower((select p.email from public.profiles p where p.id = auth.uid()))
);

drop policy if exists "invites_insert_owner" on public.invites;
create policy "invites_insert_owner" on public.invites for insert to authenticated
with check (
  invited_by = auth.uid() and exists (
    select 1 from public.teams t where t.id = team_id and t.owner_id = auth.uid()
  )
);

drop policy if exists "invites_update_owner_or_invited_user" on public.invites;
create policy "invites_update_owner_or_invited_user" on public.invites for update to authenticated
using (
  exists (
    select 1 from public.teams t where t.id = team_id and t.owner_id = auth.uid()
  ) or lower(email) = lower((select p.email from public.profiles p where p.id = auth.uid()))
)
with check (
  exists (
    select 1 from public.teams t where t.id = team_id and t.owner_id = auth.uid()
  ) or lower(email) = lower((select p.email from public.profiles p where p.id = auth.uid()))
);

drop policy if exists "tasks_select_team_related" on public.tasks;
create policy "tasks_select_team_related" on public.tasks for select to authenticated
using (
  assigned_by = auth.uid() or assignee_id = auth.uid() or exists (
    select 1 from public.teams t where t.id = team_id and t.owner_id = auth.uid()
  )
);

drop policy if exists "tasks_insert_owner" on public.tasks;
create policy "tasks_insert_owner" on public.tasks for insert to authenticated
with check (
  assigned_by = auth.uid() and exists (
    select 1 from public.teams t where t.id = team_id and t.owner_id = auth.uid()
  )
);

drop policy if exists "tasks_update_owner_or_assignee" on public.tasks;
create policy "tasks_update_owner_or_assignee" on public.tasks for update to authenticated
using (
  assignee_id = auth.uid() or exists (
    select 1 from public.teams t where t.id = team_id and t.owner_id = auth.uid()
  )
)
with check (
  assignee_id = auth.uid() or exists (
    select 1 from public.teams t where t.id = team_id and t.owner_id = auth.uid()
  )
);

drop policy if exists "notes_select_related_task" on public.task_notes;
create policy "notes_select_related_task" on public.task_notes for select to authenticated
using (
  exists (
    select 1 from public.tasks t
    where t.id = task_id
      and (t.assigned_by = auth.uid() or t.assignee_id = auth.uid() or exists (
        select 1 from public.teams tm where tm.id = t.team_id and tm.owner_id = auth.uid()
      ))
  )
);

drop policy if exists "notes_insert_related_task" on public.task_notes;
create policy "notes_insert_related_task" on public.task_notes for insert to authenticated
with check (
  author_id = auth.uid() and exists (
    select 1 from public.tasks t
    where t.id = task_id
      and (t.assigned_by = auth.uid() or t.assignee_id = auth.uid() or exists (
        select 1 from public.teams tm where tm.id = t.team_id and tm.owner_id = auth.uid()
      ))
  )
);
