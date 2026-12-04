"""GAME-BE-012.1: seat_second_player rejects a player already in the match."""

import pytest

from game.match import CannotJoinOwnMatchError, new_match, seat_second_player

_ALICE_ID = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"


def test_game_be_012_1_s1_given_open_pvp_match_by_alice_when_seat_alice_then_cannot_join_own_match_error_and_match_unchanged():  # noqa: E501
    # GIVEN
    match = new_match(_ALICE_ID, "PvP")
    before = match

    # WHEN / THEN
    with pytest.raises(CannotJoinOwnMatchError):
        seat_second_player(match, _ALICE_ID)
    assert match == before
    assert match.players[1].player_id is None
