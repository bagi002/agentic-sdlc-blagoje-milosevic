"""GAME-BE-001.1: require_auth decorator rejects missing, expired or invalid JWT."""

import time
from unittest.mock import MagicMock

import jwt
import pytest
from flask import jsonify

from identity.auth_blueprint import create_app, require_auth
from identity.token_service import TokenService

_JWT_SECRET = "require-auth-test-secret"  # pragma: allowlist secret


@pytest.fixture()
def protected():
    """Flask test client with one route protected by require_auth."""
    app = create_app(
        auth_service=MagicMock(), token_service=TokenService(secret=_JWT_SECRET)
    )
    app.config["TESTING"] = True
    calls = []

    @app.route("/protected")
    @require_auth
    def protected_route():
        calls.append(True)
        return jsonify({}), 200

    with app.test_client() as client:
        yield client, calls


def test_game_be_001_1_s1_given_protected_route_when_no_authorization_header_then_401(
    protected,
):
    # GIVEN
    client, calls = protected

    # WHEN
    response = client.get("/protected")

    # THEN
    assert response.status_code == 401
    assert response.get_json()["error"]["code"] == "UNAUTHORIZED"
    assert calls == []


def test_game_be_001_1_s2_given_expired_token_when_protected_route_called_then_401(
    protected,
):
    # GIVEN
    client, calls = protected
    now = int(time.time())
    expired_token = jwt.encode(
        {"sub": "alice-id", "iat": now - 7200, "exp": now - 3600},
        _JWT_SECRET,
        algorithm="HS256",
    )

    # WHEN
    response = client.get(
        "/protected", headers={"Authorization": f"Bearer {expired_token}"}
    )

    # THEN
    assert response.status_code == 401
    assert response.get_json()["error"]["code"] == "UNAUTHORIZED"
    assert calls == []


def test_game_be_001_1_s3_given_token_signed_with_other_secret_when_protected_route_called_then_401(  # noqa: E501
    protected,
):
    # GIVEN
    client, calls = protected
    now = int(time.time())
    forged_token = jwt.encode(
        {"sub": "alice-id", "iat": now, "exp": now + 3600},
        "some-other-secret",  # pragma: allowlist secret
        algorithm="HS256",
    )

    # WHEN
    response = client.get(
        "/protected", headers={"Authorization": f"Bearer {forged_token}"}
    )

    # THEN
    assert response.status_code == 401
    assert response.get_json()["error"]["code"] == "UNAUTHORIZED"
    assert calls == []
