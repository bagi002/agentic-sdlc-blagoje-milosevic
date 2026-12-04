"""
End-to-end tests for GAME-STORY-008: Dud.

Real Flask app wired to the real Identity and Game services on a temporary
SQLite database. No mocks. The scenario's starting mana and hand are arranged
by writing the match through the real MatchRepository on the same database.
"""

import sqlite3
from dataclasses import replace
from operator import itemgetter

import pytest

from game.match import Card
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


def _pvc_match_on_alices_turn(flask_client, conn, mana, hand_costs):
    """alice creates a PvC match; her stored mana and hand are then set.

    Return (match_id, alice id, alice header).
    """
    alice_id, alice_header = _login(flask_client, conn, "alice")
    match_id = flask_client.post(
        "/matches", json={"mode": "PvC"}, headers=alice_header
    ).get_json()["match_id"]
    repository = MatchRepository(conn)
    match = repository.load(match_id)
    active, opponent = match.players
    active = replace(
        active,
        mana_slots=mana,
        mana=mana,
        hand=tuple(Card(mana_cost=cost) for cost in hand_costs),
    )
    repository.save(replace(match, players=(active, opponent)))
    return match_id, alice_id, alice_header


# ---------------------------------------------------------------------------
# GAME-STORY-008-S1
# Given: alice's turn in PLAY phase, alice mana=3 and a mana_cost=0 card at
#        index 0; the opponent has health=30
# When:  alice submits POST /matches/{id}/cards { "card_index": 0 }
# Then:  200; alice mana 3 and the card removed from her hand; opponent
#        health 30; events contain CardPlayed and no PlayerDamaged
# ---------------------------------------------------------------------------


def test_game_story_008_s1_given_alice_mana_3_when_plays_card_costing_0_then_mana_3_opponent_health_30_and_no_player_damaged(  # noqa: E501
    client,
):
    # GIVEN
    flask_client, conn = client
    match_id, alice_id, alice_header = _pvc_match_on_alices_turn(
        flask_client, conn, mana=3, hand_costs=(0, 4)
    )

    # WHEN
    response = flask_client.post(
        f"/matches/{match_id}/cards", json={"card_index": 0}, headers=alice_header
    )

    # THEN
    assert response.status_code == 200
    body = response.get_json()
    alice = next(p for p in body["players"] if p["player_id"] == alice_id)
    computer = next(p for p in body["players"] if p["player_id"] != alice_id)
    assert alice["mana"] == 3
    assert alice["hand_size"] == 1
    assert computer["health"] == 30
    event_types = [event["type"] for event in body["events"]]
    assert "CardPlayed" in event_types
    assert "PlayerDamaged" not in event_types


# ---------------------------------------------------------------------------
# GAME-STORY-008-S2
# Given: alice's turn in PLAY phase, alice mana=0 and a mana_cost=0 card at
#        index 0
# When:  alice submits POST /matches/{id}/cards { "card_index": 0 }
# Then:  200 and alice mana 0
# ---------------------------------------------------------------------------


def test_game_story_008_s2_given_alice_mana_0_when_plays_card_costing_0_then_200_and_mana_0(  # noqa: E501
    client,
):
    # GIVEN
    flask_client, conn = client
    match_id, alice_id, alice_header = _pvc_match_on_alices_turn(
        flask_client, conn, mana=0, hand_costs=(0,)
    )

    # WHEN
    response = flask_client.post(
        f"/matches/{match_id}/cards", json={"card_index": 0}, headers=alice_header
    )

    # THEN
    assert response.status_code == 200
    alice = next(
        p for p in response.get_json()["players"] if p["player_id"] == alice_id
    )
    assert alice["mana"] == 0
