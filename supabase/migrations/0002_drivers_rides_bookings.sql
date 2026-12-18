-- =====================================================================
-- RideShare - Migration 0002
-- Step 2: driver applications, vehicles, rides, bookings
-- =====================================================================

-- ---------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------
create type public.ride_status as enum (
  'scheduled',   -- open, can be booked until departure
  'completed',   -- finished (by the driver, or automatically 24h after departure)
  'cancelled'    -- cancelled by the driver
);

create type public.booking_status as enum (
  'pending',                -- waiting for the driver (request rides only)
  'confirmed',              -- seat reserved
  'rejected',               -- driver said no
  'cancelled_by_passenger',
  'cancelled_by_driver',    -- driver cancelled the ride
  'expired'                 -- still pending when the ride departed
);

-- ---------------------------------------------------------------------
-- driver_applications (licence check by an admin)
-- ---------------------------------------------------------------------
create table public.driver_applications (
  id                 bigint generated always as identity primary key,
  user_id            uuid not null references public.profiles (id) on delete cascade,
  status             public.driver_status not null default 'submitted'
                       check (status in ('submitted', 'under_review', 'needs_info', 'approved', 'rejected')),
  license_number     text not null check (char_length(license_number) between 3 and 30),
  license_expiry     date not null,
  license_front_path text not null,
  license_back_path  text not null,
  admin_note         text check (admin_note is null or char_length(admin_note) <= 1000),
  reviewed_by        uuid references public.profiles (id) on delete set null,
  reviewed_at        timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

-- One open application per user.
create unique index driver_applications_one_open_idx
  on public.driver_applications (user_id)
  where status in ('submitted', 'under_review', 'needs_info');

create index driver_applications_status_idx on public.driver_applications (status, created_at);

create trigger driver_applications_updated_at
  before update on public.driver_applications
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- vehicles
-- ---------------------------------------------------------------------
create table public.vehicles (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null references public.profiles (id) on delete cascade,
  make       text not null check (char_length(make) between 1 and 40),
  model      text not null check (char_length(model) between 1 and 40),
  color      text not null check (char_length(color) between 1 and 30),
  year       smallint not null check (year between 1980 and 2100),
  plate      text not null check (plate ~ '^[A-Z0-9]{2,15}$'),
  seats      smallint not null check (seats between 1 and 8),
  is_active  boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index vehicles_active_plate_idx on public.vehicles (plate) where is_active;
create index vehicles_owner_idx on public.vehicles (owner_id) where is_active;

create trigger vehicles_updated_at
  before update on public.vehicles
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- rides
-- ---------------------------------------------------------------------
create table public.rides (
  id               uuid primary key default gen_random_uuid(),
  driver_id        uuid not null references public.profiles (id) on delete cascade,
  vehicle_id       uuid not null references public.vehicles (id),
  origin_name      text not null check (char_length(origin_name) between 2 and 200),
  origin           geography (point, 4326) not null,
  destination_name text not null check (char_length(destination_name) between 2 and 200),
  destination      geography (point, 4326) not null,
  departure_at     timestamptz not null,
  seats_total      smallint not null check (seats_total between 1 and 8),
  seats_available  smallint not null,
  price_per_seat   numeric(10, 2) not null check (price_per_seat >= 0 and price_per_seat <= 10000),
  currency         char(3) not null default 'TRY',
  instant_booking  boolean not null default true,
  notes            text check (notes is null or char_length(notes) <= 500),
  status           public.ride_status not null default 'scheduled',
  cancelled_at     timestamptz,
  completed_at     timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  check (seats_available between 0 and seats_total)
);

create index rides_search_idx on public.rides (departure_at) where status = 'scheduled';
create index rides_origin_gix on public.rides using gist (origin);
create index rides_destination_gix on public.rides using gist (destination);
create index rides_driver_idx on public.rides (driver_id, departure_at desc);

create trigger rides_updated_at
  before update on public.rides
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- bookings
-- ---------------------------------------------------------------------
create table public.bookings (
  id           uuid primary key default gen_random_uuid(),
  ride_id      uuid not null references public.rides (id) on delete cascade,
  passenger_id uuid not null references public.profiles (id) on delete cascade,
  seats        smallint not null check (seats between 1 and 8),
  status       public.booking_status not null,
  message      text check (message is null or char_length(message) <= 300),
  decided_at   timestamptz,
  cancelled_at timestamptz,
  late_cancel  boolean not null default false,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

-- A passenger has at most one live booking per ride.
create unique index bookings_one_active_idx
  on public.bookings (ride_id, passenger_id)
  where status in ('pending', 'confirmed');

create index bookings_passenger_idx on public.bookings (passenger_id, created_at desc);
create index bookings_ride_idx on public.bookings (ride_id);

create trigger bookings_updated_at
  before update on public.bookings
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------
-- Row Level Security
-- All writes go through the backend. Clients can only read what is theirs.
-- ---------------------------------------------------------------------
alter table public.driver_applications enable row level security;
alter table public.vehicles            enable row level security;
alter table public.rides               enable row level security;
alter table public.bookings            enable row level security;

create policy driver_applications_select_own on public.driver_applications
  for select to authenticated using (user_id = auth.uid());
create policy driver_applications_select_admin on public.driver_applications
  for select to authenticated using (public.is_admin());

create policy vehicles_select_own on public.vehicles
  for select to authenticated using (owner_id = auth.uid());
create policy vehicles_select_admin on public.vehicles
  for select to authenticated using (public.is_admin());

create policy rides_select_open on public.rides
  for select to authenticated
  using (public.is_active_user() and (status = 'scheduled' or driver_id = auth.uid()));
create policy rides_select_admin on public.rides
  for select to authenticated using (public.is_admin());

create policy bookings_select_own on public.bookings
  for select to authenticated using (passenger_id = auth.uid());
create policy bookings_select_driver on public.bookings
  for select to authenticated
  using (exists (select 1 from public.rides r where r.id = ride_id and r.driver_id = auth.uid()));
create policy bookings_select_admin on public.bookings
  for select to authenticated using (public.is_admin());

revoke insert, update, delete on
  public.driver_applications, public.vehicles, public.rides, public.bookings
  from authenticated, anon;

-- ---------------------------------------------------------------------
-- Storage: private bucket for driving licence photos (backend only).
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('driver-documents', 'driver-documents', false, 5242880, array['image/jpeg'])
on conflict (id) do nothing;

-- ---------------------------------------------------------------------
-- Scheduled jobs (pg_cron)
-- ---------------------------------------------------------------------
-- Requests the driver never answered expire when the ride leaves.
select cron.schedule(
  'expire-pending-bookings',
  '*/5 * * * *',
  $$
    update public.bookings b
       set status = 'expired', decided_at = now()
      from public.rides r
     where b.ride_id = r.id
       and b.status = 'pending'
       and r.departure_at <= now();
  $$
);

-- Rides the driver did not close are completed 24 hours after departure.
select cron.schedule(
  'complete-past-rides',
  '15 * * * *',
  $$
    update public.rides
       set status = 'completed', completed_at = now()
     where status = 'scheduled'
       and departure_at < now() - interval '24 hours';
  $$
);
