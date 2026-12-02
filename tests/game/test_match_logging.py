"""GAME-INFRA-001.4: structured logging for match creation."""

import json
import logging
import sqlite3
from io import StringIO
from unittest.mock import MagicMock
from uuid import UUID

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
    register_match_blueprint(app, MatchService(MatchRepository(conn)))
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
