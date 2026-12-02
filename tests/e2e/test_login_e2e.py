"""
End-to-end tests for IDENTITY-STORY-002: Player Login & JWT Issuance.

Real Flask app wired to the real AuthService, PlayerRepository, and TokenService
on a temporary SQLite database.  No mocks.
"""

import sqlite3

import jwt
import pytest

from identity.auth_blueprint import create_app
from identity.auth_service import AuthService
from identity.migrations import run_migrations
from identity.player_repository import PlayerRepository
from identity.token_service import TokenService

_JWT_SECRET = "e2e-test-secret"  # pragma: allowlist secret


@pytest.fixture()
def client(tmp_path):
    db_path = tmp_path / "tcg.db"
    conn = sqlite3.connect(str(db_path), check_same_thread=False)
    run_migrations(conn)
    repo = PlayerRepository(conn)
    token_svc = TokenService(secret=_JWT_SECRET)
    auth_service = AuthService(repo, token_service=token_svc)
    app = create_app(auth_service=auth_service)
    app.config["TESTING"] = True
    with app.test_client() as c:
        yield c, conn
    conn.close()


def _register_alice(flask_client):
    flask_client.post(
        "/auth/register",
        json={"username": "alice", "password": "Secret123"},  # pragma: allowlist secret
    )


# ---------------------------------------------------------------------------
# IDENTITY-STORY-002-S1
# Given: a player account for alice exists
# When:  POST /auth/login with correct credentials
# Then:  200; body {"token": "<jwt>"}; JWT has sub=alice's player_id; exp ~24h
# ---------------------------------------------------------------------------


def test_identity_story_002_s1_given_alice_registered_when_login_then_200_jwt(client):
    # GIVEN
    flask_client, conn = client
    _register_alice(flask_client)
    alice_id = conn.execute(
        "SELECT player_id FROM players WHERE username = 'alice'"
    ).fetchone()[0]

    # WHEN
    response = flask_client.post(
        "/auth/login",
        json={"username": "alice", "password": "Secret123"},  # pragma: allowlist secret
    )

    # THEN
    assert response.status_code == 200
    body = response.get_json()
    assert "token" in body

    token = body["token"]
    payload = jwt.decode(token, _JWT_SECRET, algorithms=["HS256"])

    # sub equals alice's player_id
    assert payload["sub"] == alice_id

    # exp is approximately 24 hours after iat
    expected_exp = payload["iat"] + 24 * 3600
    assert abs(payload["exp"] - expected_exp) <= 5

    # no plain-text password in response
    assert "Secret123" not in str(body)  # pragma: allowlist secret


# ---------------------------------------------------------------------------
# IDENTITY-STORY-002-S2
# Given: a player account for alice exists
# When:  POST /auth/login with wrong password
# Then:  401; body {"error": {"code": "INVALID_CREDENTIALS"}}; no token
# ---------------------------------------------------------------------------


def test_identity_story_002_s2_given_alice_registered_when_wrong_password_then_401(
    client,
):
    # GIVEN
    flask_client, _conn = client
    _register_alice(flask_client)

    # WHEN
    response = flask_client.post(
        "/auth/login",
        json={"username": "alice", "password": "WrongPass"},  # pragma: allowlist secret
    )

    # THEN
    assert response.status_code == 401
    body = response.get_json()
    assert body["error"]["code"] == "INVALID_CREDENTIALS"
    assert "token" not in body


# ---------------------------------------------------------------------------
# IDENTITY-STORY-002-S3
# Given: no account for "unknown_user"
# When:  POST /auth/login with that username
# Then:  401; identical structure to S2 (no username enumeration)
# ---------------------------------------------------------------------------


def test_identity_story_002_s3_given_unknown_user_when_login_then_401_same_structure(
    client,
):
    # GIVEN
    flask_client, _conn = client
    # no registration — unknown_user does not exist

    # WHEN
    response = flask_client.post(
        "/auth/login",
        json={
            "username": "unknown_user",
            "password": "anything",  # pragma: allowlist secret
        },
    )

    # THEN
    assert response.status_code == 401
    body = response.get_json()
    # identical structure to S2 — no enumeration of valid usernames
    assert body["error"]["code"] == "INVALID_CREDENTIALS"
    assert "token" not in body


# ---------------------------------------------------------------------------
# IDENTITY-STORY-002-S4
# Given: system running
# When:  POST /auth/login with no password field
# Then:  400; body names the missing "password" field
# ---------------------------------------------------------------------------


def test_identity_story_002_s4_given_no_password_when_login_then_400_names_password(
    client,
):
    # GIVEN
    flask_client, _conn = client

    # WHEN
    response = flask_client.post(
        "/auth/login",
        json={"username": "alice"},
    )

    # THEN
    assert response.status_code == 400
    body = response.get_json()
    assert "password" in str(body).lower()
