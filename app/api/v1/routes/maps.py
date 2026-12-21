"""The Google map shown inside the app, and driving routes (Google or OpenStreetMap)."""

import json
from pathlib import Path
from typing import Annotated

import httpx
from fastapi import APIRouter, Depends, Query, Request
from fastapi.responses import HTMLResponse
from pydantic import BaseModel

from app.core.config import get_settings
from app.core.errors import AppError
from app.core.rate_limit import limiter
from app.core.security import CurrentUser, require_active_user
from app.services import osm

router = APIRouter(prefix="/maps", tags=["maps"])

User = Annotated[CurrentUser, Depends(require_active_user)]

ROUTES_URL = "https://routes.googleapis.com/directions/v2:computeRoutes"


def _browser_key() -> str | None:
    settings = get_settings()
    return settings.google_maps_browser_key or settings.google_maps_api_key


class MapConfig(BaseModel):
    google: bool


@router.get("/config", response_model=MapConfig)
async def map_config(user: User) -> MapConfig:
    """Whether the app can show the Google map."""
    return MapConfig(google=bool(_browser_key()))


# The page loaded by the app's web view. It only draws the map; the app sends it
# commands (move, show my position, draw a route) and gets the map centre back.
MAP_PAGE = (Path(__file__).resolve().parents[3] / "templates" / "map.html").read_text("utf-8")


@router.get("/embed", response_class=HTMLResponse, include_in_schema=False)
@limiter.limit("300/hour")
async def map_page(request: Request) -> HTMLResponse:
    key = _browser_key()
    if not key:
        return HTMLResponse("<h1>Map not set up</h1>", status_code=503)
    # json.dumps gives a safely quoted string; strip the quotes for the URL.
    html = MAP_PAGE.replace("__KEY__", json.dumps(key)[1:-1])
    return HTMLResponse(html, headers={"Cache-Control": "no-store"})


class RoutePoint(BaseModel):
    lat: float
    lng: float


class RouteResponse(BaseModel):
    distance_m: int
    duration_s: int
    points: list[RoutePoint]
    source: str = "google"
    attribution: str | None = None


def decode_polyline(encoded: str) -> list[tuple[float, float]]:
    """Google's encoded polyline format to (lat, lng) pairs."""
    points: list[tuple[float, float]] = []
    index = lat = lng = 0
    while index < len(encoded):
        for axis in (0, 1):
            shift = result = 0
            while True:
                byte = ord(encoded[index]) - 63
                index += 1
                result |= (byte & 0x1F) << shift
                shift += 5
                if byte < 0x20:
                    break
            delta = ~(result >> 1) if result & 1 else result >> 1
            if axis == 0:
                lat += delta
            else:
                lng += delta
        points.append((lat / 1e5, lng / 1e5))
    return points


@router.get("/route", response_model=RouteResponse)
@limiter.limit("120/hour")
async def driving_route(
    request: Request,
    user: User,
    from_lat: Annotated[float, Query(ge=-90, le=90)],
    from_lng: Annotated[float, Query(ge=-180, le=180)],
    to_lat: Annotated[float, Query(ge=-90, le=90)],
    to_lng: Annotated[float, Query(ge=-180, le=180)],
) -> RouteResponse:
    """The driving route between two points: the road path, distance and time."""
    key = get_settings().google_maps_api_key
    if not key:
        return await _osm_route(from_lat, from_lng, to_lat, to_lng)
    body = {
        "origin": {"location": {"latLng": {"latitude": from_lat, "longitude": from_lng}}},
        "destination": {"location": {"latLng": {"latitude": to_lat, "longitude": to_lng}}},
        "travelMode": "DRIVE",
    }
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(10.0)) as client:
            res = await client.post(
                ROUTES_URL,
                json=body,
                headers={
                    "X-Goog-Api-Key": key,
                    "X-Goog-FieldMask": "routes.distanceMeters,routes.duration,routes.polyline",
                },
            )
    except httpx.HTTPError as exc:
        raise AppError(502, "ROUTE_UNAVAILABLE", "Route is not available right now") from exc
    if res.status_code != 200:
        raise AppError(502, "ROUTE_UNAVAILABLE", "Route is not available right now")
    routes = res.json().get("routes") or []
    if not routes:
        raise AppError(404, "NO_ROUTE", "No driving route found")
    best = routes[0]
    points = decode_polyline(best.get("polyline", {}).get("encodedPolyline", ""))
    return RouteResponse(
        distance_m=int(best.get("distanceMeters", 0)),
        duration_s=int(str(best.get("duration", "0s")).rstrip("s") or 0),
        points=[RoutePoint(lat=a, lng=b) for a, b in points],
    )


async def _osm_route(
    from_lat: float, from_lng: float, to_lat: float, to_lng: float
) -> RouteResponse:
    try:
        found = await osm.route(from_lat, from_lng, to_lat, to_lng)
    except osm.OsmError as exc:
        raise AppError(502, "ROUTE_UNAVAILABLE", "Route is not available right now") from exc
    if found is None:
        raise AppError(404, "NO_ROUTE", "No driving route found")
    return RouteResponse(
        distance_m=found["distance_m"],
        duration_s=found["duration_s"],
        points=[RoutePoint(lat=a, lng=b) for a, b in decode_polyline(found["polyline"])],
        source="osm",
        attribution=osm.ATTRIBUTION,
    )
