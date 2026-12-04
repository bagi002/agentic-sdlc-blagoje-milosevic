"""Game domain model (05 §5.3): Match aggregate, PlayerState and Card.

Pure domain code — no Flask, no SQLite (CV-04).
"""

import random
import uuid
from collections.abc import Callable
from dataclasses import dataclass, field, replace

COMPUTER_ID = "computer"
STARTING_HEALTH = 30
OPENING_HAND_SIZE = 3
KATA_DECK_COSTS = (0, 0, 1, 1, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 5, 5, 6, 6, 7, 8)


class MatchNotFoundError(Exception):
    """No match exists with the requested match_id."""


class MatchFullError(Exception):
    """The match already has two participants (GAME-STORY-002)."""


class CannotJoinOwnMatchError(Exception):
    """The player already sits in the match they try to join (QS-S6)."""


class MatchFinishedError(Exception):
    """The match is FINISHED; no further cards can be played (QS-C5)."""


class MatchNotFinishedError(Exception):
    """A rematch is only possible once the match is FINISHED (QS-C10)."""


class CardNotInHandError(Exception):
    """The card index points past the end of the active player's hand."""


class NotParticipantError(Exception):
    """The player is not one of the two match participants (08 §8.1)."""


class WaitingForOpponentError(Exception):
    """The second seat is still empty, so no turn action is possible (QS-C12)."""


class NotYourTurnError(Exception):
    """The player is a participant but it is not their turn (08 §8.1)."""


@dataclass(frozen=True)
class Card:
    """Value object — a card is defined by its mana cost."""

    mana_cost: int


@dataclass(frozen=True)
class CardPlayed:
    """Domain event (08 §8.5) — the active player played a card."""

    player_id: str
    mana_cost: int
    target: str = "opponent"


@dataclass(frozen=True)
class PlayerDamaged:
    """Domain event (08 §8.5) — a player's health decreased."""

    player_id: str
    damage: int
    health: int


@dataclass(frozen=True)
class PlayerHealed:
    """Domain event (08 §8.5) — a played card restored a player's health."""

    player_id: str
    amount: int
    health: int


@dataclass(frozen=True)
class GameWon:
    """Domain event (08 §8.5) — the opponent's health reached 0 or below."""

    winner_id: str


@dataclass(frozen=True)
class TurnEnded:
    """Domain event (08 §8.5) — the active player ended their turn."""

    player_id: str


@dataclass(frozen=True)
class BleedingOut:
    """Domain event (08 §8.5) — a player had to draw from an empty deck."""

    player_id: str
    health: int


@dataclass(frozen=True)
class CardDiscarded:
    """Domain event (08 §8.5) — a card drawn into a full hand was discarded."""

    player_id: str


@dataclass(frozen=True)
class PlayerState:
    """Value object — one participant's state inside a match."""

    player_id: str | None
    health: int
    mana_slots: int
    mana: int
    deck: tuple[Card, ...]
    hand: tuple[Card, ...]


@dataclass(frozen=True)
class Match:
    """Aggregate root of the Game context."""

    match_id: str
    mode: str
    status: str
    phase: str
    active_player_id: str
    players: tuple[PlayerState, PlayerState]
    # Persisted winner (ADR-008): None while ACTIVE, set together with FINISHED.
    winner_id: str | None = None
    # Rematch started from this finished match (ADR-009); None until one exists.
    rematch_id: str | None = None
    # Transient domain events of the current request (08 §8.5); not part of
    # the aggregate's persisted state, so they do not take part in equality.
    events: tuple = field(default=(), compare=False)


# Reorders a deck in place (05 §5.3 Deck shuffle).
Shuffle = Callable[[list[Card]], None]

# The default shuffle: the operating system's random source (QS-C11).
shuffle_deck: Shuffle = random.SystemRandom().shuffle


def new_match(creator_id: str, mode: str, shuffle: Shuffle = shuffle_deck) -> Match:
    """Create an ACTIVE match awaiting its first turn, with opening hands dealt.

    PvC: the computer is the second participant; PvP: the seat stays empty
    until an opponent joins (GAME-STORY-002).
    """
    second_id = COMPUTER_ID if mode == "PvC" else None
    return Match(
        match_id=str(uuid.uuid4()),
        mode=mode,
        status="ACTIVE",
        phase="AWAITING_START",
        active_player_id=creator_id,
        players=(
            _new_player_state(creator_id, shuffle),
            _new_player_state(second_id, shuffle),
        ),
    )


def seat_second_player(match: Match, player_id: str) -> Match:
    """Return the match with player_id in the empty second seat (GAME-STORY-002).

    Join flow check order (05 §5.3): a player already in the match is rejected
    (QS-S6) before the seat check.
    """
    creator, second = match.players
    if player_id in (creator.player_id, second.player_id):
        raise CannotJoinOwnMatchError(match.match_id)
    if second.player_id is not None:
        raise MatchFullError(match.match_id)
    return replace(match, players=(creator, replace(second, player_id=player_id)))


def active_and_opponent(match: Match) -> tuple[PlayerState, PlayerState]:
    """Return the active player's state and the opponent's state."""
    first, second = match.players
    if first.player_id == match.active_player_id:
        return first, second
    return second, first


def take_card_from_hand(match: Match, card_index: int) -> tuple[Match, Card]:
    """Remove the card at card_index from the active player's hand.

    Return the match without that card and the card itself.
    """
    players = []
    for player in match.players:
        if player.player_id == match.active_player_id:
            if card_index >= len(player.hand):
                raise CardNotInHandError(match.match_id)
            card = player.hand[card_index]
            hand = player.hand[:card_index] + player.hand[card_index + 1 :]
            player = replace(player, hand=hand)
        players.append(player)
    return replace(match, players=tuple(players)), card


def _new_player_state(player_id: str | None, shuffle: Shuffle) -> PlayerState:
    deck = [Card(mana_cost=cost) for cost in KATA_DECK_COSTS]
    shuffle(deck)
    return PlayerState(
        player_id=player_id,
        health=STARTING_HEALTH,
        mana_slots=0,
        mana=0,
        deck=tuple(deck[OPENING_HAND_SIZE:]),
        hand=tuple(deck[:OPENING_HAND_SIZE]),
    )
