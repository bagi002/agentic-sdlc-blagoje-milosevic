import json
import logging

from game.match import (
    Match,
    MatchFullError,
    MatchNotFoundError,
    new_match,
    seat_second_player,
)
from game.match_repository import MatchRepository
from game.turn_engine import TurnEngine

__all__ = ["MatchFullError", "MatchNotFoundError", "MatchService"]

_logger = logging.getLogger(__name__)


class MatchService:
    """Orchestrates match use cases; loads and persists via MatchRepository."""

    def __init__(self, repository: MatchRepository) -> None:
        self._repository = repository

    def create_match(self, player_id: str, mode: str) -> Match:
        match = new_match(player_id, mode)
        if mode == "PvC":
            match = _begin_turn(match)
        self._repository.save(match)
        _log_info("match_created", match_id=match.match_id, mode=mode)
        return match

    def join_match(self, match_id: str, player_id: str) -> Match:
        match = self._repository.load(match_id)
        if match is None:
            raise MatchNotFoundError(match_id)
        match = _begin_turn(seat_second_player(match, player_id))
        self._repository.save(match)
        _log_info("match_joined", match_id=match.match_id)
        return match


def _begin_turn(match: Match) -> Match:
    """Run Phase 1 — start of turn (TurnEngine) and log it (08 §8.3)."""
    match = TurnEngine.begin_turn(match)
    _log_info("turn_started", match_id=match.match_id)
    return match


def _log_info(event: str, **fields: str) -> None:
    """Emit a structured JSON log line at INFO (08 §8.3)."""
    _logger.info(json.dumps({"level": "INFO", "event": event, **fields}))
