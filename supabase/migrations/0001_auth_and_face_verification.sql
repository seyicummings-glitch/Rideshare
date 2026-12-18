-- =====================================================================
-- RideShare - Migration 0001
-- Step 1: accounts, consent, login lockout, face verification, admin audit
-- =====================================================================

create extension if not exists citext;
create extension if not exists postgis;
create extension if not exists pg_cron;

-- ---------------------------------------------------------------------
-- Shared helpers
-- ---------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------
create type public.account_status as enum (
  'pending_email',   -- registered, verification link not opened yet
  'pending_face',    -- email verified, live selfie not taken yet
  'active',          -- can use the app
  'suspended',       -- blocked by an admin or by the dispute rules
  'deleted'          -- deleted by the user, data kept 1 year then purged
);

create type public.user_role as enum ('user', 'admin');

create type public.driver_status as enum (
  'none', 'submitted', 'under_review', 'needs_info', 'approved', 'rejected', 'suspended'
);

create type public.consent_kind as enum ('terms', 'privacy', 'biometric_retention');

create type public.face_check_status as enum ('passed', 'failed');

-- ---------------------------------------------------------------------
-- profiles (one row per auth user)
-- ---------------------------------------------------------------------
create table public.profiles (
  id                  uuid primary key references auth.users (id) on delete cascade,
  full_name           text not null check (char_length(full_name) between 2 and 100),
  email               citext not null unique,
  face_photo          text,
  face_verified_at    timestamptz,
  country             char(2),
  language            text not null default 'en',
  preferences         jsonb not null default '{}'::jsonb,
  rating_avg          numeric(3, 2) not null default 0,
  rating_count        integer not null default 0,
  driver_status       public.driver_status not null default 'none',
  late_cancels        integer not null default 0,
  role                public.user_role not null default 'user',
  status              public.account_status not null default 'pending_email',
  signup_validated_at timestamptz,
  deleted_at          timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

create index profiles_status_idx on public.profiles (status);
create index profiles_deleted_at_idx on public.profiles (deleted_at) where deleted_at is not null;

create trigger profiles_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

-- The face photo can be set once and never replaced or removed.
create or replace function public.protect_face_photo()
returns trigger
language plpgsql
as $$
begin
  if old.face_photo is not null and new.face_photo is distinct from old.face_photo then
    raise exception 'face_photo cannot be changed once set';
  end if;
  return new;
end;
$$;

create trigger profiles_protect_face_photo
  before update on public.profiles
  for each row execute function public.protect_face_photo();

-- Create a profile automatically for every new auth user.
create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, full_name, email, status)
  values (
    new.id,
    coalesce(nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''), 'User'),
    lower(new.email),
    case when new.email_confirmed_at is null then 'pending_email'::public.account_status
         else 'pending_face'::public.account_status end
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_auth_user();

-- Move the profile to 'pending_face' when the verification link is opened.
create or replace function public.handle_auth_email_confirmed()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if old.email_confirmed_at is null and new.email_confirmed_at is not null then
    update public.profiles
       set status = 'pending_face'
     where id = new.id
       and status = 'pending_email';
  end if;
  return new;
end;
$$;

create trigger on_auth_email_confirmed
  after update of email_confirmed_at on auth.users
  for each row execute function public.handle_auth_email_confirmed();

-- Helpers used by RLS policies.
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
     where id = auth.uid() and role = 'admin' and status = 'active'
  );
$$;

create or replace function public.is_active_user()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
     where id = auth.uid() and status = 'active'
  );
$$;

-- ---------------------------------------------------------------------
-- consents (KVKK / GDPR explicit consent records)
-- ---------------------------------------------------------------------
create table public.consents (
  id          bigint generated always as identity primary key,
  user_id     uuid not null references public.profiles (id) on delete cascade,
  kind        public.consent_kind not null,
  version     text not null,
  accepted_at timestamptz not null default now(),
  ip_address  inet,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (user_id, kind, version)
);

create trigger consents_updated_at
  before update on public.consents
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- login_attempts (5 failures -> 15 minute lock). Backend only.
-- ---------------------------------------------------------------------
create table public.login_attempts (
  email          citext primary key,
  failed_count   integer not null default 0,
  last_failed_at timestamptz,
  locked_until   timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create trigger login_attempts_updated_at
  before update on public.login_attempts
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- liveness_sessions (random challenge issued by the server). Backend only.
-- ---------------------------------------------------------------------
create table public.liveness_sessions (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles (id) on delete cascade,
  purpose    text not null default 'account' check (purpose in ('account', 'driver_application')),
  actions    text[] not null,
  expires_at timestamptz not null,
  used_at    timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index liveness_sessions_user_idx on public.liveness_sessions (user_id, created_at desc);

create trigger liveness_sessions_updated_at
  before update on public.liveness_sessions
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- face_verifications (every attempt, pass or fail)
-- ---------------------------------------------------------------------
create table public.face_verifications (
  id             bigint generated always as identity primary key,
  user_id        uuid not null references public.profiles (id) on delete cascade,
  session_id     uuid references public.liveness_sessions (id) on delete set null,
  status         public.face_check_status not null,
  photo_path     text,
  taken_at       timestamptz not null,
  provider       text not null,
  scores         jsonb not null default '{}'::jsonb,
  failure_reason text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create index face_verifications_user_idx on public.face_verifications (user_id, created_at desc);

create trigger face_verifications_updated_at
  before update on public.face_verifications
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- admin_access_logs (every admin view of sensitive data)
-- ---------------------------------------------------------------------
create table public.admin_access_logs (
  id             bigint generated always as identity primary key,
  admin_id       uuid not null references public.profiles (id),
  target_user_id uuid references public.profiles (id) on delete set null,
  resource       text not null,
  reason         text not null check (char_length(reason) between 5 and 500),
  report_id      bigint,
  accessed_at    timestamptz not null default now(),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create index admin_access_logs_target_idx on public.admin_access_logs (target_user_id, accessed_at desc);

create trigger admin_access_logs_updated_at
  before update on public.admin_access_logs
  for each row execute function public.set_updated_at();

-- Audit rows are append-only.
create or replace function public.forbid_change()
returns trigger
language plpgsql
as $$
begin
  raise exception 'this table is append-only';
end;
$$;

create trigger admin_access_logs_append_only
  before update or delete on public.admin_access_logs
  for each row execute function public.forbid_change();

-- ---------------------------------------------------------------------
-- Row Level Security
-- The backend connects as the database owner and enforces its own rules.
-- The mobile app (anon key + user JWT) only gets what the policies allow.
-- ---------------------------------------------------------------------
alter table public.profiles           enable row level security;
alter table public.consents           enable row level security;
alter table public.login_attempts     enable row level security;
alter table public.liveness_sessions  enable row level security;
alter table public.face_verifications enable row level security;
alter table public.admin_access_logs  enable row level security;

-- profiles
create policy profiles_select_own on public.profiles
  for select to authenticated
  using (id = auth.uid());

create policy profiles_select_admin on public.profiles
  for select to authenticated
  using (public.is_admin());

create policy profiles_update_own on public.profiles
  for update to authenticated
  using (id = auth.uid() and status = 'active')
  with check (id = auth.uid());

-- Users may only change these columns themselves; everything else goes through the backend.
revoke update on public.profiles from authenticated, anon;
grant update (language, preferences, country) on public.profiles to authenticated;
revoke insert, delete on public.profiles from authenticated, anon;

-- consents
create policy consents_select_own on public.consents
  for select to authenticated
  using (user_id = auth.uid());

create policy consents_select_admin on public.consents
  for select to authenticated
  using (public.is_admin());

-- face_verifications
create policy face_verifications_select_own on public.face_verifications
  for select to authenticated
  using (user_id = auth.uid());

create policy face_verifications_select_admin on public.face_verifications
  for select to authenticated
  using (public.is_admin());

-- admin_access_logs
create policy admin_access_logs_select_admin on public.admin_access_logs
  for select to authenticated
  using (public.is_admin());

-- login_attempts and liveness_sessions: RLS on with no policies = no client access.

revoke all on public.login_attempts, public.liveness_sessions from authenticated, anon;
revoke insert, update, delete on public.consents, public.face_verifications, public.admin_access_logs
  from authenticated, anon;

-- ---------------------------------------------------------------------
-- Storage: private bucket for face photos.
-- No storage policies are created, so only the backend (service role)
-- can read or write. Users cannot delete or replace their photo.
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('face-photos', 'face-photos', false, 5242880, array['image/jpeg'])
on conflict (id) do nothing;

-- ---------------------------------------------------------------------
-- Scheduled jobs (pg_cron)
-- ---------------------------------------------------------------------
-- Delete accounts whose email was not verified within 7 days.
select cron.schedule(
  'delete-unverified-accounts',
  '0 * * * *',
  $$
    delete from auth.users
     where email_confirmed_at is null
       and created_at < now() - interval '7 days';
  $$
);

-- Clean up old liveness challenges.
select cron.schedule(
  'cleanup-liveness-sessions',
  '30 3 * * *',
  $$
    delete from public.liveness_sessions
     where created_at < now() - interval '1 day';
  $$
);
