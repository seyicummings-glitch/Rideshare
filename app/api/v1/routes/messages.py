"""Chat between a driver and a passenger (one conversation per booking), and notifications."""

import json
from datetime import datetime, timedelta
from typing import Annotated
from uuid import UUID

import asyncpg
from fastapi import APIRouter, Depends, Query, Request, status
from pydantic import BaseModel, Field, field_validator

from app.core.errors import AppError
from app.core.rate_limit import limiter
from app.core.security import CurrentUser, require_active_user
from app.db import get_connection
from app.services.avatars import avatar_url
from app.services.notify import notify

router = APIRouter(tags=["chat and notifications"])

Conn = Annotated[asyncpg.Connection, Depends(get_connection)]
User = Annotated[CurrentUser, Depends(require_active_user)]

CHAT_OPEN_AFTER_RIDE = timedelta(days=7)  # people can still sort things out after the trip


async def _conversation(conn: asyncpg.Connection, booking_id: UUID, user_id: UUID):
    """The booking, if the user is its passenger or the ride's driver."""
    row = await conn.fetchrow(
        """
        select b.id, b.status::text as status, b.passenger_id, r.driver_id, r.departure_at,
               r.origin_name, r.destination_name,
               p.full_name as passenger_name, p.avatar_path as passenger_avatar,
               d.full_name as driver_name, d.avatar_path as driver_avatar
          from public.bookings b
          join public.rides r on r.id = b.ride_id
          join public.profiles p on p.id = b.passenger_id
          join public.profiles d on d.id = r.driver_id
         where b.id = $1
        """,
        booking_id,
    )
    if row is None or user_id not in (row["passenger_id"], row["driver_id"]):
        raise AppError(404, "NOT_FOUND", "Conversation not found")
    return row


def _can_send(row: asyncpg.Record) -> bool:
    if row["status"] not in ("pending", "confirmed"):
        return False
    return datetime.now(row["departure_at"].tzinfo) < row["departure_at"] + CHAT_OPEN_AFTER_RIDE


class Message(BaseModel):
    id: int
    body: str
    mine: bool
    created_at: datetime
    read: bool


class Conversation(BaseModel):
    booking_id: UUID
    other_id: UUID
    other_name: str
    other_avatar_url: str | None
    i_am_driver: bool
    origin_name: str
    destination_name: str
    departure_at: datetime
    can_send: bool
    messages: list[Message]


@router.get("/bookings/{booking_id}/messages", response_model=Conversation)
async def get_messages(
    booking_id: UUID,
    user: User,
    conn: Conn,
    after_id: Annotated[int, Query(ge=0, description="Only newer messages")] = 0,
) -> Conversation:
    """The conversation. Messages from the other person are marked as read."""
    row = await _conversation(conn, booking_id, user.id)
    i_am_driver = row["driver_id"] == user.id
    messages = await conn.fetch(
        """
        select id, sender_id, body, created_at, read_at
          from public.messages
         where booking_id = $1 and id > $2
         order by id
         limit 300
        """,
        booking_id,
        after_id,
    )
    await conn.execute(
        """
        update public.messages set read_at = now()
         where booking_id = $1 and sender_id <> $2 and read_at is null
        """,
        booking_id,
        user.id,
    )
    # Chat notifications for this conversation are now seen too.
    await conn.execute(
        """
        update public.notifications set read_at = now()
         where user_id = $1 and kind = 'message' and data->>'booking_id' = $2 and read_at is null
        """,
        user.id,
        str(booking_id),
    )
    return Conversation(
        booking_id=booking_id,
        other_id=row["passenger_id"] if i_am_driver else row["driver_id"],
        other_name=row["passenger_name"] if i_am_driver else row["driver_name"],
        other_avatar_url=avatar_url(
            row["passenger_avatar"] if i_am_driver else row["driver_avatar"]
        ),
        i_am_driver=i_am_driver,
        origin_name=row["origin_name"],
        destination_name=row["destination_name"],
        departure_at=row["departure_at"],
        can_send=_can_send(row),
        messages=[
            Message(
                id=m["id"],
                body=m["body"],
                mine=m["sender_id"] == user.id,
                created_at=m["created_at"],
                read=m["read_at"] is not None,
            )
            for m in messages
        ],
    )


class SendRequest(BaseModel):
    body: str = Field(min_length=1, max_length=1000)

    @field_validator("body")
    @classmethod
    def clean(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Write a message")
        return cleaned


@router.post(
    "/bookings/{booking_id}/messages", status_code=status.HTTP_201_CREATED, response_model=Message
)
@limiter.limit("60/minute")
async def send_message(
    request: Request, booking_id: UUID, body: SendRequest, user: User, conn: Conn
) -> Message:
    row = await _conversation(conn, booking_id, user.id)
    if not _can_send(row):
        raise AppError(409, "CHAT_CLOSED", "This conversation is closed")
    saved = await conn.fetchrow(
        """
        insert into public.messages (booking_id, sender_id, body)
        values ($1, $2, $3)
        returning id, created_at
        """,
        booking_id,
        user.id,
        body.body,
    )
    other = row["passenger_id"] if row["driver_id"] == user.id else row["driver_id"]
    preview = body.body if len(body.body) <= 120 else body.body[:117] + "..."
    await notify(
        conn,
        other,
        "message",
        user.full_name,
        preview,
        {"url": f"/chat/{booking_id}", "booking_id": str(booking_id)},
    )
    return Message(
        id=saved["id"], body=body.body, mine=True, created_at=saved["created_at"], read=False
    )


class Thread(BaseModel):
    booking_id: UUID
    other_name: str
    other_avatar_url: str | None
    i_am_driver: bool
    origin_name: str
    destination_name: str
    departure_at: datetime
    last_message: str | None
    last_at: datetime | None
    unread: int


@router.get("/messages/threads", response_model=list[Thread])
async def threads(user: User, conn: Conn) -> list[Thread]:
    """Conversations with messages, newest first."""
    rows = await conn.fetch(
        """
        select b.id as booking_id, r.driver_id = $1 as i_am_driver,
               case when r.driver_id = $1 then p.full_name else d.full_name end as other_name,
               case when r.driver_id = $1 then p.avatar_path else d.avatar_path end as other_avatar,
               r.origin_name, r.destination_name, r.departure_at,
               last.body as last_message, last.created_at as last_at,
               (select count(*) from public.messages m
                 where m.booking_id = b.id and m.sender_id <> $1 and m.read_at is null) as unread
          from public.bookings b
          join public.rides r on r.id = b.ride_id
          join public.profiles p on p.id = b.passenger_id
          join public.profiles d on d.id = r.driver_id
          join lateral (
            select body, created_at from public.messages m
             where m.booking_id = b.id order by m.id desc limit 1
          ) last on true
         where b.passenger_id = $1 or r.driver_id = $1
         order by last.created_at desc
         limit 100
        """,
        user.id,
    )
    threads_out = []
    for r in rows:
        data = dict(r)
        data["other_avatar_url"] = avatar_url(data.pop("other_avatar"))
        threads_out.append(Thread(**data))
    return threads_out


# ---- notifications ---------------------------------------------------------------


class NotificationItem(BaseModel):
    id: int
    kind: str
    title: str
    body: str
    data: dict
    read: bool
    created_at: datetime


def _json(value: object) -> dict:
    return json.loads(value) if isinstance(value, str) else dict(value or {})


class Counts(BaseModel):
    notifications: int
    messages: int


@router.get("/notifications", response_model=list[NotificationItem])
async def list_notifications(user: User, conn: Conn) -> list[NotificationItem]:
    rows = await conn.fetch(
        """
        select id, kind, title, body, data, read_at is not null as read, created_at
          from public.notifications
         where user_id = $1 and kind <> 'message'
         order by created_at desc
         limit 100
        """,
        user.id,
    )
    return [
        NotificationItem(**{**dict(r), "data": _json(r["data"])})
        for r in rows
    ]


@router.get("/notifications/counts", response_model=Counts)
async def unread_counts(user: User, conn: Conn) -> Counts:
    """Numbers for the red badges: unread notifications and unread chat messages."""
    row = await conn.fetchrow(
        """
        select
          (select count(*) from public.notifications
            where user_id = $1 and read_at is null and kind <> 'message') as notifications,
          (select count(*) from public.messages m
             join public.bookings b on b.id = m.booking_id
             join public.rides r on r.id = b.ride_id
            where (b.passenger_id = $1 or r.driver_id = $1)
              and m.sender_id <> $1 and m.read_at is null) as messages
        """,
        user.id,
    )
    return Counts(notifications=row["notifications"], messages=row["messages"])


class ReadRequest(BaseModel):
    ids: list[int] | None = Field(default=None, max_length=200)


@router.post("/notifications/read", status_code=status.HTTP_204_NO_CONTENT)
async def mark_read(body: ReadRequest, user: User, conn: Conn) -> None:
    """Mark some notifications as read, or all of them when no ids are sent."""
    if body.ids:
        await conn.execute(
            """
            update public.notifications set read_at = now()
             where user_id = $1 and id = any($2::bigint[]) and read_at is null
            """,
            user.id,
            body.ids,
        )
    else:
        await conn.execute(
            """
            update public.notifications set read_at = now()
             where user_id = $1 and read_at is null
            """,
            user.id,
        )
