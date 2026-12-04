"""
End-to-end tests for GAME-STORY-002: Join a Match, and GAME-STORY-012-S4
(the creator cannot join their own match).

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


def _create_pvp_match(flask_client, auth_header):
    response = flask_client.post("/matches", json={"mode": "PvP"}, headers=auth_header)
    return response.get_json()["match_id"]


# ---------------------------------------------------------------------------
# GAME-STORY-002-S1
# Given: alice created a PvP match m-1 with no second participant;
#        bob is logged in and holds a valid JWT
# When:  bob submits POST /matches/m-1/join
# Then:  200; alice and bob are the two participants; status ACTIVE
# ---------------------------------------------------------------------------


def test_game_story_002_s1_given_open_pvp_match_when_bob_joins_then_200_alice_and_bob_active(  # noqa: E501
    client,
):
    # GIVEN
    flask_client, conn = client
    alice_id, alice_header = _login(flask_client, conn, "alice")
    match_id = _create_pvp_match(flask_client, alice_header)
    bob_id, bob_header = _login(flask_client, conn, "bob")

    # WHEN
    response = flask_client.post(f"/matches/{match_id}/join", headers=bob_header)

    # THEN
    assert response.status_code == 200
    body = response.get_json()
    assert [p["player_id"] for p in body["players"]] == [alice_id, bob_id]
    assert body["status"] == "ACTIVE"


# ---------------------------------------------------------------------------
# GAME-STORY-002-S2
# Given: match m-1 already has alice and bob as participants; charlie is
#        logged in
# When:  charlie submits POST /matches/m-1/join
# Then:  409 MATCH_FULL; the participants of m-1 are still alice and bob
# ---------------------------------------------------------------------------


def test_game_story_002_s2_given_full_match_when_charlie_joins_then_409_and_participants_unchanged(  # noqa: E501
    client,
):
    # GIVEN
    flask_client, conn = client
    alice_id, alice_header = _login(flask_client, conn, "alice")
    match_id = _create_pvp_match(flask_client, alice_header)
    bob_id, bob_header = _login(flask_client, conn, "bob")
    flask_client.post(f"/matches/{match_id}/join", headers=bob_header)
    _charlie_id, charlie_header = _login(flask_client, conn, "charlie")

    # WHEN
    response = flask_client.post(f"/matches/{match_id}/join", headers=charlie_header)

    # THEN
    assert response.status_code == 409
    assert response.get_json()["error"]["code"] == "MATCH_FULL"
    stored = MatchRepository(conn).load(match_id)
    assert [p.player_id for p in stored.players] == [alice_id, bob_id]


# ---------------------------------------------------------------------------
# GAME-STORY-002-S3
# Given: no match exists with id unknown-id
# When:  bob submits POST /matches/unknown-id/join
# Then:  404
# ---------------------------------------------------------------------------


def test_game_story_002_s3_given_no_such_match_when_bob_joins_then_404(client):
    # GIVEN
    flask_client, conn = client
    _bob_id, bob_header = _login(flask_client, conn, "bob")

    # WHEN
    response = flask_client.post("/matches/unknown-id/join", headers=bob_header)

    # THEN
    assert response.status_code == 404


# ---------------------------------------------------------------------------
# GAME-STORY-012-S4
# Given: alice is logged in and created the PvP match m-1 with no second
#        participant
# When:  alice submits POST /matches/m-1/join with her own JWT
# Then:  409 CANNOT_JOIN_OWN_MATCH; m-1 still has alice as the only
#        participant and an empty second seat; a later join by bob is 200
# ---------------------------------------------------------------------------


def test_game_story_012_s4_given_alice_created_open_pvp_match_when_alice_joins_then_409_cannot_join_own_match_and_bob_can_still_join(  # noqa: E501
    client,
):
    # GIVEN
    flask_client, conn = client
    alice_id, alice_header = _login(flask_client, conn, "alice")
    match_id = _create_pvp_match(flask_client, alice_header)

    # WHEN
    response = flask_client.post(f"/matches/{match_id}/join", headers=alice_header)

    # THEN
    assert response.status_code == 409
    assert response.get_json()["error"]["code"] == "CANNOT_JOIN_OWN_MATCH"
    stored = MatchRepository(conn).load(match_id)
    assert [p.player_id for p in stored.players] == [alice_id, None]
    _bob_id, bob_header = _login(flask_client, conn, "bob")
    later = flask_client.post(f"/matches/{match_id}/join", headers=bob_header)
    assert later.status_code == 200
