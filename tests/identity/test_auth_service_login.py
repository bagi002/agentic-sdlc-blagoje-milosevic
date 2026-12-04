from unittest.mock import MagicMock
from uuid import UUID

import bcrypt
import pytest

from identity.auth_service import AuthService
from identity.errors import InvalidCredentialsError
from identity.player import Player


def _hashed(password: str) -> str:
    return bcrypt.hashpw(password.encode(), bcrypt.gensalt()).decode()


_ALICE_ID = UUID("aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa")
_SECRET = "test-secret"  # pragma: allowlist secret


def _make_login_service(player: "Player | None"):
    """Return (AuthService, mock_repo, mock_token_service)."""
    repo = MagicMock()
    repo.find_by_username.return_value = player
    token_service = MagicMock()
    token_service.issue_token.return_value = "fake.jwt.token"
    service = AuthService(repo, token_service=token_service)
    return service, repo, token_service


def test_identity_be_002_3_s1_given_correct_credentials_when_login_then_token_returned():  # noqa: E501
    # GIVEN
    # PlayerRepository.find_by_username("alice") returns a Player whose
    # hashed_password matches "Secret123"
    hashed = _hashed("Secret123")  # pragma: allowlist secret
    alice = Player(player_id=_ALICE_ID, username="alice", hashed_password=hashed)
    service, repo, token_service = _make_login_service(alice)

    # WHEN
    token = service.login("alice", "Secret123")  # pragma: allowlist secret

    # THEN
    # a non-empty JWT string is returned
    assert token == "fake.jwt.token"
    # TokenService.issue_token was called with alice's player_id
    token_service.issue_token.assert_called_once_with(_ALICE_ID)


def test_identity_be_002_3_s2_given_wrong_password_when_login_then_invalid_credentials_error():  # noqa: E501
    # GIVEN
    # PlayerRepository.find_by_username("alice") returns a valid Player
    # but bcrypt.checkpw("WrongPass", hashed_password) returns False
    hashed = _hashed("Secret123")  # pragma: allowlist secret
    alice = Player(player_id=_ALICE_ID, username="alice", hashed_password=hashed)
    service, _repo, token_service = _make_login_service(alice)

    # WHEN / THEN
    with pytest.raises(InvalidCredentialsError):
        service.login("alice", "WrongPass")  # pragma: allowlist secret

    # TokenService.issue_token must NOT be called
    token_service.issue_token.assert_not_called()


def test_identity_be_002_3_s3_given_unknown_username_when_login_then_invalid_credentials_error():  # noqa: E501
    # GIVEN
    # PlayerRepository.find_by_username("unknown_user") returns None
    service, _repo, token_service = _make_login_service(player=None)

    # WHEN / THEN
    with pytest.raises(InvalidCredentialsError):
        service.login("unknown_user", "anything")  # pragma: allowlist secret

    # the error does not distinguish "user not found" from "wrong password"
    # (checked by asserting same exception type as S2)
    token_service.issue_token.assert_not_called()
