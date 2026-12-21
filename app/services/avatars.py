"""Public links to profile photos."""

from app.core.config import get_settings

AVATAR_BUCKET = "avatars"


def avatar_url(path: str | None) -> str | None:
    if not path:
        return None
    return f"{get_settings().supabase_url}/storage/v1/object/public/{AVATAR_BUCKET}/{path}"
