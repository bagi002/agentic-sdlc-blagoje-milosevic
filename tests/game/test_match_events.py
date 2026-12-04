"""GAME-INFRA-004.3 / 005.3: in-process domain events (08 §8.5)."""

import json
import sqlite3
from operator import itemgetter
from unittest.mock import MagicMock
from uuid import UUID

import pytest

from game.match_blueprint import register_match_blueprint
from game.match_repository import MatchRepository
from game.match_service import MatchService
from game.migrations import run_migrations
from identity.auth_blueprint import create_app
from identity.token_service import TokenService

_JWT_SECRET = "match-events-test-secret"  # pragma: allowlist secret
_ALICE_ID = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"
_BOB_ID = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb"
# A fresh PvC match: alice has mana 1 and hand costs (0, 0, 1, 1).
_ONE_MANA_CARD_INDEX = 2


@pytest.fixture()
def alice_pvc_match():
    """Yield (client, auth header, connection, match_id) for alice's PvC match."""
    conn = sqlite3.connect(":memory:")
    run_migrations(conn)
    token_service = TokenService(secret=_JWT_SECRET)
    app = create_app(auth_service=MagicMock(), token_service=token_service)
    service = MatchService(
        MatchRepository(conn), shuffle=lambda deck: None, choose_starter=itemgetter(0)
    )
    register_match_blueprint(app, service)
    header = {"Authorization": f"Bearer {token_service.issue_token(UUID(_ALICE_ID))}"}
    with app.test_client() as client:
        match_id = client.post(
            "/matches", json={"mode": "PvC"}, headers=header
        ).get_json()["match_id"]
        yield client, header, conn, match_id


def _event_types(response) -> list[str]:
    return [event["type"] for event in response.get_json()["events"]]


def test_game_infra_004_3_s1_given_active_player_with_enough_mana_when_card_played_then_events_in_response_and_not_stored(  # noqa: E501
    alice_pvc_match,
):
    # GIVEN
    client, header, conn, match_id = alice_pvc_match

    # WHEN
    response = client.post(
        f"/matches/{match_id}/cards",
        json={"card_index": _ONE_MANA_CARD_INDEX},
        headers=header,
    )

    # THEN
    assert response.status_code == 200
    assert _event_types(response) == ["CardPlayed", "PlayerDamaged"]
    state = conn.execute(
        "SELECT state FROM matches WHERE match_id = ?", (match_id,)
    ).fetchone()[0]
    assert "events" not in json.loads(state)


def test_game_infra_004_3_s2_given_first_card_play_produced_events_when_second_card_played_then_only_second_events_returned(  # noqa: E501
    alice_pvc_match,
):
    # GIVEN
    client, header, _, match_id = alice_pvc_match
    first = client.post(
        f"/matches/{match_id}/cards", json={"card_index": 0}, headers=header
    )
    assert "CardPlayed" in _event_types(first)

    # WHEN
    second = client.post(
        f"/matches/{match_id}/cards",
        json={"card_index": _ONE_MANA_CARD_INDEX},
        headers=header,
    )

    # THEN
    assert _event_types(second) == ["CardPlayed", "PlayerDamaged"]
    assert second.get_json()["events"][0]["mana_cost"] == 1


def test_game_infra_005_3_s1_given_alice_turn_in_play_phase_when_end_turn_processed_then_turn_ended_in_response_and_not_stored():  # noqa: E501
    # GIVEN
    conn = sqlite3.connect(":memory:")
    run_migrations(conn)
    token_service = TokenService(secret=_JWT_SECRET)
    app = create_app(auth_service=MagicMock(), token_service=token_service)
    register_match_blueprint(
        app, MatchService(MatchRepository(conn), choose_starter=itemgetter(0))
    )
    alice = {"Authorization": f"Bearer {token_service.issue_token(UUID(_ALICE_ID))}"}
    bob = {"Authorization": f"Bearer {token_service.issue_token(UUID(_BOB_ID))}"}
    client = app.test_client()
    match_id = client.post("/matches", json={"mode": "PvP"}, headers=alice).get_json()[
        "match_id"
    ]
    client.post(f"/matches/{match_id}/join", headers=bob)

    # WHEN
    response = client.post(f"/matches/{match_id}/end-turn", headers=alice)

    # THEN
    assert response.status_code == 200
    assert "TurnEnded" in _event_types(response)
    state = conn.execute(
        "SELECT state FROM matches WHERE match_id = ?", (match_id,)
    ).fetchone()[0]
    assert "events" not in json.loads(state)
    assert "TurnEnded" not in state
