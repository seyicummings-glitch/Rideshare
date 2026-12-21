-- Profile details, cash payments, ratings, chat, notifications and push tokens.

-- ---------------------------------------------------------------------
-- profile details
-- ---------------------------------------------------------------------
alter table public.profiles
  add column phone       text check (phone is null or phone ~ '^\+?[0-9 ]{7,20}$'),
  add column bio         text check (bio is null or char_length(bio) <= 300),
  add column avatar_path text;

-- Profile photos are meant to be seen by other members, so the bucket is public.
-- File names are random, so photos cannot be listed or guessed.
insert into storage.buckets (id, name, public)
values ('avatars', 'avatars', true)
on conflict (id) do nothing;

-- ---------------------------------------------------------------------
-- cash payments
-- ---------------------------------------------------------------------
alter table public.bookings
  add column paid_at        timestamptz,
  add column payment_method text check (payment_method is null or payment_method in ('cash'));

-- ---------------------------------------------------------------------
-- ratings (after a completed ride, driver and passengers rate each other)
-- ---------------------------------------------------------------------
create table public.ratings (
  id         bigint generated always as identity primary key,
  ride_id    uuid not null references public.rides (id) on delete cascade,
  rater_id   uuid not null references public.profiles (id) on delete cascade,
  ratee_id   uuid not null references public.profiles (id) on delete cascade,
  ratee_role text not null check (ratee_role in ('driver', 'passenger')),
  score      smallint not null check (score between 1 and 5),
  comment    text check (comment is null or char_length(comment) <= 500),
  created_at timestamptz not null default now(),
  unique (ride_id, rater_id, ratee_id),
  check (rater_id <> ratee_id)
);

create index ratings_ratee_idx on public.ratings (ratee_id, created_at desc);

-- Keep the average and count on the profile up to date.
create or replace function public.refresh_profile_rating()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.profiles p
     set rating_avg = coalesce(s.avg_score, 0),
         rating_count = s.total
    from (
      select round(avg(score)::numeric, 2) as avg_score, count(*)::int as total
        from public.ratings
       where ratee_id = new.ratee_id
    ) s
   where p.id = new.ratee_id;
  return new;
end;
$$;

create trigger ratings_refresh_profile
  after insert on public.ratings
  for each row execute function public.refresh_profile_rating();

-- ---------------------------------------------------------------------
-- chat between the driver and a passenger, one conversation per booking
-- ---------------------------------------------------------------------
create table public.messages (
  id         bigint generated always as identity primary key,
  booking_id uuid not null references public.bookings (id) on delete cascade,
  sender_id  uuid not null references public.profiles (id) on delete cascade,
  body       text not null check (char_length(body) between 1 and 1000),
  read_at    timestamptz,
  created_at timestamptz not null default now()
);

create index messages_booking_idx on public.messages (booking_id, id);

-- ---------------------------------------------------------------------
-- notifications (shown in the app and sent to the phone)
-- ---------------------------------------------------------------------
create table public.notifications (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  kind       text not null check (char_length(kind) <= 40),
  title      text not null check (char_length(title) <= 120),
  body       text not null check (char_length(body) <= 300),
  data       jsonb not null default '{}'::jsonb,
  read_at    timestamptz,
  created_at timestamptz not null default now()
);

create index notifications_user_idx on public.notifications (user_id, created_at desc);
create index notifications_unread_idx on public.notifications (user_id) where read_at is null;

create table public.push_tokens (
  token        text primary key check (char_length(token) <= 200),
  user_id      uuid not null references public.profiles (id) on delete cascade,
  platform     text check (platform is null or platform in ('ios', 'android')),
  created_at   timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);

create index push_tokens_user_idx on public.push_tokens (user_id);

-- Old notifications are removed after 90 days.
select cron.schedule(
  'purge-old-notifications',
  '15 3 * * *',
  $$delete from public.notifications where created_at < now() - interval '90 days'$$
);

-- ---------------------------------------------------------------------
-- access: everything goes through the API
-- ---------------------------------------------------------------------
alter table public.ratings       enable row level security;
alter table public.messages      enable row level security;
alter table public.notifications enable row level security;
alter table public.push_tokens   enable row level security;

revoke all on public.ratings, public.messages, public.notifications, public.push_tokens
  from anon, authenticated;
