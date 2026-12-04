"""
End-to-end tests for GAME-STORY-004: Play a Card.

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


def _set_active_player(conn, match_id, mana, hand_costs):
    """Give the active player `mana` and a hand with the given card costs."""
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


def _stored_player(conn, match_id, player_id):
    match = MatchRepository(conn).load(match_id)
    return next(p for p in match.players if p.player_id == player_id)


def _event_types(response):
    return [event["type"] for event in response.get_json()["events"]]


# ---------------------------------------------------------------------------
# GAME-STORY-004-S1
# Given: an ACTIVE match in PLAY phase, alice's turn, alice mana=3 and a
#        mana_cost=2 card at index 0
# When:  alice submits POST /matches/{id}/cards { "card_index": 0 }
# Then:  200; alice mana 1; opponent health -2; card removed from alice's
#        hand; CardPlayed and PlayerDamaged events in the response
# ---------------------------------------------------------------------------


def test_game_story_004_s1_given_alice_turn_with_mana_3_when_plays_card_costing_2_then_mana_1_opponent_damaged_card_removed(  # noqa: E501
    client,
):
    # GIVEN
    flask_client, conn = client
    alice_id, alice_header = _login(flask_client, conn, "alice")
    match_id = flask_client.post(
        "/matches", json={"mode": "PvC"}, headers=alice_header
    ).get_json()["match_id"]
    _set_active_player(conn, match_id, mana=3, hand_costs=(2, 4, 0))

    # WHEN
    response = flask_client.post(
        f"/matches/{match_id}/cards", json={"card_index": 0}, headers=alice_header
    )

    # THEN
    assert response.status_code == 200
    body = response.get_json()
    alice = next(p for p in body["players"] if p["player_id"] == alice_id)
    computer = next(p for p in body["players"] if p["player_id"] != alice_id)
    assert alice["mana"] == 1
    assert computer["health"] == 28
    assert alice["hand_size"] == 2
    assert _stored_player(conn, match_id, alice_id).hand == (
        Card(mana_cost=4),
        Card(mana_cost=0),
    )
    assert _event_types(response) == ["CardPlayed", "PlayerDamaged"]


# ---------------------------------------------------------------------------
# GAME-STORY-004-S2
# Given: alice's turn in PLAY phase, alice mana=1 and a mana_cost=4 card at
#        index 0
# When:  alice submits POST /matches/{id}/cards { "card_index": 0 }
# Then:  422 INSUFFICIENT_MANA; mana and opponent health unchanged; the card
#        remains in alice's hand
# ---------------------------------------------------------------------------


def test_game_story_004_s2_given_alice_mana_1_when_plays_card_costing_4_then_422_and_state_unchanged(  # noqa: E501
    client,
):
    # GIVEN
    flask_client, conn = client
    alice_id, alice_header = _login(flask_client, conn, "alice")
    match_id = flask_client.post(
        "/matches", json={"mode": "PvC"}, headers=alice_header
    ).get_json()["match_id"]
    _set_active_player(conn, match_id, mana=1, hand_costs=(4, 0))

    # WHEN
    response = flask_client.post(
        f"/matches/{match_id}/cards", json={"card_index": 0}, headers=alice_header
    )

    # THEN
    assert response.status_code == 422
    assert response.get_json()["error"]["code"] == "INSUFFICIENT_MANA"
    alice = _stored_player(conn, match_id, alice_id)
    computer = next(
        p
        for p in MatchRepository(conn).load(match_id).players
        if p.player_id != alice_id
    )
    assert alice.mana == 1
    assert computer.health == 30
    assert alice.hand == (Card(mana_cost=4), Card(mana_cost=0))


# ---------------------------------------------------------------------------
# GAME-STORY-004-S3
# Given: an ACTIVE match in PLAY phase; it is alice's turn, not bob's
# When:  bob submits POST /matches/{id}/cards { "card_index": 0 } with his JWT
# Then:  403 Forbidden; the match state is unchanged
# ---------------------------------------------------------------------------


def test_game_story_004_s3_given_alice_turn_when_bob_plays_card_then_403_and_state_unchanged(  # noqa: E501
    client,
):
    # GIVEN
    flask_client, conn = client
    _, alice_header = _login(flask_client, conn, "alice")
    match_id = flask_client.post(
        "/matches", json={"mode": "PvP"}, headers=alice_header
    ).get_json()["match_id"]
    _, bob_header = _login(flask_client, conn, "bob")
    flask_client.post(f"/matches/{match_id}/join", headers=bob_header)
    state_before = conn.execute(
        "SELECT state FROM matches WHERE match_id = ?", (match_id,)
    ).fetchone()[0]

    # WHEN
    response = flask_client.post(
        f"/matches/{match_id}/cards", json={"card_index": 0}, headers=bob_header
    )

    # THEN
    assert response.status_code == 403
    state_after = conn.execute(
        "SELECT state FROM matches WHERE match_id = ?", (match_id,)
    ).fetchone()[0]
    assert state_after == state_before


# ---------------------------------------------------------------------------
# GAME-STORY-004-S4
# Given: alice's turn in PLAY phase, mana=5, a mana_cost=3 card at index 0
#        and a mana_cost=2 card at index 1
# When:  alice plays card_index 0, then card_index 0 again
# Then:  alice mana 0; opponent health down by 5 in total; each response has
#        its CardPlayed event
# ---------------------------------------------------------------------------


def test_game_story_004_s4_given_alice_mana_5_when_plays_cards_costing_3_then_2_then_mana_0_and_opponent_health_25(  # noqa: E501
    client,
):
    # GIVEN
    flask_client, conn = client
    alice_id, alice_header = _login(flask_client, conn, "alice")
    match_id = flask_client.post(
        "/matches", json={"mode": "PvC"}, headers=alice_header
    ).get_json()["match_id"]
    _set_active_player(conn, match_id, mana=5, hand_costs=(3, 2))
    cards_url = f"/matches/{match_id}/cards"

    # WHEN
    first = flask_client.post(cards_url, json={"card_index": 0}, headers=alice_header)
    second = flask_client.post(cards_url, json={"card_index": 0}, headers=alice_header)

    # THEN
    body = second.get_json()
    alice = next(p for p in body["players"] if p["player_id"] == alice_id)
    computer = next(p for p in body["players"] if p["player_id"] != alice_id)
    assert alice["mana"] == 0
    assert computer["health"] == 25
    assert "CardPlayed" in _event_types(first)
    assert "CardPlayed" in _event_types(second)
