"""Free map services built on OpenStreetMap, used when no Google key is set.

- Photon (photon.komoot.io): search while typing, and the address of a spot.
- OSRM (router.project-osrm.org): driving routes.

Both public servers are meant for light use and ask for a clear User-Agent.
Answers are cached for a while so the same question is not asked twice.
"""

import time
from typing import Any

import httpx

PHOTON_URL = "https://photon.komoot.io"
OSRM_URL = "https://router.project-osrm.org/route/v1/driving"
HEADERS = {"User-Agent": "RideShare-carpool-app/1.0 (server)"}
TIMEOUT = httpx.Timeout(8.0)
ATTRIBUTION = "© OpenStreetMap contributors"

_CACHE_SECONDS = 6 * 3600
_CACHE_MAX = 2000
_cache: dict[str, tuple[float, Any]] = {}


class OsmError(Exception):
    pass


async def _get_json(url: str, params: dict[str, Any]) -> Any:
    key = url + "?" + "&".join(f"{k}={v}" for k, v in sorted(params.items()))
    hit = _cache.get(key)
    if hit and hit[0] > time.monotonic():
        return hit[1]
    try:
        async with httpx.AsyncClient(timeout=TIMEOUT, headers=HEADERS) as client:
            res = await client.get(url, params=params)
    except httpx.HTTPError as exc:
        raise OsmError(str(exc)) from exc
    if res.status_code != 200:
        raise OsmError(f"status {res.status_code}")
    data = res.json()
    if len(_cache) >= _CACHE_MAX:
        _cache.clear()
    _cache[key] = (time.monotonic() + _CACHE_SECONDS, data)
    return data


def _names(props: dict[str, Any]) -> tuple[str, str]:
    """A short name and the rest of the address from a Photon result."""
    street = " ".join(p for p in (props.get("street"), props.get("housenumber")) if p)
    name = props.get("name") or street or props.get("district") or props.get("city") or ""
    rest = [
        street if street != name else None,
        props.get("district"),
        props.get("city") or props.get("county"),
    ]
    seen: list[str] = []
    for part in rest:
        if part and part != name and part not in seen:
            seen.append(part)
    return name, ", ".join(seen)


async def search(q: str, lat: float | None, lng: float | None) -> list[dict[str, Any]]:
    params: dict[str, Any] = {"q": q, "limit": 7}
    if lat is not None and lng is not None:
        params.update(lat=round(lat, 3), lon=round(lng, 3))
    data = await _get_json(f"{PHOTON_URL}/api/", params)
    out = []
    for f in data.get("features", []):
        lng_, lat_ = f["geometry"]["coordinates"][:2]
        props = f.get("properties", {})
        name, address = _names(props)
        if not name:
            continue
        out.append(
            {
                "place_id": f"osm:{props.get('osm_type', '')}{props.get('osm_id', '')}",
                "name": name,
                "address": address,
                "lat": lat_,
                "lng": lng_,
            }
        )
    return out


async def reverse(lat: float, lng: float) -> dict[str, Any] | None:
    data = await _get_json(
        f"{PHOTON_URL}/reverse", {"lat": round(lat, 5), "lon": round(lng, 5), "limit": 1}
    )
    features = data.get("features") or []
    if not features:
        return None
    name, address = _names(features[0].get("properties", {}))
    return {"name": name, "address": address} if name else None


async def route(
    from_lat: float, from_lng: float, to_lat: float, to_lng: float
) -> dict[str, Any] | None:
    """Distance (m), time (s) and the road path as an encoded polyline."""
    coords = f"{from_lng:.5f},{from_lat:.5f};{to_lng:.5f},{to_lat:.5f}"
    data = await _get_json(
        f"{OSRM_URL}/{coords}", {"overview": "full", "geometries": "polyline"}
    )
    routes = data.get("routes") or []
    if data.get("code") != "Ok" or not routes:
        return None
    best = routes[0]
    return {
        "distance_m": int(best["distance"]),
        "duration_s": int(best["duration"]),
        "polyline": best["geometry"],
    }
