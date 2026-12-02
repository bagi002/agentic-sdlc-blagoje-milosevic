"""ComputerAI (05 §5.3, ADR-006): greedy, stateless computer opponent.

Pure domain code — no Flask, no SQLite (CV-04).
"""

from game.match import Card, PlayerState


class ComputerAI:
    """Chooses the computer's next card; holds no state between calls."""

    @staticmethod
    def next_card(player_state: PlayerState) -> Card | None:
        """Return the highest-cost card in hand the player can afford, or None."""
        affordable = [
            card for card in player_state.hand if card.mana_cost <= player_state.mana
        ]
        return max(affordable, key=lambda card: card.mana_cost, default=None)
