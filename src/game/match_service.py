import json
import logging
import random
from collections.abc import Callable, Sequence
from dataclasses import replace

from game.computer_ai import ComputerAI
from game.match import (
    COMPUTER_ID,
    Match,
    MatchFinishedError,
    MatchFullError,
    MatchNotFinishedError,
    MatchNotFoundError,
    NotParticipantError,
    NotYourTurnError,
    Shuffle,
    WaitingForOpponentError,
    active_and_opponent,
    new_match,
    seat_second_player,
    shuffle_deck,
    take_card_from_hand,
)
from game.match_repository import MatchRepository
from game.turn_engine import InsufficientManaError, TurnEngine

__all__ = ["MatchFullError", "MatchNotFoundError", "MatchService"]

_logger = logging.getLogger(__name__)

# Gets the two player IDs in seat order and returns the one who starts (05 §5.3).
ChooseStarter = Callable[[Sequence[str]], str]

# The default choice: the operating system's random source (QS-C15).
choose_random_starter: ChooseStarter = random.SystemRandom().choice


class MatchService:
    """Orchestrates match use cases; loads and persists via MatchRepository."""

    def __init__(
        self,
        repository: MatchRepository,
        shuffle: Shuffle = shuffle_deck,
        choose_starter: ChooseStarter = choose_random_starter,
    ) -> None:
        self._repository = repository
        self._shuffle = shuffle
        self._choose_starter = choose_starter

    def create_match(self, player_id: str, mode: str) -> Match:
        match = new_match(player_id, mode, shuffle=self._shuffle)
        if mode == "PvC":
            match = self._start_match(match)
            _log_info("turn_started", match_id=match.match_id)
        self._repository.save(match)
        _log_info("match_created", match_id=match.match_id, mode=mode)
        return match

    def join_match(self, match_id: str, player_id: str) -> Match:
        match = seat_second_player(self._repository.load(match_id), player_id)
        match = self._start_match(match)
        _log_info("turn_started", match_id=match.match_id)
        self._repository.save(match)
        _log_info("match_joined", match_id=match.match_id)
        return match

    def get_match(self, match_id: str, player_id: str) -> Match:
        """Read a match for a participant; no turn check (08 §8.1)."""
        match = self._repository.load(match_id)
        _ensure_participant(match, player_id)
        return match

    def play_card(
        self, match_id: str, player_id: str, card_index: int, target: str = "opponent"
    ) -> Match:
        """Phase 2 — play the card at card_index from the active player's hand
        on the target "opponent" (attack) or "self" (heal)."""
        match = self._repository.load(match_id)
        _ensure_player_may_act(match, player_id)
        match, card = take_card_from_hand(match, card_index)
        try:
            match = TurnEngine.play_card(match, card, target)
        except InsufficientManaError:
            # Business-rule violation: WARNING without a stack trace (08 §8.3).
            _log_warning("insufficient_mana", match_id=match_id)
            raise
        self._repository.save(match)
        _log_info("card_played", match_id=match.match_id)
        return match

    def end_turn(self, match_id: str, player_id: str) -> Match:
        """End the active player's turn and start the opponent's (05 §5.3)."""
        match = self._repository.load(match_id)
        try:
            _ensure_player_may_act(match, player_id)
        except NotYourTurnError:
            # Out-of-sequence request: WARNING without a stack trace (08 §8.3).
            _log_warning("not_your_turn", match_id=match_id)
            raise
        match = _hand_over_turn(match)
        if match.active_player_id == COMPUTER_ID:
            match = _play_computer_turn(match)
            if match.status == "ACTIVE":
                match = _hand_over_turn(match)
        self._repository.save(match)
        if match.status == "FINISHED":
            _log_info("game_won", match_id=match.match_id)
        return match

    def rematch(self, match_id: str, player_id: str) -> tuple[Match, bool]:
        """Start a new match of the same players (05 §5.3 Rematch flow).

        Return the rematch and whether this call created it.
        """
        finished = self._repository.load(match_id)
        _ensure_participant(finished, player_id)
        if finished.status != "FINISHED":
            # Out-of-sequence request: WARNING without a stack trace (08 §8.3).
            _log_warning("match_not_finished", match_id=match_id)
            raise MatchNotFinishedError(match_id)
        if finished.rematch_id is not None:
            return self._repository.load(finished.rematch_id), False
        rematch = new_match(player_id, finished.mode, shuffle=self._shuffle)
        if finished.mode == "PvP":
            rematch = seat_second_player(rematch, _other_player(finished, player_id))
        rematch = self._start_match(rematch)
        linked_id = self._repository.link_rematch(match_id, rematch)
        if linked_id != rematch.match_id:
            return self._repository.load(linked_id), False
        _log_info(
            "rematch_created",
            match_id=match_id,
            rematch_id=rematch.match_id,
            mode=rematch.mode,
        )
        _log_info("turn_started", match_id=rematch.match_id)
        return rematch, True

    def _start_match(self, match: Match) -> Match:
        """Choose the starting player and start their turn (05 §5.3).

        If the computer starts, it plays its whole turn and the human's turn
        starts.
        """
        starter_id = self._choose_starter([p.player_id for p in match.players])
        match = TurnEngine.begin_turn(replace(match, active_player_id=starter_id))
        if starter_id == COMPUTER_ID:
            match = TurnEngine.end_turn(_play_computer_turn(match))
            match = TurnEngine.begin_turn(match)
        return match


def _other_player(match: Match, player_id: str) -> str:
    """Return the ID of the participant who plays against player_id."""
    first, second = match.players
    return second.player_id if first.player_id == player_id else first.player_id


def _ensure_player_may_act(match: Match, player_id: str) -> None:
    """Checks before a turn action, in the order of 08 §8.1."""
    _ensure_participant(match, player_id)
    _ensure_not_finished(match)
    _ensure_opponent_joined(match)
    _ensure_players_turn(match, player_id)


def _ensure_participant(match: Match, player_id: str) -> None:
    """Participant check (08 §8.1): only the two players may access a match."""
    if player_id not in (player.player_id for player in match.players):
        raise NotParticipantError(match.match_id)


def _ensure_not_finished(match: Match) -> None:
    """Finished check (QS-C5): a FINISHED match accepts no further moves."""
    if match.status == "FINISHED":
        raise MatchFinishedError(match.match_id)


def _ensure_opponent_joined(match: Match) -> None:
    """Waiting check (QS-C12): no turn action while the second seat is empty."""
    if match.players[1].player_id is None:
        # Out-of-sequence request: WARNING without a stack trace (08 §8.3).
        _log_warning("waiting_for_opponent", match_id=match.match_id)
        raise WaitingForOpponentError(match.match_id)


def _ensure_players_turn(match: Match, player_id: str) -> None:
    """Turn check (08 §8.1): only the active player may act."""
    if player_id != match.active_player_id:
        raise NotYourTurnError(match.match_id)


def _hand_over_turn(match: Match) -> Match:
    """End the active player's turn and start the opponent's (05 §5.3)."""
    return _begin_turn(TurnEngine.end_turn(match))


def _play_computer_turn(match: Match) -> Match:
    """Greedy computer loop (ADR-006): play the ComputerAI's card until it
    returns None or the match is FINISHED."""
    while match.status == "ACTIVE":
        computer, human = active_and_opponent(match)
        choice = ComputerAI.next_card(computer, human.health)
        if choice is None:
            break
        card, target = choice
        match, card = take_card_from_hand(match, computer.hand.index(card))
        match = TurnEngine.play_card(match, card, target)
    return match


def _begin_turn(match: Match) -> Match:
    """Run Phase 1 — start of turn (TurnEngine) and log it (08 §8.3)."""
    match = TurnEngine.begin_turn(match)
    _log_info("turn_started", match_id=match.match_id)
    return match


def _log_info(event: str, **fields: str) -> None:
    """Emit a structured JSON log line at INFO (08 §8.3)."""
    _logger.info(json.dumps({"level": "INFO", "event": event, **fields}))


def _log_warning(event: str, **fields: str) -> None:
    """Emit a structured JSON log line at WARNING (08 §8.3)."""
    _logger.warning(json.dumps({"level": "WARNING", "event": event, **fields}))
