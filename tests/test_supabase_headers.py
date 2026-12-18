from app.services.supabase_auth import _headers


def test_new_secret_key_is_not_sent_as_bearer() -> None:
    headers = _headers("sb_secret_abc")
    assert headers["apikey"] == "sb_secret_abc"
    assert "Authorization" not in headers


def test_user_token_is_sent_with_new_key() -> None:
    headers = _headers("sb_publishable_abc", "eyJuser.token.sig")
    assert headers["Authorization"] == "Bearer eyJuser.token.sig"
    assert headers["apikey"] == "sb_publishable_abc"


def test_legacy_jwt_key_still_works() -> None:
    headers = _headers("eyJlegacy.key.sig")
    assert headers["Authorization"] == "Bearer eyJlegacy.key.sig"
