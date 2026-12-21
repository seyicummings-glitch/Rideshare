from fastapi import APIRouter

from app.api.v1.routes import (
    admin,
    auth,
    bookings,
    driver,
    face,
    internal,
    maps,
    me,
    messages,
    places,
    ratings,
    requests,
    rides,
)

api_router = APIRouter(prefix="/api/v1")
api_router.include_router(auth.router)
api_router.include_router(me.router)
api_router.include_router(face.router)
api_router.include_router(driver.router)
api_router.include_router(rides.router)
api_router.include_router(bookings.router)
api_router.include_router(requests.router)
api_router.include_router(ratings.router)
api_router.include_router(messages.router)
api_router.include_router(places.router)
api_router.include_router(maps.router)
api_router.include_router(admin.router)
api_router.include_router(internal.router)
