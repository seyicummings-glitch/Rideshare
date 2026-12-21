"""Place search: Google Maps when a key is set (kept on the server), otherwise OpenStreetMap."""

from typing import Annotated

import httpx
from fastapi import APIRouter, Depends, Query, Request
from pydantic import BaseModel

from app.core.config import get_settings
from app.core.errors import AppError
from app.core.rate_limit import limiter
from app.core.security import CurrentUser, require_active_user
from app.services import osm

router = APIRouter(prefix="/places", tags=["places"])

User = Annotated[CurrentUser, Depends(require_active_user)]

PLACES_URL = "https://places.googleapis.com/v1"
GEOCODE_URL = "https://maps.googleapis.com/maps/api/geocode/json"
TIMEOUT = httpx.Timeout(8.0)


class Suggestion(BaseModel):
    place_id: str
    name: str
    address: str
    # Filled in by OpenStreetMap results, which need no details call.
    lat: float | None = None
    lng: float | None = None


class Place(BaseModel):
    place_id: str | None
    name: str
    address: str
    lat: float
    lng: float


def _key() -> str:
    key = get_settings().google_maps_api_key
    if not key:
        raise AppError(503, "PLACES_NOT_CONFIGURED", "Map search is not set up yet")
    return key


def _has_google() -> bool:
    return bool(get_settings().google_maps_api_key)


def _failed(exc: Exception | None = None) -> AppError:
    error = AppError(502, "PLACES_UNAVAILABLE", "Map search is not available right now")
    if exc is not None:
        error.__cause__ = exc
    return error


@router.get("/autocomplete", response_model=list[Suggestion])
@limiter.limit("120/minute")
async def autocomplete(
    request: Request,
    user: User,
    q: Annotated[str, Query(min_length=2, max_length=100)],
    session: Annotated[str | None, Query(max_length=64)] = None,
    lat: float | None = None,
    lng: float | None = None,
) -> list[Suggestion]:
    """Suggestions while the user types. Results near (lat, lng) come first when given."""
    if not _has_google():
        try:
            return [Suggestion(**item) for item in await osm.search(q, lat, lng)]
        except osm.OsmError as exc:
            raise _failed(exc) from exc
    payload: dict = {"input": q}
    if session:
        payload["sessionToken"] = session  # groups typing + details into one billed session
    if lat is not None and lng is not None:
        payload["locationBias"] = {
            "circle": {"center": {"latitude": lat, "longitude": lng}, "radius": 50000.0}
        }
    try:
        async with httpx.AsyncClient(timeout=TIMEOUT) as client:
            res = await client.post(
                f"{PLACES_URL}/places:autocomplete",
                json=payload,
                headers={"X-Goog-Api-Key": _key()},
            )
    except httpx.HTTPError as exc:
        raise _failed(exc) from exc
    if res.status_code != 200:
        raise _failed()
    out = []
    for item in res.json().get("suggestions", []):
        pred = item.get("placePrediction")
        if not pred:
            continue
        fmt = pred.get("structuredFormat", {})
        out.append(
            Suggestion(
                place_id=pred["placeId"],
                name=fmt.get("mainText", {}).get("text") or pred["text"]["text"],
                address=fmt.get("secondaryText", {}).get("text", ""),
            )
        )
    return out


@router.get("/details/{place_id}", response_model=Place)
@limiter.limit("120/minute")
async def details(
    request: Request,
    place_id: str,
    user: User,
    session: Annotated[str | None, Query(max_length=64)] = None,
) -> Place:
    """Coordinates of a chosen suggestion."""
    if not place_id.replace("-", "").replace("_", "").isalnum() or len(place_id) > 300:
        raise AppError(422, "BAD_PLACE", "Unknown place")
    params = {"sessionToken": session} if session else None
    try:
        async with httpx.AsyncClient(timeout=TIMEOUT) as client:
            res = await client.get(
                f"{PLACES_URL}/places/{place_id}",
                params=params,
                headers={
                    "X-Goog-Api-Key": _key(),
                    "X-Goog-FieldMask": "id,displayName,formattedAddress,location",
                },
            )
    except httpx.HTTPError as exc:
        raise _failed(exc) from exc
    if res.status_code == 404:
        raise AppError(404, "NOT_FOUND", "Place not found")
    if res.status_code != 200:
        raise _failed()
    data = res.json()
    return Place(
        place_id=data.get("id"),
        name=data.get("displayName", {}).get("text", ""),
        address=data.get("formattedAddress", ""),
        lat=data["location"]["latitude"],
        lng=data["location"]["longitude"],
    )


@router.get("/reverse", response_model=Place)
@limiter.limit("60/minute")
async def reverse(
    request: Request,
    user: User,
    lat: Annotated[float, Query(ge=-90, le=90)],
    lng: Annotated[float, Query(ge=-180, le=180)],
) -> Place:
    """Name of the spot the user pinned on the map."""
    if not _has_google():
        try:
            found = await osm.reverse(lat, lng)
        except osm.OsmError as exc:
            raise _failed(exc) from exc
        name = found["name"] if found else f"{lat:.5f}, {lng:.5f}"
        address = found["address"] if found else ""
        return Place(place_id=None, name=name, address=address, lat=lat, lng=lng)
    try:
        async with httpx.AsyncClient(timeout=TIMEOUT) as client:
            res = await client.get(
                GEOCODE_URL, params={"latlng": f"{lat},{lng}", "key": _key()}
            )
    except httpx.HTTPError as exc:
        raise _failed(exc) from exc
    if res.status_code != 200:
        raise _failed()
    results = res.json().get("results", [])
    if not results:
        return Place(place_id=None, name=f"{lat:.5f}, {lng:.5f}", address="", lat=lat, lng=lng)
    best = results[0]
    parts = best.get("address_components", [])
    short = next(
        (
            c["long_name"]
            for kind in ("point_of_interest", "route", "neighborhood", "sublocality", "locality")
            for c in parts
            if kind in c.get("types", [])
        ),
        best.get("formatted_address", ""),
    )
    return Place(
        place_id=best.get("place_id"),
        name=short,
        address=best.get("formatted_address", ""),
        lat=lat,
        lng=lng,
    )
