"""Give an account admin rights, or take them away.

Run from the backend folder:
    .venv\\Scripts\\python.exe scripts\\make_admin.py you@example.com
    .venv\\Scripts\\python.exe scripts\\make_admin.py you@example.com --remove

Admins see an Admin tab in the app where they review driver applications.
"""

import asyncio
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import asyncpg  # noqa: E402

from app.core.config import get_settings  # noqa: E402


async def main(email: str, remove: bool) -> None:
    conn = await asyncpg.connect(get_settings().database_url, statement_cache_size=0)
    try:
        name = await conn.fetchval(
            """
            update public.profiles p set role = $2
              from auth.users u
             where u.id = p.id and lower(u.email) = $1
            returning p.full_name
            """,
            email.strip().lower(),
            "user" if remove else "admin",
        )
    finally:
        await conn.close()
    if name is None:
        print("No RideShare account found with that email.")
    elif remove:
        print(f"{name} is no longer an admin.")
    else:
        print(f"{name} is now an admin. Sign out and in again in the app to see the Admin tab.")


if __name__ == "__main__":
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    if len(args) != 1:
        print(__doc__)
        sys.exit(1)
    asyncio.run(main(args[0], "--remove" in sys.argv))
