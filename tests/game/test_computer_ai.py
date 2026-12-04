"""GAME-BE-010.1 / 019.5: ComputerAI.next_card (ADR-006, ADR-010)."""

from game.computer_ai import ComputerAI
from game.match import COMPUTER_ID, Card, PlayerState


def _computer(mana: int, hand_costs: tuple[int, ...], health: int = 30) -> PlayerState:
    return PlayerState(
        player_id=COMPUTER_ID,
        health=health,
        mana_slots=mana,
        mana=mana,
        deck=(),
        hand=tuple(Card(mana_cost=cost) for cost in hand_costs),
    )


def test_game_be_010_1_s1_given_mana_5_and_hand_4_3_1_2_6_when_next_card_then_card_costing_4():  # noqa: E501
    # GIVEN
    player_state = _computer(mana=5, hand_costs=(4, 3, 1, 2, 6))

    # WHEN
    card, _ = ComputerAI.next_card(player_state, 30)

    # THEN
    assert card.mana_cost == 4


def test_game_be_010_1_s2_given_mana_1_and_hand_2_3_when_next_card_then_none():
    # GIVEN
    player_state = _computer(mana=1, hand_costs=(2, 3))

    # WHEN
    choice = ComputerAI.next_card(player_state, 30)

    # THEN
    assert choice is None


def test_game_be_019_5_s1_given_mana_5_and_hand_4_3_2_when_next_card_then_card_costing_3_attacks():  # noqa: E501
    # GIVEN
    computer = _computer(mana=5, hand_costs=(4, 3, 2), health=7)

    # WHEN
    choice = ComputerAI.next_card(computer, 30)

    # THEN
    assert choice == (Card(mana_cost=3), "opponent")


def test_game_be_019_5_s2_given_mana_0_and_hand_0_2_when_next_card_then_dud():
    # GIVEN
    computer = _computer(mana=0, hand_costs=(0, 2))

    # WHEN
    choice = ComputerAI.next_card(computer, 30)

    # THEN
    assert choice is not None
    assert choice[0] == Card(mana_cost=0)


def test_game_be_019_5_s3_given_health_6_and_hand_3_when_next_card_then_card_heals():
    # GIVEN
    computer = _computer(mana=3, hand_costs=(3,), health=6)

    # WHEN
    choice = ComputerAI.next_card(computer, 30)

    # THEN
    assert choice == (Card(mana_cost=3), "self")


def test_game_be_019_5_s4_given_health_6_and_opponent_health_5_when_next_card_then_card_costing_3_attacks():  # noqa: E501
    # GIVEN
    computer = _computer(mana=5, hand_costs=(3, 2), health=6)

    # WHEN
    choice = ComputerAI.next_card(computer, 5)

    # THEN
    assert choice == (Card(mana_cost=3), "opponent")
