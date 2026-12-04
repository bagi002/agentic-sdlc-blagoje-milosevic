"""
End-to-end tests for GAME-STORY-014: Match Outcome & Event Log.

Real Flask app wired to the real Identity and Game services on a temporary
SQLite database. No mocks; match state is set up through the real
MatchRepository, as in the GAME-STORY-009 E2E tests.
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


def _pvp_match(flask_client, alice_header, bob_header):
    """alice creates a PvP match and bob joins; alice's turn has started."""
    match_id = flask_client.post(
        "/matches", json={"mode": "PvP"}, headers=alice_header
    ).get_json()["match_id"]
    flask_client.post(f"/matches/{match_id}/join", headers=bob_header)
    return match_id


# ---------------------------------------------------------------------------
# GAME-STORY-014-S5
# Given: alice and bob are registered, logged in and play the PvP match m-1;
#        alice has won m-1 in an earlier request (POST /matches/m-1/cards
#        brought bob's health to 0 or below); a second match m-2 between
#        alice and bob is still ACTIVE
# When:  bob submits GET /matches/m-1 and GET /matches/m-2 with his JWT
# Then:  m-1: 200 with status FINISHED, winner_id = alice's player_id and
#        events = [] (QS-C7); m-2: status ACTIVE and winner_id null
# ---------------------------------------------------------------------------


def test_game_story_014_s5_given_alice_won_m1_and_m2_active_when_bob_gets_both_then_m1_reports_winner_and_m2_none(  # noqa: E501
    client,
):
    # GIVEN
    flask_client, conn = client
    alice_id, alice_header = _login(flask_client, conn, "alice")
    _, bob_header = _login(flask_client, conn, "bob")
    m1 = _pvp_match(flask_client, alice_header, bob_header)
    m2 = _pvp_match(flask_client, alice_header, bob_header)
    repository = MatchRepository(conn)
    match = repository.load(m1)
    alice, bob = match.players
    repository.save(
        replace(
            match,
            players=(
                replace(alice, mana=3, hand=(Card(mana_cost=3),)),
                replace(bob, health=3),
            ),
        )
    )
    won = flask_client.post(
        f"/matches/{m1}/cards", json={"card_index": 0}, headers=alice_header
    )
    assert won.get_json()["status"] == "FINISHED"

    # WHEN
    m1_response = flask_client.get(f"/matches/{m1}", headers=bob_header)
    m2_response = flask_client.get(f"/matches/{m2}", headers=bob_header)

    # THEN
    assert m1_response.status_code == 200
    m1_body = m1_response.get_json()
    assert m1_body["status"] == "FINISHED"
    assert m1_body["winner_id"] == alice_id
    assert m1_body["events"] == []
    m2_body = m2_response.get_json()
    assert m2_body["status"] == "ACTIVE"
    assert m2_body["winner_id"] is None
