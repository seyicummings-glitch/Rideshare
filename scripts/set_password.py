"""Set a new password for a RideShare account (local testing helper).

Run from the backend folder:
    .venv\\Scripts\\python.exe scripts\\set_password.py

It asks for the email and the new password. The password is typed in hidden
mode and is never printed or saved anywhere.
"""

import asyncio
import getpass
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import asyncpg  # noqa: E402
import httpx  # noqa: E402

from app.core.config import get_settings  # noqa: E402
from app.services.supabase_auth import _headers  # noqa: E402


async def main() -> None:
    settings = get_settings()
    email = input("RideShare email: ").strip().lower()

    conn = await asyncpg.connect(settings.database_url, statement_cache_size=0)
    try:
        user_id = await conn.fetchval(
            "select id from auth.users where lower(email) = $1", email
        )
    finally:
        await conn.close()
    if user_id is None:
        print("No RideShare account found with that email.")
        return

    while True:
        password = getpass.getpass("New password (hidden, at least 8 characters): ")
        if len(password) < 8:
            print("Too short, try again.")
            continue
        if getpass.getpass("Type it again: ") != password:
            print("They don't match, try again.")
            continue
        break

    async with httpx.AsyncClient(timeout=30) as client:
        resp = await client.put(
            f"{settings.supabase_url}/auth/v1/admin/users/{user_id}",
            headers=_headers(settings.supabase_service_role_key),
            json={"password": password},
        )
    if resp.status_code == 200:
        print("Done! You can now log in to RideShare with this email and new password.")
    else:
        print(f"Could not change the password (error {resp.status_code}).")


if __name__ == "__main__":
    asyncio.run(main())
