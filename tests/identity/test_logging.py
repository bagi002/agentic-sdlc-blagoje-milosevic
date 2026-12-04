import contextlib
import json
import logging
import sqlite3
from io import StringIO

import bcrypt

from identity.auth_service import AuthService
from identity.migrations import run_migrations
from identity.player import Player
from identity.player_repository import PlayerRepository
from identity.token_service import TokenService


def _make_service_with_real_db():
    conn = sqlite3.connect(":memory:")
    run_migrations(conn)
    repo = PlayerRepository(conn)
    return AuthService(repo)


def _make_full_service_with_real_db():
    """Return AuthService wired with a real repo AND a real TokenService."""
    conn = sqlite3.connect(":memory:")
    run_migrations(conn)
    repo = PlayerRepository(conn)
    token_svc = TokenService(secret="test-secret")  # pragma: allowlist secret
    return AuthService(repo, token_service=token_svc), repo


def _capture_logs(logger_name: str):
    """Return a (stream, handler) pair that captures JSON log lines."""
    stream = StringIO()
    handler = logging.StreamHandler(stream)
    handler.setLevel(logging.DEBUG)
    logger = logging.getLogger(logger_name)
    logger.addHandler(handler)
    logger.setLevel(logging.DEBUG)
    return stream, handler, logger


def test_identity_infra_001_4_s1_given_production_env_when_register_succeeds_then_info_log_emitted():  # noqa: E501
    # GIVEN
    service = _make_service_with_real_db()
    stream, handler, logger = _capture_logs("identity.auth_service")

    try:
        # WHEN
        service.register("alice", "Secret123")  # pragma: allowlist secret

        # THEN
        output = stream.getvalue()
        assert output, "Expected at least one log line, got none"

        # every line must be valid JSON (production format)
        lines = [line for line in output.strip().splitlines() if line.strip()]
        assert lines, "No non-empty log lines found"
        parsed = [json.loads(line) for line in lines]

        # at least one INFO line with event=player_registered
        info_events = [
            p
            for p in parsed
            if p.get("level") == "INFO" and p.get("event") == "player_registered"
        ]
        assert info_events, f"No INFO player_registered log found in: {parsed}"

        # password and hash must not appear anywhere
        for line in lines:
            assert "Secret123" not in line  # pragma: allowlist secret
            assert "$2b$" not in line

    finally:
        logger.removeHandler(handler)


def test_identity_infra_001_4_s2_given_any_registration_when_processed_then_password_never_logged():  # noqa: E501
    # GIVEN
    # capture all log output for both a successful and a failed registration
    service = _make_service_with_real_db()
    stream, handler, logger = _capture_logs("identity.auth_service")

    try:
        # WHEN — successful registration
        service.register("bob", "MyP@ssw0rd")  # pragma: allowlist secret

        # WHEN — duplicate (failed) registration
        with contextlib.suppress(Exception):
            service.register("bob", "MyP@ssw0rd")  # pragma: allowlist secret

        # THEN — no log line at any level contains the plain-text password or hash
        for line in stream.getvalue().splitlines():
            assert "MyP@ssw0rd" not in line  # pragma: allowlist secret
            assert "$2b$" not in line

    finally:
        logger.removeHandler(handler)


def test_identity_infra_002_4_s1_given_production_env_when_login_succeeds_then_info_log_emitted():  # noqa: E501
    # GIVEN
    # the api is running and a player has been registered
    service, repo = _make_full_service_with_real_db()
    hashed = bcrypt.hashpw(
        b"Secret123", bcrypt.gensalt()
    ).decode()  # pragma: allowlist secret
    from uuid import uuid4

    repo.save(Player(player_id=uuid4(), username="alice", hashed_password=hashed))
    stream, handler, logger = _capture_logs("identity.auth_service")

    try:
        # WHEN
        service.login("alice", "Secret123")  # pragma: allowlist secret

        # THEN
        output = stream.getvalue()
        assert output, "Expected at least one log line, got none"

        lines = [line for line in output.strip().splitlines() if line.strip()]
        parsed = [json.loads(line) for line in lines]

        # at least one INFO line with event=player_logged_in and a player_id
        info_events = [
            p
            for p in parsed
            if p.get("level") == "INFO" and p.get("event") == "player_logged_in"
        ]
        assert info_events, f"No INFO player_logged_in log found in: {parsed}"
        assert all("player_id" in p for p in info_events)

        # password, hash, and token must not appear anywhere
        for line in lines:
            assert "Secret123" not in line  # pragma: allowlist secret
            assert "$2b$" not in line

    finally:
        logger.removeHandler(handler)


def test_identity_infra_002_4_s2_given_any_login_when_processed_then_secrets_never_logged():  # noqa: E501
    # GIVEN
    # any login request (successful or failed) is processed
    service, repo = _make_full_service_with_real_db()
    hashed = bcrypt.hashpw(
        b"MyP@ssw0rd", bcrypt.gensalt()
    ).decode()  # pragma: allowlist secret
    from uuid import uuid4

    repo.save(Player(player_id=uuid4(), username="bob", hashed_password=hashed))
    stream, handler, logger = _capture_logs("identity.auth_service")

    try:
        # WHEN — successful login
        token = service.login("bob", "MyP@ssw0rd")  # pragma: allowlist secret

        # WHEN — failed login (wrong password)
        from identity.errors import InvalidCredentialsError

        with contextlib.suppress(InvalidCredentialsError):
            service.login("bob", "WrongPass")  # pragma: allowlist secret

        # THEN — no log line at any level contains password, hash, or JWT token
        for line in stream.getvalue().splitlines():
            assert "MyP@ssw0rd" not in line  # pragma: allowlist secret
            assert "WrongPass" not in line  # pragma: allowlist secret
            assert "$2b$" not in line
            assert token not in line

    finally:
        logger.removeHandler(handler)
