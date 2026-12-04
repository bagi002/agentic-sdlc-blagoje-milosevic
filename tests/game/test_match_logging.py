"""GAME-INFRA-001.4 / 002.4 / 003.4 / 004.4 / 005.4 / 009.4 / 017.4 / 018.4: logs."""

import json
import logging
import sqlite3
from dataclasses import replace
from io import StringIO
from operator import itemgetter
from unittest.mock import MagicMock
from uuid import UUID

import pytest

from game.match import new_match
from game.match_blueprint import register_match_blueprint
from game.match_repository import MatchRepository
from game.match_service import MatchService
from game.migrations import run_migrations
from identity.auth_blueprint import create_app
from identity.token_service import TokenService

_JWT_SECRET = "match-logging-test-secret"  # pragma: allowlist secret
_ALICE_ID = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"


def test_game_infra_001_4_s1_given_production_env_when_match_created_then_info_log_without_token():  # noqa: E501
    # GIVEN
    conn = sqlite3.connect(":memory:")
    run_migrations(conn)
    token_service = TokenService(secret=_JWT_SECRET)
    app = create_app(auth_service=MagicMock(), token_service=token_service)
    register_match_blueprint(
        app, MatchService(MatchRepository(conn), choose_starter=itemgetter(0))
    )
    token = token_service.issue_token(UUID(_ALICE_ID))

    stream = StringIO()
    handler = logging.StreamHandler(stream)
    root_logger = logging.getLogger()
    previous_level = root_logger.level
    root_logger.addHandler(handler)
    root_logger.setLevel(logging.DEBUG)

    try:
        # WHEN
        response = app.test_client().post(
            "/matches",
            json={"mode": "PvC"},
            headers={"Authorization": f"Bearer {token}"},
        )

        # THEN
        assert response.status_code == 201
        match_id = response.get_json()["match_id"]
        lines = [line for line in stream.getvalue().splitlines() if line.strip()]
        parsed = [json.loads(line) for line in lines if line.startswith("{")]
        created = [
            p
            for p in parsed
            if p.get("level") == "INFO" and p.get("event") == "match_created"
        ]
        assert created, f"No INFO match_created log found in: {lines}"
        assert created[0]["match_id"] == match_id
        for line in lines:
            assert token not in line
    finally:
        root_logger.removeHandler(handler)
        root_logger.setLevel(previous_level)


_BOB_ID = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb"


def test_game_infra_002_4_s1_given_open_pvp_match_when_join_succeeds_then_info_match_joined_log():  # noqa: E501
    # GIVEN
    conn = sqlite3.connect(":memory:")
    run_migrations(conn)
    service = MatchService(MatchRepository(conn), choose_starter=itemgetter(0))
    match = service.create_match(_ALICE_ID, "PvP")

    stream = StringIO()
    handler = logging.StreamHandler(stream)
    root_logger = logging.getLogger()
    previous_level = root_logger.level
    root_logger.addHandler(handler)
    root_logger.setLevel(logging.DEBUG)

    try:
        # WHEN
        service.join_match(match.match_id, _BOB_ID)

        # THEN
        lines = [line for line in stream.getvalue().splitlines() if line.strip()]
        parsed = [json.loads(line) for line in lines if line.startswith("{")]
        joined = [
            p
            for p in parsed
            if p.get("level") == "INFO" and p.get("event") == "match_joined"
        ]
        assert joined, f"No INFO match_joined log found in: {lines}"
        assert joined[0]["match_id"] == match.match_id
    finally:
        root_logger.removeHandler(handler)
        root_logger.setLevel(previous_level)


def test_game_infra_003_4_s1_given_production_env_when_pvc_match_created_then_info_turn_started_log():  # noqa: E501
    # GIVEN
    conn = sqlite3.connect(":memory:")
    run_migrations(conn)
    token_service = TokenService(secret=_JWT_SECRET)
    app = create_app(auth_service=MagicMock(), token_service=token_service)
    register_match_blueprint(
        app, MatchService(MatchRepository(conn), choose_starter=itemgetter(0))
    )
    token = token_service.issue_token(UUID(_ALICE_ID))

    stream = StringIO()
    handler = logging.StreamHandler(stream)
    root_logger = logging.getLogger()
    previous_level = root_logger.level
    root_logger.addHandler(handler)
    root_logger.setLevel(logging.DEBUG)

    try:
        # WHEN
        response = app.test_client().post(
            "/matches",
            json={"mode": "PvC"},
            headers={"Authorization": f"Bearer {token}"},
        )

        # THEN
        match_id = response.get_json()["match_id"]
        lines = [line for line in stream.getvalue().splitlines() if line.strip()]
        parsed = [json.loads(line) for line in lines if line.startswith("{")]
        started = [
            p
            for p in parsed
            if p.get("level") == "INFO" and p.get("event") == "turn_started"
        ]
        assert started, f"No INFO turn_started log found in: {lines}"
        assert started[0]["match_id"] == match_id
    finally:
        root_logger.removeHandler(handler)
        root_logger.setLevel(previous_level)


@pytest.fixture()
def log_stream():
    """Capture every log record of the root logger as text."""
    stream = StringIO()
    handler = logging.StreamHandler(stream)
    root_logger = logging.getLogger()
    previous_level = root_logger.level
    root_logger.addHandler(handler)
    root_logger.setLevel(logging.DEBUG)
    yield stream
    root_logger.removeHandler(handler)
    root_logger.setLevel(previous_level)


def _json_log_lines(stream: StringIO) -> list[dict]:
    return [
        json.loads(line)
        for line in stream.getvalue().splitlines()
        if line.startswith("{")
    ]


def _alice_client_with_pvc_match():
    """Return (client, auth header, match_id) for a fresh PvC match of alice.

    alice has mana 1 and hand costs (0, 0, 1, 1).
    """
    conn = sqlite3.connect(":memory:")
    run_migrations(conn)
    token_service = TokenService(secret=_JWT_SECRET)
    app = create_app(auth_service=MagicMock(), token_service=token_service)
    service = MatchService(
        MatchRepository(conn), shuffle=lambda deck: None, choose_starter=itemgetter(0)
    )
    register_match_blueprint(app, service)
    header = {"Authorization": f"Bearer {token_service.issue_token(UUID(_ALICE_ID))}"}
    client = app.test_client()
    match_id = client.post("/matches", json={"mode": "PvC"}, headers=header).get_json()[
        "match_id"
    ]
    return client, header, match_id


def test_game_infra_004_4_s1_given_production_env_when_card_played_successfully_then_info_card_played_log(  # noqa: E501
    log_stream,
):
    # GIVEN
    client, header, match_id = _alice_client_with_pvc_match()

    # WHEN
    response = client.post(
        f"/matches/{match_id}/cards", json={"card_index": 2}, headers=header
    )

    # THEN
    assert response.status_code == 200
    played = [
        line
        for line in _json_log_lines(log_stream)
        if line.get("level") == "INFO" and line.get("event") == "card_played"
    ]
    assert played, f"No INFO card_played log in: {log_stream.getvalue()}"
    assert played[0]["match_id"] == match_id


def test_game_infra_004_4_s2_given_production_env_when_card_play_rejected_for_insufficient_mana_then_warning_without_stack_trace(  # noqa: E501
    log_stream,
):
    # GIVEN
    client, header, match_id = _alice_client_with_pvc_match()
    client.post(f"/matches/{match_id}/cards", json={"card_index": 2}, headers=header)

    # WHEN
    response = client.post(
        f"/matches/{match_id}/cards", json={"card_index": 2}, headers=header
    )

    # THEN
    assert response.status_code == 422
    warnings = [
        line for line in _json_log_lines(log_stream) if line.get("level") == "WARNING"
    ]
    assert warnings, f"No WARNING log in: {log_stream.getvalue()}"
    assert warnings[0]["match_id"] == match_id
    assert "Traceback" not in log_stream.getvalue()


def test_game_infra_005_4_s1_given_production_env_when_end_turn_rejected_for_not_your_turn_then_warning_without_stack_trace(  # noqa: E501
    log_stream,
):
    # GIVEN
    client, alice_header, _ = _alice_client_with_pvc_match()
    bob_token = TokenService(secret=_JWT_SECRET).issue_token(UUID(_BOB_ID))
    bob_header = {"Authorization": f"Bearer {bob_token}"}
    match_id = client.post(
        "/matches", json={"mode": "PvP"}, headers=alice_header
    ).get_json()["match_id"]
    client.post(f"/matches/{match_id}/join", headers=bob_header)

    # WHEN
    response = client.post(f"/matches/{match_id}/end-turn", headers=bob_header)

    # THEN
    assert response.status_code == 403
    warnings = [
        line for line in _json_log_lines(log_stream) if line.get("level") == "WARNING"
    ]
    assert warnings, f"No WARNING log in: {log_stream.getvalue()}"
    assert warnings[0]["match_id"] == match_id
    assert "Traceback" not in log_stream.getvalue()


def test_game_infra_009_4_s1_given_production_env_when_end_turn_raises_game_won_then_info_game_won_log(  # noqa: E501
    log_stream,
):
    # GIVEN
    conn = sqlite3.connect(":memory:")
    run_migrations(conn)
    repository = MatchRepository(conn)
    token_service = TokenService(secret=_JWT_SECRET)
    app = create_app(auth_service=MagicMock(), token_service=token_service)
    register_match_blueprint(
        app, MatchService(repository, choose_starter=itemgetter(0))
    )
    client = app.test_client()
    alice_token = token_service.issue_token(UUID(_ALICE_ID))
    alice_header = {"Authorization": f"Bearer {alice_token}"}
    bob_header = {"Authorization": f"Bearer {token_service.issue_token(UUID(_BOB_ID))}"}
    match_id = client.post(
        "/matches", json={"mode": "PvP"}, headers=alice_header
    ).get_json()["match_id"]
    client.post(f"/matches/{match_id}/join", headers=bob_header)
    match = repository.load(match_id)
    alice, bob = match.players
    repository.save(replace(match, players=(alice, replace(bob, health=1, deck=()))))

    # WHEN
    response = client.post(f"/matches/{match_id}/end-turn", headers=alice_header)

    # THEN
    assert response.status_code == 200
    won = [
        line
        for line in _json_log_lines(log_stream)
        if line.get("level") == "INFO" and line.get("event") == "game_won"
    ]
    assert won, f"No INFO game_won log in: {log_stream.getvalue()}"
    assert won[0]["match_id"] == match_id


def test_game_infra_018_4_s1_given_waiting_pvp_match_when_end_turn_rejected_then_warning_waiting_for_opponent_without_stack_trace(  # noqa: E501
    log_stream,
):
    # GIVEN
    client, alice_header, _ = _alice_client_with_pvc_match()
    match_id = client.post(
        "/matches", json={"mode": "PvP"}, headers=alice_header
    ).get_json()["match_id"]

    # WHEN
    response = client.post(f"/matches/{match_id}/end-turn", headers=alice_header)

    # THEN
    assert response.status_code == 409
    assert response.get_json()["error"]["code"] == "WAITING_FOR_OPPONENT"
    assert {
        "level": "WARNING",
        "event": "waiting_for_opponent",
        "match_id": match_id,
    } in _json_log_lines(log_stream)
    assert "Traceback" not in log_stream.getvalue()


def test_game_infra_017_4_s1_given_finished_match_when_rematch_posted_twice_then_one_info_rematch_created_log_without_token(  # noqa: E501
    log_stream,
):
    # GIVEN
    conn = sqlite3.connect(":memory:")
    run_migrations(conn)
    repository = MatchRepository(conn)
    finished = replace(
        new_match(_ALICE_ID, "PvC"), status="FINISHED", winner_id=_ALICE_ID
    )
    repository.save(finished)
    token_service = TokenService(secret=_JWT_SECRET)
    app = create_app(auth_service=MagicMock(), token_service=token_service)
    register_match_blueprint(
        app, MatchService(repository, choose_starter=itemgetter(0))
    )
    token = token_service.issue_token(UUID(_ALICE_ID))
    url = f"/matches/{finished.match_id}/rematch"

    # WHEN
    responses = [
        app.test_client().post(url, headers={"Authorization": f"Bearer {token}"})
        for _ in range(2)
    ]

    # THEN
    assert [response.status_code for response in responses] == [201, 200]
    rematch_id = responses[0].get_json()["match_id"]
    assert _json_log_lines(log_stream) == [
        {
            "level": "INFO",
            "event": "rematch_created",
            "match_id": finished.match_id,
            "rematch_id": rematch_id,
            "mode": "PvC",
        },
        {"level": "INFO", "event": "turn_started", "match_id": rematch_id},
    ]
    assert token not in log_stream.getvalue()


def test_game_infra_017_4_s2_given_active_match_when_rematch_rejected_then_warning_match_not_finished_without_stack_trace(  # noqa: E501
    log_stream,
):
    # GIVEN
    client, header, match_id = _alice_client_with_pvc_match()

    # WHEN
    response = client.post(f"/matches/{match_id}/rematch", headers=header)

    # THEN
    assert response.status_code == 409
    assert response.get_json()["error"]["code"] == "MATCH_NOT_FINISHED"
    assert {
        "level": "WARNING",
        "event": "match_not_finished",
        "match_id": match_id,
    } in _json_log_lines(log_stream)
    assert "Traceback" not in log_stream.getvalue()
