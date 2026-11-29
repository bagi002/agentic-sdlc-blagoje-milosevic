import json
import logging
import uuid

import bcrypt

from identity.errors import UsernameTakenError
from identity.player import Player
from identity.player_repository import PlayerRepository

_logger = logging.getLogger(__name__)


class AuthService:
    """Orchestrates registration and (later) login for the Identity context."""

    def __init__(self, repository: PlayerRepository) -> None:
        self._repository = repository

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
