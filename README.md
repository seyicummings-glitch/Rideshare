# RideShare – Mobile app

The RideShare phone app for iOS and Android, built with **Expo** (React Native, Expo Router, TypeScript), with a dark "night drive" design in blue and gold. It talks to the RideShare backend API.

## Screens

- **Welcome**: an animated night-drive scene (moving skyline and a car on the road).
- **Create account**: with email and password, or one tap with **Sign up with Google**.
- **Log in / Reset password**, with "Remember me".
- **Face check**: the member looks at the camera and it scans their face automatically. No moves to follow, no buttons to press.
- **Passenger and driver modes**: everyone starts as a passenger (Find a ride, My trips, Profile) and sees how to become a driver. Approved drivers get a driver layout (Dashboard with their numbers and next ride, My rides, Messages, Profile) and can switch to passenger mode from Profile to book rides themselves.
- **Find a ride**: browse every available ride, or pick where from and where to and search that route, then book a seat or ask all nearby drivers for a ride now.
- **Place search**: search any address, tap a popular place in Lefkoşa, Girne or Mağusa, use your current location (for where you leave from), or drop a pin on the map. The same spot cannot be both start and destination.
- **Request a ride now**: choose where from, where to and the seats. Drivers nearby send their price and you choose one.
- **Ride requests (drivers)**: open requests near your location, with the distance; send your price.
- **Ride details**: a map of the route, the driver's profile, booking and chat.
- **Trips**: your bookings, with cancel.
- **Drive**: apply as a driver, add vehicles, offer rides, and manage the passengers of each ride (accept, message, mark cash as paid).
- **Messages**: chat with your driver or passengers.
- **Notifications**: a list in the app and push notifications on the phone. Badges show unread counts.
- **Ratings**: rate the people you travelled with; see anyone's reviews on their profile.
- **Wallet**: cash earned as a driver and spent as a passenger.
- **Profile**: photo, name, phone and bio; log out, delete account.
- **Admin** (admin accounts only): review driver applications and their photos.

## Getting started

Requirements: Node.js 20+, the RideShare backend running, and the **Expo Go** app on your phone.

```bash
npm install
cp .env.example .env
npx expo login
npx expo start --lan
```

Scan the QR code with your phone (Camera app on iPhone, Expo Go on Android). The phone and the computer must be on the same Wi-Fi.

### Expo project

Set `EXPO_PUBLIC_EAS_PROJECT_ID` and `EXPO_OWNER` in `.env` to your own Expo project (create one on expo.dev); `app.config.js` adds them to the app config. Push notifications need the project ID. On iPhone, Expo Go only opens the project for people signed in to an Expo account that is a member of the project's account or organization; Android phones can open it without signing in.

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
