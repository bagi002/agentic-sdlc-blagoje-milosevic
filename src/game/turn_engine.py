"""TurnEngine (05 §5.3): pure turn-rule functions on the Match aggregate.

Pure domain code — no Flask, no SQLite (CV-04).
"""

from dataclasses import replace

from game.match import (
    STARTING_HEALTH,
    BleedingOut,
    Card,
    CardDiscarded,
    CardPlayed,
    GameWon,
    Match,
    PlayerDamaged,
    PlayerHealed,
    PlayerState,
    TurnEnded,
    active_and_opponent,
)

MAX_MANA_SLOTS = 10
MANA_PER_TURN = 3
MAX_HAND_SIZE = 5


class InsufficientManaError(Exception):
    """The active player's mana is lower than the card's cost (QS-C4)."""


class TurnEngine:
    """Applies the turn rules; every method returns a new Match."""

    @staticmethod
    def begin_turn(match: Match) -> Match:
        """Phase 1 — start of turn for the active player (ADR-005)."""
        active, opponent = active_and_opponent(match)
        bleeding_out = not active.deck
        overload = len(active.hand) >= MAX_HAND_SIZE
        active = _start_turn(active)
        events = ()
        if bleeding_out:
            # Bleeding Out (QS-C2): an empty deck costs 1 health instead of a draw.
            active = replace(active, health=active.health - 1)
            events = (BleedingOut(player_id=active.player_id, health=active.health),)
        elif overload:
            # Overload (QS-C3): the card drawn into a full hand is discarded.
            active = replace(active, hand=active.hand[:MAX_HAND_SIZE])
            events = (CardDiscarded(player_id=active.player_id),)
        players = tuple(
            active if player.player_id == active.player_id else player
            for player in match.players
        )
        status, phase, winner_id = match.status, "PLAY", match.winner_id
        if active.health <= 0:
            # Win check after Bleeding Out (QS-C6): phase stays AWAITING_START.
            status, phase, winner_id = "FINISHED", match.phase, opponent.player_id
            events += (GameWon(winner_id=winner_id),)
        return replace(
            match,
            players=players,
            status=status,
            phase=phase,
            winner_id=winner_id,
            events=match.events + events,
        )

    @staticmethod
    def play_card(match: Match, card: Card, target: str = "opponent") -> Match:
        """Phase 2 — the active player spends mana to attack the opponent or,
        with the target "self", to heal (QS-C14)."""
        active, opponent = active_and_opponent(match)
        if active.mana < card.mana_cost:
            raise InsufficientManaError(match.match_id)
        active = replace(active, mana=active.mana - card.mana_cost)
        events = (
            CardPlayed(
                player_id=active.player_id, mana_cost=card.mana_cost, target=target
            ),
        )
        if target == "self":
            health = min(active.health + card.mana_cost, STARTING_HEALTH)
            amount = health - active.health
            active = replace(active, health=health)
            if amount > 0:
                events += (
                    PlayerHealed(
                        player_id=active.player_id, amount=amount, health=health
                    ),
                )
        elif card.mana_cost > 0:
            # Dud (QS-C4): a 0-cost card deals no damage, so no PlayerDamaged.
            opponent = replace(opponent, health=opponent.health - card.mana_cost)
            events += (
                PlayerDamaged(
                    player_id=opponent.player_id,
                    damage=card.mana_cost,
                    health=opponent.health,
                ),
            )
        status, winner_id = match.status, match.winner_id
        if opponent.health <= 0:
            # ADR-008: FINISHED and winner_id are set in the same step.
            status, winner_id = "FINISHED", active.player_id
            events += (GameWon(winner_id=winner_id),)
        players = tuple(
            active if player.player_id == active.player_id else opponent
            for player in match.players
        )
        return replace(
            match,
            players=players,
            status=status,
            winner_id=winner_id,
            events=match.events + events,
        )

    @staticmethod
    def end_turn(match: Match) -> Match:
        """End of turn — hand the turn to the opponent, between turns."""
        active, opponent = active_and_opponent(match)
        return replace(
            match,
            active_player_id=opponent.player_id,
            phase="AWAITING_START",
            events=match.events + (TurnEnded(player_id=active.player_id),),
        )


def _start_turn(player: PlayerState) -> PlayerState:
    """Gain a mana slot and 3 mana (QS-C13) and draw the top card of the deck."""
    mana_slots = min(player.mana_slots + 1, MAX_MANA_SLOTS)
    return replace(
        player,
        mana_slots=mana_slots,
        mana=min(player.mana + MANA_PER_TURN, mana_slots),
        hand=player.hand + player.deck[:1],
        deck=player.deck[1:],
    )
