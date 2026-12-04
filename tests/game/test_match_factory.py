"""GAME-BE-001.2 / 014.1 / 018.1: new_match builds a Match with opening hands."""

import random
from unittest.mock import patch

from game.match import COMPUTER_ID, new_match

_ALICE_ID = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"
_KATA_DECK = [0, 0, 1, 1, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 5, 5, 6, 6, 7, 8]


def test_game_be_001_2_s1_given_pvc_mode_when_new_match_then_two_player_states_with_opening_hands():  # noqa: E501
    # GIVEN
    creator_id = _ALICE_ID
    mode = "PvC"

    # WHEN
    match = new_match(creator_id, mode)

    # THEN
    assert len(match.players) == 2
    for player in match.players:
        assert player.health == 30
        assert player.mana_slots == 0
        assert player.mana == 0
        assert len(player.hand) == 3
        assert len(player.deck) == 17
        costs = [card.mana_cost for card in player.hand + player.deck]
        assert sorted(costs) == _KATA_DECK
    assert match.match_id
    assert match.mode == "PvC"
    assert match.status == "ACTIVE"
    assert match.phase == "AWAITING_START"
    assert match.active_player_id == _ALICE_ID
    assert match.players[0].player_id == _ALICE_ID
    assert match.players[1].player_id == COMPUTER_ID


def test_game_be_001_2_s2_given_pvp_mode_when_new_match_then_no_second_participant():
    # GIVEN
    creator_id = _ALICE_ID
    mode = "PvP"

    # WHEN
    match = new_match(creator_id, mode)

    # THEN
    assert match.players[1].player_id is None
    assert match.status == "ACTIVE"
    assert match.phase == "AWAITING_START"


def test_game_be_014_1_s1_given_match_factory_when_new_match_pvp_and_pvc_then_active_and_no_winner():  # noqa: E501
    # GIVEN
    creator_id = _ALICE_ID

    # WHEN
    matches = [new_match(creator_id, "PvP"), new_match(creator_id, "PvC")]

    # THEN
    for match in matches:
        assert match.status == "ACTIVE"
        assert match.winner_id is None


def _costs(cards) -> list[int]:
    return [card.mana_cost for card in cards]


def test_game_be_018_1_s1_given_reversing_shuffle_when_new_match_then_opening_hand_is_top_of_shuffled_deck():  # noqa: E501
    # GIVEN
    shuffle = list.reverse

    # WHEN
    match = new_match(_ALICE_ID, "PvC", shuffle=shuffle)

    # THEN
    alice = match.players[0]
    assert _costs(alice.hand) == [8, 7, 6]
    assert _costs(alice.deck[:3]) == [6, 5, 5]


def test_game_be_018_1_s2_given_shuffle_reversing_only_first_call_when_new_match_then_players_get_different_hands():  # noqa: E501
    # GIVEN
    shuffles = iter([list.reverse, lambda deck: None])

    # WHEN
    match = new_match(_ALICE_ID, "PvC", shuffle=lambda deck: next(shuffles)(deck))

    # THEN
    hands = sorted(_costs(player.hand) for player in match.players)
    assert hands == [[0, 0, 1], [8, 7, 6]]


def test_game_be_018_1_s3_given_no_injected_shuffle_when_new_match_then_each_player_has_the_20_kata_costs():  # noqa: E501
    # GIVEN
    creator_id = _ALICE_ID

    # WHEN
    match = new_match(creator_id, "PvC")

    # THEN
    for player in match.players:
        assert sorted(_costs(player.hand + player.deck)) == _KATA_DECK


def test_game_be_018_1_s4_given_patched_system_random_when_new_match_then_default_shuffle_uses_it():  # noqa: E501
    # GIVEN
    with patch.object(
        random.SystemRandom, "getrandbits", return_value=0
    ) as getrandbits:
        # WHEN
        new_match(_ALICE_ID, "PvC")

    # THEN
    getrandbits.assert_called()


def test_game_be_017_1_s1_given_match_factory_when_new_match_pvp_and_pvc_then_no_rematch_id():  # noqa: E501
    # GIVEN
    creator_id = _ALICE_ID

    # WHEN
    matches = [new_match(creator_id, "PvP"), new_match(creator_id, "PvC")]

    # THEN
    assert [match.rematch_id for match in matches] == [None, None]
