import json
import logging

from game.match import Match, new_match
from game.match_repository import MatchRepository

_logger = logging.getLogger(__name__)


class MatchService:
    """Orchestrates match use cases; loads and persists via MatchRepository."""

    def __init__(self, repository: MatchRepository) -> None:
        self._repository = repository

    def create_match(self, player_id: str, mode: str) -> Match:
        match = new_match(player_id, mode)
        self._repository.save(match)
        _logger.info(
            json.dumps(
                {
                    "level": "INFO",
                    "event": "match_created",
                    "match_id": match.match_id,
                    "mode": mode,
                }
            )
        )
        return match
