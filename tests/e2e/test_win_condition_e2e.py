"""
End-to-end tests for GAME-STORY-009: Win Condition.

Real Flask app wired to the real Identity and Game services on a temporary
SQLite database. No mocks; match state is set up through the real
MatchRepository.
"""

import sqlite3
from dataclasses import replace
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


def _pvp_match_on_alices_turn_with_bob(flask_client, conn, **bob_state):
    """alice creates a PvP match, bob joins, alice's turn starts; then bob's
    stored state is overridden with bob_state.

    Return (match_id, alice header, bob id).
    """
    _, alice_header = _login(flask_client, conn, "alice")
    match_id = flask_client.post(
        "/matches", json={"mode": "PvP"}, headers=alice_header
    ).get_json()["match_id"]
    bob_id, bob_header = _login(flask_client, conn, "bob")
    flask_client.post(f"/matches/{match_id}/join", headers=bob_header)
    repository = MatchRepository(conn)
    match = repository.load(match_id)
    players = tuple(
        replace(player, **bob_state) if player.player_id == bob_id else player
        for player in match.players
    )
    repository.save(replace(match, players=players))
    return match_id, alice_header, bob_id


# ---------------------------------------------------------------------------
# GAME-STORY-009-S1
# Given: a PvP match in PLAY phase where it is alice's turn;
#        bob has health=1 and an empty deck
# When:  alice submits POST /matches/{id}/end-turn
# Then:  200; bob has health=0 and the match status is FINISHED;
#        the events list contains BleedingOut followed by GameWon
# ---------------------------------------------------------------------------


def test_game_story_009_s1_given_bob_health_1_empty_deck_when_alice_ends_turn_then_bob_health_0_and_match_finished(  # noqa: E501
    client,
):
    # GIVEN
    flask_client, conn = client
    match_id, alice_header, bob_id = _pvp_match_on_alices_turn_with_bob(
        flask_client, conn, health=1, deck=()
    )

    # WHEN
    response = flask_client.post(f"/matches/{match_id}/end-turn", headers=alice_header)

    # THEN
    assert response.status_code == 200
    body = response.get_json()
    bob_view = next(p for p in body["players"] if p["player_id"] == bob_id)
    assert bob_view["health"] == 0
    assert body["status"] == "FINISHED"
    event_types = [event["type"] for event in body["events"]]
    assert event_types[event_types.index("BleedingOut") + 1] == "GameWon"


# ---------------------------------------------------------------------------
# GAME-STORY-009-S2
# Given: a match with status=FINISHED
# When:  a participant submits POST /matches/{id}/end-turn
# Then:  409 Conflict with error code MATCH_FINISHED;
#        the stored match state is unchanged
# ---------------------------------------------------------------------------


def test_game_story_009_s2_given_finished_match_when_participant_ends_turn_then_409_match_finished_and_state_unchanged(  # noqa: E501
    client,
):
    # GIVEN
    flask_client, conn = client
    match_id, alice_header, _ = _pvp_match_on_alices_turn_with_bob(flask_client, conn)
    repository = MatchRepository(conn)
    repository.save(replace(repository.load(match_id), status="FINISHED"))
    stored_before = repository.load(match_id)

    # WHEN
    response = flask_client.post(f"/matches/{match_id}/end-turn", headers=alice_header)

    # THEN
    assert response.status_code == 409
    assert response.get_json()["error"]["code"] == "MATCH_FINISHED"
    assert repository.load(match_id) == stored_before
