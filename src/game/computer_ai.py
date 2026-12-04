"""ComputerAI (05 §5.3, ADR-006, ADR-010): greedy, stateless computer opponent.

Pure domain code — no Flask, no SQLite (CV-04).
"""

from itertools import combinations

from game.match import Card, PlayerState


class ComputerAI:
    """Chooses the computer's next card; holds no state between calls."""

    @staticmethod
    def next_card(
        player_state: PlayerState, opponent_health: int
    ) -> tuple[Card, str] | None:
        """Return the next card with its target, or None if nothing is affordable.

        The card is the most expensive one of the affordable combination that
        uses the most mana and, on a tie, the most cards (05 §5.3 Computer
        strategy).
        """
        hand = player_state.hand
        affordable = [
            cards
            for size in range(len(hand) + 1)
            for cards in combinations(hand, size)
            if _total_cost(cards) <= player_state.mana
        ]
        best = max(affordable, key=lambda cards: (_total_cost(cards), len(cards)))
        if not best:
            return None
        return max(best, key=lambda card: card.mana_cost), "opponent"


def _total_cost(cards: tuple[Card, ...]) -> int:
    return sum(card.mana_cost for card in cards)
