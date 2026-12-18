# RideShare – Backend

REST API for RideShare, a carpooling app: members sign up, prove they are a real person with a short selfie check, then offer or book seats on rides.

Built with **FastAPI** and **Supabase** (Auth, Postgres + PostGIS, Storage, pg_cron).

## Features

- **Accounts**: register with email or with Google, email verification, login with lockout after repeated failures, token refresh, logout, password reset by emailed code, profile edit, account deletion.
- **Face check**: every member completes a live selfie scan (look straight, turn left/right, smile, look up). Photos are measured on the server with MediaPipe Face Landmarker; the reference photo is kept in a private bucket.
- **Drivers**: members apply with their driving licence; admins approve, reject or ask for more information. Approved drivers register up to 5 vehicles.
- **Rides**: drivers publish rides (route, time, seats, price). Passengers search by pickup and drop-off distance (PostGIS) and date.
- **Bookings**: instant or on-request booking, accept/reject by the driver, cancellations on both sides with late-cancel tracking. Pending requests expire and past rides complete automatically (pg_cron).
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

### Face check providers

Set `LIVENESS_PROVIDER` in `.env`:

| Value | Use |
|---|---|
| `server` | MediaPipe on this server (default, no extra cost) |
| `rekognition` | AWS Rekognition (needs AWS keys) |
| `basic` | development only, trusts the phone's readings |

## Tests

```bash
pip install -r requirements-dev.txt
pytest
```

## Helper scripts

`scripts/set_password.py` sets a new password for an account (useful in development when email is not set up yet). It asks for the email and the new password; the password is typed hidden.
