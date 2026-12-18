"""Account lockout: 5 consecutive failed logins lock the email for 15 minutes."""

from datetime import UTC, datetime, timedelta

import asyncpg

MAX_FAILED_ATTEMPTS = 5
LOCK_DURATION = timedelta(minutes=15)


async def seconds_until_unlocked(conn: asyncpg.Connection, email: str) -> int:
    locked_until = await conn.fetchval(
        "select locked_until from public.login_attempts where email = $1", email
    )
    if locked_until is None:
        return 0
    remaining = (locked_until - datetime.now(UTC)).total_seconds()
    return int(remaining) + 1 if remaining > 0 else 0


async def register_failure(conn: asyncpg.Connection, email: str) -> tuple[int, bool]:
    """Record a failed login. Returns (attempts_left, locked_now)."""
    async with conn.transaction():
        count = await conn.fetchval(
            """
            insert into public.login_attempts (email, failed_count, last_failed_at)
            values ($1, 1, now())
            on conflict (email) do update
               set failed_count = public.login_attempts.failed_count + 1,
                   last_failed_at = now()
            returning failed_count
            """,
            email,
        )
        if count >= MAX_FAILED_ATTEMPTS:
            await conn.execute(
                """
                update public.login_attempts
                   set failed_count = 0,
                       locked_until = now() + $2::interval
                 where email = $1
                """,
                email,
                LOCK_DURATION,
            )
            return 0, True
    return MAX_FAILED_ATTEMPTS - count, False


async def reset(conn: asyncpg.Connection, email: str) -> None:
    await conn.execute(
        """
        update public.login_attempts
           set failed_count = 0, locked_until = null
         where email = $1
        """,
        email,
    )
