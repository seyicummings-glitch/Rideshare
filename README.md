# RideShare – Backend

REST API for RideShare, a carpooling app: members sign up, prove they are a real person with a short selfie check, then offer or book seats on rides.

Built with **FastAPI** and **Supabase** (Auth, Postgres + PostGIS, Storage, pg_cron).

## Features

- **Accounts**: register with email or with Google, email verification, login with lockout after repeated failures, token refresh, logout, password reset by emailed code, profile edit, account deletion.
- **Face check**: every member completes a live selfie scan, looking at the camera. Random moves (turn left/right, smile, look up) can be switched on with `ACTIONS_PER_CHALLENGE` in `app/services/liveness.py`. Photos are measured on the server with MediaPipe Face Landmarker; the reference photo is kept in a private bucket.
- **Drivers**: members apply with their driving licence; admins approve, reject or ask for more information. Approved drivers register up to 5 vehicles.
- **Rides**: drivers publish rides (route, time, seats, price). Passengers browse every upcoming ride with free seats (`/rides/available`) or search a route by pickup and drop-off distance (PostGIS).
- **Bookings**: instant or on-request booking, accept/reject by the driver, cancellations on both sides with late-cancel tracking. Pending requests expire and past rides complete automatically (pg_cron).
- **Ride requests**: a passenger asks for a ride now (places and seats only; the time is set when they post, and the request stays open 30 minutes). Approved drivers see open requests near them and send their price; drivers who often start rides nearby are notified. The passenger chooses an offer, which creates a ride starting 15 minutes later with a confirmed booking.
- **Profiles**: photo, name, phone and a short bio. Public profiles show the rating, trip counts and reviews.
- **Ratings**: after a completed ride, drivers and passengers rate each other (1–5 stars and a comment) within two weeks.
- **Chat**: one conversation per booking between the driver and the passenger.
- **Notifications**: an in-app list plus phone push notifications (Expo push) for bookings, answers, cancellations, messages, payments and ratings.
- **Payments**: cash. The driver marks a seat as paid; both sides see it in their wallet.
- **Places**: address search and reverse geocoding through Google Maps, with the API key kept on the server.
- **Admin**: review driver applications and documents, view a member's face photo. Every access is logged.

## Project layout

```
app/
  api/v1/routes/   auth, me, face, driver, rides, bookings, admin, internal
  core/            settings, security (JWT via JWKS), errors, rate limits
  schemas/         request and response models
  services/        Supabase client, liveness checks, ride rules, queries
supabase/migrations/   database schema (run in order)
models/            MediaPipe face model
scripts/           small admin helpers
tests/
```

## Getting started

Requirements: Python 3.11+ and a Supabase project.

1. **Database**: in the Supabase SQL editor, run the files in `supabase/migrations/` in order.
2. **Settings**: copy `.env.example` to `.env` and fill in your Supabase URL, keys and the session pooler connection string.
3. **Install and run**:

   ```bash
   python -m venv .venv
   .venv/Scripts/activate        # Windows (macOS/Linux: source .venv/bin/activate)
   pip install -r requirements.txt
   uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
   ```

4. Open http://localhost:8000/api/v1/docs for the interactive API docs.

### Email

Supabase's built-in email is limited to a few messages per hour. For real use, set a custom SMTP server under *Authentication → Emails → SMTP Settings*. The password reset template should send the code (`{{ .Token }}`) rather than a link.

### Google sign-up

1. In Google Cloud, create an OAuth client of type *Web application* with the redirect URI `https://YOUR-PROJECT.supabase.co/auth/v1/callback`.
2. In Supabase, enable the Google provider with that client ID and secret.
3. Add `rideshare://**` to *Authentication → URL Configuration → Redirect URLs*.

New Google members accept the terms once in the app (`POST /auth/google/complete`).

### Maps

Create an API key in Google Cloud and enable **Maps JavaScript API**, **Places API (New)**, **Geocoding API** and **Routes API** (billing must be on; Google gives a free monthly allowance). Put it in `GOOGLE_MAPS_API_KEY` in `.env`, restricted to those four APIs, and set a daily quota.

- The app shows a real Google map (`/maps/embed`, loaded in a web view), searches places, names the spot under the pin and draws driving routes with distance and time (`/maps/route`).
- For tighter security, use a second key for the in-app map in `GOOGLE_MAPS_BROWSER_KEY`, restricted by HTTP referrer to your server's address.
- Without a key, the server uses free OpenStreetMap services instead: [Photon](https://photon.komoot.io) for search and addresses, and [OSRM](https://project-osrm.org) for driving routes (`app/services/osm.py`, answers cached for 6 hours). Their public servers are for light use; switch to Google or your own servers before launch.

### Push notifications

The server sends notifications through Expo's push service; nothing is needed for development. If you turn on *Enhanced security for push notifications* in your Expo account, put the access token in `EXPO_ACCESS_TOKEN`.

### Face check providers

Set `LIVENESS_PROVIDER` in `.env`:

| Value | Use |
|---|---|
| `server` | MediaPipe on this server (default, no extra cost) |
| `rekognition` | AWS Rekognition (needs AWS keys) |
| `basic` | development only, trusts the phone's readings |

## Deploying

`render.yaml` deploys the API to [Render](https://render.com) (free plan):

1. On Render choose **New → Blueprint** and connect the repository branch that holds this folder.
2. Fill in the values Render asks for: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_JWT_SECRET`, `DATABASE_URL`, and `PUBLIC_API_URL` (the service's own address, e.g. `https://rideshare-api.onrender.com`). Add optional keys (`GOOGLE_MAPS_API_KEY`, `EXPO_ACCESS_TOKEN`, ...) under Environment.
3. In Supabase, add `<PUBLIC_API_URL>/api/v1/auth/email-verified` under **Authentication → URL Configuration → Redirect URLs**.
4. Point the app at it: set `EXPO_PUBLIC_API_URL` in the app's `.env`.

Free instances sleep after 15 minutes without traffic; the first request after that takes about a minute.

## Tests

```bash
pip install -r requirements-dev.txt
pytest
```

## Helper scripts

`scripts/make_admin.py you@example.com` gives an account admin rights (add `--remove` to take them away). Admins see an **Admin** tab in the app.

`scripts/set_password.py` sets a new password for an account (useful in development when email is not set up yet). It asks for the email and the new password; the password is typed hidden.
