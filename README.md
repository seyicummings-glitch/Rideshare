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
2. **Face check**: the camera scans the member's face to check that a real person is in front of it.
3. **Find a ride**: browse every available ride or search a route; book a seat instantly or send a request to the driver. Need to go now? Post a ride request and drivers nearby send their prices.
4. **Offer a ride**: apply as a driver in four steps (licence, vehicle, documents, selfie); once approved, the app switches to a driver dashboard to publish rides and answer ride requests near you. Drivers can switch back to passenger mode at any time from their profile.
5. **Manage trips**: drivers accept or reject requests; both sides can cancel, and late cancellations are recorded.
6. **Stay in touch**: chat inside the app and get push notifications for every change.
7. **After the ride**: the passenger pays the driver in cash, the driver marks it as paid, and both rate each other.

## Tech

- **Backend**: FastAPI, asyncpg, Supabase Auth and Storage, PostGIS for distance search, pg_cron for scheduled jobs, MediaPipe for the face check.
- **Frontend**: Expo SDK, Expo Router, expo-camera, expo-notifications, react-native-maps, secure token storage.

## Status

Working: accounts (email or Google), face check with a live scan, driver applications and admin review, separate passenger and driver modes with a driver dashboard, vehicles, rides, search, bookings and cancellations, profiles with photos, ratings and reviews, chat, push notifications, cash payments with a wallet, maps with place search and driving routes (Google Maps, or free OpenStreetMap services without a key), and ride requests.

Planned: card payments.
