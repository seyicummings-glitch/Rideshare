from slowapi import Limiter
from slowapi.util import get_remote_address

# Client IP comes from X-Forwarded-For because uvicorn runs with --proxy-headers.
limiter = Limiter(key_func=get_remote_address, default_limits=["120/minute"])
