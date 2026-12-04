"""MatchService tests.

GAME-BE-001.3 / 002.1 / 004.3 / 005.2 / 009.2 / 010.2 / 011.1 / 012.1 /
017.3 / 018.2 / 019.3 / 019.4 / 019.5, GAME-INFRA-009.2.
"""

import random
import sqlite3
from dataclasses import replace
from operator import itemgetter
from unittest.mock import MagicMock, patch

import pytest

from game.match import (
    COMPUTER_ID,
    CannotJoinOwnMatchError,
    Card,
    CardPlayed,
    MatchFinishedError,
    MatchNotFinishedError,
    MatchNotFoundError,
    NotParticipantError,
    NotYourTurnError,
    WaitingForOpponentError,
    new_match,
    seat_second_player,
)
from game.match_repository import MatchRepository
from game.match_service import MatchFullError, MatchService
from game.migrations import run_migrations
from game.turn_engine import TurnEngine

_ALICE_ID = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"


def _service_on_memory_db() -> tuple[MatchRepository, MatchService]:
    conn = sqlite3.connect(":memory:")
    run_migrations(conn)
    repository = MatchRepository(conn)
    return repository, MatchService(repository, choose_starter=itemgetter(0))


def test_game_be_001_3_s1_given_service_with_repository_when_create_match_then_saved_and_returned():  # noqa: E501
    # GIVEN
    repository, service = _service_on_memory_db()

    # WHEN
    match = service.create_match(_ALICE_ID, "PvC")

    # THEN
    assert repository.load(match.match_id) == match


_BOB_ID = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb"


def test_game_be_002_1_s1_given_open_pvp_match_when_join_match_then_bob_is_second_participant():  # noqa: E501
    # GIVEN
    repository, service = _service_on_memory_db()
    created = service.create_match(_ALICE_ID, "PvP")

    # WHEN
    joined = service.join_match(created.match_id, _BOB_ID)

    # THEN
    assert joined.players[1].player_id == _BOB_ID
    assert repository.load(created.match_id) == joined


_CHARLIE_ID = "cccccccc-cccc-cccc-cccc-cccccccccccc"


def test_game_be_002_1_s2_given_full_match_when_join_match_then_match_full_error_and_no_save():  # noqa: E501
    # GIVEN
    full_match = seat_second_player(new_match(_ALICE_ID, "PvP"), _BOB_ID)
    repository = MagicMock()
    repository.load.return_value = full_match
    service = MatchService(repository, choose_starter=itemgetter(0))

    # WHEN / THEN
    with pytest.raises(MatchFullError):
        service.join_match(full_match.match_id, _CHARLIE_ID)
    repository.save.assert_not_called()


def test_game_be_003_2_s1_given_service_with_memory_repository_when_create_pvc_match_then_saved_in_play_phase():  # noqa: E501
    # GIVEN
    repository, service = _service_on_memory_db()

    # WHEN
    match = service.create_match(_ALICE_ID, "PvC")

    # THEN
    saved = repository.load(match.match_id)
    alice = saved.players[0]
    assert saved.phase == "PLAY"
    assert alice.player_id == _ALICE_ID
    assert alice.mana_slots == 1
    assert len(alice.hand) == 4


def test_game_be_003_2_s2_given_pvp_match_awaiting_start_when_join_match_then_saved_in_play_with_alice_active():  # noqa: E501
    # GIVEN
    repository, service = _service_on_memory_db()
    created = service.create_match(_ALICE_ID, "PvP")
    assert created.phase == "AWAITING_START"

    # WHEN
    service.join_match(created.match_id, _BOB_ID)

    # THEN
    saved = repository.load(created.match_id)
    alice = saved.players[0]
    assert saved.phase == "PLAY"
    assert saved.active_player_id == _ALICE_ID
    assert alice.mana_slots == 1
    assert len(alice.hand) == 4


def _alice_turn_match(mana: int, hand_costs: tuple[int, ...]):
    """A PvP match of alice and bob in PLAY phase with alice active."""
    match = seat_second_player(new_match(_ALICE_ID, "PvP"), _BOB_ID)
    alice, bob = match.players
    alice = replace(
        alice,
        mana_slots=mana,
        mana=mana,
        hand=tuple(Card(mana_cost=cost) for cost in hand_costs),
    )
    return replace(match, phase="PLAY", players=(alice, bob))


def _service_with_mock_repository(match):
    repository = MagicMock()
    repository.load.return_value = match
    return repository, MatchService(repository, choose_starter=itemgetter(0))


def test_game_be_004_3_s1_given_alice_turn_with_mana_3_when_play_card_index_0_costing_2_then_mana_1_and_saved():  # noqa: E501
    # GIVEN
    match = _alice_turn_match(mana=3, hand_costs=(2, 5))
    repository, service = _service_with_mock_repository(match)

    # WHEN
    result = service.play_card(match.match_id, _ALICE_ID, card_index=0)

    # THEN
    assert result.players[0].mana == 1
    assert result.players[1].health == 28
    repository.save.assert_called_once_with(result)


def test_game_be_004_3_s2_given_match_of_alice_and_bob_when_charlie_plays_card_then_not_participant_error_and_no_save():  # noqa: E501
    # GIVEN
    match = _alice_turn_match(mana=3, hand_costs=(2,))
    repository, service = _service_with_mock_repository(match)

    # WHEN / THEN
    with pytest.raises(NotParticipantError):
        service.play_card(match.match_id, _CHARLIE_ID, card_index=0)
    repository.save.assert_not_called()


def test_game_be_004_3_s3_given_alice_turn_in_play_phase_when_bob_plays_card_then_not_your_turn_error_and_no_save():  # noqa: E501
    # GIVEN
    match = _alice_turn_match(mana=3, hand_costs=(2,))
    repository, service = _service_with_mock_repository(match)

    # WHEN / THEN
    with pytest.raises(NotYourTurnError):
        service.play_card(match.match_id, _BOB_ID, card_index=0)
    repository.save.assert_not_called()


def test_game_be_004_3_s4_given_finished_match_in_play_phase_when_alice_plays_card_then_match_finished_error_and_no_save():  # noqa: E501
    # GIVEN
    match = replace(_alice_turn_match(mana=3, hand_costs=(2,)), status="FINISHED")
    assert match.phase == "PLAY"
    repository, service = _service_with_mock_repository(match)

    # WHEN / THEN
    with pytest.raises(MatchFinishedError):
        service.play_card(match.match_id, _ALICE_ID, card_index=0)
    repository.save.assert_not_called()


def test_game_be_005_2_s1_given_alice_turn_and_bob_mana_slots_2_when_end_turn_then_saved_with_bob_active_in_play_and_slots_3():  # noqa: E501
    # GIVEN
    repository, service = _service_on_memory_db()
    match = _alice_turn_match(mana=3, hand_costs=(2,))
    alice, bob = match.players
    repository.save(replace(match, players=(alice, replace(bob, mana_slots=2))))

    # WHEN
    service.end_turn(match.match_id, _ALICE_ID)

    # THEN
    saved = repository.load(match.match_id)
    assert saved.active_player_id == _BOB_ID
    assert saved.phase == "PLAY"
    assert saved.players[1].mana_slots == 3


def test_game_be_005_2_s2_given_alice_turn_when_bob_ends_turn_then_not_your_turn_error_and_no_save():  # noqa: E501
    # GIVEN
    match = _alice_turn_match(mana=3, hand_costs=(2,))
    repository, service = _service_with_mock_repository(match)

    # WHEN / THEN
    with pytest.raises(NotYourTurnError):
        service.end_turn(match.match_id, _BOB_ID)
    repository.save.assert_not_called()


def test_game_be_009_2_s1_given_saved_finished_match_when_end_turn_then_match_finished_error_and_no_save():  # noqa: E501
    # GIVEN
    match = replace(_alice_turn_match(mana=3, hand_costs=(2,)), status="FINISHED")
    repository, service = _service_with_mock_repository(match)

    # WHEN / THEN
    with pytest.raises(MatchFinishedError):
        service.end_turn(match.match_id, _ALICE_ID)
    repository.save.assert_not_called()


def test_game_infra_009_2_s1_given_end_turn_finished_match_by_bleeding_out_when_load_then_status_finished():  # noqa: E501
    # GIVEN
    repository, service = _service_on_memory_db()
    match = _alice_turn_match(mana=3, hand_costs=(2,))
    alice, bob = match.players
    repository.save(replace(match, players=(alice, replace(bob, health=1, deck=()))))
    assert service.end_turn(match.match_id, _ALICE_ID).status == "FINISHED"

    # WHEN
    loaded = repository.load(match.match_id)

    # THEN
    assert loaded.status == "FINISHED"


def _pvc_alice_turn_match(computer_hand_costs, computer_deck_costs, **computer_state):
    """A PvC match in PLAY phase with alice active; the computer's state is set."""
    match = new_match(_ALICE_ID, "PvC")
    alice, computer = match.players
    computer = replace(
        computer,
        hand=tuple(Card(mana_cost=cost) for cost in computer_hand_costs),
        deck=tuple(Card(mana_cost=cost) for cost in computer_deck_costs),
        **computer_state,
    )
    return replace(match, phase="PLAY", players=(alice, computer))


def test_game_be_010_2_s1_given_pvc_computer_mana_5_hand_4_3_1_2_when_alice_ends_turn_then_computer_plays_4_then_1_and_alice_active_in_play():  # noqa: E501
    # GIVEN
    repository, service = _service_on_memory_db()
    match = _pvc_alice_turn_match((4, 3, 1), (2,), mana_slots=4, mana=2)
    repository.save(match)

    # WHEN
    result = service.end_turn(match.match_id, _ALICE_ID)

    # THEN
    computer_plays = [
        event.mana_cost
        for event in result.events
        if isinstance(event, CardPlayed) and event.player_id == COMPUTER_ID
    ]
    assert computer_plays == [4, 1]
    saved = repository.load(match.match_id)
    assert saved.active_player_id == _ALICE_ID
    assert saved.phase == "PLAY"


def test_game_be_010_2_s2_given_pvc_alice_health_3_computer_mana_5_hand_3_2_when_alice_ends_turn_then_finished_after_3_cost_card_and_no_alice_turn_start():  # noqa: E501
    # GIVEN
    repository, service = _service_on_memory_db()
    match = _pvc_alice_turn_match((3,), (2,), mana_slots=4)
    alice, computer = match.players
    match = replace(match, players=(replace(alice, health=3), computer))
    repository.save(match)

    # WHEN
    with patch.object(
        TurnEngine, "begin_turn", wraps=TurnEngine.begin_turn
    ) as begin_turn:
        result = service.end_turn(match.match_id, _ALICE_ID)

    # THEN
    assert repository.load(match.match_id).status == "FINISHED"
    computer_plays = [
        event.mana_cost
        for event in result.events
        if isinstance(event, CardPlayed) and event.player_id == COMPUTER_ID
    ]
    assert computer_plays == [3]
    turn_starts = [call.args[0].active_player_id for call in begin_turn.call_args_list]
    assert _ALICE_ID not in turn_starts


_CHARLIE_ID = "cccccccc-cccc-cccc-cccc-cccccccccccc"


def test_game_be_011_1_s1_given_saved_match_of_alice_and_bob_when_charlie_gets_match_then_not_participant_error():  # noqa: E501
    # GIVEN
    repository, service = _service_on_memory_db()
    match = seat_second_player(new_match(_ALICE_ID, "PvP"), _BOB_ID)
    repository.save(match)

    # WHEN / THEN
    with pytest.raises(NotParticipantError):
        service.get_match(match.match_id, _CHARLIE_ID)


def test_game_be_012_1_s2_given_saved_open_pvp_match_by_alice_when_alice_joins_then_cannot_join_own_match_error_and_no_save():  # noqa: E501
    # GIVEN
    repository, _ = _service_on_memory_db()
    match = new_match(_ALICE_ID, "PvP")
    repository.save(match)
    spy = MagicMock(wraps=repository)
    service = MatchService(spy, choose_starter=itemgetter(0))

    # WHEN / THEN
    with pytest.raises(CannotJoinOwnMatchError):
        service.join_match(match.match_id, _ALICE_ID)
    spy.save.assert_not_called()
    stored = repository.load(match.match_id)
    assert stored.phase == "AWAITING_START"
    assert stored.players[1].player_id is None


def test_game_be_012_1_s3_given_saved_match_of_alice_and_bob_when_bob_joins_then_cannot_join_own_match_error_not_match_full():  # noqa: E501
    # GIVEN
    repository, service = _service_on_memory_db()
    match = seat_second_player(new_match(_ALICE_ID, "PvP"), _BOB_ID)
    repository.save(match)

    # WHEN / THEN
    with pytest.raises(CannotJoinOwnMatchError):
        service.join_match(match.match_id, _BOB_ID)
    with pytest.raises(MatchFullError):
        service.join_match(match.match_id, _CHARLIE_ID)


def test_game_be_012_1_s4_given_no_match_unknown_id_when_alice_joins_then_match_not_found_error():  # noqa: E501
    # GIVEN
    _, service = _service_on_memory_db()

    # WHEN / THEN
    with pytest.raises(MatchNotFoundError):
        service.join_match("unknown-id", _ALICE_ID)


def _saved_waiting_match():
    """Return (repository, service, match): alice's PvP match with an empty
    second seat and a 0-mana card at index 0 of her hand."""
    repository, _ = _service_on_memory_db()
    service = MatchService(
        repository, shuffle=lambda deck: None, choose_starter=itemgetter(0)
    )
    return repository, service, service.create_match(_ALICE_ID, "PvP")


def test_game_be_018_2_s1_given_waiting_match_when_alice_plays_0_mana_card_then_waiting_for_opponent_error_and_unchanged():  # noqa: E501
    # GIVEN
    repository, service, match = _saved_waiting_match()
    assert match.players[0].hand[0] == Card(mana_cost=0)

    # WHEN
    with pytest.raises(WaitingForOpponentError):
        service.play_card(match.match_id, _ALICE_ID, 0)

    # THEN
    assert repository.load(match.match_id) == match


def test_game_be_018_2_s2_given_waiting_match_when_alice_ends_turn_then_waiting_for_opponent_error_and_unchanged():  # noqa: E501
    # GIVEN
    repository, service, match = _saved_waiting_match()

    # WHEN
    with pytest.raises(WaitingForOpponentError):
        service.end_turn(match.match_id, _ALICE_ID)

    # THEN
    assert repository.load(match.match_id) == match


def test_game_be_018_2_s3_given_waiting_match_when_charlie_ends_turn_then_not_participant_error():  # noqa: E501
    # GIVEN
    _, service, match = _saved_waiting_match()

    # WHEN / THEN
    with pytest.raises(NotParticipantError):
        service.end_turn(match.match_id, _CHARLIE_ID)


def _spied_service(*matches):
    """Return (repository, spy, service): the matches are saved in a real
    repository and the spy records every call the service makes on it."""
    repository, _ = _service_on_memory_db()
    for match in matches:
        repository.save(match)
    spy = MagicMock(wraps=repository)
    return (
        repository,
        spy,
        MatchService(spy, shuffle=lambda deck: None, choose_starter=itemgetter(0)),
    )


def test_game_be_017_3_s1_given_no_match_unknown_id_when_rematch_then_match_not_found_error_and_no_link():  # noqa: E501
    # GIVEN
    _, spy, service = _spied_service()

    # WHEN / THEN
    with pytest.raises(MatchNotFoundError):
        service.rematch("unknown-id", _ALICE_ID)
    spy.link_rematch.assert_not_called()


def _pvp_match_of_alice_and_bob(**changes):
    return replace(seat_second_player(new_match(_ALICE_ID, "PvP"), _BOB_ID), **changes)


def test_game_be_017_3_s2_given_finished_and_active_match_when_charlie_requests_rematch_then_not_participant_error():  # noqa: E501
    # GIVEN
    finished = _pvp_match_of_alice_and_bob(status="FINISHED", winner_id=_ALICE_ID)
    active = _pvp_match_of_alice_and_bob()
    _, spy, service = _spied_service(finished, active)

    # WHEN / THEN
    for match in (finished, active):
        with pytest.raises(NotParticipantError):
            service.rematch(match.match_id, _CHARLIE_ID)
    spy.link_rematch.assert_not_called()
    spy.save.assert_not_called()


def test_game_be_017_3_s3_given_active_match_when_alice_requests_rematch_then_match_not_finished_error_and_unchanged():  # noqa: E501
    # GIVEN
    match = _pvp_match_of_alice_and_bob(phase="PLAY")
    repository, spy, service = _spied_service(match)

    # WHEN
    with pytest.raises(MatchNotFinishedError):
        service.rematch(match.match_id, _ALICE_ID)

    # THEN
    spy.link_rematch.assert_not_called()
    spy.save.assert_not_called()
    assert repository.load(match.match_id) == match


def _seat(player) -> dict:
    """The numbers of a seat that a rematch must set up (QS-C8)."""
    return {
        "player_id": player.player_id,
        "health": player.health,
        "mana_slots": player.mana_slots,
        "mana": player.mana,
        "hand": len(player.hand),
        "deck": len(player.deck),
    }


def test_game_be_017_3_s4_given_finished_pvc_match_when_alice_requests_rematch_then_new_match_against_computer():  # noqa: E501
    # GIVEN
    finished = replace(
        new_match(_ALICE_ID, "PvC"), status="FINISHED", winner_id=COMPUTER_ID
    )
    _, spy, service = _spied_service(finished)

    # WHEN
    rematch, created = service.rematch(finished.match_id, _ALICE_ID)

    # THEN
    assert created is True
    assert rematch.match_id != finished.match_id
    assert (rematch.mode, rematch.status, rematch.phase) == ("PvC", "ACTIVE", "PLAY")
    assert rematch.active_player_id == _ALICE_ID
    assert rematch.winner_id is None
    assert rematch.rematch_id is None
    assert [_seat(player) for player in rematch.players] == [
        {
            "player_id": _ALICE_ID,
            "health": 30,
            "mana_slots": 1,
            "mana": 1,
            "hand": 4,
            "deck": 16,
        },
        {
            "player_id": COMPUTER_ID,
            "health": 30,
            "mana_slots": 0,
            "mana": 0,
            "hand": 3,
            "deck": 17,
        },
    ]
    # The service's shuffle is passed on (GAME-BE-018.1): identity order here.
    assert [card.mana_cost for card in rematch.players[0].hand] == [0, 0, 1, 1]
    spy.link_rematch.assert_called_once_with(finished.match_id, rematch)


def test_game_be_017_3_s5_given_finished_pvp_match_created_by_alice_when_bob_requests_rematch_then_bob_first_and_alice_seated():  # noqa: E501
    # GIVEN
    finished = _pvp_match_of_alice_and_bob(status="FINISHED", winner_id=_ALICE_ID)
    _, _, service = _spied_service(finished)

    # WHEN
    rematch, created = service.rematch(finished.match_id, _BOB_ID)

    # THEN
    assert created is True
    assert rematch.mode == "PvP"
    assert rematch.active_player_id == _BOB_ID
    bob, alice = rematch.players
    assert (bob.player_id, bob.mana_slots, len(bob.hand)) == (_BOB_ID, 1, 4)
    assert (alice.player_id, alice.mana_slots, len(alice.hand)) == (_ALICE_ID, 0, 3)


def test_game_be_017_3_s6_given_finished_match_with_rematch_when_alice_requests_rematch_then_existing_match_returned():  # noqa: E501
    # GIVEN
    existing = replace(
        seat_second_player(new_match(_BOB_ID, "PvP"), _ALICE_ID), phase="PLAY"
    )
    finished = _pvp_match_of_alice_and_bob(
        status="FINISHED", winner_id=_ALICE_ID, rematch_id=existing.match_id
    )
    repository, spy, service = _spied_service(finished, existing)

    # WHEN
    rematch, created = service.rematch(finished.match_id, _ALICE_ID)

    # THEN
    assert (rematch, created) == (existing, False)
    spy.link_rematch.assert_not_called()
    spy.save.assert_not_called()
    assert repository.load(existing.match_id) == existing


def test_game_be_017_3_s7_given_other_request_linked_rematch_first_when_alice_requests_rematch_then_that_match_returned():  # noqa: E501
    # GIVEN
    finished = _pvp_match_of_alice_and_bob(status="FINISHED", winner_id=_ALICE_ID)
    other = replace(
        seat_second_player(new_match(_BOB_ID, "PvP"), _ALICE_ID), phase="PLAY"
    )
    repository, spy, service = _spied_service(finished, other)
    spy.link_rematch.return_value = other.match_id

    # WHEN
    rematch, created = service.rematch(finished.match_id, _ALICE_ID)

    # THEN
    assert (rematch, created) == (other, False)
    built = spy.link_rematch.call_args.args[1]
    with pytest.raises(MatchNotFoundError):
        repository.load(built.match_id)


def test_game_be_017_3_s8_given_finished_match_when_bob_requests_rematch_then_only_its_rematch_id_changes():  # noqa: E501
    # GIVEN
    match = _pvp_match_of_alice_and_bob(
        status="FINISHED", phase="PLAY", winner_id=_ALICE_ID
    )
    alice, bob = match.players
    finished = replace(match, players=(alice, replace(bob, health=-2)))
    repository, _, service = _spied_service(finished)

    # WHEN
    rematch, _ = service.rematch(finished.match_id, _BOB_ID)

    # THEN
    assert repository.load(finished.match_id) == replace(
        finished, rematch_id=rematch.match_id
    )


def test_game_be_019_3_s1_given_alice_health_20_when_play_card_costing_3_on_self_then_saved_with_health_23():  # noqa: E501
    # GIVEN
    repository, service = _service_on_memory_db()
    match = _alice_turn_match(mana=3, hand_costs=(3,))
    alice, bob = match.players
    repository.save(replace(match, players=(replace(alice, health=20), bob)))

    # WHEN
    service.play_card(match.match_id, _ALICE_ID, 0, "self")

    # THEN
    assert repository.load(match.match_id).players[0].health == 23


def _service_where_second_seat_starts():
    repository, _ = _service_on_memory_db()
    service = MatchService(
        repository, shuffle=lambda deck: None, choose_starter=itemgetter(1)
    )
    return repository, service


def test_game_be_019_4_s1_given_second_seat_starts_when_bob_joins_then_bob_active_in_play_with_1_mana():  # noqa: E501
    # GIVEN
    _, service = _service_where_second_seat_starts()
    created = service.create_match(_ALICE_ID, "PvP")

    # WHEN
    match = service.join_match(created.match_id, _BOB_ID)

    # THEN
    assert (match.active_player_id, match.phase) == (_BOB_ID, "PLAY")
    alice, bob = match.players
    assert (bob.mana, alice.mana) == (1, 0)


def test_game_be_019_4_s2_given_second_seat_starts_when_create_pvc_match_then_computer_has_played_and_alice_active():  # noqa: E501
    # GIVEN
    _, service = _service_where_second_seat_starts()

    # WHEN
    match = service.create_match(_ALICE_ID, "PvC")

    # THEN
    assert (match.active_player_id, match.phase) == (_ALICE_ID, "PLAY")
    alice, computer = match.players
    assert alice.health == 29
    assert len(computer.hand) == 1


def test_game_be_019_4_s3_given_second_seat_starts_when_alice_requests_rematch_then_bob_active_in_play():  # noqa: E501
    # GIVEN
    repository, service = _service_where_second_seat_starts()
    finished = _pvp_match_of_alice_and_bob(status="FINISHED", winner_id=_ALICE_ID)
    repository.save(finished)

    # WHEN
    rematch, _ = service.rematch(finished.match_id, _ALICE_ID)

    # THEN
    assert (rematch.active_player_id, rematch.phase) == (_BOB_ID, "PLAY")


def test_game_be_019_4_s4_given_no_injected_choice_and_random_bits_1_when_bob_joins_then_bob_is_active():  # noqa: E501
    # GIVEN
    repository, _ = _service_on_memory_db()
    service = MatchService(repository)
    created = service.create_match(_ALICE_ID, "PvP")

    # WHEN
    with patch.object(random.SystemRandom, "getrandbits", return_value=1):
        match = service.join_match(created.match_id, _BOB_ID)

    # THEN
    assert match.active_player_id == _BOB_ID


def test_game_be_019_5_s5_given_computer_health_5_and_card_costing_3_when_alice_ends_turn_then_computer_health_8():  # noqa: E501
    # GIVEN
    repository, service = _service_on_memory_db()
    match = _pvc_alice_turn_match((3,), (8,), health=5, mana_slots=4)
    repository.save(match)

    # WHEN
    result = service.end_turn(match.match_id, _ALICE_ID)

    # THEN
    alice, computer = result.players
    assert computer.health == 8
    assert alice.health == match.players[0].health
