"""
End-to-end tests for GAME-STORY-018: Random Cards and Waiting for the Opponent.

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
    """Yield (client, connection); every deck is reversed instead of random."""
    db_path = tmp_path / "tcg.db"
    conn = sqlite3.connect(str(db_path), check_same_thread=False)
    run_migrations(conn)
    run_game_migrations(conn)
    token_svc = TokenService(secret=_JWT_SECRET)
    auth_service = AuthService(PlayerRepository(conn), token_service=token_svc)
    app = create_app(auth_service=auth_service, token_service=token_svc)
    match_service = MatchService(
        MatchRepository(conn), shuffle=list.reverse, choose_starter=itemgetter(0)
    )
    register_match_blueprint(app, match_service)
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


# ---------------------------------------------------------------------------
# GAME-STORY-018-S1
# Given: the app runs with a shuffle that reverses each deck; alice is
#        registered and logged in and holds a valid JWT
# When:  alice submits POST /matches with { "mode": "PvC" }
# Then:  201; alice's hand has the mana costs 8, 7, 6, 6
# ---------------------------------------------------------------------------


def test_game_story_018_s1_given_reversing_shuffle_when_alice_creates_pvc_match_then_hand_is_top_of_shuffled_deck(  # noqa: E501
    client,
):
    # GIVEN
    flask_client, conn = client
    alice_id, alice_header = _login(flask_client, conn, "alice")

    # WHEN
    response = flask_client.post("/matches", json={"mode": "PvC"}, headers=alice_header)

    # THEN
    assert response.status_code == 201
    alice = next(
        p for p in response.get_json()["players"] if p["player_id"] == alice_id
    )
    assert [card["mana_cost"] for card in alice["hand"]] == [8, 7, 6, 6]


# ---------------------------------------------------------------------------
# GAME-STORY-018-S2
# Given: alice created a PvP match that nobody has joined; her
#        POST /matches/{id}/end-turn was rejected with 409 WAITING_FOR_OPPONENT
# When:  bob joins the match and alice ends her turn again
# Then:  200; bob is the active player (QS-C12)
# ---------------------------------------------------------------------------


def test_game_story_018_s2_given_end_turn_rejected_while_waiting_when_bob_joins_and_alice_ends_turn_then_bob_active(  # noqa: E501
    client,
):
    # GIVEN
    flask_client, conn = client
    _, alice_header = _login(flask_client, conn, "alice")
    bob_id, bob_header = _login(flask_client, conn, "bob")
    match_id = flask_client.post(
        "/matches", json={"mode": "PvP"}, headers=alice_header
    ).get_json()["match_id"]
    rejected = flask_client.post(f"/matches/{match_id}/end-turn", headers=alice_header)
    assert rejected.status_code == 409
    assert rejected.get_json()["error"]["code"] == "WAITING_FOR_OPPONENT"

    # WHEN
    flask_client.post(f"/matches/{match_id}/join", headers=bob_header)
    response = flask_client.post(f"/matches/{match_id}/end-turn", headers=alice_header)

    # THEN
    assert response.status_code == 200
    assert response.get_json()["active_player_id"] == bob_id
