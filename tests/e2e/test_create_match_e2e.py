"""
End-to-end tests for GAME-STORY-001: Create a Match.

Real Flask app wired to the real Identity and Game services on a temporary
SQLite database. No mocks.
"""

import sqlite3
from operator import itemgetter

import pytest

from game.match_blueprint import register_match_blueprint
from game.match_repository import MatchRepository
from game.match_service import MatchService
from game.migrations import run_migrations as run_game_migrations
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
    run_game_migrations(conn)
    token_svc = TokenService(secret=_JWT_SECRET)
    auth_service = AuthService(PlayerRepository(conn), token_service=token_svc)
    app = create_app(auth_service=auth_service, token_service=token_svc)
    register_match_blueprint(
        app, MatchService(MatchRepository(conn), choose_starter=itemgetter(0))
    )
    app.config["TESTING"] = True
    with app.test_client() as c:
        yield c, conn
    conn.close()


def _login_alice(flask_client, conn):
    """Register and log in alice; return (player_id, token)."""
    credentials = {
        "username": "alice",
        "password": "Secret123",  # pragma: allowlist secret
    }
    flask_client.post("/auth/register", json=credentials)
    token = flask_client.post("/auth/login", json=credentials).get_json()["token"]
    alice_id = conn.execute(
        "SELECT player_id FROM players WHERE username = 'alice'"
    ).fetchone()[0]
    return alice_id, token


# ---------------------------------------------------------------------------
# GAME-STORY-001-S1
# Given: alice is logged in and holds a valid JWT
# When:  POST /matches {"mode": "PvC"} with Authorization: Bearer <token>
# Then:  201; match_id, mode PvC, status ACTIVE; alice and the computer are
#        participants; both health 30; computer hand_size 3
# ---------------------------------------------------------------------------


def test_game_story_001_s1_given_alice_logged_in_when_post_matches_pvc_then_201_pvc_match(  # noqa: E501
    client,
):
    # GIVEN
    flask_client, conn = client
    alice_id, token = _login_alice(flask_client, conn)

    # WHEN
    response = flask_client.post(
        "/matches",
        json={"mode": "PvC"},
        headers={"Authorization": f"Bearer {token}"},
    )

    # THEN
    assert response.status_code == 201
    body = response.get_json()
    assert body["match_id"]
    assert body["mode"] == "PvC"
    assert body["status"] == "ACTIVE"
    alice, computer = body["players"]
    assert alice["player_id"] == alice_id
    assert computer["player_id"] == "computer"
    assert alice["health"] == 30
    assert computer["health"] == 30
    assert computer["hand_size"] == 3


# ---------------------------------------------------------------------------
# GAME-STORY-001-S2
# Given: alice is logged in and holds a valid JWT
# When:  POST /matches {"mode": "PvP"} with Authorization: Bearer <token>
# Then:  201; match_id, mode PvP, status ACTIVE; second participant is null
# ---------------------------------------------------------------------------


def test_game_story_001_s2_given_alice_logged_in_when_post_matches_pvp_then_201_waiting_for_opponent(  # noqa: E501
    client,
):
    # GIVEN
    flask_client, conn = client
    _alice_id, token = _login_alice(flask_client, conn)

    # WHEN
    response = flask_client.post(
        "/matches",
        json={"mode": "PvP"},
        headers={"Authorization": f"Bearer {token}"},
    )

    # THEN
    assert response.status_code == 201
    body = response.get_json()
    assert body["match_id"]
    assert body["mode"] == "PvP"
    assert body["status"] == "ACTIVE"
    assert body["players"][1]["player_id"] is None


# ---------------------------------------------------------------------------
# GAME-STORY-001-S3
# Given: the client holds no token
# When:  POST /matches {"mode": "PvC"} without an Authorization header
# Then:  401; the matches table contains no new row
# ---------------------------------------------------------------------------


def test_game_story_001_s3_given_no_token_when_post_matches_then_401_and_no_row(
    client,
):
    # GIVEN
    flask_client, conn = client
    rows_before = conn.execute("SELECT COUNT(*) FROM matches").fetchone()[0]

    # WHEN
    response = flask_client.post("/matches", json={"mode": "PvC"})

    # THEN
    assert response.status_code == 401
    rows_after = conn.execute("SELECT COUNT(*) FROM matches").fetchone()[0]
    assert rows_after == rows_before
