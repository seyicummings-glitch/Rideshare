-- Ride requests are for "now": the passenger only sends places and seats.
-- The time is set when the request is posted, and drivers name the price.

alter table public.ride_requests alter column price_per_seat drop not null;

alter table public.ride_request_offers
  add column currency char(3) not null default 'TRY'
    check (currency in ('TRY', 'EUR', 'USD', 'GBP'));

-- Open requests close after 30 minutes without a match.
select cron.schedule(
  'expire-ride-requests',
  '* * * * *',
  $$
  with gone as (
    update public.ride_requests set status = 'expired'
     where status = 'open' and created_at < now() - interval '30 minutes'
    returning id
  )
  update public.ride_request_offers set status = 'expired'
   where status = 'pending' and request_id in (select id from gone);
  $$
);
