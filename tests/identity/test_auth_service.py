from unittest.mock import MagicMock

import bcrypt
import pytest

from identity.auth_service import AuthService
from identity.errors import UsernameTakenError
from identity.player import Player


def _make_service(exists: bool):
    """Return an AuthService wired to a mock PlayerRepository."""
    repo = MagicMock()
    repo.exists_by_username.return_value = exists
    service = AuthService(repo)
    return service, repo


def test_identity_be_001_2_s1_given_new_player_when_register_then_save_called_with_hashed_password():  # noqa: E501
    # GIVEN
    # PlayerRepository.exists_by_username("alice") returns False
    service, repo = _make_service(exists=False)

    # WHEN
    service.register("alice", "Secret123")  # pragma: allowlist secret

    # THEN
    # save was called exactly once
    repo.save.assert_called_once()
    saved_player: Player = repo.save.call_args[0][0]

    # the saved Player has the correct username
    assert saved_player.username == "alice"

    # the stored password is a valid bcrypt hash of the plain-text value
    assert bcrypt.checkpw(b"Secret123", saved_player.hashed_password.encode())

    # no exception was raised (implicit — we reached this line)


def test_identity_be_001_2_s2_given_username_taken_when_register_then_raises_error():
    # GIVEN
    # PlayerRepository.exists_by_username("alice") returns True
    service, repo = _make_service(exists=True)

    # WHEN / THEN
    with pytest.raises(UsernameTakenError):
        service.register("alice", "Secret123")  # pragma: allowlist secret

    # save must not have been called
    repo.save.assert_not_called()
