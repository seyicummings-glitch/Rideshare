"""Notifications: saved for the in-app list and sent to the member's phones."""

import asyncio
import json
import logging
from typing import Any
from uuid import UUID

import asyncpg
import httpx

from app import db
from app.core.config import get_settings

logger = logging.getLogger(__name__)

EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send"

# Sending happens after the request has answered; keep a reference so the task isn't lost.
_background: set[asyncio.Task[None]] = set()


async def notify(
    conn: asyncpg.Connection,
    user_id: UUID,
    kind: str,
    title: str,
    body: str,
    data: dict[str, Any] | None = None,
) -> None:
    """Save a notification and push it to the user's phones in the background.

    Call it after the change it describes has been committed.
    """
    payload = {"kind": kind, **(data or {})}
    await conn.execute(
        """
        insert into public.notifications (user_id, kind, title, body, data)
        values ($1, $2, $3, $4, $5::jsonb)
        """,
        user_id,
        kind,
        title[:120],
        body[:300],
        json.dumps(payload, default=str),
    )
    rows = await conn.fetch("select token from public.push_tokens where user_id = $1", user_id)
    tokens = [r["token"] for r in rows]
    if not tokens:
        return
    unread = await conn.fetchval(
        "select count(*) from public.notifications where user_id = $1 and read_at is null",
        user_id,
    )
    messages = [
        {
            "to": token,
            "title": title,
            "body": body,
            "data": payload,
            "sound": "default",
            "badge": unread,
        }
        for token in tokens
    ]
    task = asyncio.create_task(_send(messages))
    _background.add(task)
    task.add_done_callback(_background.discard)


async def _send(messages: list[dict[str, Any]]) -> None:
    headers = {"Accept": "application/json", "Content-Type": "application/json"}
    token = get_settings().expo_access_token
    if token:
        headers["Authorization"] = f"Bearer {token}"
    try:
        async with httpx.AsyncClient(timeout=15) as client:
            response = await client.post(EXPO_PUSH_URL, json=messages, headers=headers)
        tickets = response.json().get("data", [])
    except (httpx.HTTPError, ValueError) as exc:
        logger.warning("Push sending failed: %s", exc)
        return

    # Forget phones that uninstalled the app or turned notifications off for good.
    dead = [
        message["to"]
        for message, ticket in zip(messages, tickets, strict=False)
        if ticket.get("status") == "error"
        and ticket.get("details", {}).get("error") == "DeviceNotRegistered"
    ]
    if dead:
        async with db.pool().acquire() as conn:
            await conn.execute("delete from public.push_tokens where token = any($1)", dead)
