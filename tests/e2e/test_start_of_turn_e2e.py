"""
End-to-end tests for GAME-STORY-003: Start-of-Turn Phase.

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
_PASSWORD = "Secret123"  # pragma: allowlist secret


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


def _login(flask_client, conn, username):
    """Register and log in username; return (player_id, auth header)."""
    credentials = {"username": username, "password": _PASSWORD}
    flask_client.post("/auth/register", json=credentials)
    token = flask_client.post("/auth/login", json=credentials).get_json()["token"]
    player_id = conn.execute(
        "SELECT player_id FROM players WHERE username = ?", (username,)
    ).fetchone()[0]
    return player_id, {"Authorization": f"Bearer {token}"}


def _player(body, player_id):
    return next(p for p in body["players"] if p["player_id"] == player_id)


# ---------------------------------------------------------------------------
# GAME-STORY-003-S1
# Given: alice is logged in
# When:  alice submits POST /matches { "mode": "PvC" }
# Then:  phase PLAY with alice active; alice has mana_slots 1, mana 1,
#        hand_size 4, deck_size 16
# ---------------------------------------------------------------------------


def test_game_story_003_s1_given_alice_logged_in_when_creates_pvc_match_then_play_phase_and_first_turn_started(  # noqa: E501
    client,
):
    # GIVEN
    flask_client, conn = client
    alice_id, alice_header = _login(flask_client, conn, "alice")

    # WHEN
    response = flask_client.post("/matches", json={"mode": "PvC"}, headers=alice_header)

    # THEN
    body = response.get_json()
    assert body["phase"] == "PLAY"
    assert body["active_player_id"] == alice_id
    alice = _player(body, alice_id)
    assert alice["mana_slots"] == 1
    assert alice["mana"] == 1
    assert alice["hand_size"] == 4
    assert alice["deck_size"] == 16


# ---------------------------------------------------------------------------
# GAME-STORY-003-S2
# Given: alice created a PvP match m-1 (phase AWAITING_START)
# When:  bob submits POST /matches/m-1/join
# Then:  phase PLAY with alice active; alice has mana_slots 1, mana 1,
#        hand_size 4; bob has mana_slots 0, mana 0, hand_size 3
# ---------------------------------------------------------------------------


def test_game_story_003_s2_given_pvp_match_awaiting_start_when_bob_joins_then_play_phase_and_alice_first_turn_started(  # noqa: E501
    client,
):
    # GIVEN
    flask_client, conn = client
    alice_id, alice_header = _login(flask_client, conn, "alice")
    created = flask_client.post(
        "/matches", json={"mode": "PvP"}, headers=alice_header
    ).get_json()
    assert created["phase"] == "AWAITING_START"
    bob_id, bob_header = _login(flask_client, conn, "bob")

    # WHEN
    response = flask_client.post(
        f"/matches/{created['match_id']}/join", headers=bob_header
    )

    # THEN
    body = response.get_json()
    assert body["phase"] == "PLAY"
    assert body["active_player_id"] == alice_id
    alice = _player(body, alice_id)
    assert alice["mana_slots"] == 1
    assert alice["mana"] == 1
    assert alice["hand_size"] == 4
    bob = _player(body, bob_id)
    assert bob["mana_slots"] == 0
    assert bob["mana"] == 0
    assert bob["hand_size"] == 3
