# RideShare

A carpooling app: drivers share the empty seats in their car, passengers book them and split the cost of the trip.

Every member confirms their email and passes a short live face check before they can use the app, and drivers are approved from their driving licence before they can offer rides.

## Branches

| Branch | What is in it |
|---|---|
| [`backend`](../../tree/backend) | REST API – Python, FastAPI, Supabase (Postgres + PostGIS) |
| [`frontend`](../../tree/frontend) | Phone app – Expo / React Native, TypeScript |

Each branch has its own README with setup steps.

## How it works

1. **Sign up** with email and password (then confirm the email), or in one tap with Google.
2. **Face check**: the camera asks for a few simple moves and checks that a real person is in front of it.
3. **Find a ride**: search by start, destination and day; book a seat instantly or send a request to the driver.
4. **Offer a ride**: apply as a driver with a licence photo; once approved, add a vehicle and publish rides.
5. **Manage trips**: drivers accept or reject requests; both sides can cancel, and late cancellations are recorded.

## Tech

- **Backend**: FastAPI, asyncpg, Supabase Auth and Storage, PostGIS for distance search, pg_cron for scheduled jobs, MediaPipe for the face check.
- **Frontend**: Expo SDK, Expo Router, expo-camera, secure token storage.

## Status

Working: accounts (email or Google), face check with a guided live scan, driver applications and admin review, vehicles, rides, search, bookings and cancellations.

Planned: ratings, in-app chat, payments, push notifications, maps.
