import json
import logging
import uuid

import bcrypt

from identity.errors import InvalidCredentialsError, UsernameTakenError
from identity.player import Player
from identity.player_repository import PlayerRepository

_logger = logging.getLogger(__name__)


class AuthService:
    """Orchestrates registration and login for the Identity context."""

    def __init__(self, repository: PlayerRepository, token_service=None) -> None:
        self._repository = repository
        self._token_service = token_service

    def register(self, username: str, password: str) -> None:
        if self._repository.exists_by_username(username):
            raise UsernameTakenError(username)
        hashed = bcrypt.hashpw(password.encode(), bcrypt.gensalt()).decode()
        player = Player(
            player_id=uuid.uuid4(),
            username=username,
            hashed_password=hashed,
        )
        self._repository.save(player)
        _logger.info(
            json.dumps(
                {
                    "level": "INFO",
                    "event": "player_registered",
                    "player_id": str(player.player_id),
                    "username": username,
                }
            )
        )

    def login(self, username: str, password: str) -> str:
        player = self._repository.find_by_username(username)
        if player is None or not bcrypt.checkpw(
            password.encode(), player.hashed_password.encode()
        ):
            raise InvalidCredentialsError()
        token = self._token_service.issue_token(player.player_id)
        _logger.info(
            json.dumps(
                {
                    "level": "INFO",
                    "event": "player_logged_in",
                    "player_id": str(player.player_id),
                }
            )
        )
        return token
