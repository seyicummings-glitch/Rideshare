# RideShare – Mobile app

The RideShare phone app for iOS and Android, built with **Expo** (React Native, Expo Router, TypeScript), with a dark "night drive" design in blue and gold. It talks to the RideShare backend API.

## Screens

- **Welcome**: an animated night-drive scene (moving skyline and a car on the road).
- **Create account**: with email and password, or one tap with **Sign up with Google**.
- **Log in / Reset password**, with "Remember me".
- **Face check**: the camera guides the member through a few moves (look straight, turn, smile) and captures each photo automatically.
- **Search**: pick where from, where to and the day, then browse rides and book a seat.
- **Trips**: your bookings, with cancel.
- **Drive**: apply as a driver, add vehicles, offer rides, and manage the passengers of each ride.
- **Profile**: your details, log out, delete account.

## Getting started

Requirements: Node.js 20+, the RideShare backend running, and the **Expo Go** app on your phone.

```bash
npm install
npx expo start --lan
```

Scan the QR code with your phone (Camera app on iPhone, Expo Go on Android). The phone and the computer must be on the same Wi-Fi.

### Server address

By default the app calls the backend on port 8000 of the computer that serves the app, so nothing needs configuring in development. To point it somewhere else, set `EXPO_PUBLIC_API_URL` in `.env` (see `.env.example`).

## Project layout

```
src/
  app/          screens (Expo Router: every file is a route)
    (auth)/     login, register, reset
    (app)/      tabs and the screens opened from them
    verify.tsx  face check
  components/   shared UI: buttons, fields, pickers, ride cards
  lib/          API client, login state, data types, place list
```

## Checks

```bash
npx tsc --noEmit
```
