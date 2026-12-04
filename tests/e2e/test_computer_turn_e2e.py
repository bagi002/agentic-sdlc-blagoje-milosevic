"""
End-to-end tests for GAME-STORY-010: Computer Opponent Turn (PvC).

Real Flask app wired to the real Identity and Game services on a temporary
SQLite database. No mocks; match state is set up through the real
MatchRepository.
"""

import sqlite3
from dataclasses import replace
from operator import itemgetter

import pytest

from game.match import COMPUTER_ID, Card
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


def _cards(*costs):
    return tuple(Card(mana_cost=cost) for cost in costs)


def _pvc_match_on_alices_turn(flask_client, conn, alice_state, computer_state):
    """alice creates a PvC match (her turn starts in PLAY phase); then the
    stored states of alice and the computer are overridden.

    Return (match_id, alice header, alice id, alice's stored state).
    """
    alice_id, alice_header = _login(flask_client, conn, "alice")
    match_id = flask_client.post(
        "/matches", json={"mode": "PvC"}, headers=alice_header
    ).get_json()["match_id"]
    repository = MatchRepository(conn)
    match = repository.load(match_id)
    alice, computer = match.players
    alice = replace(alice, **alice_state)
    repository.save(
        replace(match, players=(alice, replace(computer, **computer_state)))
    )
    return match_id, alice_header, alice_id, alice


def _view(body, player_id):
    return next(p for p in body["players"] if p["player_id"] == player_id)


# ---------------------------------------------------------------------------
# GAME-STORY-010-S1
# Given: a PvC match in PLAY phase where it is alice's turn, alice health=30;
#        the computer has mana_slots=4, mana=2, hand costs [4, 3, 1], top deck card 2
# When:  alice submits POST /matches/{id}/end-turn
# Then:  200; alice health=25; computer hand costs [3, 2];
#        alice active in PLAY phase with mana_slots increased by 1
# ---------------------------------------------------------------------------


def test_game_story_010_s1_given_computer_slots_4_hand_4_3_1_deck_2_when_alice_ends_turn_then_alice_health_25_computer_hand_3_2_and_alice_active(  # noqa: E501
    client,
):
    # GIVEN
    flask_client, conn = client
    match_id, alice_header, alice_id, alice = _pvc_match_on_alices_turn(
        flask_client,
        conn,
        {"health": 30},
        {
            "mana_slots": 4,
            "mana": 2,
            "hand": _cards(4, 3, 1),
            "deck": _cards(2, 5),
        },
    )

    # WHEN
    response = flask_client.post(f"/matches/{match_id}/end-turn", headers=alice_header)

    # THEN
    assert response.status_code == 200
    body = response.get_json()
    alice_view = _view(body, alice_id)
    assert alice_view["health"] == 25
    computer = MatchRepository(conn).load(match_id).players[1]
    assert computer.player_id == COMPUTER_ID
    assert [card.mana_cost for card in computer.hand] == [3, 2]
    assert body["active_player_id"] == alice_id
    assert body["phase"] == "PLAY"
    assert alice_view["mana_slots"] == alice.mana_slots + 1


# ---------------------------------------------------------------------------
# GAME-STORY-010-S2
# Given: a PvC match where it is alice's turn;
#        the computer has health=1, an empty deck and cards in hand
# When:  alice submits POST /matches/{id}/end-turn
# Then:  match status FINISHED; events contain GameWon and no CardPlayed
# ---------------------------------------------------------------------------


def test_game_story_010_s2_given_computer_health_1_empty_deck_cards_in_hand_when_alice_ends_turn_then_finished_with_game_won_and_no_card_played(  # noqa: E501
    client,
):
    # GIVEN
    flask_client, conn = client
    match_id, alice_header, _, _ = _pvc_match_on_alices_turn(
        flask_client,
        conn,
        {},
        {"health": 1, "mana_slots": 4, "deck": (), "hand": _cards(1, 2)},
    )

    # WHEN
    response = flask_client.post(f"/matches/{match_id}/end-turn", headers=alice_header)

    # THEN
    body = response.get_json()
    assert body["status"] == "FINISHED"
    event_types = [event["type"] for event in body["events"]]
    assert "GameWon" in event_types
    assert "CardPlayed" not in event_types


# ---------------------------------------------------------------------------
# GAME-STORY-010-S3
# Given: a PvC match where it is alice's turn; alice has health=3 and 4 cards
#        in hand; after its start of turn the computer can afford a 3-cost card
# When:  alice submits POST /matches/{id}/end-turn
# Then:  match status FINISHED and alice health <= 0;
#        alice still has 4 cards in hand (her start of turn did not run)
# ---------------------------------------------------------------------------


def test_game_story_010_s3_given_alice_health_3_with_4_cards_and_computer_affords_3_when_alice_ends_turn_then_finished_and_alice_keeps_4_cards(  # noqa: E501
    client,
):
    # GIVEN
    flask_client, conn = client
    match_id, alice_header, alice_id, _ = _pvc_match_on_alices_turn(
        flask_client,
        conn,
        {"health": 3, "hand": _cards(1, 1, 2, 2)},
        {"mana_slots": 2, "hand": _cards(3), "deck": _cards(5)},
    )

    # WHEN
    response = flask_client.post(f"/matches/{match_id}/end-turn", headers=alice_header)

    # THEN
    body = response.get_json()
    alice_view = _view(body, alice_id)
    assert body["status"] == "FINISHED"
    assert alice_view["health"] <= 0
    assert alice_view["hand_size"] == 4
