"""TurnEngine tests.

GAME-BE-003.1 / 004.1 / 005.1 / 006.1 / 007.1 / 008.1 / 009.1 / 014.1 / 019.1 / 019.2.
"""

from dataclasses import replace

import pytest

from game.match import (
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
)
from game.turn_engine import InsufficientManaError, TurnEngine

_ALICE_ID = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"
_BOB_ID = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb"


def _cards(*costs: int) -> tuple[Card, ...]:
    return tuple(Card(mana_cost=cost) for cost in costs)


def _player(
    player_id: str,
    mana_slots: int = 0,
    mana: int = 0,
    hand: tuple[Card, ...] = (),
    deck: tuple[Card, ...] = (),
) -> PlayerState:
    return PlayerState(
        player_id=player_id,
        health=30,
        mana_slots=mana_slots,
        mana=mana,
        deck=deck,
        hand=hand,
    )


def _match(active: PlayerState, opponent: PlayerState) -> Match:
    return Match(
        match_id="m-1",
        mode="PvP",
        status="ACTIVE",
        phase="AWAITING_START",
        active_player_id=active.player_id,
        players=(active, opponent),
    )


def test_game_be_003_1_s1_given_slots_3_and_12_cards_in_deck_when_begin_turn_then_slot_gained_3_mana_card_drawn():  # noqa: E501
    # GIVEN
    deck = _cards(7, 0, 1, 1, 2, 2, 2, 3, 3, 4, 5, 6)
    alice = _player(_ALICE_ID, mana_slots=3, mana=0, hand=_cards(0, 3, 4), deck=deck)
    match = _match(alice, _player(_BOB_ID, hand=_cards(0, 1, 2), deck=deck))

    # WHEN
    result = TurnEngine.begin_turn(match)

    # THEN
    active = result.players[0]
    assert active.mana_slots == 4
    assert active.mana == 3
    assert len(active.hand) == 4
    assert len(active.deck) == 11
    assert active.hand[-1] == deck[0]
    assert active.deck == deck[1:]
    assert result.phase == "PLAY"


def test_game_be_003_1_s2_given_slots_10_and_mana_2_when_begin_turn_then_slots_stay_10_and_mana_5():  # noqa: E501
    # GIVEN
    alice = _player(_ALICE_ID, mana_slots=10, mana=2, deck=_cards(8, 7))
    match = _match(alice, _player(_BOB_ID))

    # WHEN
    result = TurnEngine.begin_turn(match)

    # THEN
    active = result.players[0]
    assert active.mana_slots == 10
    assert active.mana == 5


def test_game_be_003_1_s3_given_opponent_with_slots_2_mana_1_when_begin_turn_then_opponent_untouched():  # noqa: E501
    # GIVEN
    alice = _player(_ALICE_ID, mana_slots=2, mana=0, deck=_cards(5, 6))
    bob = _player(_BOB_ID, mana_slots=2, mana=1, hand=_cards(0, 1, 2), deck=_cards(3))
    match = _match(alice, bob)

    # WHEN
    result = TurnEngine.begin_turn(match)

    # THEN
    opponent = result.players[1]
    assert opponent.mana_slots == 2
    assert opponent.mana == 1
    assert len(opponent.hand) == 3


def _play_phase_match(active_mana: int, opponent_health: int) -> Match:
    alice = _player(_ALICE_ID, mana_slots=active_mana, mana=active_mana)
    bob = replace(_player(_BOB_ID), health=opponent_health)
    return replace(_match(alice, bob), phase="PLAY")


def test_game_be_004_1_s1_given_mana_3_when_play_card_costing_3_then_mana_0_and_opponent_health_27():  # noqa: E501
    # GIVEN
    match = _play_phase_match(active_mana=3, opponent_health=30)
    card = Card(mana_cost=3)

    # WHEN
    result = TurnEngine.play_card(match, card)

    # THEN
    assert result.players[0].mana == 0
    assert result.players[1].health == 27
    assert [type(event) for event in result.events] == [CardPlayed, PlayerDamaged]
    assert result.status == "ACTIVE"


def test_game_be_004_1_s2_given_mana_3_when_play_card_costing_2_then_mana_1_and_opponent_health_28():  # noqa: E501
    # GIVEN
    match = _play_phase_match(active_mana=3, opponent_health=30)
    card = Card(mana_cost=2)

    # WHEN
    result = TurnEngine.play_card(match, card)

    # THEN
    assert result.players[0].mana == 1
    assert result.players[1].health == 28
    assert [type(event) for event in result.events] == [CardPlayed, PlayerDamaged]
    assert result.status == "ACTIVE"


def test_game_be_004_1_s3_given_mana_1_when_play_card_costing_4_then_insufficient_mana_error_and_match_unchanged():  # noqa: E501
    # GIVEN
    match = _play_phase_match(active_mana=1, opponent_health=30)
    card = Card(mana_cost=4)

    # WHEN / THEN
    with pytest.raises(InsufficientManaError):
        TurnEngine.play_card(match, card)
    assert match.players[0].mana == 1
    assert match.players[1].health == 30
    assert match.events == ()


def test_game_be_004_1_s4_given_opponent_health_3_when_play_card_costing_3_then_health_0_and_match_finished():  # noqa: E501
    # GIVEN
    match = _play_phase_match(active_mana=5, opponent_health=3)
    card = Card(mana_cost=3)

    # WHEN
    result = TurnEngine.play_card(match, card)

    # THEN
    assert result.players[1].health == 0
    assert result.status == "FINISHED"
    assert [type(event) for event in result.events] == [
        CardPlayed,
        PlayerDamaged,
        GameWon,
    ]


def test_game_be_004_1_s5_given_opponent_health_2_when_play_card_costing_5_then_health_minus_3_and_match_finished():  # noqa: E501
    # GIVEN
    match = _play_phase_match(active_mana=5, opponent_health=2)
    card = Card(mana_cost=5)

    # WHEN
    result = TurnEngine.play_card(match, card)

    # THEN
    assert result.players[1].health == -3
    assert result.status == "FINISHED"
    assert [type(event) for event in result.events] == [
        CardPlayed,
        PlayerDamaged,
        GameWon,
    ]


def test_game_be_005_1_s1_given_alice_active_in_play_phase_when_end_turn_then_bob_active_awaiting_start_and_turn_ended():  # noqa: E501
    # GIVEN
    match = replace(_match(_player(_ALICE_ID), _player(_BOB_ID)), phase="PLAY")

    # WHEN
    result = TurnEngine.end_turn(match)

    # THEN
    assert result.active_player_id == _BOB_ID
    assert result.phase == "AWAITING_START"
    assert isinstance(result.events[-1], TurnEnded)


def test_game_be_006_1_s1_given_health_10_empty_deck_2_cards_when_begin_turn_then_health_9_hand_2_and_bleeding_out():  # noqa: E501
    # GIVEN
    alice = replace(_player(_ALICE_ID, hand=_cards(1, 2)), health=10)
    match = _match(alice, _player(_BOB_ID))

    # WHEN
    result = TurnEngine.begin_turn(match)

    # THEN
    active = result.players[0]
    assert active.health == 9
    assert len(active.hand) == 2
    assert any(isinstance(event, BleedingOut) for event in result.events)
    assert result.status == "ACTIVE"
    assert result.phase == "PLAY"


def test_game_be_006_1_s2_given_slots_4_mana_0_empty_deck_when_begin_turn_then_slots_5_and_mana_3():  # noqa: E501
    # GIVEN
    alice = _player(_ALICE_ID, mana_slots=4, mana=0)
    match = _match(alice, _player(_BOB_ID))

    # WHEN
    result = TurnEngine.begin_turn(match)

    # THEN
    active = result.players[0]
    assert active.mana_slots == 5
    assert active.mana == 3


def test_game_be_007_1_s1_given_5_cards_in_hand_8_in_deck_when_begin_turn_then_hand_unchanged_deck_7_and_card_discarded():  # noqa: E501
    # GIVEN
    hand = _cards(0, 1, 2, 3, 4)
    alice = _player(_ALICE_ID, hand=hand, deck=_cards(5, 5, 6, 6, 7, 8, 1, 2))
    match = _match(alice, _player(_BOB_ID))

    # WHEN
    result = TurnEngine.begin_turn(match)

    # THEN
    active = result.players[0]
    assert active.hand == hand
    assert len(active.deck) == 7
    assert any(isinstance(event, CardDiscarded) for event in result.events)


def test_game_be_007_1_s2_given_5_cards_in_hand_empty_deck_health_10_when_begin_turn_then_health_9_hand_5_bleeding_out_only():  # noqa: E501
    # GIVEN
    alice = replace(_player(_ALICE_ID, hand=_cards(0, 1, 2, 3, 4)), health=10)
    match = _match(alice, _player(_BOB_ID))

    # WHEN
    result = TurnEngine.begin_turn(match)

    # THEN
    active = result.players[0]
    assert active.health == 9
    assert len(active.hand) == 5
    assert any(isinstance(event, BleedingOut) for event in result.events)
    assert not any(isinstance(event, CardDiscarded) for event in result.events)


def test_game_be_008_1_s1_given_mana_0_when_play_card_costing_0_then_mana_0_health_30_and_no_player_damaged():  # noqa: E501
    # GIVEN
    match = _play_phase_match(active_mana=0, opponent_health=30)
    card = Card(mana_cost=0)

    # WHEN
    result = TurnEngine.play_card(match, card)

    # THEN
    assert result.players[0].mana == 0
    assert result.players[1].health == 30
    assert [type(event) for event in result.events] == [CardPlayed]


def test_game_be_009_1_s1_given_health_1_empty_deck_awaiting_start_when_begin_turn_then_health_0_finished_and_game_won():  # noqa: E501
    # GIVEN
    alice = replace(_player(_ALICE_ID), health=1)
    match = _match(alice, _player(_BOB_ID))
    assert match.phase == "AWAITING_START"

    # WHEN
    result = TurnEngine.begin_turn(match)

    # THEN
    assert result.players[0].health == 0
    assert result.status == "FINISHED"
    assert result.phase == "AWAITING_START"
    assert [type(event) for event in result.events] == [BleedingOut, GameWon]


def test_game_be_009_1_s2_given_health_2_empty_deck_when_begin_turn_then_health_1_active_and_no_game_won():  # noqa: E501
    # GIVEN
    alice = replace(_player(_ALICE_ID), health=2)
    match = _match(alice, _player(_BOB_ID))

    # WHEN
    result = TurnEngine.begin_turn(match)

    # THEN
    assert result.players[0].health == 1
    assert result.status == "ACTIVE"
    assert not any(isinstance(event, GameWon) for event in result.events)


def test_game_be_014_1_s2_given_mana_3_and_opponent_health_3_when_play_card_costing_3_then_finished_with_winner_alice():  # noqa: E501
    # GIVEN
    match = _play_phase_match(active_mana=3, opponent_health=3)

    # WHEN
    result = TurnEngine.play_card(match, Card(mana_cost=3))

    # THEN
    assert result.status == "FINISHED"
    assert result.winner_id == _ALICE_ID
    assert result.events[-1] == GameWon(winner_id=_ALICE_ID)


def test_game_be_014_1_s3_given_bob_active_health_1_empty_deck_when_begin_turn_then_finished_with_winner_alice():  # noqa: E501
    # GIVEN
    bob = replace(_player(_BOB_ID), health=1)
    match = _match(bob, _player(_ALICE_ID))
    assert match.phase == "AWAITING_START"

    # WHEN
    result = TurnEngine.begin_turn(match)

    # THEN
    assert result.status == "FINISHED"
    assert result.winner_id == _ALICE_ID
    assert result.events == (
        BleedingOut(player_id=_BOB_ID, health=0),
        GameWon(winner_id=_ALICE_ID),
    )


def test_game_be_014_1_s4_given_opponent_health_10_and_cards_in_deck_when_play_end_and_begin_turn_then_active_and_no_winner():  # noqa: E501
    # GIVEN
    alice = _player(_ALICE_ID, mana_slots=3, mana=3, deck=_cards(1, 2))
    bob = replace(_player(_BOB_ID, deck=_cards(4, 5)), health=10)
    match = replace(_match(alice, bob), phase="PLAY")

    # WHEN
    played = TurnEngine.play_card(match, Card(mana_cost=3))
    ended = TurnEngine.end_turn(played)
    begun = TurnEngine.begin_turn(ended)

    # THEN
    for result in (played, ended, begun):
        assert result.status == "ACTIVE"
        assert result.winner_id is None


def test_game_be_019_1_s1_given_slots_5_and_mana_2_when_begin_turn_then_slots_6_and_mana_5():  # noqa: E501
    # GIVEN
    alice = _player(_ALICE_ID, mana_slots=5, mana=2, deck=_cards(8, 7))
    match = _match(alice, _player(_BOB_ID))

    # WHEN
    result = TurnEngine.begin_turn(match)

    # THEN
    active = result.players[0]
    assert active.mana_slots == 6
    assert active.mana == 5


def test_game_be_019_1_s2_given_slots_10_and_mana_8_when_begin_turn_then_mana_stops_at_10():  # noqa: E501
    # GIVEN
    alice = _player(_ALICE_ID, mana_slots=10, mana=8, deck=_cards(8, 7))
    match = _match(alice, _player(_BOB_ID))

    # WHEN
    result = TurnEngine.begin_turn(match)

    # THEN
    active = result.players[0]
    assert active.mana_slots == 10
    assert active.mana == 10


def _healing_match(health: int, mana: int) -> Match:
    """A match in PLAY phase; alice is active, bob has 30 health."""
    match = _play_phase_match(active_mana=mana, opponent_health=30)
    alice, bob = match.players
    return replace(match, players=(replace(alice, health=health), bob))


def test_game_be_019_2_s1_given_health_20_and_mana_4_when_play_card_costing_4_on_self_then_health_24_and_player_healed():  # noqa: E501
    # GIVEN
    match = _healing_match(health=20, mana=4)

    # WHEN
    result = TurnEngine.play_card(match, Card(4), "self")

    # THEN
    active, opponent = result.players
    assert (active.health, active.mana) == (24, 0)
    assert opponent.health == 30
    assert [type(event) for event in result.events] == [CardPlayed, PlayerHealed]
    assert result.events[1] == PlayerHealed(player_id=_ALICE_ID, amount=4, health=24)


def test_game_be_019_2_s2_given_health_28_when_play_card_costing_5_on_self_then_health_30_and_amount_2():  # noqa: E501
    # GIVEN
    match = _healing_match(health=28, mana=5)

    # WHEN
    result = TurnEngine.play_card(match, Card(5), "self")

    # THEN
    assert result.players[0].health == 30
    assert result.events[1] == PlayerHealed(player_id=_ALICE_ID, amount=2, health=30)


def test_game_be_019_2_s3_given_health_20_when_play_dud_on_self_then_only_card_played_with_target_self():  # noqa: E501
    # GIVEN
    match = _healing_match(health=20, mana=0)

    # WHEN
    result = TurnEngine.play_card(match, Card(0), "self")

    # THEN
    assert result.players[0].health == 20
    assert result.events == (
        CardPlayed(player_id=_ALICE_ID, mana_cost=0, target="self"),
    )
