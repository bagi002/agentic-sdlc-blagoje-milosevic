"""
End-to-end tests for GAME-STORY-011: View Match State.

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
# GAME-STORY-011-S1
# Given: an ACTIVE match between alice and bob where bob holds 3 cards
# When:  alice submits GET /matches/{id} with her valid JWT
# Then:  200; the body contains alice's hand card mana costs, mana, mana_slots
#        and health; bob's health and hand_size=3 and no bob hand card values
# ---------------------------------------------------------------------------


def test_game_story_011_s1_given_active_match_and_bob_holds_3_cards_when_alice_gets_match_then_own_hand_and_only_bobs_hand_size(  # noqa: E501
    client,
):
    # GIVEN
    flask_client, conn = client
    match_id, alice_header, bob_id, _ = _pvp_match_on_alices_turn(flask_client, conn)
    alice, bob = MatchRepository(conn).load(match_id).players
    assert len(bob.hand) == 3

    # WHEN
    response = flask_client.get(f"/matches/{match_id}", headers=alice_header)

    # THEN
    assert response.status_code == 200
    body = response.get_json()
    alice_view = next(p for p in body["players"] if p["player_id"] == alice.player_id)
    assert [card["mana_cost"] for card in alice_view["hand"]] == [
        card.mana_cost for card in alice.hand
    ]
    assert alice_view["mana"] == alice.mana
    assert alice_view["mana_slots"] == alice.mana_slots
    assert alice_view["health"] == alice.health
    bob_view = next(p for p in body["players"] if p["player_id"] == bob_id)
    assert bob_view["health"] == bob.health
    assert bob_view["hand_size"] == 3
    assert "hand" not in bob_view


# ---------------------------------------------------------------------------
# GAME-STORY-011-S2
# Given: a match between alice and bob
# When:  charlie submits GET /matches/{id} with his valid JWT
# Then:  403 Forbidden
# ---------------------------------------------------------------------------


def test_game_story_011_s2_given_match_of_alice_and_bob_when_charlie_gets_match_then_403(  # noqa: E501
    client,
):
    # GIVEN
    flask_client, conn = client
    match_id, _, _, _ = _pvp_match_on_alices_turn(flask_client, conn)
    _, charlie_header = _login(flask_client, conn, "charlie")

    # WHEN
    response = flask_client.get(f"/matches/{match_id}", headers=charlie_header)

    # THEN
    assert response.status_code == 403


# ---------------------------------------------------------------------------
# GAME-STORY-011-S3
# Given: a PvP match in PLAY phase where it is alice's turn
# When:  bob submits GET /matches/{id}
# Then:  200 and the active player is alice
# ---------------------------------------------------------------------------


def test_game_story_011_s3_given_pvp_match_on_alices_turn_when_bob_gets_match_then_200_and_alice_active(  # noqa: E501
    client,
):
    # GIVEN
    flask_client, conn = client
    match_id, _, _, bob_header = _pvp_match_on_alices_turn(flask_client, conn)
    alice_id = conn.execute(
        "SELECT player_id FROM players WHERE username = 'alice'"
    ).fetchone()[0]

    # WHEN
    response = flask_client.get(f"/matches/{match_id}", headers=bob_header)

    # THEN
    assert response.status_code == 200
    assert response.get_json()["phase"] == "PLAY"
    assert response.get_json()["active_player_id"] == alice_id
