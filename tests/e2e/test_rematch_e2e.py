"""
End-to-end tests for GAME-STORY-017: Rematch.

Real Flask app wired to the real Identity and Game services on a temporary
SQLite database. No mocks; finished matches are prepared through the real
MatchRepository, as in the GAME-STORY-014 E2E tests.
"""

import sqlite3
from dataclasses import replace

import pytest

from game.match import COMPUTER_ID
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
    register_match_blueprint(app, MatchService(MatchRepository(conn)))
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


def _finish(conn, match_id, winner_id):
    """Store the match as won by winner_id."""
    repository = MatchRepository(conn)
    match = repository.load(match_id)
    repository.save(replace(match, status="FINISHED", winner_id=winner_id))


def _players_by_id(match_view):
    return {player["player_id"]: player for player in match_view["players"]}


# ---------------------------------------------------------------------------
# GAME-STORY-017-S1
# Given: alice is registered and logged in; her PvC match m-1 is FINISHED with
#        winner_id = computer and has no rematch_id
# When:  alice submits POST /matches/m-1/rematch without a body
# Then:  201 with the view of a new ACTIVE PvC match m-2 in PLAY phase, alice
#        active with 4 cards and the computer with 3 (QS-C8); GET /matches/m-1
#        returns the unchanged finished match with rematch_id = m-2
# ---------------------------------------------------------------------------


def test_game_story_017_s1_given_finished_pvc_match_when_alice_requests_rematch_then_new_game_against_computer(  # noqa: E501
    client,
):
    # GIVEN
    flask_client, conn = client
    alice_id, alice_header = _login(flask_client, conn, "alice")
    m1 = flask_client.post(
        "/matches", json={"mode": "PvC"}, headers=alice_header
    ).get_json()["match_id"]
    _finish(conn, m1, COMPUTER_ID)
    finished = flask_client.get(f"/matches/{m1}", headers=alice_header).get_json()
    assert finished["rematch_id"] is None

    # WHEN
    response = flask_client.post(f"/matches/{m1}/rematch", headers=alice_header)

    # THEN
    assert response.status_code == 201
    rematch = response.get_json()
    assert rematch["match_id"] != m1
    assert rematch["mode"] == "PvC"
    assert rematch["status"] == "ACTIVE"
    assert rematch["phase"] == "PLAY"
    assert rematch["active_player_id"] == alice_id
    assert rematch["winner_id"] is None
    assert rematch["rematch_id"] is None
    assert rematch["events"] == []
    players = _players_by_id(rematch)
    alice, computer = players[alice_id], players[COMPUTER_ID]
    assert (alice["health"], alice["mana_slots"], alice["mana"]) == (30, 1, 1)
    assert (len(alice["hand"]), alice["deck_size"]) == (4, 16)
    assert (computer["health"], computer["mana_slots"]) == (30, 0)
    assert (computer["hand_size"], computer["deck_size"]) == (3, 17)
    after = flask_client.get(f"/matches/{m1}", headers=alice_header).get_json()
    assert after == finished | {"rematch_id": rematch["match_id"]}
