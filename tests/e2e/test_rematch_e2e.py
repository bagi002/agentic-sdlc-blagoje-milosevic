"""
End-to-end tests for GAME-STORY-017: Rematch.

Real Flask app wired to the real Identity and Game services on a temporary
SQLite database. No mocks; finished matches are prepared through the real
MatchRepository, as in the GAME-STORY-014 E2E tests.
"""

import sqlite3
from dataclasses import replace
from operator import itemgetter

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


def _pvp_match(flask_client, alice_header, bob_header):
    """alice creates a PvP match and bob joins; alice's turn has started."""
    match_id = flask_client.post(
        "/matches", json={"mode": "PvP"}, headers=alice_header
    ).get_json()["match_id"]
    flask_client.post(f"/matches/{match_id}/join", headers=bob_header)
    return match_id


def _count_matches(conn):
    return conn.execute("SELECT COUNT(*) FROM matches").fetchone()[0]


# ---------------------------------------------------------------------------
# GAME-STORY-017-S2
# Given: alice and bob played the PvP match m-1, which is FINISHED with
#        winner_id = alice and no rematch_id; the matches table holds N rows
# When:  bob and then alice submit POST /matches/m-1/rematch
# Then:  bob: 201 with m-2, bob first and active in PLAY phase, alice second;
#        alice: 200 with m-2 and only her own hand (QS-C9); N + 1 rows; m-1 has
#        rematch_id = m-2 for both; a third request by bob returns 200 with m-2
# ---------------------------------------------------------------------------


def test_game_story_017_s2_given_finished_pvp_match_when_bob_and_alice_request_rematch_then_both_in_same_match(  # noqa: E501
    client,
):
    # GIVEN
    flask_client, conn = client
    alice_id, alice_header = _login(flask_client, conn, "alice")
    bob_id, bob_header = _login(flask_client, conn, "bob")
    m1 = _pvp_match(flask_client, alice_header, bob_header)
    _finish(conn, m1, alice_id)
    rows_before = _count_matches(conn)

    # WHEN
    bob_response = flask_client.post(f"/matches/{m1}/rematch", headers=bob_header)
    alice_response = flask_client.post(f"/matches/{m1}/rematch", headers=alice_header)

    # THEN
    assert bob_response.status_code == 201
    bob_view = bob_response.get_json()
    m2 = bob_view["match_id"]
    assert m2 != m1
    assert (bob_view["active_player_id"], bob_view["phase"]) == (bob_id, "PLAY")
    assert [p["player_id"] for p in bob_view["players"]] == [bob_id, alice_id]
    assert alice_response.status_code == 200
    alice_view = alice_response.get_json()
    assert alice_view["match_id"] == m2
    players = _players_by_id(alice_view)
    assert len(players[alice_id]["hand"]) == 3
    assert "hand" not in players[bob_id]
    assert players[bob_id]["hand_size"] == 4
    assert _count_matches(conn) == rows_before + 1
    for header in (alice_header, bob_header):
        finished = flask_client.get(f"/matches/{m1}", headers=header).get_json()
        assert finished["rematch_id"] == m2
    third_response = flask_client.post(f"/matches/{m1}/rematch", headers=bob_header)
    assert third_response.status_code == 200
    assert third_response.get_json()["match_id"] == m2


# ---------------------------------------------------------------------------
# GAME-STORY-017-S3
# Given: alice and bob play the PvP match m-1, which is still ACTIVE; the
#        matches table holds N rows
# When:  alice submits POST /matches/m-1/rematch
# Then:  409 MATCH_NOT_FINISHED (QS-C10); still N rows; GET /matches/m-1 returns
#        rematch_id = null and the unchanged state
# ---------------------------------------------------------------------------


def test_game_story_017_s3_given_active_pvp_match_when_alice_requests_rematch_then_409_and_nothing_created(  # noqa: E501
    client,
):
    # GIVEN
    flask_client, conn = client
    _, alice_header = _login(flask_client, conn, "alice")
    _, bob_header = _login(flask_client, conn, "bob")
    m1 = _pvp_match(flask_client, alice_header, bob_header)
    before = flask_client.get(f"/matches/{m1}", headers=alice_header).get_json()
    rows_before = _count_matches(conn)

    # WHEN
    response = flask_client.post(f"/matches/{m1}/rematch", headers=alice_header)

    # THEN
    assert response.status_code == 409
    assert response.get_json()["error"]["code"] == "MATCH_NOT_FINISHED"
    assert _count_matches(conn) == rows_before
    after = flask_client.get(f"/matches/{m1}", headers=alice_header).get_json()
    assert after["rematch_id"] is None
    assert after == before


# ---------------------------------------------------------------------------
# GAME-STORY-017-S4
# Given: alice and bob have the FINISHED PvP match m-1 and the ACTIVE PvP match
#        m-3; charlie is logged in but plays in neither; no match unknown-id
# When:  charlie submits POST /matches/{id}/rematch for m-1, m-3 and unknown-id
# Then:  403 NOT_PARTICIPANT for m-1 and m-3 (QS-S7), 404 MATCH_NOT_FOUND for
#        unknown-id; no match row is created and m-1 has rematch_id = null
# ---------------------------------------------------------------------------


def test_game_story_017_s4_given_charlie_in_no_match_when_he_requests_rematches_then_403_whatever_the_status(  # noqa: E501
    client,
):
    # GIVEN
    flask_client, conn = client
    alice_id, alice_header = _login(flask_client, conn, "alice")
    _, bob_header = _login(flask_client, conn, "bob")
    _, charlie_header = _login(flask_client, conn, "charlie")
    m1 = _pvp_match(flask_client, alice_header, bob_header)
    m3 = _pvp_match(flask_client, alice_header, bob_header)
    _finish(conn, m1, alice_id)
    rows_before = _count_matches(conn)

    # WHEN
    responses = [
        flask_client.post(f"/matches/{match_id}/rematch", headers=charlie_header)
        for match_id in (m1, m3, "unknown-id")
    ]

    # THEN
    assert [(r.status_code, r.get_json()["error"]["code"]) for r in responses] == [
        (403, "NOT_PARTICIPANT"),
        (403, "NOT_PARTICIPANT"),
        (404, "MATCH_NOT_FOUND"),
    ]
    assert _count_matches(conn) == rows_before
    finished = flask_client.get(f"/matches/{m1}", headers=alice_header).get_json()
    assert finished["rematch_id"] is None
