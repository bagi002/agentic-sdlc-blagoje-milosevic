"""GAME-BE-010.1: ComputerAI.next_card — highest-cost affordable card (ADR-006)."""

from game.computer_ai import ComputerAI
from game.match import COMPUTER_ID, Card, PlayerState


def _computer(mana: int, hand_costs: tuple[int, ...]) -> PlayerState:
    return PlayerState(
        player_id=COMPUTER_ID,
        health=30,
        mana_slots=mana,
        mana=mana,
        deck=(),
        hand=tuple(Card(mana_cost=cost) for cost in hand_costs),
    )


def test_game_be_010_1_s1_given_mana_5_and_hand_4_3_1_2_6_when_next_card_then_card_costing_4():  # noqa: E501
    # GIVEN
    player_state = _computer(mana=5, hand_costs=(4, 3, 1, 2, 6))

    # WHEN
    card = ComputerAI.next_card(player_state)

    # THEN
    assert card.mana_cost == 4


def test_game_be_010_1_s2_given_mana_1_and_hand_2_3_when_next_card_then_none():
    # GIVEN
    player_state = _computer(mana=1, hand_costs=(2, 3))

    # WHEN
    card = ComputerAI.next_card(player_state)

    # THEN
    assert card is None
