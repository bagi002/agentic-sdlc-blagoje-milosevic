"""
End-to-end tests for IDENTITY-STORY-001: Player Registration.

Real Flask app wired to the real AuthService and PlayerRepository on a
temporary SQLite file.  No mocks.  Requests go through the Flask test client.
"""

import sqlite3

import bcrypt
import pytest

from identity.auth_blueprint import create_app
from identity.auth_service import AuthService
from identity.migrations import run_migrations
from identity.player_repository import PlayerRepository


@pytest.fixture()
def client(tmp_path):
    db_path = tmp_path / "tcg.db"
    conn = sqlite3.connect(str(db_path), check_same_thread=False)
    run_migrations(conn)
    repo = PlayerRepository(conn)
    auth_service = AuthService(repo)
    app = create_app(auth_service=auth_service)
    app.config["TESTING"] = True
    with app.test_client() as c:
        yield c, conn
    conn.close()


# ---------------------------------------------------------------------------
# IDENTITY-STORY-001-S1
# Given: system running, no account for "alice"
# When:  POST /auth/register with username=alice, password=Secret123
# Then:  201; a players row for alice exists; password is bcrypt hash; no token
# ---------------------------------------------------------------------------


def test_identity_story_001_s1_given_no_alice_when_register_then_201_hashed_no_token(
    client,
):
    # GIVEN
    flask_client, conn = client

    # WHEN
    response = flask_client.post(
        "/auth/register",
        json={
            "username": "alice",
            "password": "Secret123",  # pragma: allowlist secret
        },
    )

    # THEN — status 201
    assert response.status_code == 201

    # THEN — a Player row exists for alice
    row = conn.execute(
        "SELECT player_id, username, hashed_password "
        "FROM players WHERE username = 'alice'"
    ).fetchone()
    assert row is not None, "Expected a row for alice in the players table"
    _player_id, username, hashed_password = row
    assert username == "alice"

    # THEN — the stored password is a bcrypt hash, not the plain-text value
    assert hashed_password != "Secret123"  # pragma: allowlist secret
    assert bcrypt.checkpw(
        b"Secret123", hashed_password.encode()
    )  # pragma: allowlist secret

    # THEN — no JWT token returned in the response
    body = response.get_json()
    assert "token" not in body


# ---------------------------------------------------------------------------
# IDENTITY-STORY-001-S2
# Given: an account for "alice" already exists
# When:  second POST /auth/register with the same username
# Then:  409; body has USERNAME_TAKEN; exactly one row for alice
# ---------------------------------------------------------------------------


def test_identity_story_001_s2_given_alice_exists_when_register_again_then_409(
    client,
):
    # GIVEN — register alice first
    flask_client, conn = client
    flask_client.post(
        "/auth/register",
        json={
            "username": "alice",
            "password": "Secret123",  # pragma: allowlist secret
        },
    )

    # WHEN — try again with the same username
    response = flask_client.post(
        "/auth/register",
        json={
            "username": "alice",
            "password": "AnotherPass1",  # pragma: allowlist secret
        },
    )

    # THEN — 409 Conflict
    assert response.status_code == 409

    # THEN — body contains the USERNAME_TAKEN code
    body = response.get_json()
    assert body["error"]["code"] == "USERNAME_TAKEN"

    # THEN — still exactly one row for alice
    count = conn.execute(
        "SELECT COUNT(*) FROM players WHERE username = 'alice'"
    ).fetchone()[0]
    assert count == 1


# ---------------------------------------------------------------------------
# IDENTITY-STORY-001-S3
# Given: system running
# When:  POST /auth/register with username=alice but no password field
# Then:  400; body names the missing "password" field
# ---------------------------------------------------------------------------


def test_identity_story_001_s3_given_no_password_when_register_then_400_names_password(
    client,
):
    # GIVEN
    flask_client, _ = client

    # WHEN
    response = flask_client.post(
        "/auth/register",
        json={"username": "alice"},
    )

    # THEN — 400 Bad Request
    assert response.status_code == 400

    # THEN — body names the missing "password" field
    body = response.get_json()
    body_text = str(body).lower()
    assert "password" in body_text
