-- Ride requests: a passenger posts where and when they want to go and what they
-- would pay per seat. Drivers nearby accept that price or offer another one; the
-- passenger accepts an offer and a ride with a confirmed booking is created.

create table public.ride_requests (
  id               uuid primary key default gen_random_uuid(),
  passenger_id     uuid not null references public.profiles (id) on delete cascade,
  origin_name      text not null check (char_length(origin_name) between 2 and 200),
  origin           geography (point, 4326) not null,
  destination_name text not null check (char_length(destination_name) between 2 and 200),
  destination      geography (point, 4326) not null,
  departure_at     timestamptz not null,
  seats            smallint not null check (seats between 1 and 8),
  price_per_seat   numeric(10, 2) not null check (price_per_seat >= 0 and price_per_seat <= 10000),
  currency         char(3) not null default 'TRY',
  notes            text check (notes is null or char_length(notes) <= 300),
  status           text not null default 'open'
                     check (status in ('open', 'matched', 'cancelled', 'expired')),
  ride_id          uuid references public.rides (id) on delete set null,
  booking_id       uuid references public.bookings (id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

create index ride_requests_open_idx on public.ride_requests (departure_at) where status = 'open';
create index ride_requests_origin_gix on public.ride_requests using gist (origin);
create index ride_requests_passenger_idx on public.ride_requests (passenger_id, created_at desc);

create trigger ride_requests_updated_at
  before update on public.ride_requests
  for each row execute function public.set_updated_at();

create table public.ride_request_offers (
  id             uuid primary key default gen_random_uuid(),
  request_id     uuid not null references public.ride_requests (id) on delete cascade,
  driver_id      uuid not null references public.profiles (id) on delete cascade,
  vehicle_id     uuid not null references public.vehicles (id),
  price_per_seat numeric(10, 2) not null check (price_per_seat >= 0 and price_per_seat <= 10000),
  message        text check (message is null or char_length(message) <= 300),
  status         text not null default 'pending'
                   check (status in ('pending', 'accepted', 'declined', 'withdrawn', 'expired')),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

-- One live offer per driver per request (a new price replaces it).
create unique index ride_request_offers_one_pending_idx
  on public.ride_request_offers (request_id, driver_id) where status = 'pending';
create index ride_request_offers_request_idx on public.ride_request_offers (request_id);
create index ride_request_offers_driver_idx on public.ride_request_offers (driver_id, created_at desc);

create trigger ride_request_offers_updated_at
  before update on public.ride_request_offers
  for each row execute function public.set_updated_at();

-- Only the backend reads and writes these tables.
alter table public.ride_requests enable row level security;
alter table public.ride_request_offers enable row level security;
revoke all on public.ride_requests, public.ride_request_offers from anon, authenticated;

-- Requests whose time has passed close by themselves, with their offers.
select cron.schedule(
  'expire-ride-requests',
  '*/10 * * * *',
  $$
  with gone as (
    update public.ride_requests set status = 'expired'
     where status = 'open' and departure_at < now()
    returning id
  )
  update public.ride_request_offers set status = 'expired'
   where status = 'pending' and request_id in (select id from gone);
  $$
);
