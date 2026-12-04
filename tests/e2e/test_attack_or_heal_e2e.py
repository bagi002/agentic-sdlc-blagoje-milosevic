"""
End-to-end tests for GAME-STORY-019: Attack or Heal.

Real Flask app wired to the real Identity and Game services on a temporary
SQLite database. No mocks. Starting states are arranged by writing the match
through the real MatchRepository on the same database.
"""

import sqlite3
from dataclasses import replace
from operator import itemgetter

import pytest

from game.match import Card, new_match, seat_second_player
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
    conn = sqlite3.connect(str(tmp_path / "tcg.db"), check_same_thread=False)
    run_migrations(conn)
    run_game_migrations(conn)
    token_svc = TokenService(secret=_JWT_SECRET)
    auth_service = AuthService(PlayerRepository(conn), token_service=token_svc)
    app = create_app(auth_service=auth_service, token_service=token_svc)
    match_service = MatchService(
        MatchRepository(conn), shuffle=lambda deck: None, choose_starter=itemgetter(1)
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
# GAME-STORY-019-S1
# Given: alice's turn in a PvP match with bob; alice has 20 health, 5 mana and
#        a 4-mana card at index 0; bob has 30 health
# When:  alice submits POST /matches/{id}/cards
#        { "card_index": 0, "target": "self" }
# Then:  200; alice has 24 health and 1 mana; bob still has 30 health
# ---------------------------------------------------------------------------


def test_game_story_019_s1_given_alice_health_20_when_plays_4_mana_card_on_self_then_health_24_and_bob_30(  # noqa: E501
    client,
):
    # GIVEN
    flask_client, conn = client
    alice_id, alice_header = _login(flask_client, conn, "alice")
    bob_id, _ = _login(flask_client, conn, "bob")
    match = seat_second_player(new_match(alice_id, "PvP"), bob_id)
    alice, bob = match.players
    alice = replace(alice, health=20, mana_slots=5, mana=5, hand=(Card(4),))
    MatchRepository(conn).save(replace(match, phase="PLAY", players=(alice, bob)))

    # WHEN
    response = flask_client.post(
        f"/matches/{match.match_id}/cards",
        json={"card_index": 0, "target": "self"},
        headers=alice_header,
    )

    # THEN
    assert response.status_code == 200
    alice_view, bob_view = response.get_json()["players"]
    assert (alice_view["health"], alice_view["mana"]) == (24, 1)
    assert bob_view["health"] == 30


# ---------------------------------------------------------------------------
# GAME-STORY-019-S2
# Given: the app runs with choose_starter=itemgetter(1) and no shuffle;
#        alice's PvC match m-1 is FINISHED
# When:  alice submits POST /matches/m-1/rematch
# Then:  201; alice is the active player in PLAY phase and has 29 health (the
#        computer has already played its 1-mana card)
# ---------------------------------------------------------------------------


def test_game_story_019_s2_given_computer_starts_when_alice_requests_rematch_then_201_and_alice_active_with_29_health(  # noqa: E501
    client,
):
    # GIVEN
    flask_client, conn = client
    alice_id, alice_header = _login(flask_client, conn, "alice")
    finished = replace(
        new_match(alice_id, "PvC"),
        match_id="m-1",
        status="FINISHED",
        winner_id=alice_id,
    )
    MatchRepository(conn).save(finished)

    # WHEN
    response = flask_client.post("/matches/m-1/rematch", headers=alice_header)

    # THEN
    assert response.status_code == 201
    body = response.get_json()
    assert (body["active_player_id"], body["phase"]) == (alice_id, "PLAY")
    assert body["players"][0]["health"] == 29
