"""GAME-BE-001.1: require_auth decorator rejects missing, expired or invalid JWT."""

from unittest.mock import MagicMock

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
