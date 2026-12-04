"""
End-to-end tests for GAME-STORY-005: End a Turn & Advance Active Player.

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


def _pvp_match_on_alices_turn(flask_client, conn):
    """alice creates a PvP match and bob joins; alice's first turn starts.

    Return (match_id, alice header, bob id, bob header).
    """
    _, alice_header = _login(flask_client, conn, "alice")
    match_id = flask_client.post(
        "/matches", json={"mode": "PvP"}, headers=alice_header
    ).get_json()["match_id"]
    bob_id, bob_header = _login(flask_client, conn, "bob")
    flask_client.post(f"/matches/{match_id}/join", headers=bob_header)
    return match_id, alice_header, bob_id, bob_header


# ---------------------------------------------------------------------------
# GAME-STORY-005-S1
# Given: a PvP match of alice and bob is ACTIVE in PLAY phase on alice's turn;
#        bob has mana_slots=0, mana=0 and 3 cards in hand
# When:  alice submits POST /matches/{id}/end-turn
# Then:  200; bob is active in PLAY phase with mana_slots=1, mana=1 and
#        hand_size=4; the events list contains TurnEnded
# ---------------------------------------------------------------------------


def test_game_story_005_s1_given_alice_turn_and_bob_fresh_when_alice_ends_turn_then_bob_active_with_mana_1_and_4_cards(  # noqa: E501
    client,
):
    # GIVEN
    flask_client, conn = client
    match_id, alice_header, bob_id, _ = _pvp_match_on_alices_turn(flask_client, conn)
    bob = next(
        p for p in MatchRepository(conn).load(match_id).players if p.player_id == bob_id
    )
    assert (bob.mana_slots, bob.mana, len(bob.hand)) == (0, 0, 3)

    # WHEN
    response = flask_client.post(f"/matches/{match_id}/end-turn", headers=alice_header)

    # THEN
    assert response.status_code == 200
    body = response.get_json()
    assert body["active_player_id"] == bob_id
    assert body["phase"] == "PLAY"
    bob_view = next(p for p in body["players"] if p["player_id"] == bob_id)
    assert bob_view["mana_slots"] == 1
    assert bob_view["mana"] == 1
    assert bob_view["hand_size"] == 4
    assert "TurnEnded" in [event["type"] for event in body["events"]]


# ---------------------------------------------------------------------------
# GAME-STORY-005-S2
# Given: a PvP match is ACTIVE in PLAY phase and it is alice's turn
# When:  bob submits POST /matches/{id}/end-turn with his valid JWT
# Then:  403 NOT_YOUR_TURN; the match state is unchanged
# ---------------------------------------------------------------------------


def test_game_story_005_s2_given_alice_turn_when_bob_ends_turn_then_403_not_your_turn_and_state_unchanged(  # noqa: E501
    client,
):
    # GIVEN
    flask_client, conn = client
    match_id, _, _, bob_header = _pvp_match_on_alices_turn(flask_client, conn)
    state_before = conn.execute(
        "SELECT state FROM matches WHERE match_id = ?", (match_id,)
    ).fetchone()[0]

    # WHEN
    response = flask_client.post(f"/matches/{match_id}/end-turn", headers=bob_header)

    # THEN
    assert response.status_code == 403
    assert response.get_json()["error"]["code"] == "NOT_YOUR_TURN"
    state_after = conn.execute(
        "SELECT state FROM matches WHERE match_id = ?", (match_id,)
    ).fetchone()[0]
    assert state_after == state_before
