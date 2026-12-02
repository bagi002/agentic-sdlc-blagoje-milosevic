"""GAME-BE-003.1: TurnEngine.begin_turn — mana slot gain, refill, draw."""

from game.match import Card, Match, PlayerState
from game.turn_engine import TurnEngine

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


def test_game_be_003_1_s1_given_slots_3_and_12_cards_in_deck_when_begin_turn_then_slot_gained_mana_refilled_card_drawn():  # noqa: E501
    # GIVEN
    deck = _cards(7, 0, 1, 1, 2, 2, 2, 3, 3, 4, 5, 6)
    alice = _player(_ALICE_ID, mana_slots=3, mana=0, hand=_cards(0, 3, 4), deck=deck)
    match = _match(alice, _player(_BOB_ID, hand=_cards(0, 1, 2), deck=deck))

    # WHEN
    result = TurnEngine.begin_turn(match)

    # THEN
    active = result.players[0]
    assert active.mana_slots == 4
    assert active.mana == 4
    assert len(active.hand) == 4
    assert len(active.deck) == 11
    assert active.hand[-1] == deck[0]
    assert active.deck == deck[1:]
    assert result.phase == "PLAY"


def test_game_be_003_1_s2_given_slots_10_and_mana_2_when_begin_turn_then_slots_stay_10_and_mana_10():  # noqa: E501
    # GIVEN
    alice = _player(_ALICE_ID, mana_slots=10, mana=2, deck=_cards(8, 7))
    match = _match(alice, _player(_BOB_ID))

    # WHEN
    result = TurnEngine.begin_turn(match)

    # THEN
    active = result.players[0]
    assert active.mana_slots == 10
    assert active.mana == 10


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
